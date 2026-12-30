"""演示网页后端（标准库 http.server）。

接口：
  GET  /                          比价工作台
  GET  /static/<file>             静态资源
  GET  /api/health                健康检查
  GET  /api/bootstrap             初始化示例（内置 35 条原始 → 29 款结果的完整载荷）
  POST /api/auth/validate         验证用户粘贴的平台 Cookie 是否可用
  POST /api/jobs                  现场运行采集脚本（子进程执行 `python -m pricelens collect ... --format json`）
  GET  /api/jobs/<id>?since=N     轮询任务日志与结果（增量返回日志）
"""

from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

from . import __version__
from .models import MODES, PLATFORM_META, PLATFORMS, SORT_LABELS, SORTS
from .pipeline import ENV_COOKIE_KEYS, collect
from .utils import collapse_ws, now_iso

STATIC_DIR = Path(__file__).resolve().parent / "static"
PROJECT_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_KEYWORD = "无线耳机"
QUICK_KEYWORDS = ["无线耳机", "机械键盘", "防晒霜", "咖啡豆", "电动牙刷"]
MAX_KEYWORD_LEN = 40
MAX_JOBS = 60
MAX_RUNNING_JOBS = 3

_PROGRESS_RE = re.compile(r"^\[\s*(\d{1,3})%\]\s*(.*)$")

_MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


class Job:
    def __init__(self, *, keyword: str, platforms: list[str], mode: str, limit: int, sort: str, cookies: dict[str, str] | None = None):
        self.id = uuid.uuid4().hex[:12]
        self.keyword = keyword
        self.platforms = platforms
        self.mode = mode
        self.limit = limit
        self.sort = sort
        self.cookies = cookies or {}
        self.status = "running"
        self.progress = 0
        self.stage = "queue"
        self.logs: list[dict[str, Any]] = []
        self.result: dict[str, Any] | None = None
        self.error: str | None = None
        self.exit_code: int | None = None
        self.created_at = time.time()
        self.finished_at: float | None = None
        self.proc: subprocess.Popen | None = None
        self.lock = threading.Lock()

    def add_log(self, percent: int, message: str, stage: str | None = None) -> None:
        with self.lock:
            self.logs.append({"percent": int(percent), "message": message, "stage": stage or self.stage, "ts": time.time()})
            self.progress = max(self.progress, min(100, int(percent)))

    def snapshot(self, since: int = 0) -> dict[str, Any]:
        with self.lock:
            logs = self.logs[since:] if since < len(self.logs) else []
            log_count = len(self.logs)
            payload = {
                "id": self.id,
                "keyword": self.keyword,
                "platforms": self.platforms,
                "mode": self.mode,
                "limit": self.limit,
                "sort": self.sort,
                "status": self.status,
                "progress": self.progress,
                "stage": self.stage,
                "logs": logs,
                "log_count": log_count,
                "created_at": datetime.fromtimestamp(self.created_at).astimezone().isoformat(timespec="seconds"),
                "elapsed_ms": int(((self.finished_at or time.time()) - self.created_at) * 1000),
                "exit_code": self.exit_code,
                "error": self.error,
                "result": self.result if self.status != "running" else None,
            }
        return payload


class JobManager:
    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()

    def running_count(self) -> int:
        with self.lock:
            return sum(1 for job in self.jobs.values() if job.status == "running")

    def cleanup(self) -> None:
        with self.lock:
            finished = [job for job in self.jobs.values() if job.status != "running"]
            if len(self.jobs) > MAX_JOBS:
                finished.sort(key=lambda j: j.finished_at or j.created_at)
                while len(self.jobs) > MAX_JOBS and finished:
                    oldest = finished.pop(0)
                    self.jobs.pop(oldest.id, None)
            # 清理超过 2 小时的旧任务
            cutoff = time.time() - 7200
            for job_id in [jid for jid, job in self.jobs.items() if job.status != "running" and (job.finished_at or job.created_at) < cutoff]:
                self.jobs.pop(job_id, None)

    def create(self, *, keyword: str, platforms: list[str], mode: str, limit: int, sort: str, cookies: dict[str, str] | None = None) -> Job:
        job = Job(keyword=keyword, platforms=platforms, mode=mode, limit=limit, sort=sort, cookies=cookies)
        with self.lock:
            self.jobs[job.id] = job
        self.cleanup()
        self._start(job)
        return job

    def get(self, job_id: str) -> Job | None:
        with self.lock:
            return self.jobs.get(job_id)

    def _start(self, job: Job) -> None:
        thread = threading.Thread(target=self._run, args=(job,), name=f"pricelens-job-{job.id}", daemon=True)
        thread.start()

    def _run(self, job: Job) -> None:
        job.add_log(1, "正在启动采集脚本（子进程运行 CLI）…", stage="queue")
        args = [
            sys.executable,
            "-m",
            "pricelens",
            "collect",
            job.keyword,
            "--platforms",
            ",".join(job.platforms),
            "--mode",
            job.mode,
            "--limit",
            str(job.limit),
            "--pages",
            "1",
            "--sort",
            job.sort,
            "--format",
            "json",
            "--progress",
            "--no-color",
        ]
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUTF8"] = "1"
        env["PYTHONUNBUFFERED"] = "1"
        existing_path = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = str(PROJECT_ROOT) + (os.pathsep + existing_path if existing_path else "")
        for platform, cookie in job.cookies.items():
            env_key = ENV_COOKIE_KEYS.get(platform)
            if env_key and cookie:
                env[env_key] = cookie

        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
        try:
            proc = subprocess.Popen(
                args,
                cwd=str(PROJECT_ROOT),
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                stdin=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                creationflags=creationflags,
            )
        except OSError as exc:
            with job.lock:
                job.status = "error"
                job.finished_at = time.time()
                job.error = f"无法启动采集脚本：{exc}"
                job.logs.append({"percent": job.progress, "message": job.error, "stage": "error", "ts": time.time()})
            return

        job.proc = proc

        def read_stderr() -> None:
            try:
                for raw_line in proc.stderr:  # type: ignore[union-attr]
                    line = raw_line.strip()
                    if not line:
                        continue
                    match = _PROGRESS_RE.match(line)
                    if match:
                        percent = int(match.group(1))
                        message = match.group(2).strip()
                    else:
                        percent = job.progress
                        message = line
                    stage = _stage_for_percent(percent)
                    job.add_log(percent, message, stage)
            except (ValueError, OSError):
                pass

        stderr_thread = threading.Thread(target=read_stderr, name=f"pricelens-stderr-{job.id}", daemon=True)
        stderr_thread.start()

        stdout_text = ""
        try:
            stdout_text = proc.stdout.read() if proc.stdout else ""
        except (ValueError, OSError):
            stdout_text = ""
        returncode = proc.wait()
        stderr_thread.join(timeout=2.0)

        parsed: dict[str, Any] | None = None
        text = (stdout_text or "").strip()
        if text:
            # 容错：截取第一个 { 到最后一个 } 之间的 JSON
            start, end = text.find("{"), text.rfind("}")
            candidate = text[start : end + 1] if start >= 0 and end > start else text
            try:
                parsed = json.loads(candidate)
            except ValueError:
                parsed = None

        with job.lock:
            job.exit_code = returncode
            job.finished_at = time.time()
            if parsed is not None and isinstance(parsed, dict):
                job.result = parsed
                job.status = "done"
                if job.progress < 100:
                    job.progress = 100
                job.logs.append(
                    {
                        "percent": 100,
                        "message": f"采集脚本执行完成（退出码 {returncode}），结果已返回页面",
                        "stage": "done",
                        "ts": time.time(),
                    }
                )
            else:
                job.status = "error"
                tail = " / ".join(log["message"] for log in job.logs[-3:])
                job.error = f"采集脚本未返回有效 JSON（退出码 {returncode}）" + (f"：{tail}" if tail else "")
                job.logs.append({"percent": job.progress, "message": job.error, "stage": "error", "ts": time.time()})

    def terminate_all(self) -> None:
        with self.lock:
            for job in self.jobs.values():
                if job.proc is not None and job.status == "running":
                    try:
                        job.proc.terminate()
                    except OSError:
                        pass


def _stage_for_percent(percent: int) -> str:
    if percent >= 100:
        return "done"
    if percent >= 90:
        return "report"
    if percent >= 78:
        return "analyze"
    if percent >= 55:
        return "clean"
    return "acquire"


JOBS = JobManager()
_BOOTSTRAP_CACHE: dict[str, Any] | None = None
_BOOTSTRAP_LOCK = threading.Lock()


def build_bootstrap() -> dict[str, Any]:
    """构建初始化示例：默认关键词在演示模式下的完整结果。"""
    global _BOOTSTRAP_CACHE
    with _BOOTSTRAP_LOCK:
        if _BOOTSTRAP_CACHE is not None:
            return _BOOTSTRAP_CACHE
        result = collect(DEFAULT_KEYWORD, platforms=list(PLATFORMS), mode="demo", limit=12, sort="price")
        payload = {
            "example": {
                "keyword": DEFAULT_KEYWORD,
                "result": result,
            },
            "quick_keywords": QUICK_KEYWORDS,
            "options": {
                "platforms": [
                    {"id": p, "label": PLATFORM_META[p]["label"], "color": PLATFORM_META[p]["color"]}
                    for p in PLATFORMS
                ],
                "modes": [
                    {"id": "auto", "label": "智能", "hint": "实时优先，被平台拦截时自动回退演示数据"},
                    {"id": "demo", "label": "演示", "hint": "直接使用内置样本，不发起网络请求"},
                    {"id": "live", "label": "实时", "hint": "仅请求平台搜索页，被拦截时返回诊断，不回退"},
                ],
                "sorts": [{"id": s, "label": SORT_LABELS[s]} for s in SORTS],
                "default_mode": "auto",
                "default_limit": 12,
                "max_keyword_len": MAX_KEYWORD_LEN,
            },
            "meta": {
                "version": __version__,
                "generated_at": now_iso(),
                "initialized_from": "内置示例（演示模式预计算）",
            },
        }
        _BOOTSTRAP_CACHE = payload
        return payload


def _validate_job_payload(body: Any) -> tuple[dict[str, Any] | None, str | None]:
    if not isinstance(body, dict):
        return None, "请求体必须是 JSON 对象"
    keyword = collapse_ws(body.get("keyword") or "")
    if not keyword:
        return None, "请输入商品关键词"
    if len(keyword) > MAX_KEYWORD_LEN:
        return None, f"关键词不能超过 {MAX_KEYWORD_LEN} 个字符"
    raw_platforms = body.get("platforms")
    if not isinstance(raw_platforms, list) or not raw_platforms:
        return None, "请至少选择一个平台"
    platforms: list[str] = []
    for item in raw_platforms:
        key = str(item).strip().lower()
        if key not in PLATFORM_META:
            return None, f"不支持的平台：{item}"
        if key not in platforms:
            platforms.append(key)
    platforms = [p for p in PLATFORMS if p in platforms]
    mode = str(body.get("mode") or "auto").strip().lower()
    if mode not in MODES:
        return None, "采集模式仅支持 auto / demo / live"
    try:
        limit = int(body.get("limit") or 12)
    except (TypeError, ValueError):
        limit = 12
    limit = max(1, min(30, limit))
    sort = str(body.get("sort") or "price").strip().lower()
    if sort not in SORTS:
        sort = "price"
    cookies: dict[str, str] = {}
    raw_cookies = body.get("cookies")
    if isinstance(raw_cookies, dict):
        for item_key, item_val in raw_cookies.items():
            key = str(item_key).strip().lower()
            if key in PLATFORM_META and isinstance(item_val, str):
                value = item_val.strip()
                if value:
                    cookies[key] = value[:16384]
    return {"keyword": keyword, "platforms": platforms, "mode": mode, "limit": limit, "sort": sort, "cookies": cookies}, None


def validate_platform_cookie(platform: str, cookie: str) -> dict[str, Any]:
    """用用户提供的 Cookie 尝试一次最小实时请求，返回校验结果（不保存 Cookie）。"""
    started = time.monotonic()
    result = collect(
        "无线耳机",
        platforms=[platform],
        mode="live",
        limit=3,
        pages=1,
        timeout=6.0,
        sort="price",
        cookies={platform: cookie},
        use_history_store=False,
    )
    status = result["adapter_status"][0]
    products = result.get("products") or []
    valid = status.get("status") == "live_ok" and bool(products)
    if valid:
        code = "ok"
    elif status.get("error_code") == "empty":
        code = "empty"
    elif status.get("error_code") == "network":
        code = "network"
    elif status.get("status") == "blocked":
        code = "blocked"
    else:
        code = "error"
    return {
        "platform": platform,
        "valid": valid,
        "status": code,
        "message": f"登录态有效，已获取 {len(products)} 款商品" if valid else status.get("message", "验证失败"),
        "http_status": status.get("http_status"),
        "final_url": status.get("final_url"),
        "item_count": len(products),
        "sample_titles": [p.get("title", "") for p in products[:3]],
        "elapsed_ms": status.get("elapsed_ms", int((time.monotonic() - started) * 1000)),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = f"PriceLens/{__version__}"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        # 保持终端干净：仅输出错误级别日志
        if len(args) >= 2 and str(args[1]).startswith(("4", "5")):
            sys.stderr.write(f"[web] {self.address_string()} {fmt % args}\n")

    # ---- helpers ----
    def _send_bytes(self, body: bytes, content_type: str, status: int = 200, extra_headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for key, value in extra_headers.items():
                self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_json(self, payload: Any, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(body, "application/json; charset=utf-8", status)

    def _send_error_json(self, status: int, message: str) -> None:
        self._send_json({"ok": False, "error": message}, status)

    # ---- routes ----
    def do_GET(self) -> None:
        parsed = urlsplit(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)
        if path in ("/", "/index.html"):
            self._serve_static("index.html")
            return
        if path == "/favicon.ico":
            self._serve_static("favicon.svg")
            return
        if path.startswith("/static/"):
            self._serve_static(path[len("/static/") :])
            return
        if path == "/api/health":
            self._send_json({"ok": True, "name": "pricelens", "version": __version__, "time": now_iso()})
            return
        if path == "/api/bootstrap":
            self._send_json({"ok": True, **build_bootstrap()})
            return
        if path.startswith("/api/jobs/"):
            job_id = path[len("/api/jobs/") :].strip("/")
            job = JOBS.get(job_id)
            if job is None:
                self._send_error_json(HTTPStatus.NOT_FOUND, "任务不存在或已过期")
                return
            try:
                since = max(0, int((query.get("since") or ["0"])[0]))
            except ValueError:
                since = 0
            payload = job.snapshot(since=since)
            self._send_json({"ok": True, **payload})
            return
        self._send_error_json(HTTPStatus.NOT_FOUND, "资源不存在")

    def do_POST(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path not in ("/api/jobs", "/api/auth/validate"):
            self._send_error_json(HTTPStatus.NOT_FOUND, "接口不存在")
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > 128 * 1024:
            self._send_error_json(HTTPStatus.BAD_REQUEST, "请求体为空或过大")
            return
        try:
            raw = self.rfile.read(length)
            body = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            self._send_error_json(HTTPStatus.BAD_REQUEST, "请求体不是合法 JSON")
            return
        if parsed.path == "/api/auth/validate":
            self._handle_validate(body)
            return
        data, error = _validate_job_payload(body)
        if error or data is None:
            self._send_error_json(HTTPStatus.BAD_REQUEST, error or "参数错误")
            return
        if JOBS.running_count() >= MAX_RUNNING_JOBS:
            self._send_error_json(HTTPStatus.TOO_MANY_REQUESTS, "当前运行中的采集任务较多，请稍候再试")
            return
        job = JOBS.create(**data)
        self._send_json({"ok": True, "job_id": job.id, "status": job.status}, HTTPStatus.ACCEPTED)

    def _handle_validate(self, body: Any) -> None:
        if not isinstance(body, dict):
            self._send_error_json(HTTPStatus.BAD_REQUEST, "请求体必须是 JSON 对象")
            return
        platform = str(body.get("platform") or "").strip().lower()
        cookie = str(body.get("cookie") or "").strip()
        if platform not in PLATFORM_META:
            self._send_error_json(HTTPStatus.BAD_REQUEST, "不支持的平台")
            return
        if not cookie:
            self._send_error_json(HTTPStatus.BAD_REQUEST, "请粘贴 Cookie 后再验证")
            return
        if len(cookie) > 16384:
            self._send_error_json(HTTPStatus.BAD_REQUEST, "Cookie 内容过长")
            return
        try:
            payload = validate_platform_cookie(platform, cookie)
        except Exception as exc:
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, f"验证失败：{exc}")
            return
        self._send_json({"ok": True, **payload})

    def _serve_static(self, relative: str) -> None:
        try:
            target = (STATIC_DIR / relative).resolve()
            target.relative_to(STATIC_DIR.resolve())
        except (ValueError, OSError):
            self._send_error_json(HTTPStatus.FORBIDDEN, "禁止访问")
            return
        if not target.is_file():
            self._send_error_json(HTTPStatus.NOT_FOUND, "文件不存在")
            return
        content_type = _MIME_TYPES.get(target.suffix.lower(), "application/octet-stream")
        try:
            body = target.read_bytes()
        except OSError:
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, "读取文件失败")
            return
        extra = {}
        if target.suffix.lower() == ".html":
            extra["Content-Security-Policy"] = (
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'"
            )
        self._send_bytes(body, content_type, 200, extra)

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Allow", "GET, POST, HEAD, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()


class PriceLensHTTPServer(ThreadingHTTPServer):
    """独占端口绑定：在 Windows 上避免 SO_REUSEADDR 导致多个进程共用同一端口。"""

    daemon_threads = True
    allow_reuse_address = os.name != "nt"

    def server_bind(self) -> None:
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            try:
                self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        super().server_bind()

    def handle_error(self, request, client_address) -> None:
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, TimeoutError)):
            return
        super().handle_error(request, client_address)


def _port_in_use(host: str, port: int) -> bool:
    probe_host = "127.0.0.1" if host in ("0.0.0.0", "::") else host
    try:
        with socket.create_connection((probe_host, port), timeout=0.25):
            return True
    except OSError:
        return False


def _make_server(host: str, port: int, max_tries: int = 20) -> ThreadingHTTPServer:
    last_error: OSError | None = None
    candidates = [0] if port == 0 else list(range(port, port + max_tries))
    for candidate in candidates:
        if candidate and _port_in_use(host, candidate):
            last_error = OSError(f"端口 {candidate} 已被其他进程占用")
            continue
        try:
            server = PriceLensHTTPServer((host, candidate), Handler)
            return server
        except OSError as exc:
            last_error = exc
            continue
    assert last_error is not None
    raise last_error


def run_server(host: str = "127.0.0.1", port: int = 8765, open_browser: bool = True) -> None:
    bootstrap = build_bootstrap()
    server = _make_server(host, port)
    actual_port = server.server_address[1]
    display_host = "127.0.0.1" if host in ("0.0.0.0", "::") else host
    url = f"http://{display_host}:{actual_port}"
    example = bootstrap["example"]["result"]
    meta = example["meta"]
    print("", flush=True)
    print("  竞价 PriceLens 演示网页已启动", flush=True)
    print(f"  访问地址：{url}", flush=True)
    print(f"  初始化示例：「{meta['keyword']}」 · {meta['total_raw']} 条原始数据 → {meta['total_clean']} 款有效商品（演示数据）", flush=True)
    print("  输入关键词后，网页会现场以子进程运行 CLI 脚本并返回结果。按 Ctrl+C 停止服务。", flush=True)
    print("", flush=True)

    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever(poll_interval=0.25)
    finally:
        JOBS.terminate_all()
        server.server_close()


def warm_bootstrap() -> dict[str, Any]:
    """供测试或外部调用：提前构建初始化示例。"""
    return build_bootstrap()
