"""实时采集公共基础设施：HTTP 客户端、限速、异常与响应解析辅助。"""

from __future__ import annotations

import gzip
import json
import random
import re
import socket
import threading
import time
import urllib.error
import urllib.request
import zlib
from dataclasses import dataclass
from typing import Any

DESKTOP_UAS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
]
MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
)

_TITLE_RE = re.compile(r"<title[^>]*>([\s\S]*?)</title>", re.IGNORECASE)
_HEADER_CHARSET_RE = re.compile(r"charset\s*=\s*[\"']?([\w-]+)", re.IGNORECASE)
_META_CHARSET_RE = re.compile(rb"<meta[^>]+charset\s*=\s*[\"']?([\w-]+)", re.IGNORECASE)


class AdapterError(Exception):
    """采集适配器异常基类。"""

    code = "error"

    def __init__(
        self,
        message: str,
        *,
        suggestion: str | None = None,
        http_status: int | None = None,
        final_url: str | None = None,
        code: str | None = None,
    ):
        super().__init__(message)
        self.message = message
        self.suggestion = suggestion
        self.http_status = http_status
        self.final_url = final_url
        if code:
            self.code = code


class AccessBlockedError(AdapterError):
    """平台返回登录页、风控校验或验证码页面。"""

    code = "blocked"


class EmptyResultError(AdapterError):
    """页面可访问，但未能解析到商品（通常是页面结构变化）。"""

    code = "empty"


@dataclass
class HttpResponse:
    status: int
    final_url: str
    text: str
    headers: dict[str, str]
    elapsed_ms: int

    @property
    def title(self) -> str:
        match = _TITLE_RE.search(self.text or "")
        return re.sub(r"\s+", " ", match.group(1)).strip() if match else ""


def _decode_body(raw: bytes, headers: dict[str, str]) -> str:
    encoding = (headers.get("content-encoding") or "").lower()
    try:
        if "gzip" in encoding:
            raw = gzip.decompress(raw)
        elif "deflate" in encoding:
            try:
                raw = zlib.decompress(raw)
            except zlib.error:
                raw = zlib.decompress(raw, -zlib.MAX_WBITS)
    except (OSError, zlib.error):
        pass

    charset = ""
    content_type = headers.get("content-type") or ""
    match = _HEADER_CHARSET_RE.search(content_type)
    if match:
        charset = match.group(1)
    if not charset:
        meta = _META_CHARSET_RE.search(raw[:4096])
        if meta:
            try:
                charset = meta.group(1).decode("ascii", "ignore")
            except Exception:
                charset = ""
    for candidate in (charset, "utf-8", "gb18030"):
        if not candidate:
            continue
        try:
            return raw.decode(candidate)
        except (LookupError, UnicodeDecodeError):
            continue
    return raw.decode("utf-8", errors="replace")


class HttpClient:
    """基于标准库的轻量 HTTP 客户端：超时可控、按域名限速、支持 Cookie 头。"""

    _last_request: dict[str, float] = {}
    _lock = threading.Lock()

    def __init__(
        self,
        *,
        timeout: float = 6.0,
        cookie: str | None = None,
        min_interval: float = 0.6,
        max_bytes: int = 3_000_000,
        headers: dict[str, str] | None = None,
    ):
        self.timeout = float(timeout)
        self.cookie = (cookie or "").strip()
        self.min_interval = float(min_interval)
        self.max_bytes = int(max_bytes)
        self.default_headers = {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
            "Accept-Encoding": "gzip, deflate",
            "Connection": "close",
        }
        if headers:
            self.default_headers.update(headers)

    def _wait_for_slot(self, host: str) -> None:
        if self.min_interval <= 0:
            return
        with self._lock:
            now = time.monotonic()
            last = self._last_request.get(host, 0.0)
            wait = self.min_interval - (now - last)
            if wait > 0:
                time.sleep(wait)
            self._last_request[host] = time.monotonic()

    def get(self, url: str, *, headers: dict[str, str] | None = None, timeout: float | None = None) -> HttpResponse:
        from urllib.parse import urlsplit

        host = (urlsplit(url).hostname or "").lower()
        self._wait_for_slot(host)

        req_headers = dict(self.default_headers)
        if self.cookie:
            req_headers["Cookie"] = self.cookie
        if headers:
            req_headers.update(headers)
        req_headers.setdefault("User-Agent", random.choice(DESKTOP_UAS))

        request = urllib.request.Request(url, headers=req_headers, method="GET")
        started = time.monotonic()
        status = 0
        final_url = url
        raw = b""
        resp_headers: dict[str, str] = {}
        try:
            with urllib.request.urlopen(request, timeout=timeout or self.timeout) as resp:
                status = getattr(resp, "status", 200) or 200
                final_url = resp.geturl() or url
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                raw = resp.read(self.max_bytes)
        except urllib.error.HTTPError as exc:
            status = exc.code
            final_url = exc.geturl() or url
            resp_headers = {k.lower(): v for k, v in (exc.headers or {}).items()}
            try:
                raw = exc.read(self.max_bytes)
            except Exception:
                raw = b""
        except (urllib.error.URLError, socket.timeout, TimeoutError, ConnectionError, OSError) as exc:
            reason = getattr(exc, "reason", exc)
            raise AdapterError(f"网络请求失败：{reason}", code="network", final_url=url) from exc

        elapsed_ms = int((time.monotonic() - started) * 1000)
        text = _decode_body(raw, resp_headers)
        return HttpResponse(status=status, final_url=final_url, text=text, headers=resp_headers, elapsed_ms=elapsed_ms)


class BaseAdapter:
    platform = ""
    label = ""

    def __init__(self, *, limit: int = 12, pages: int = 1, timeout: float = 6.0, cookie: str | None = None):
        self.limit = max(1, int(limit))
        self.pages = max(1, int(pages))
        self.timeout = float(timeout)
        self.cookie = cookie

    def search(self, keyword: str) -> list[dict[str, Any]]:
        raise NotImplementedError


def extract_balanced_json(text: str, marker: str) -> Any:
    """从 HTML/JS 中截取 `marker = {...}` 的平衡括号片段并解析为 JSON。"""
    idx = text.find(marker)
    if idx < 0:
        return None
    start = -1
    for i in range(idx + len(marker), min(len(text), idx + len(marker) + 800)):
        if text[i] in "{[":
            start = i
            break
    if start < 0:
        return None
    opening = text[start]
    closing = "}" if opening == "{" else "]"
    depth = 0
    in_string = False
    escaped = False
    for i in range(start, len(text)):
        ch = text[i]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch == opening:
            depth += 1
        elif ch == closing:
            depth -= 1
            if depth == 0:
                snippet = text[start : i + 1]
                try:
                    return json.loads(snippet)
                except ValueError:
                    return None
    return None


def decode_js_string(value: str) -> str:
    """解析 JSON 中被转义的字符串片段。"""
    try:
        return json.loads(f'"{value}"')
    except ValueError:
        return value.replace('\\"', '"').replace("\\/", "/").replace("\\\\", "\\")
