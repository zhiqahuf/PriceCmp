"""抖音（抖音商城）实时适配器（移动端 H5 搜索页 / 内嵌商品 JSON 解析）。

抖音商城 H5 搜索页由前端 JS 动态渲染，并依赖登录态与 a_bogus / msToken 等接口签名；
未登录请求通常只返回前端壳页面（或抖音搜索页返回反爬 JS 挑战页）。
本适配器只做合规的公开页面解析，不伪造签名、不绕过验证码或登录；
无法获取时抛出分类异常，由调度层决定回退或记录诊断。
"""

from __future__ import annotations

import json
import re
from urllib.parse import unquote, urlencode

from .base import (
    MOBILE_UA,
    AccessBlockedError,
    BaseAdapter,
    EmptyResultError,
    HttpClient,
    HttpResponse,
    decode_js_string,
    extract_balanced_json,
)

SUGGESTION = (
    "抖音商城搜索依赖登录态与 a_bogus / msToken 签名；可在合规前提下配置 PRICELENS_DOUYIN_COOKIE，"
    "或使用 --mode demo 查看演示数据。请勿绕过验证码或高频抓取。"
)

_TITLE_KEYS = ("goods_name", "product_name", "goods_title", "goodsName", "productName")
_ID_KEYS = ("product_id", "promotion_id", "goods_id", "productId", "promotionId", "goodsId")
_PRICE_KEYS = (
    "price_str",
    "format_price",
    "min_price",
    "promotion_price",
    "discount_price",
    "price",
    "market_price",
)
# 这些字段在抖音接口中通常以“分”为单位；带小数点的字符串视为已是元
_FEN_KEYS = {"min_price", "promotion_price", "discount_price", "price", "market_price"}
_SALES_KEYS = ("sales", "sold_count", "sales_count", "sold_num", "sell_num")
_SHOP_KEYS = ("shop_name", "seller_name", "mall_name", "store_name", "shopName")

_RENDER_DATA_RE = re.compile(
    r'<script[^>]*id=["\']RENDER_DATA["\'][^>]*>([\s\S]*?)</script>', re.IGNORECASE
)
_PAIR_TITLE_RE = re.compile(r'"(?:goods_name|product_name|goods_title)"\s*:\s*"((?:[^"\\]|\\.)*)"')
_PAIR_ID_RE = re.compile(r'"(?:product_id|promotion_id|goods_id)"\s*:\s*"?([0-9A-Za-z_-]+)"?')
_PAIR_PRICE_RE = re.compile(
    r'"(price_str|format_price|min_price|promotion_price|discount_price|price)"\s*:\s*"?([\d.]+)"?'
)
_PAIR_SALES_RE = re.compile(r'"(?:sales|sold_count|sales_count|sold_num)"\s*:\s*"?([^",}]+)"?')
_PAIR_SHOP_RE = re.compile(r'"(?:shop_name|seller_name|mall_name|store_name)"\s*:\s*"((?:[^"\\]|\\.)*)"')

_LOGIN_MARKERS = ("扫码登录", "手机号登录", "验证码登录", "请先登录", "登录后查看", "登录后购买")
_JS_CHALLENGE_MARKERS = ("_$jsvmprt", "byted_acrawler", "secsdk-captcha", "baxia-dialog")
_SHELL_MARKERS = ("ecom-xiaodian-cdn", "xiaodian-archive", "haohuo.jinritemai.com", "douyinstatic")


def _as_price(value: object, key: str) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    text = str(value).strip().replace(",", "").replace("¥", "").replace("￥", "").replace("起", "")
    match = re.search(r"\d+(?:\.\d+)?", text)
    if not match:
        return None
    try:
        num = float(match.group(0))
    except ValueError:
        return None
    if num <= 0:
        return None
    # 抖音接口的 price / min_price 等字段常以“分”为单位（纯整数且 ≥ 100）
    if key in _FEN_KEYS and "." not in match.group(0) and num >= 100:
        num = num / 100.0
    return round(num, 2)


def _make_record(title: str, price: object, sales: object, shop: str, item_id: str) -> dict | None:
    title = (title or "").strip()
    item_id = str(item_id or "").strip()
    if not title or not item_id:
        return None
    return {
        "platform": "douyin",
        "title": title,
        "price": price if price not in (None, "") else "",
        "original_price": None,
        "sales": sales if sales not in (None, "") else 0,
        "sales_basis": "销量",
        "rating": None,
        "shop": (shop or "").strip() or "抖音商城店铺",
        "url": f"https://haohuo.jinritemai.com/views/product/item2?id={item_id}",
        "item_id": item_id,
        "origin": "live",
        "category": "精选好物",
    }


def _goods_from_dict(node: dict) -> dict | None:
    title = ""
    for key in _TITLE_KEYS:
        value = node.get(key)
        if isinstance(value, str) and value.strip():
            title = value.strip()
            break
    if not title:
        return None

    item_id = ""
    for key in _ID_KEYS:
        value = node.get(key)
        if value not in (None, ""):
            item_id = str(value)
            break
    if not item_id:
        return None

    price: float | None = None
    for key in _PRICE_KEYS:
        if key in node:
            price = _as_price(node.get(key), key)
            if price is not None:
                break

    sales: object = ""
    for key in _SALES_KEYS:
        value = node.get(key)
        if value not in (None, ""):
            sales = value
            break

    shop = ""
    for key in _SHOP_KEYS:
        value = node.get(key)
        if isinstance(value, str) and value.strip():
            shop = value.strip()
            break

    return _make_record(title, price if price is not None else "", sales, shop, item_id)


def _walk_goods(node: object, found: list[dict], depth: int = 0) -> None:
    if depth > 14:
        return
    if isinstance(node, dict):
        record = _goods_from_dict(node)
        if record is not None:
            found.append(record)
            return
        for value in node.values():
            _walk_goods(value, found, depth + 1)
    elif isinstance(node, list):
        for value in node:
            _walk_goods(value, found, depth + 1)


def _parse_from_render_data(html: str) -> list[dict]:
    """抖音部分页面把数据放在 <script id="RENDER_DATA"> 中，内容为 URL 编码的 JSON。"""
    match = _RENDER_DATA_RE.search(html)
    if not match:
        return []
    raw = match.group(1).strip()
    for candidate in (raw, unquote(raw)):
        try:
            payload = json.loads(candidate)
        except ValueError:
            continue
        found: list[dict] = []
        _walk_goods(payload, found)
        if found:
            return found
    return []


def _parse_from_embedded_json(html: str) -> list[dict]:
    found = _parse_from_render_data(html)
    if found:
        return found
    for marker in (
        "window._ROUTER_DATA",
        "window.__INITIAL_STATE__",
        "window.__INIT_DATA__",
        "window.rawData",
        "__NEXT_DATA__",
    ):
        payload = extract_balanced_json(html, marker)
        if payload is not None:
            _walk_goods(payload, found)
    return found


def _parse_from_embedded_pairs(html: str) -> list[dict]:
    records: list[dict] = []
    matches = list(_PAIR_TITLE_RE.finditer(html))
    for index, match in enumerate(matches):
        next_start = matches[index + 1].start() if index + 1 < len(matches) else len(html)
        window = html[match.start() : min(next_start, match.start() + 5000)]
        before = html[max(0, match.start() - 800) : match.start()]
        id_match = _PAIR_ID_RE.search(window) or _PAIR_ID_RE.search(before)
        if not id_match:
            continue
        price_match = _PAIR_PRICE_RE.search(window)
        price = _as_price(price_match.group(2), price_match.group(1)) if price_match else ""
        sales_match = _PAIR_SALES_RE.search(window)
        shop_match = _PAIR_SHOP_RE.search(window)
        record = _make_record(
            decode_js_string(match.group(1)),
            price if price is not None else "",
            sales_match.group(1).strip() if sales_match else 0,
            decode_js_string(shop_match.group(1)) if shop_match else "",
            id_match.group(1),
        )
        if record:
            records.append(record)
    return records


def parse_douyin_search_html(html: str) -> list[dict]:
    records = _parse_from_embedded_json(html) or _parse_from_embedded_pairs(html)
    deduped: list[dict] = []
    seen: set[str] = set()
    for record in records:
        key = record.get("item_id") or record["url"]
        if key in seen:
            continue
        seen.add(key)
        deduped.append(record)
    return deduped


class DouyinAdapter(BaseAdapter):
    platform = "douyin"
    label = "抖音"
    search_url = "https://haohuo.jinritemai.com/views/search/index"

    def search(self, keyword: str) -> list[dict]:
        http = HttpClient(timeout=self.timeout, cookie=self.cookie, min_interval=0.8)
        records: list[dict] = []
        seen: set[str] = set()
        last_resp: HttpResponse | None = None

        for page in range(self.pages):
            query = urlencode({"search_key": keyword, "page": page + 1})
            url = f"{self.search_url}?{query}"
            headers = {
                "User-Agent": MOBILE_UA,
                "Referer": "https://haohuo.jinritemai.com/",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
            }
            resp = http.get(url, headers=headers)
            last_resp = resp
            items = parse_douyin_search_html(resp.text)
            if not items:
                self._raise_for_empty(resp)
            for item in items:
                key = item.get("item_id") or item["url"]
                if key in seen:
                    continue
                seen.add(key)
                records.append(item)
                if len(records) >= self.limit:
                    break
            if len(records) >= self.limit:
                break

        if not records and last_resp is not None:
            self._raise_for_empty(last_resp)
        return records[: self.limit]

    def _raise_for_empty(self, resp: HttpResponse) -> None:
        final_url = (resp.final_url or "").lower()
        html = resp.text or ""
        if resp.status in (401, 403, 429) or any(
            marker in final_url for marker in ("login", "passport", "verify", "captcha")
        ):
            raise AccessBlockedError(
                "抖音要求登录或触发安全验证后才能查看搜索结果",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if any(marker in html for marker in _JS_CHALLENGE_MARKERS):
            raise AccessBlockedError(
                "抖音返回反爬 JS 挑战页面，未包含商品数据（需登录态与 a_bogus / msToken 签名）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if sum(1 for marker in _LOGIN_MARKERS if marker in html) >= 2 or "<title>登录</title>" in html:
            raise AccessBlockedError(
                "抖音搜索返回登录页（需要登录态与接口签名）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if 'id="app"' in html and any(marker in html for marker in _SHELL_MARKERS):
            raise AccessBlockedError(
                "仅返回前端渲染壳，未包含商品数据（需登录态与接口签名）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        raise EmptyResultError(
            "抖音搜索页可访问，但未解析到内嵌商品数据（页面结构可能已更新）",
            http_status=resp.status,
            final_url=resp.final_url,
            suggestion="可尝试提供合规登录 Cookie，或使用 --mode demo 查看演示数据。",
        )
