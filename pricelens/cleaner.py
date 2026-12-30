"""数据清洗与去重。

输入：适配器返回的“脏”原始记录（价格可能是 "¥1,299.00"、销量可能是 "2.3万+"）。
输出：字段规范、可直接进入分析与可视化的商品列表，以及可审计的清洗报告。
"""

from __future__ import annotations

import math
import re
import unicodedata
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from .models import PLATFORM_ALIASES
from .utils import collapse_ws, now_iso, stable_int, strip_html

_TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "spm",
    "scm",
    "ns",
    "abbucket",
    "ali_trackid",
    "pvid",
    "cu",
    "ck",
    "share_crt_v",
    "un",
    "shareurl",
    "short_name",
    "bxsign",
    "source",
    "from",
    "refer",
    "ref",
    "modal_id",
    "ug_source",
    "enter_from",
    "tt_from",
    "share_token",
}

_TITLE_NOISE = (
    "官方正品",
    "正品保证",
    "假一赔十",
    "百亿补贴",
    "直播专享",
    "直播间专享",
    "2026新款",
    "2026",
    "旗舰店",
    "专营店",
    "自营",
    "官方",
    "正品",
    "包邮",
    "现货",
    "限时",
    "秒杀",
    "特价",
    "补贴",
    "券后价",
    "券后",
    "学生党",
    "同款",
    "新款",
    "新品",
    "热卖",
    "爆款",
)

_PUNCT_RE = re.compile(r"[【】\[\]（）(){}<>《》·•\-_/\\|,，.。:：;；!！?？+~～&＆\"'“”‘’]")
_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)")
_NUMBER_UNIT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(万|亿|千|w|k)?", re.IGNORECASE)


def _normalize_text(value: object) -> str:
    return unicodedata.normalize("NFKC", str(value or "")).strip()


def parse_price(value: object) -> float | None:
    """把 "¥1,299.00" / "券后价 59.9元" / "1.2万" 解析为 2 位小数价格。"""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        price = float(value)
    else:
        text = _normalize_text(value).replace(",", "").replace("，", "")
        match = _NUMBER_UNIT_RE.search(text)
        if not match:
            return None
        price = float(match.group(1))
        unit = (match.group(2) or "").lower()
        if unit == "万" or unit == "w":
            price *= 10_000
        elif unit == "千" or unit == "k":
            price *= 1_000
        elif unit == "亿":
            price *= 100_000_000
    if not math.isfinite(price) or price <= 0 or price > 2_000_000:
        return None
    return round(price, 2)


def parse_sales(value: object) -> int:
    """把 "2.3万+" / "已拼10万+件" / 32000 解析为非负整数销量。"""
    if value is None or isinstance(value, bool):
        return 0
    if isinstance(value, (int, float)):
        return max(0, int(round(float(value))))
    text = _normalize_text(value).replace(",", "").replace("，", "")
    match = _NUMBER_UNIT_RE.search(text)
    if not match:
        return 0
    number = float(match.group(1))
    unit = (match.group(2) or "").lower()
    if unit == "万" or unit == "w":
        number *= 10_000
    elif unit == "千" or unit == "k":
        number *= 1_000
    elif unit == "亿":
        number *= 100_000_000
    return max(0, int(round(number)))


def parse_rating(value: object) -> float | None:
    """统一为 5 分制：支持 4.8 / "4.8分" / "98%好评"。"""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        rating = float(value)
    else:
        text = _normalize_text(value).replace(" ", "")
        match = _NUMBER_RE.search(text)
        if not match:
            return None
        raw = float(match.group(1))
        if "%" in text or "好评" in text:
            rating = raw / 20.0
        else:
            rating = raw
    if not math.isfinite(rating) or rating <= 0 or rating > 5:
        return None
    return round(rating, 1)


def parse_platform(value: object) -> str | None:
    text = _normalize_text(value).lower()
    if text in PLATFORM_ALIASES:
        return PLATFORM_ALIASES[text]
    for alias, canonical in PLATFORM_ALIASES.items():
        if alias and alias in text:
            return canonical
    return None


def clean_title(value: object) -> str:
    return strip_html(value)


def clean_url(value: object) -> str | None:
    """去掉追踪参数与片段，只保留可访问的规范链接。"""
    if value is None:
        return None
    text = strip_html(value).strip().strip("\"'")
    if not text:
        return None
    if text.startswith("//"):
        text = "https:" + text
    if not re.match(r"^https?://", text, re.IGNORECASE):
        return None
    try:
        parts = urlsplit(text)
    except ValueError:
        return None
    if not parts.hostname or "." not in parts.hostname:
        return None
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k.lower() not in _TRACKING_PARAMS]
    query.sort(key=lambda pair: pair[0])
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path, urlencode(query), ""))


def title_key(title: str) -> str:
    """去重用的标题指纹：去标点、空格与营销噪声词，保留型号与规格。"""
    text = clean_title(title).lower()
    text = _PUNCT_RE.sub("", text)
    text = re.sub(r"\s+", "", text)
    for noise in _TITLE_NOISE:
        text = text.replace(noise.lower(), "")
    return text


def _validate_history(value: object) -> list[float] | None:
    if not isinstance(value, list) or len(value) < 8:
        return None
    out: list[float] = []
    for item in value[-30:]:
        try:
            num = float(item)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(num) or num <= 0:
            return None
        out.append(round(num, 2))
    while len(out) < 30:
        out.insert(0, out[0])
    return out


def _more_complete(kept: dict, candidate: dict) -> bool:
    fields = ("rating", "original_price", "sales", "shop")
    kept_score = sum(1 for f in fields if kept.get(f) not in (None, "", 0, "未知店铺"))
    cand_score = sum(1 for f in fields if candidate.get(f) not in (None, "", 0, "未知店铺"))
    return cand_score > kept_score


def _merge_duplicate(kept: dict, dup: dict) -> None:
    """合并重复记录：保留信息更完整者；若价格不同，采纳更低的到手价。"""
    if _more_complete(kept, dup):
        for field in ("rating", "original_price", "sales", "shop", "category", "model_key", "short_title"):
            if kept.get(field) in (None, "", 0, "未知店铺") and dup.get(field) not in (None, "", 0, "未知店铺"):
                kept[field] = dup[field]
    if dup["price"] < kept["price"]:
        kept["price"] = dup["price"]
        if dup.get("original_price"):
            kept["original_price"] = dup["original_price"]
        kept["url"] = dup["url"]
    if kept.get("_history") is None and dup.get("_history"):
        kept["_history"] = dup["_history"]
        kept["history_source"] = dup.get("history_source")
    if kept.get("rating") is None and dup.get("rating") is not None:
        kept["rating"] = dup["rating"]
    if kept.get("original_price") is None and dup.get("original_price"):
        kept["original_price"] = dup["original_price"]
    if not kept.get("sales") and dup.get("sales"):
        kept["sales"] = dup["sales"]


def clean_records(raw_records: list[dict]) -> dict:
    """执行校验、字段规范化与去重，返回 products + 可审计报告。"""
    changes = {"platform": 0, "title": 0, "price": 0, "sales": 0, "rating": 0, "url": 0}
    invalid: list[dict] = []
    duplicates: list[dict] = []
    products: list[dict] = []

    id_index: dict[tuple[str, str], int] = {}
    title_index: dict[tuple[str, str], list[int]] = {}

    for raw in raw_records:
        if not isinstance(raw, dict):
            invalid.append({"platform": "—", "title": "—", "reason": "记录格式无效", "price_raw": "—"})
            continue

        platform_raw = raw.get("platform")
        platform = parse_platform(platform_raw)
        title = clean_title(raw.get("title"))
        price = parse_price(raw.get("price"))
        url = clean_url(raw.get("url"))

        if platform is None:
            invalid.append(
                {"platform": str(platform_raw or "—"), "title": title or "—", "reason": "平台无法识别", "price_raw": str(raw.get("price", "—"))}
            )
            continue
        if len(title) < 2:
            invalid.append(
                {"platform": platform, "title": title or "（空标题）", "reason": "商品标题缺失", "price_raw": str(raw.get("price", "—"))}
            )
            continue
        if price is None:
            invalid.append(
                {"platform": platform, "title": title, "reason": "价格缺失或无效", "price_raw": str(raw.get("price", "—"))}
            )
            continue
        if url is None:
            invalid.append(
                {"platform": platform, "title": title, "reason": "商品链接无效", "price_raw": str(raw.get("price", "—"))}
            )
            continue

        if str(platform_raw).strip() != platform:
            changes["platform"] += 1

        title_raw = str(raw.get("title") or "")
        if title_raw.strip() != title:
            changes["title"] += 1

        price_raw = raw.get("price")
        if isinstance(price_raw, str):
            normalized_numeric = price_raw.strip() == f"{price:.2f}"
            if not normalized_numeric:
                changes["price"] += 1

        sales_raw = raw.get("sales")
        sales = parse_sales(sales_raw)
        if isinstance(sales_raw, str):
            stripped = sales_raw.strip()
            if stripped != str(sales) and not (sales == 0 and stripped in ("0", "0+")):
                changes["sales"] += 1

        rating_raw = raw.get("rating")
        rating = parse_rating(rating_raw)
        if isinstance(rating_raw, str) and rating is not None:
            if rating_raw.strip() not in (f"{rating:.1f}", f"{rating:.1f}分"):
                changes["rating"] += 1

        url_raw = str(raw.get("url") or "")
        if url_raw.strip() != url:
            changes["url"] += 1

        original_price = parse_price(raw.get("original_price"))
        if original_price is not None and original_price <= price:
            original_price = None

        shop = clean_title(raw.get("shop")) or "未知店铺"
        native_raw = collapse_ws(raw.get("item_id") or raw.get("native_id") or "")
        native_id = native_raw or None
        tkey = title_key(title)
        model_key = collapse_ws(raw.get("model_key") or "") or tkey or title
        history = _validate_history(raw.get("history"))
        origin = raw.get("origin") if raw.get("origin") in ("demo", "live") else "live"

        product = {
            "id": "",
            "native_id": native_id or "",
            "platform": platform,
            "title": title,
            "short_title": clean_title(raw.get("short_title")) or title[:16],
            "shop": shop,
            "price": price,
            "original_price": original_price,
            "discount_pct": 0,
            "sales": sales,
            "sales_basis": collapse_ws(raw.get("sales_basis") or "销量") or "销量",
            "rating": rating,
            "url": url,
            "category": clean_title(raw.get("category")) or "精选好物",
            "origin": origin,
            "fetched_at": raw.get("fetched_at") or now_iso(),
            "model_key": model_key,
            "_title_key": tkey,
            "_history": history,
            "history_source": raw.get("history_source") if history else None,
        }

        # 1) 同平台 + 同商品 ID → 直接判重
        exact = id_index.get((platform, native_id)) if native_id else None
        if exact is not None:
            kept = products[exact]
            _merge_duplicate(kept, product)
            duplicates.append(
                {
                    "platform": platform,
                    "title": title,
                    "kept_title": kept["title"],
                    "price": price,
                    "kept_price": kept["price"],
                    "reason": "同平台商品 ID 重复",
                }
            )
            continue

        # 2) 同平台 + 标题指纹一致 + 价差 ≤ 3%（且 ≥ 0.5 元）→ 判为重复上架
        fuzzy_hit = None
        if tkey:
            for idx in title_index.get((platform, tkey), []):
                other = products[idx]
                tolerance = max(0.5, 0.03 * min(other["price"], price))
                if abs(other["price"] - price) <= tolerance:
                    fuzzy_hit = idx
                    break
        if fuzzy_hit is not None:
            kept = products[fuzzy_hit]
            _merge_duplicate(kept, product)
            duplicates.append(
                {
                    "platform": platform,
                    "title": title,
                    "kept_title": kept["title"],
                    "price": price,
                    "kept_price": kept["price"],
                    "reason": "标题归一化后与已有记录一致，且价差 ≤ 3%",
                }
            )
            continue

        # 3) 新商品入库（缺少平台 ID 时用稳定哈希生成跨进程一致的 ID）
        if native_id:
            product["id"] = f"{platform}-{native_id}"
        else:
            product["id"] = f"{platform}-auto-{stable_int(platform + tkey + shop) % 10**8:08d}"
        idx = len(products)
        products.append(product)
        if native_id:
            id_index[(platform, native_id)] = idx
        if tkey:
            title_index.setdefault((platform, tkey), []).append(idx)

    seen_ids: set[str] = set()
    for product in products:
        if product["id"] in seen_ids:
            product["id"] = f"{product['platform']}-{stable_int(product['id'] + product['title']) % 10**10}"
        seen_ids.add(product["id"])

    report = {
        "raw_count": len(raw_records),
        "valid_count": len(raw_records) - len(invalid),
        "duplicate_count": len(duplicates),
        "invalid_count": len(invalid),
        "final_count": len(products),
        "changes": changes,
        "invalid_records": invalid,
        "duplicates": duplicates,
    }
    return {"products": products, "report": report}
