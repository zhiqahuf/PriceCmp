"""采集调度流水线：并发采集 → 自动回退 → 清洗去重 → 趋势/评分/推荐 → 输出载荷。"""

from __future__ import annotations

import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable

from . import __version__
from .adapters import LIVE_ADAPTERS, AccessBlockedError, AdapterError, EmptyResultError
from .analyzer import analyze
from .cleaner import clean_records
from .demo import generate_demo_dataset, profile_for_keyword
from .history import PriceHistoryStore
from .models import (
    MODE_LABELS,
    MODES,
    PLATFORM_META,
    PLATFORMS,
    SORT_LABELS,
    SORTS,
)
from .utils import collapse_ws, last_30_dates, now_iso, now_label, platform_label

ProgressFn = Callable[[str, str, int], None]

ENV_COOKIE_KEYS = {
    "jd": "PRICELENS_JD_COOKIE",
    "taobao": "PRICELENS_TAOBAO_COOKIE",
    "pdd": "PRICELENS_PDD_COOKIE",
    "douyin": "PRICELENS_DOUYIN_COOKIE",
}

LIVE_ERROR_MESSAGES = {
    "blocked": "被平台登录/风控拦截",
    "empty": "页面未解析到商品",
    "network": "网络请求失败",
    "error": "适配器异常",
}


def _normalize_platforms(platforms: list[str] | tuple[str, ...] | None) -> list[str]:
    if not platforms:
        return list(PLATFORMS)
    cleaned: list[str] = []
    for item in platforms:
        key = str(item).strip().lower()
        if key and key in PLATFORM_META and key not in cleaned:
            cleaned.append(key)
    if not cleaned:
        raise ValueError("至少需要选择一个有效平台（jd / taobao / pdd / douyin）")
    return [p for p in PLATFORMS if p in cleaned]


def _normalize_cookie_map(raw: dict | None) -> dict[str, str]:
    if not raw or not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key, value in raw.items():
        k = str(key).strip().lower()
        canonical = None
        if k in PLATFORM_META:
            canonical = k
        elif k in ("京东", "jingdong"):
            canonical = "jd"
        elif k in ("淘宝", "天猫", "tmall"):
            canonical = "taobao"
        elif k in ("拼多多", "pinduoduo", "yangkeduo"):
            canonical = "pdd"
        elif k in ("抖音", "抖音商城", "douyin", "haohuo"):
            canonical = "douyin"
        if canonical and isinstance(value, str):
            out[canonical] = value.strip()
    return out


def resolve_cookies(cookies: dict | None = None) -> dict[str, str]:
    """合并环境变量与显式传入的 Cookie（显式参数优先）。"""
    resolved: dict[str, str] = {}
    for platform, env_key in ENV_COOKIE_KEYS.items():
        value = os.environ.get(env_key)
        if value and value.strip():
            resolved[platform] = value.strip()
    resolved.update(_normalize_cookie_map(cookies))
    return resolved


def load_cookies_file(path: str | os.PathLike) -> dict[str, str]:
    file_path = Path(path)
    try:
        payload = json.loads(file_path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise ValueError(f"无法读取 Cookie 文件：{exc}") from exc
    except ValueError as exc:
        raise ValueError("Cookie 文件不是合法 JSON") from exc
    if not isinstance(payload, dict):
        raise ValueError("Cookie 文件内容应为 {平台: Cookie 字符串} 映射")
    return _normalize_cookie_map(payload)


def _build_raw_sample(raw_records: list[dict], per_platform: int = 4) -> list[dict]:
    """按平台均匀抽取少量原始记录，保留脏格式用于前端“数据样本”展示。"""
    by_platform: dict[str, list[dict]] = {}
    for record in raw_records:
        if not isinstance(record, dict):
            continue
        platform = record.get("platform")
        canonical = None
        for p, meta in PLATFORM_META.items():
            if platform in (p, meta["label"], meta["en"]):
                canonical = p
                break
        if canonical is None:
            continue
        by_platform.setdefault(canonical, []).append(record)

    sample: list[dict] = []
    for platform in PLATFORMS:
        for record in by_platform.get(platform, [])[:per_platform]:
            sample.append(
                {
                    "platform": record.get("platform"),
                    "title": record.get("title"),
                    "price": record.get("price"),
                    "original_price": record.get("original_price"),
                    "sales": record.get("sales"),
                    "rating": record.get("rating"),
                    "shop": record.get("shop"),
                    "url": record.get("url"),
                    "item_id": record.get("item_id"),
                    "origin": record.get("origin") or "live",
                }
            )
    return sample


def _empty_stats() -> dict:
    return {
        "item_count": 0,
        "platform_count": 0,
        "min_price": None,
        "max_price": None,
        "avg_price": None,
        "median_price": None,
        "avg_rating": None,
        "avg_score": None,
        "total_sales": 0,
        "median_sales": 0,
        "near_low_count": 0,
        "cross_platform_models": 0,
        "lowest_product_id": None,
        "lowest_product_title": None,
        "lowest_product_short": None,
        "lowest_platform": None,
    }


def _empty_analysis(sort: str) -> dict[str, Any]:
    return {
        "products": [],
        "recommendations": [],
        "platform_comparison": [],
        "price_trend": {
            "dates": last_30_dates(),
            "series": [],
            "platform_series": [],
            "group_avg": [],
            "group_min": [],
            "default_series_ids": [],
            "sources": {},
            "trend_note": "暂无可用于生成趋势的商品数据。",
        },
        "stats": _empty_stats(),
        "insights": [],
        "sort": sort if sort in SORTS else "price",
        "sort_label": SORT_LABELS.get(sort, SORT_LABELS["price"]),
    }


def _live_status(platform: str, outcome: dict, elapsed: int) -> dict:
    return {
        "platform": platform,
        "label": platform_label(platform),
        "color": PLATFORM_META[platform]["color"],
        "status": "live_ok",
        "origin": "live",
        "raw_count": len(outcome.get("raw") or []),
        "clean_count": 0,
        "elapsed_ms": outcome.get("elapsed_ms", elapsed),
        "http_status": outcome.get("http_status"),
        "final_url": outcome.get("final_url"),
        "message": "实时采集成功",
        "error_code": None,
        "suggestion": None,
        "live_error": None,
    }


def _failure_payload(outcome: dict) -> dict:
    return {
        "reason": outcome.get("message") or "实时采集失败",
        "suggestion": outcome.get("suggestion"),
        "http_status": outcome.get("http_status"),
        "final_url": outcome.get("final_url"),
        "code": outcome.get("kind") or "error",
    }


def _demo_notice(keyword: str, platform: str) -> str:
    return f"使用内置演示数据（关键词：{keyword}）；合成样本，不代表真实报价"


def _notice_for_result(meta: dict, statuses: list[dict], mode: str) -> str:
    fallback = [s for s in statuses if s["status"] == "fallback"]
    blocked = [s for s in statuses if s["status"] in ("blocked", "error")]
    live_ok = [s for s in statuses if s["status"] == "live_ok"]
    effective = meta["mode_effective"]

    if not meta["has_data"]:
        parts = "；".join(f"{s['label']}：{s['message']}" for s in statuses)
        return f"实时采集未获得有效商品。{parts}。可查看采集诊断，或切换到智能模式 / 演示模式查看示例结果。"

    if effective == "demo":
        if fallback:
            parts = "；".join(f"{s['label']}：{(s.get('live_error') or {}).get('reason', '实时采集失败')}" for s in fallback)
            return f"实时采集未成功 — {parts}。已自动回退为内置演示数据，以下结果用于展示完整采集、清洗与可视化流程，不代表真实报价。"
        base = (
            f"当前为演示数据：{meta['total_raw']} 条原始记录经清洗去重后得到 {meta['total_clean']} 款商品，"
            "用于展示完整采集、清洗与可视化流程，不代表真实报价。"
        )
        return base
    if effective == "live":
        if blocked:
            missing = "、".join(s["label"] for s in blocked)
            return f"实时采集部分完成：{len(live_ok)} 个平台成功，{missing} 未获取到数据（详见采集诊断）。价格为平台搜索页实时展示，以下单页为准。"
        return "实时采集成功：商品信息来自各平台公开搜索页，价格、销量与评分以平台实时展示为准。"
    if effective == "mixed":
        live_labels = "、".join(s["label"] for s in live_ok)
        fallback_labels = "、".join(s["label"] for s in fallback)
        return f"混合数据：{live_labels} 为实时采集，{fallback_labels} 实时采集未成功并回退为演示数据。"
    return "未获取到有效商品数据。"


def collect(
    keyword: str,
    *,
    platforms: list[str] | tuple[str, ...] | None = None,
    mode: str = "auto",
    limit: int = 12,
    pages: int = 1,
    timeout: float = 6.0,
    sort: str = "price",
    cookies: dict | None = None,
    progress: ProgressFn | None = None,
    history_store: PriceHistoryStore | None = None,
    use_history_store: bool = True,
) -> dict[str, Any]:
    """执行一次完整的采集与分析任务，返回可 JSON 序列化的结果载荷。"""
    started = time.monotonic()
    keyword = collapse_ws(keyword)
    if not keyword:
        raise ValueError("关键词不能为空")
    if len(keyword) > 80:
        keyword = keyword[:80]
    platform_list = _normalize_platforms(platforms)
    mode = (mode or "auto").strip().lower()
    if mode not in MODES:
        raise ValueError("mode 仅支持 auto / live / demo")
    if sort not in SORTS:
        sort = "price"
    limit = max(1, min(50, int(limit)))
    pages = max(1, min(5, int(pages)))
    timeout = max(1.0, min(30.0, float(timeout)))

    def emit(stage: str, message: str, percent: int) -> None:
        if progress is None:
            return
        try:
            progress(stage, message, max(0, min(100, int(percent))))
        except Exception:
            pass

    labels_text = " / ".join(platform_label(p) for p in platform_list)
    emit("init", f"启动任务：关键词「{keyword}」 · 平台 {labels_text} · {MODE_LABELS[mode]}", 4)

    statuses: dict[str, dict] = {}
    raw_records: list[dict] = []
    demo_cache: dict[str, list[dict]] | None = None

    def demo_records(platform: str) -> list[dict]:
        nonlocal demo_cache
        if demo_cache is None:
            demo_cache = generate_demo_dataset(keyword, limit_per_platform=limit)
        return demo_cache.get(platform, [])

    if mode == "demo":
        for index, platform in enumerate(platform_list):
            raw = demo_records(platform)
            raw_records.extend(raw)
            statuses[platform] = {
                "platform": platform,
                "label": platform_label(platform),
                "color": PLATFORM_META[platform]["color"],
                "status": "demo",
                "origin": "demo",
                "raw_count": len(raw),
                "clean_count": 0,
                "elapsed_ms": 0,
                "http_status": None,
                "final_url": None,
                "message": "使用内置演示数据（合成样本，不代表真实报价）",
                "error_code": None,
                "suggestion": None,
                "live_error": None,
            }
            emit("acquire", f"{platform_label(platform)}：载入内置演示数据，原始记录 {len(raw)} 条", 14 + index * 12)
    else:
        emit("acquire", f"正在并发尝试实时搜索：{labels_text}（单平台超时 {timeout:g}s）", 8)
        resolved_cookies = resolve_cookies(cookies)

        def worker(platform: str) -> dict:
            t0 = time.monotonic()
            adapter_cls = LIVE_ADAPTERS[platform]
            adapter = adapter_cls(limit=limit, pages=pages, timeout=timeout, cookie=resolved_cookies.get(platform))
            try:
                raw = adapter.search(keyword)
                return {
                    "kind": "ok",
                    "raw": raw or [],
                    "elapsed_ms": int((time.monotonic() - t0) * 1000),
                    "http_status": None,
                    "final_url": None,
                    "message": "实时采集成功",
                }
            except AccessBlockedError as exc:
                return {
                    "kind": "blocked",
                    "raw": [],
                    "elapsed_ms": int((time.monotonic() - t0) * 1000),
                    "http_status": exc.http_status,
                    "final_url": exc.final_url,
                    "message": exc.message,
                    "suggestion": exc.suggestion,
                }
            except EmptyResultError as exc:
                return {
                    "kind": "empty",
                    "raw": [],
                    "elapsed_ms": int((time.monotonic() - t0) * 1000),
                    "http_status": exc.http_status,
                    "final_url": exc.final_url,
                    "message": exc.message,
                    "suggestion": exc.suggestion,
                }
            except AdapterError as exc:
                return {
                    "kind": "network" if exc.code == "network" else "error",
                    "raw": [],
                    "elapsed_ms": int((time.monotonic() - t0) * 1000),
                    "http_status": exc.http_status,
                    "final_url": exc.final_url,
                    "message": exc.message,
                    "suggestion": exc.suggestion,
                }
            except Exception as exc:  # 适配器内部异常不应中断整条流水线
                return {
                    "kind": "error",
                    "raw": [],
                    "elapsed_ms": int((time.monotonic() - t0) * 1000),
                    "http_status": None,
                    "final_url": None,
                    "message": f"适配器内部异常：{type(exc).__name__}: {exc}",
                    "suggestion": None,
                }

        outcomes: dict[str, dict] = {}
        with ThreadPoolExecutor(max_workers=len(platform_list), thread_name_prefix="pricelens") as pool:
            futures = {platform: pool.submit(worker, platform) for platform in platform_list}
            for platform, future in futures.items():
                try:
                    outcomes[platform] = future.result()
                except Exception as exc:  # pragma: no cover - worker 已兜底
                    outcomes[platform] = {"kind": "error", "raw": [], "elapsed_ms": 0, "message": str(exc)}

        for index, platform in enumerate(platform_list):
            label = platform_label(platform)
            outcome = outcomes[platform]
            pct = 18 + index * 12
            if outcome.get("kind") == "ok" and outcome.get("raw"):
                status = _live_status(platform, outcome, 0)
                statuses[platform] = status
                raw_records.extend(outcome["raw"])
                emit(
                    "acquire",
                    f"{label}：实时采集成功，获取原始记录 {status['raw_count']} 条（{status['elapsed_ms']}ms）",
                    pct,
                )
            else:
                if outcome.get("kind") == "ok":
                    outcome = {**outcome, "kind": "empty", "message": "实时搜索未返回任何商品数据"}
                failure = _failure_payload(outcome)
                elapsed = outcome.get("elapsed_ms") or 0
                if mode == "auto":
                    raw = demo_records(platform)
                    raw_records.extend(raw)
                    statuses[platform] = {
                        "platform": platform,
                        "label": label,
                        "color": PLATFORM_META[platform]["color"],
                        "status": "fallback",
                        "origin": "demo",
                        "raw_count": len(raw),
                        "clean_count": 0,
                        "elapsed_ms": elapsed,
                        "http_status": outcome.get("http_status"),
                        "final_url": outcome.get("final_url"),
                        "message": f"实时采集未成功（{failure['reason']}），已自动回退演示数据",
                        "error_code": outcome.get("kind"),
                        "suggestion": outcome.get("suggestion"),
                        "live_error": failure,
                    }
                    emit(
                        "acquire",
                        f"{label}：实时未成功 — {failure['reason']} → 回退演示数据（原始 {len(raw)} 条）",
                        pct,
                    )
                else:
                    blocked = outcome.get("kind") == "blocked"
                    statuses[platform] = {
                        "platform": platform,
                        "label": label,
                        "color": PLATFORM_META[platform]["color"],
                        "status": "blocked" if blocked else "error",
                        "origin": None,
                        "raw_count": 0,
                        "clean_count": 0,
                        "elapsed_ms": elapsed,
                        "http_status": outcome.get("http_status"),
                        "final_url": outcome.get("final_url"),
                        "message": failure["reason"],
                        "error_code": outcome.get("kind") or "error",
                        "suggestion": outcome.get("suggestion"),
                        "live_error": failure,
                    }
                    emit("acquire", f"{label}：实时未成功 — {failure['reason']}，已跳过", pct)

    emit("clean", "正在执行字段规范化、无效记录剔除与去重…", 58)
    cleaned = clean_records(raw_records)
    products: list[dict] = cleaned["products"]
    report: dict = cleaned["report"]

    clean_counts: dict[str, int] = {}
    for product in products:
        clean_counts[product["platform"]] = clean_counts.get(product["platform"], 0) + 1
    for platform, status in statuses.items():
        status["clean_count"] = clean_counts.get(platform, 0)

    raw_count_by_platform = {p: statuses[p]["raw_count"] for p in platform_list}
    clean_count_by_platform = {p: statuses[p]["clean_count"] for p in platform_list}
    invalid_count = report["invalid_count"]
    duplicate_count = report["duplicate_count"]
    emit(
        "clean",
        f"清洗完成：{report['raw_count']} 条原始 → {report['final_count']} 款有效"
        f"（剔除无效 {invalid_count} 条，去重 {duplicate_count} 条；价格/销量/评分已统一格式）",
        68,
    )

    if products:
        has_live = any(p.get("origin") == "live" for p in products)
        if has_live and use_history_store:
            emit("trend", "正在为实时商品补齐 30 天价格走势（本地快照 + 参考估算）…", 78)
            try:
                store = history_store or PriceHistoryStore()
                store.attach_and_record(products)
            except Exception:
                # 快照库不可用时由 analyzer 自动改用参考估算，不阻断主流程
                pass
        else:
            emit("trend", "正在整理 30 天价格走势（演示模型生成）…", 78)
        emit("analyze", "正在计算性价比评分、推荐标注与平台横向对比…", 84)
        analysis = analyze(products, sort=sort, keyword=keyword)
        emit("report", "正在汇总清洗报告、原始样本与可视化数据…", 94)
    else:
        analysis = _empty_analysis(sort)

    statuses_list = [statuses[p] for p in platform_list]
    live_platforms = [s["platform"] for s in statuses_list if s["status"] == "live_ok"]
    fallback_platforms = [s["platform"] for s in statuses_list if s["status"] == "fallback"]
    demo_platforms = [s["platform"] for s in statuses_list if s["origin"] == "demo"]
    if live_platforms and not demo_platforms:
        effective = "live"
    elif live_platforms and demo_platforms:
        effective = "mixed"
    elif demo_platforms:
        effective = "demo"
    else:
        effective = "empty"

    elapsed_ms = int((time.monotonic() - started) * 1000)
    profile = profile_for_keyword(keyword)
    meta: dict[str, Any] = {
        "tool": "竞价 PriceLens",
        "version": __version__,
        "keyword": keyword,
        "category": profile.get("category", "精选好物"),
        "icon": profile.get("icon", "box"),
        "generated_at": now_iso(),
        "generated_at_label": now_label(),
        "mode_requested": mode,
        "mode_label": MODE_LABELS[mode],
        "mode_effective": effective,
        "is_live": bool(live_platforms),
        "platforms": platform_list,
        "limit": limit,
        "pages": pages,
        "sort": analysis["sort"],
        "sort_label": analysis["sort_label"],
        "total_raw": report["raw_count"],
        "total_clean": report["final_count"],
        "invalid_removed": invalid_count,
        "duplicates_removed": duplicate_count,
        "raw_count_by_platform": raw_count_by_platform,
        "clean_count_by_platform": clean_count_by_platform,
        "live_platforms": live_platforms,
        "fallback_platforms": fallback_platforms,
        "demo_platforms": demo_platforms,
        "elapsed_ms": elapsed_ms,
        "has_data": bool(products),
        "ok": bool(products),
    }
    meta["data_notice"] = _notice_for_result(meta, statuses_list, mode)

    result: dict[str, Any] = {
        "meta": meta,
        "adapter_status": statuses_list,
        "clean_report": report,
        "raw_sample": _build_raw_sample(raw_records),
        "stats": analysis["stats"],
        "products": analysis["products"],
        "recommendations": analysis["recommendations"],
        "platform_comparison": analysis["platform_comparison"],
        "price_trend": analysis["price_trend"],
        "insights": analysis["insights"],
    }

    if products:
        emit(
            "done",
            f"任务完成：{report['final_count']} 款有效商品，{len(analysis['recommendations'])} 个推荐位，耗时 {elapsed_ms / 1000:.2f}s",
            100,
        )
    else:
        emit("done", f"任务结束：未获取到有效商品（耗时 {elapsed_ms / 1000:.2f}s），请查看采集诊断", 100)
    return result
