"""价格走势：演示模型、参考估算与实时商品快照。

- 演示商品：由 `synthetic_history` 生成可复现的 30 天走势（origin=demo）。
- 实时商品：优先读取本地快照库 `data/price_history.json` 累积真实价格点；
  快照不足 2 天时，用参考估算补齐并在结果中明确标记（history_source=estimate）。
"""

from __future__ import annotations

import json
import math
import os
import random
from datetime import date
from pathlib import Path

from .utils import last_30_dates, now_local, stable_int


def synthetic_history(price: float, seed: int, at_low: bool = False, days: int = 30) -> list[float]:
    """生成一条形态可信的 30 天价格曲线，末位严格等于当前价。"""
    rng = random.Random(seed)
    n = days
    values: list[float] = []

    if at_low:
        start = price * (1.15 + rng.uniform(0.0, 0.10))
        anchors = [
            (0, start),
            (5, start * (0.93 + rng.uniform(0.0, 0.03))),
            (9, start * (0.99 + rng.uniform(0.0, 0.03))),
            (14, price * (1.11 + rng.uniform(0.0, 0.03))),
            (18, price * (1.06 + rng.uniform(0.0, 0.025))),
            (22, price * (1.09 + rng.uniform(0.0, 0.02))),
            (26, price * (1.045 + rng.uniform(0.0, 0.02))),
            (28, price * 1.02),
        ]
        curve = _interpolate(anchors, n)
        phase = rng.uniform(0, math.tau)
        for i in range(n - 1):
            jitter = 1 + 0.007 * math.sin(i * 1.15 + phase) + (rng.random() - 0.5) * 0.006
            values.append(round(max(price * 1.015, curve[i] * jitter), 2))
        values.append(round(price, 2))
    else:
        anchors = [
            (0, price * (1.02 + rng.uniform(0.0, 0.04))),
            (4, price * (1.07 + rng.uniform(0.0, 0.05))),
            (9, price * (1.025 + rng.uniform(0.0, 0.035))),
            (13, price * (0.94 + rng.uniform(0.0, 0.02))),
            (16, price * (0.905 + rng.uniform(0.0, 0.025))),
            (20, price * (0.965 + rng.uniform(0.0, 0.02))),
            (25, price * (1.045 + rng.uniform(0.0, 0.035))),
            (28, price * 1.015),
        ]
        curve = _interpolate(anchors, n)
        phase = rng.uniform(0, math.tau)
        for i in range(n - 1):
            jitter = 1 + 0.008 * math.sin(i * 1.2 + phase) + (rng.random() - 0.5) * 0.007
            val = min(price * 1.22, max(price * 0.86, curve[i] * jitter))
            values.append(round(val, 2))
        # 确保当前价不是 30 天最低，避免与“近 30 天低价”标注冲突
        prior_min = min(values)
        if prior_min > price * 0.965:
            scale = (price * 0.94) / max(prior_min, 0.01)
            values = [round(v * scale, 2) for v in values]
        values.append(round(price, 2))
    return values


def _interpolate(anchors: list[tuple[int, float]], n: int) -> list[float]:
    """在锚点之间做平滑插值，返回 n 个点（含末端锚点）。"""
    out = [anchors[0][1]] * n
    for (x0, y0), (x1, y1) in zip(anchors, anchors[1:]):
        span = max(1, x1 - x0)
        for i in range(x0, min(x1, n - 1) + 1):
            t = (i - x0) / span
            smooth = t * t * (3 - 2 * t)
            out[i] = y0 + (y1 - y0) * smooth
    last_x, last_y = anchors[-1]
    for i in range(last_x + 1, n):
        out[i] = last_y
    return out


def default_data_dir() -> Path:
    env_dir = os.environ.get("PRICELENS_DATA_DIR")
    if env_dir:
        return Path(env_dir).expanduser()
    return Path(__file__).resolve().parent.parent / "data"


class PriceHistoryStore:
    """轻量 JSON 快照库：按商品记录每日价格，让实时采集也能沉淀真实趋势。"""

    def __init__(self, path: str | os.PathLike | None = None):
        self.path = Path(path) if path else default_data_dir() / "price_history.json"
        self._data: dict = self._load()

    def _load(self) -> dict:
        try:
            if self.path.exists():
                payload = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(payload, dict):
                    return payload
        except (OSError, ValueError):
            pass
        return {}

    def save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self._data, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.path)
        except OSError:
            # 快照写入失败不影响本次采集结果
            pass

    def attach_and_record(self, products: list[dict], end_date: date | None = None) -> list[dict]:
        """为实时商品补齐 30 天走势并写入今日快照；演示商品保持原样。"""
        live_products = [p for p in products if p.get("origin") == "live"]
        if not live_products:
            return products

        dates = last_30_dates(end_date or now_local().date())
        today = dates[-1]

        for product in live_products:
            entry = self._data.get(product["id"])
            points_map: dict[str, float] = {}
            if isinstance(entry, dict):
                for point in entry.get("points", []):
                    try:
                        d = str(point["date"])
                        v = float(point["price"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    if d and v > 0:
                        points_map[d] = round(v, 2)
            points_map[today] = round(float(product["price"]), 2)
            ordered = sorted(points_map.items())[-60:]
            self._data[product["id"]] = {
                "platform": product["platform"],
                "title": product["title"],
                "points": [{"date": d, "price": v} for d, v in ordered],
            }

            in_window = [(d, v) for d, v in ordered if dates[0] <= d <= dates[-1]]
            if len(in_window) >= 2:
                known = dict(ordered)
                values: list[float] = []
                last: float | None = None
                for d in dates:
                    if d in known:
                        last = known[d]
                    values.append(last if last is not None else 0.0)
                first_known = next(v for v in values if v > 0)
                values = [first_known if v == 0.0 else v for v in values]
                product["_history"] = [round(v, 2) for v in values]
                product["history_source"] = "snapshot"
            else:
                product["_history"] = synthetic_history(product["price"], stable_int(product["id"]), at_low=False)
                product["history_source"] = "estimate"

        self.save()
        return products
