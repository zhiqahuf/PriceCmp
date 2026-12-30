"""京东实时适配器（公开搜索页 HTML 解析）。

说明：京东搜索页目前普遍需要登录并叠加 h5st / risk_handler 风控。
本适配器不绕过验证码或风控：页面不可达时抛出 AccessBlockedError，
由调度层在 auto 模式下回退演示数据，并在结果中保留完整诊断。
若用户已在环境变量 PRICELENS_JD_COOKIE 或 --cookies 中提供合规登录态，
请求会携带该 Cookie 再尝试解析。
"""

from __future__ import annotations

import json
import random
import re
from urllib.parse import urlencode

from .base import (
    DESKTOP_UAS,
    AccessBlockedError,
    AdapterError,
    BaseAdapter,
    EmptyResultError,
    HttpClient,
    HttpResponse,
)

SUGGESTION = (
    "京东会要求登录并校验 h5st / 设备指纹；可在合规前提下配置 PRICELENS_JD_COOKIE 后重试，"
    "或使用 --mode demo 直接查看演示数据。请勿绕过验证码或高频抓取。"
)

_LI_OPEN_RE = re.compile(r"<li\b[^>]*>", re.IGNORECASE)
_SKU_RE = re.compile(r'data-sku="(\d+)"', re.IGNORECASE)
_TITLE_RE = re.compile(r'class="p-name[^"]*"[\s\S]*?<em>([\s\S]*?)</em>', re.IGNORECASE)
_TAG_RE = re.compile(r"<[^>]+>")
_PRICE_DATA_RE = re.compile(r'data-price="([\d.]+)"', re.IGNORECASE)
_PRICE_FALLBACK_RE = re.compile(r'class="p-price[^"]*"[\s\S]*?<i[^>]*>([\d.]+)</i>', re.IGNORECASE)
_SHOP_RE = re.compile(r'class="p-shop[^"]*"[\s\S]*?<a[^>]*>([\s\S]*?)</a>', re.IGNORECASE)
_SHOP_ALT_RE = re.compile(r'class="curr-shop[^"]*"[^>]*>([\s\S]*?)</span>', re.IGNORECASE)
_COMMIT_RE = re.compile(r'class="p-commit[^"]*"[\s\S]*?<strong[^>]*>([\s\S]*?)</strong>', re.IGNORECASE)


def _text(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", _TAG_RE.sub(" ", value)).strip()


def parse_jd_search_html(html: str) -> list[dict]:
    """解析京东 PC 搜索页的 gl-item 列表，返回原始记录。"""
    html = html or ""
    items: list[dict] = []
    starts: list[tuple[int, int, str]] = []
    for match in _LI_OPEN_RE.finditer(html):
        tag = match.group(0)
        if "gl-item" in tag or ("data-sku" in tag and "p-name" in html[match.end() : match.end() + 4000]):
            starts.append((match.start(), match.end(), tag))

    for index, (_, tag_end, tag) in enumerate(starts):
        block_end = starts[index + 1][0] if index + 1 < len(starts) else len(html)
        block = html[tag_end : min(block_end, tag_end + 20000)]
        sku_match = _SKU_RE.search(tag) or _SKU_RE.search(block[:300])
        if not sku_match:
            continue
        sku = sku_match.group(1)
        title_match = _TITLE_RE.search(block)
        title = _text(title_match.group(1) if title_match else "")
        if not title:
            continue
        price_match = _PRICE_DATA_RE.search(block) or _PRICE_FALLBACK_RE.search(block)
        price = price_match.group(1) if price_match else None
        shop_match = _SHOP_RE.search(block) or _SHOP_ALT_RE.search(block)
        shop = _text(shop_match.group(1) if shop_match else "") or "京东店铺"
        commit_match = _COMMIT_RE.search(block)
        commit = _text(commit_match.group(1) if commit_match else "")
        items.append(
            {
                "platform": "jd",
                "title": title,
                "price": price,
                "original_price": None,
                "sales": commit or 0,
                "sales_basis": "评价数（近似销量）",
                "rating": None,
                "shop": shop,
                "url": f"https://item.jd.com/{sku}.html",
                "item_id": sku,
                "origin": "live",
                "category": "精选好物",
            }
        )
    return items


class JDAdapter(BaseAdapter):
    platform = "jd"
    label = "京东"
    search_url = "https://search.jd.com/Search"

    def search(self, keyword: str) -> list[dict]:
        http = HttpClient(timeout=self.timeout, cookie=self.cookie, min_interval=0.8)
        records: list[dict] = []
        seen: set[str] = set()

        for page in range(self.pages):
            query = urlencode({"keyword": keyword, "enc": "utf-8", "page": 2 * page + 1})
            url = f"{self.search_url}?{query}"
            headers = {
                "User-Agent": random.choice(DESKTOP_UAS),
                "Referer": "https://www.jd.com/",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            }
            resp = http.get(url, headers=headers)
            self._check_blocked(resp)
            items = parse_jd_search_html(resp.text)
            if not items:
                raise EmptyResultError(
                    "京东搜索页可访问，但未解析到商品列表，页面结构可能已更新",
                    http_status=resp.status,
                    final_url=resp.final_url,
                    suggestion="可检查 search.jd.com 的页面结构变化，或切换到 --mode demo。",
                )
            for item in items:
                if item["item_id"] in seen:
                    continue
                seen.add(item["item_id"])
                records.append(item)
                if len(records) >= self.limit:
                    break
            if len(records) >= self.limit:
                break

        missing = [r for r in records if not r.get("price")]
        if missing:
            prices = self._fetch_prices(http, [r["item_id"] for r in missing])
            for record in missing:
                if record["item_id"] in prices:
                    record["price"] = prices[record["item_id"]]
        return records[: self.limit]

    def _check_blocked(self, resp: HttpResponse) -> None:
        final_url = (resp.final_url or "").lower()
        head = (resp.text or "")[:12000]
        if "risk_handler" in final_url or "risk_handler" in head or "cfe.m.jd.com" in final_url:
            raise AccessBlockedError(
                "触发京东风控校验（risk_handler 跳转）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if any(host in final_url for host in ("passport.jd.com", "plogin.m.jd.com", "login.jd.com")):
            raise AccessBlockedError(
                "京东要求登录后才能查看搜索结果",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if "欢迎登录" in resp.title or "京东登录注册" in resp.title:
            raise AccessBlockedError(
                "京东返回登录页面",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )
        if resp.status in (401, 403, 429):
            raise AccessBlockedError(
                f"京东返回限流或拒绝访问（HTTP {resp.status}）",
                http_status=resp.status,
                final_url=resp.final_url,
                suggestion=SUGGESTION,
            )

    def _fetch_prices(self, http: HttpClient, skus: list[str]) -> dict[str, str]:
        """尝试用公开价格接口补齐懒加载价格；失败不影响主流程。"""
        result: dict[str, str] = {}
        try:
            ids = ",".join(f"J_{sku}" for sku in skus[:20])
            url = f"https://p.3.cn/prices/mgets?skuIds={ids}&type=1"
            resp = http.get(url, headers={"Referer": "https://item.jd.com/"}, timeout=min(2.5, self.timeout))
            payload = json.loads(resp.text)
            if isinstance(payload, list):
                for sku, item in zip(skus, payload):
                    price = str(item.get("p") or "").strip()
                    if price and price != "-1":
                        result[sku] = price
        except (AdapterError, ValueError, TypeError, KeyError):
            return result
        return result
