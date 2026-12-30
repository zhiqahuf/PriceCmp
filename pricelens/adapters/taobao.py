"""淘宝实时适配器（公开搜索页 / 内嵌商品 JSON 解析）。

淘宝搜索结果普遍需要登录态并叠加 x5sec、sign 等风控；本适配器只做合规的页面解析，
不破解加密参数、不绕过验证码。被拦截时抛出 AccessBlockedError 交由调度层处理。
"""

from __future__ import annotations

import random
import re
from urllib.parse import urlencode

from .base import (
    DESKTOP_UAS,
    AccessBlockedError,
    BaseAdapter,
    EmptyResultError,
    HttpClient,
    HttpResponse,
    decode_js_string,
    extract_balanced_json,
)

SUGGESTION = (
    "淘宝搜索需要登录并校验 x5sec / sign；可在合规前提下配置 PRICELENS_TAOBAO_COOKIE，"
    "或使用 --mode demo 查看演示数据。请勿绕过验证码或高频抓取。"
)

_RAW_TITLE_RE = re.compile(r'"raw_title"\s*:\s*"((?:[^"\\]|\\.)*)"')
_VIEW_PRICE_RE = re.compile(r'"view_price"\s*:\s*"([^"]+)"')
_VIEW_SALES_RE = re.compile(r'"view_sales"\s*:\s*"([^"]+)"')
_NICK_RE = re.compile(r'"nick"\s*:\s*"((?:[^"\\]|\\.)*)"')
_DETAIL_RE = re.compile(r'"detail_url"\s*:\s*"((?:[^"\\]|\\.)*)"')
_NID_RE = re.compile(r'"(?:nid|item_id|itemId)"\s*:\s*"?(\d+)"?')
_BLOCK_MARKERS = ("login.taobao.com", "亲，请登录", "x5sec", "punish", "baxia", "captcha", "滑动验证", "验证码")


def _record(title: str, price: str, sales: str, nick: str, detail_url: str, nid: str) -> dict | None:
    title = (title or "").strip()
    if not title:
        return None
    url = (detail_url or "").strip()
    if url.startswith("//"):
        url = "https:" + url
    if not url.startswith("http") and nid:
        url = f"https://item.taobao.com/item.htm?id={nid}"
    if not url.startswith("http"):
        return None
    return {
        "platform": "taobao",
        "title": title,
        "price": price,
        "original_price": None,
        "sales": sales or 0,
        "sales_basis": "销量",
        "rating": None,
        "shop": (nick or "").strip() or "淘宝店铺",
        "url": url,
        "item_id": nid or None,
        "origin": "live",
        "category": "精选好物",
    }


def _parse_from_page_config(html: str) -> list[dict]:
    """优先读取页面内嵌的 g_page_config JSON（若仍存在）。"""
    config = extract_balanced_json(html, "g_page_config")
    if not isinstance(config, dict):
        return []
    auctions = (
        config.get("mods", {})
        .get("itemlist", {})
        .get("data", {})
        .get("auctions", [])
    )
    if not isinstance(auctions, list):
        return []
    records: list[dict] = []
    for item in auctions:
        if not isinstance(item, dict):
            continue
        nid = str(item.get("nid") or item.get("item_id") or item.get("itemId") or "")
        raw = _record(
            str(item.get("raw_title") or item.get("title") or ""),
            str(item.get("view_price") or item.get("price") or ""),
            str(item.get("view_sales") or item.get("realSales") or ""),
            str(item.get("nick") or item.get("shopName") or ""),
            str(item.get("detail_url") or ""),
            nid,
        )
        if raw:
            records.append(raw)
    return records


def _parse_from_embedded_pairs(html: str) -> list[dict]:
    """从内嵌 JSON 字符串中按条目提取 raw_title 附近的字段。"""
    records: list[dict] = []
    matches = list(_RAW_TITLE_RE.finditer(html))
    for index, match in enumerate(matches):
        next_start = matches[index + 1].start() if index + 1 < len(matches) else len(html)
        window = html[match.start() : min(next_start, match.start() + 6000)]

        # 少数结构会把 view_price 放在 raw_title 之前，补看前文 800 字符
        before = html[max(0, match.start() - 800) : match.start()]
        price_match = _VIEW_PRICE_RE.search(window) or _VIEW_PRICE_RE.search(before)
        sales_match = _VIEW_SALES_RE.search(window)
        nick_match = _NICK_RE.search(window)
        detail_match = _DETAIL_RE.search(window)
        nid_match = _NID_RE.search(window) or _NID_RE.search(before)

        raw = _record(
            decode_js_string(match.group(1)),
            price_match.group(1) if price_match else "",
            sales_match.group(1) if sales_match else "",
            decode_js_string(nick_match.group(1)) if nick_match else "",
            decode_js_string(detail_match.group(1)) if detail_match else "",
            nid_match.group(1) if nid_match else "",
        )
        if raw:
            records.append(raw)
    return records


def parse_taobao_search_html(html: str) -> list[dict]:
    records = _parse_from_page_config(html) or _parse_from_embedded_pairs(html)
    deduped: list[dict] = []
    seen: set[str] = set()
    for record in records:
        key = record.get("item_id") or record["url"]
        if key in seen:
            continue
        seen.add(key)
        deduped.append(record)
    return deduped


class TaobaoAdapter(BaseAdapter):
    platform = "taobao"
    label = "淘宝"
    search_url = "https://s.taobao.com/search"

    def search(self, keyword: str) -> list[dict]:
        http = HttpClient(timeout=self.timeout, cookie=self.cookie, min_interval=0.8)
        records: list[dict] = []
        seen: set[str] = set()
        last_resp: HttpResponse | None = None

        for page in range(self.pages):
            query = urlencode({"q": keyword, "s": page * 44})
            url = f"{self.search_url}?{query}"
            headers = {
                "User-Agent": random.choice(DESKTOP_UAS),
                "Referer": "https://www.taobao.com/",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            }
            resp = http.get(url, headers=headers)
            last_resp = resp
            items = parse_taobao_search_html(resp.text)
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
        if resp.status in (401, 403, 429) or any(marker in final_url for marker in ("login.taobao", "login.m.taobao", "punish", "sec.taobao")):
            raise AccessBlockedError(
                "淘宝要求登录或触发安全验证",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if any(marker in html for marker in _BLOCK_MARKERS):
            raise AccessBlockedError(
                "搜索页返回登录提示或安全验证（x5sec / login）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        raise EmptyResultError(
            "淘宝搜索页可访问，但未解析到内嵌商品数据（可能为动态渲染或页面改版）",
            http_status=resp.status,
            final_url=resp.final_url,
            suggestion="淘宝结果依赖登录态与动态接口；可使用 --mode demo 查看演示数据。",
        )
