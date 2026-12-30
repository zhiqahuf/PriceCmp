"""跨模块复用的小工具：时间、文本、链接、终端宽度。"""

from __future__ import annotations

import hashlib
import html
import re
import unicodedata
from datetime import date, datetime, timedelta
from urllib.parse import quote

from .models import PLATFORM_META

_WS_RE = re.compile(r"\s+")
_TAG_RE = re.compile(r"<[^>]+>")
_CTRL_RE = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\ufeff]")


def now_local() -> datetime:
    return datetime.now().astimezone()


def now_iso() -> str:
    return now_local().isoformat(timespec="seconds")


def now_label(dt: datetime | None = None) -> str:
    return (dt or now_local()).strftime("%Y-%m-%d %H:%M")


def today_local() -> date:
    return now_local().date()


def last_30_dates(end: date | None = None) -> list[str]:
    end = end or today_local()
    start = end - timedelta(days=29)
    return [(start + timedelta(days=i)).isoformat() for i in range(30)]


def stable_int(text: str) -> int:
    return int(hashlib.md5(text.encode("utf-8")).hexdigest()[:10], 16)


def strip_html(value: object) -> str:
    text = str(value or "")
    text = _TAG_RE.sub(" ", text)
    text = html.unescape(text)
    text = _CTRL_RE.sub("", text)
    return _WS_RE.sub(" ", text).strip()


def collapse_ws(value: object) -> str:
    text = _CTRL_RE.sub("", str(value or ""))
    return _WS_RE.sub(" ", text).strip()


def format_price(price: float | int | None) -> str:
    if price is None:
        return "—"
    return f"¥{float(price):,.2f}"


def format_sales(sales: int | float | None) -> str:
    if not sales:
        return "0"
    value = float(sales)
    if value >= 100_000_000:
        return f"{value / 100_000_000:.1f}亿".replace(".0亿", "亿")
    if value >= 10_000:
        text = f"{value / 10_000:.1f}万"
        return text.replace(".0万", "万")
    return f"{int(round(value)):,}"


def format_rating(rating: float | None) -> str:
    return "—" if rating is None else f"{rating:.1f}"


def shorten_title(title: str, limit: int = 18) -> str:
    text = collapse_ws(title)
    if len(text) <= limit:
        return text
    return text[: limit - 1] + "…"


def platform_label(platform: str) -> str:
    return PLATFORM_META.get(platform, {}).get("label", platform or "未知平台")


def platform_color(platform: str) -> str:
    return PLATFORM_META.get(platform, {}).get("color", "#8A8F98")


def platform_search_url(platform: str, keyword: str) -> str:
    """演示数据使用的可访问链接：跳转到对应平台的真实搜索页。"""
    kw = quote(collapse_ws(keyword))
    if platform == "jd":
        return f"https://search.jd.com/Search?keyword={kw}&enc=utf-8"
    if platform == "taobao":
        return f"https://s.taobao.com/search?q={kw}"
    if platform == "pdd":
        return f"https://mobile.yangkeduo.com/search_result.html?search_key={kw}"
    if platform == "douyin":
        return f"https://www.douyin.com/search/{kw}?type=general"
    return "https://www.baidu.com/s?wd=" + kw


def display_width(text: str) -> int:
    """终端显示宽度：中日韩全角字符按 2 列计算。"""
    width = 0
    for ch in text:
        width += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return width


def truncate_display(text: str, width: int, ellipsis: str = "…") -> str:
    if width <= 0:
        return ""
    if display_width(text) <= width:
        return text
    ell_w = display_width(ellipsis)
    out: list[str] = []
    used = 0
    for ch in text:
        w = 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
        if used + w + ell_w > width:
            break
        out.append(ch)
        used += w
    return "".join(out) + ellipsis


def pad_display(text: str, width: int, align: str = "left") -> str:
    text = truncate_display(text, width)
    gap = max(0, width - display_width(text))
    if align == "right":
        return " " * gap + text
    if align == "center":
        left = gap // 2
        return " " * left + text + " " * (gap - left)
    return text + " " * gap
