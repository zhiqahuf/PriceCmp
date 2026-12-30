"""拼多多实时适配器（移动端搜索页 / 内嵌 rawData 解析）。

拼多多搜索接口依赖 anti_content 等客户端签名，未登录的网页端通常直接跳转登录页。
本适配器不伪造签名、不绕过登录验证码；无法获取时给出明确诊断并由调度层决定回退。
"""

from __future__ import annotations

import re
from urllib.parse import urlencode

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
    "拼多多搜索依赖登录态与 anti_content 签名；可在合规前提下配置 PRICELENS_PDD_COOKIE，"
    "或使用 --mode demo 查看演示数据。请勿绕过验证码或高频抓取。"
)

_GOODS_NAME_RE = re.compile(r'"goodsName"\s*:\s*"((?:[^"\\]|\\.)*)"')
_GOODS_ID_RE = re.compile(r'"goodsId"\s*:\s*"?(\d+)"?')
_PRICE_RE = re.compile(r'"(?:minGroupPrice|min_group_price|groupPrice|price|normalPrice|normal_price)"\s*:\s*"?([\d.]+)"?')
_SALES_RE = re.compile(r'"(?:salesTip|sales_tip|sales)"\s*:\s*"((?:[^"\\]|\\.)*)"')
_MALL_RE = re.compile(r'"(?:mallName|mall_name|shopName|shop_name)"\s*:\s*"((?:[^"\\]|\\.)*)"')
_LOGIN_MARKERS = ("手机登录", "扫码登录", "platform-login", "login.html", "请先登录", "验证码登录")

_TITLE_KEYS = ("goodsName", "goods_name", "shortName", "short_name", "goodsTitle", "title")
_ID_KEYS = ("goodsId", "goods_id", "goodsID")
_PRICE_KEYS = (
    "minGroupPrice",
    "min_group_price",
    "groupPrice",
    "group_price",
    "minOnSaleGroupPrice",
    "min_on_sale_group_price",
    "normalPrice",
    "normal_price",
    "price",
    "soldPrice",
)
_SALES_KEYS = ("salesTip", "sales_tip", "sales", "cnt")
_SHOP_KEYS = ("mallName", "mall_name", "shopName", "shop_name", "mall")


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
    # 拼多多部分接口字段以“分”为单位（snake_case），CamelCase 字段通常直接是元
    if "_" in key and num >= 100:
        num = num / 100.0
    # 价格区间 "59.9-129.0" 取最低价
    return round(num, 2)


def _goods_from_dict(node: dict) -> dict | None:
    title = ""
    for key in _TITLE_KEYS:
        value = node.get(key)
        if isinstance(value, str) and value.strip():
            title = value.strip()
            break
    if not title:
        return None

    price = None
    for key in _PRICE_KEYS:
        if key in node:
            price = _as_price(node.get(key), key)
            if price is not None:
                break
    goods_id = ""
    for key in _ID_KEYS:
        value = node.get(key)
        if value not in (None, ""):
            goods_id = str(value)
            break
    if price is None and not goods_id:
        return None

    sales = ""
    for key in _SALES_KEYS:
        value = node.get(key)
        if value not in (None, ""):
            sales = str(value)
            break

    shop = ""
    for key in _SHOP_KEYS:
        value = node.get(key)
        if isinstance(value, str) and value.strip():
            shop = value.strip()
            break

    url = f"https://mobile.yangkeduo.com/goods.html?goods_id={goods_id}" if goods_id else ""
    if not url:
        return None
    return {
        "platform": "pdd",
        "title": title,
        "price": price if price is not None else "",
        "original_price": None,
        "sales": sales or 0,
        "sales_basis": "销量",
        "rating": None,
        "shop": shop or "拼多多店铺",
        "url": url,
        "item_id": goods_id,
        "origin": "live",
        "category": "精选好物",
    }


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


def _parse_from_raw_data(html: str) -> list[dict]:
    payloads: list[object] = []
    for marker in ("window.rawData", "rawData", "window.__INIT_DATA__", "window.__INITIAL_STATE__", "__NEXT_DATA__"):
        data = extract_balanced_json(html, marker)
        if data is not None:
            payloads.append(data)
    found: list[dict] = []
    for payload in payloads:
        _walk_goods(payload, found)
    return found


def _parse_from_embedded_pairs(html: str) -> list[dict]:
    records: list[dict] = []
    matches = list(_GOODS_NAME_RE.finditer(html))
    for index, match in enumerate(matches):
        next_start = matches[index + 1].start() if index + 1 < len(matches) else len(html)
        window = html[match.start() : min(next_start, match.start() + 5000)]
        before = html[max(0, match.start() - 1500) : match.start()]
        scope = before + window if not _GOODS_ID_RE.search(window) else window
        id_match = _GOODS_ID_RE.search(scope)
        price_match = _PRICE_RE.search(window)
        sales_match = _SALES_RE.search(window)
        mall_match = _MALL_RE.search(window)
        if not id_match:
            continue
        title = decode_js_string(match.group(1)).strip()
        if not title:
            continue
        price_key_match = re.search(r'"((?:minGroupPrice|min_group_price|groupPrice|price|normalPrice|normal_price))"\s*:', window)
        price = _as_price(price_match.group(1), price_key_match.group(1) if price_key_match else "price") if price_match else ""
        records.append(
            {
                "platform": "pdd",
                "title": title,
                "price": price if price is not None else "",
                "original_price": None,
                "sales": decode_js_string(sales_match.group(1)) if sales_match else 0,
                "sales_basis": "销量",
                "rating": None,
                "shop": decode_js_string(mall_match.group(1)) if mall_match else "拼多多店铺",
                "url": f"https://mobile.yangkeduo.com/goods.html?goods_id={id_match.group(1)}",
                "item_id": id_match.group(1),
                "origin": "live",
                "category": "精选好物",
            }
        )
    return records


def parse_pdd_search_html(html: str) -> list[dict]:
    records = _parse_from_raw_data(html) or _parse_from_embedded_pairs(html)
    deduped: list[dict] = []
    seen: set[str] = set()
    for record in records:
        key = record.get("item_id") or record["url"]
        if key in seen:
            continue
        seen.add(key)
        deduped.append(record)
    return deduped


class PDDAdapter(BaseAdapter):
    platform = "pdd"
    label = "拼多多"
    search_url = "https://mobile.yangkeduo.com/search_result.html"

    def search(self, keyword: str) -> list[dict]:
        http = HttpClient(timeout=self.timeout, cookie=self.cookie, min_interval=0.8)
        records: list[dict] = []
        seen: set[str] = set()
        last_resp: HttpResponse | None = None

        for page in range(self.pages):
            query = urlencode({"search_key": keyword, "page": page + 1, "page_from": 0})
            url = f"{self.search_url}?{query}"
            headers = {
                "User-Agent": MOBILE_UA,
                "Referer": "https://mobile.yangkeduo.com/",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
            }
            resp = http.get(url, headers=headers)
            last_resp = resp
            items = parse_pdd_search_html(resp.text)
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
        if resp.status in (401, 403, 429) or any(marker in final_url for marker in ("login.html", "login", "verify")):
            raise AccessBlockedError(
                "拼多多要求登录后访问搜索页",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if "<title>登录</title>" in html or sum(1 for marker in _LOGIN_MARKERS if marker in html) >= 2:
            raise AccessBlockedError(
                "拼多多搜索返回登录页（需要登录态与 anti_content 签名）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if len(html) > 5000 and ("login.html" in html or "__NEXT_DATA__" in html or 'id="main"' in html):
            raise AccessBlockedError(
                "仅返回前端渲染壳，未包含商品数据（需登录态与 anti_content 签名）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        raise EmptyResultError(
            "页面可访问，但未解析到内嵌商品数据（页面结构可能已更新）",
            http_status=resp.status,
            final_url=resp.final_url,
            suggestion="可尝试提供合规登录 Cookie，或使用 --mode demo 查看演示数据。",
        )
