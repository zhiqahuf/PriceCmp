// 竞价 PriceLens · Node.js 20 服务端（零第三方依赖）
// 提供静态页面与 /api/health、/api/bootstrap、/api/auth/validate、/api/jobs 接口。
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MODES, PLATFORMS, PLATFORM_META, SORTS, SORT_LABELS, VERSION } from "./lib/models.mjs";
import { collect, normalizeCookieMap, validatePlatform } from "./lib/pipeline.mjs";
import { collapseWs, nowIso, sleep } from "./lib/utils.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
};

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'";

const DEFAULT_KEYWORD = "无线耳机";
const QUICK_KEYWORDS = ["无线耳机", "机械键盘", "防晒霜", "咖啡豆", "电动牙刷"];
const MAX_KEYWORD_LEN = 40;
const MAX_JOBS = 60;
const MAX_RUNNING_JOBS = 3;
const MAX_BODY = 128 * 1024;

function resolveStaticDir() {
  const candidates = [
    process.env.PRICELENS_STATIC_DIR,
    path.join(__dirname, "static"),
    path.join(__dirname, "..", "pricelens", "static"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "index.html"))) return dir;
  }
  return candidates[0];
}

const STATIC_DIR = resolveStaticDir();

// ----------------------------- 初始化示例 -----------------------------
let bootstrapCache = null;
let bootstrapPromise = null;

export async function buildBootstrap() {
  if (bootstrapCache) return bootstrapCache;
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const result = await collect(DEFAULT_KEYWORD, { platforms: [...PLATFORMS], mode: "demo", limit: 12, sort: "price" });
      bootstrapCache = {
        example: { keyword: DEFAULT_KEYWORD, result },
        quick_keywords: QUICK_KEYWORDS,
        options: {
          platforms: PLATFORMS.map((p) => ({ id: p, label: PLATFORM_META[p].label, color: PLATFORM_META[p].color })),
          modes: [
            { id: "auto", label: "智能", hint: "实时优先，被平台拦截时自动回退演示数据" },
            { id: "demo", label: "演示", hint: "直接使用内置样本，不发起网络请求" },
            { id: "live", label: "实时", hint: "仅请求平台搜索页，被拦截时返回诊断，不回退" },
          ],
          sorts: SORTS.map((s) => ({ id: s, label: SORT_LABELS[s] })),
          default_mode: "auto",
          default_limit: 12,
          max_keyword_len: MAX_KEYWORD_LEN,
        },
        meta: {
          version: VERSION,
          generated_at: nowIso(),
          initialized_from: "内置示例（演示模式预计算）",
          runtime: "nodejs",
        },
      };
      return bootstrapCache;
    })();
  }
  return bootstrapPromise;
}

// ----------------------------- 任务管理 -----------------------------
const jobs = new Map();

function cleanupJobs() {
  if (jobs.size <= MAX_JOBS) {
    const cutoff = Date.now() / 1000 - 7200;
    for (const [id, job] of jobs.entries()) {
      if (job.status !== "running" && (job.finished_at || job.created_at) < cutoff) jobs.delete(id);
    }
    return;
  }
  const finished = [...jobs.values()].filter((j) => j.status !== "running");
  finished.sort((a, b) => (a.finished_at || a.created_at) - (b.finished_at || b.created_at));
  while (jobs.size > MAX_JOBS && finished.length) {
    const oldest = finished.shift();
    jobs.delete(oldest.id);
  }
}

function runningCount() {
  return [...jobs.values()].filter((j) => j.status === "running").length;
}

function createJob({ keyword, platforms, mode, limit, sort, cookies }) {
  const job = {
    id: randomBytes(6).toString("hex"),
    keyword, platforms, mode, limit, sort, cookies,
    status: "running",
    progress: 0,
    stage: "queue",
    logs: [],
    result: null,
    error: null,
    exit_code: null,
    created_at: Date.now() / 1000,
    finished_at: null,
  };
  jobs.set(job.id, job);
  cleanupJobs();
  runJob(job);
  return job;
}

function addJobLog(job, percent, message, stage) {
  job.logs.push({ percent: Math.round(percent), message, stage: stage || job.stage, ts: Date.now() / 1000 });
  job.progress = Math.max(job.progress, Math.min(100, Math.round(percent)));
}

async function runJob(job) {
  addJobLog(job, 1, "正在启动采集任务…", "queue");
  await sleep(30);
  try {
    const result = await collect(job.keyword, {
      platforms: job.platforms, mode: job.mode, limit: job.limit, pages: 1, timeout: 6, sort: job.sort, cookies: job.cookies,
      progress: (stage, message, percent) => addJobLog(job, percent, message, stage),
    });
    job.result = result;
    job.exit_code = 0;
    job.progress = 100;
    job.status = "done";
    job.finished_at = Date.now() / 1000;
    addJobLog(job, 100, "采集任务执行完成（退出码 0），结果已返回页面", "done");
  } catch (err) {
    job.status = "error";
    job.exit_code = 1;
    job.finished_at = Date.now() / 1000;
    const message = err && err.message ? err.message : String(err);
    job.error = `采集任务执行失败：${message}`;
    addJobLog(job, job.progress, job.error, "error");
  }
}

function jobSnapshot(job, since = 0) {
  const logs = since < job.logs.length ? job.logs.slice(since) : [];
  return {
    id: job.id,
    keyword: job.keyword,
    platforms: job.platforms,
    mode: job.mode,
    limit: job.limit,
    sort: job.sort,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    logs,
    log_count: job.logs.length,
    created_at: new Date(job.created_at * 1000).toISOString(),
    elapsed_ms: Math.round(((job.finished_at || Date.now() / 1000) - job.created_at) * 1000),
    exit_code: job.exit_code,
    error: job.error,
    result: job.status !== "running" ? job.result : null,
  };
}

// ----------------------------- 参数校验 -----------------------------
export function validateJobPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "请求体必须是 JSON 对象" };
  const keyword = collapseWs(body.keyword || "");
  if (!keyword) return { error: "请输入商品关键词" };
  if (keyword.length > MAX_KEYWORD_LEN) return { error: `关键词不能超过 ${MAX_KEYWORD_LEN} 个字符` };
  const rawPlatforms = body.platforms;
  if (!Array.isArray(rawPlatforms) || !rawPlatforms.length) return { error: "请至少选择一个平台" };
  const platforms = [];
  for (const item of rawPlatforms) {
    const key = String(item).trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(PLATFORM_META, key)) return { error: `不支持的平台：${item}` };
    if (!platforms.includes(key)) platforms.push(key);
  }
  const orderedPlatforms = PLATFORMS.filter((p) => platforms.includes(p));
  const mode = String(body.mode || "auto").trim().toLowerCase();
  if (!MODES.includes(mode)) return { error: "采集模式仅支持 auto / demo / live" };
  let limit = parseInt(body.limit ?? 12, 10);
  if (!Number.isFinite(limit)) limit = 12;
  limit = Math.max(1, Math.min(30, limit));
  let sort = String(body.sort || "price").trim().toLowerCase();
  if (!SORTS.includes(sort)) sort = "price";
  const cookies = normalizeCookieMap(body.cookies);
  return { data: { keyword, platforms: orderedPlatforms, mode, limit, sort, cookies } };
}

// ----------------------------- HTTP -----------------------------
function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("JSON_INVALID"));
      }
    });
    req.on("error", () => reject(new Error("JSON_INVALID")));
  });
}

async function serveStatic(res, relativePath) {
  let target;
  try {
    target = path.resolve(STATIC_DIR, relativePath);
    if (!target.startsWith(path.resolve(STATIC_DIR) + path.sep) && target !== path.resolve(STATIC_DIR, "index.html")) {
      sendJson(res, 403, { ok: false, error: "禁止访问" });
      return;
    }
  } catch {
    sendJson(res, 403, { ok: false, error: "禁止访问" });
    return;
  }
  try {
    const stat = await fs.stat(target);
    if (!stat.isFile()) throw new Error("not file");
    const body = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const headers = {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    };
    if (ext === ".html") headers["Content-Security-Policy"] = CSP;
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    sendJson(res, 404, { ok: false, error: "文件不存在" });
  }
}

async function handleRequest(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const pathname = url.pathname || "/";
  const method = req.method || "GET";

  if (method === "OPTIONS") {
    res.writeHead(204, { Allow: "GET, POST, HEAD, OPTIONS", "Content-Length": "0" });
    res.end();
    return;
  }

  if (method === "GET" || method === "HEAD") {
    if (pathname === "/" || pathname === "/index.html") {
      await serveStatic(res, "index.html");
      return;
    }
    if (pathname === "/favicon.ico") {
      await serveStatic(res, "favicon.svg");
      return;
    }
    if (pathname.startsWith("/static/")) {
      let rel;
      try { rel = decodeURIComponent(pathname.slice("/static/".length)); } catch { rel = ""; }
      await serveStatic(res, rel);
      return;
    }
    if (pathname === "/api/health") {
      sendJson(res, 200, { ok: true, name: "pricelens", version: VERSION, runtime: "nodejs", time: nowIso() });
      return;
    }
    if (pathname === "/api/bootstrap") {
      const boot = await buildBootstrap();
      sendJson(res, 200, { ok: true, ...boot });
      return;
    }
    if (pathname.startsWith("/api/jobs/")) {
      const jobId = pathname.slice("/api/jobs/".length).replace(/\/+$/, "");
      const job = jobs.get(jobId);
      if (!job) {
        sendJson(res, 404, { ok: false, error: "任务不存在或已过期" });
        return;
      }
      let since = parseInt(url.searchParams.get("since") || "0", 10);
      if (!Number.isFinite(since) || since < 0) since = 0;
      sendJson(res, 200, { ok: true, ...jobSnapshot(job, since) });
      return;
    }
    sendJson(res, 404, { ok: false, error: "资源不存在" });
    return;
  }

  if (method === "POST") {
    if (pathname === "/api/auth/validate") {
      let body;
      try { body = await readJsonBody(req); } catch (err) {
        sendJson(res, err.message === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: "请求体不是合法 JSON" });
        return;
      }
      try {
        const result = await validatePlatform(body && body.platform, body && body.cookie);
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err && err.message ? err.message : "验证失败" });
      }
      return;
    }
    if (pathname === "/api/jobs") {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 413, { ok: false, error: "请求体为空或过大" });
        return;
      }
      const { data, error } = validateJobPayload(body);
      if (error || !data) {
        sendJson(res, 400, { ok: false, error: error || "参数错误" });
        return;
      }
      if (runningCount() >= MAX_RUNNING_JOBS) {
        sendJson(res, 429, { ok: false, error: "当前运行中的采集任务较多，请稍候再试" });
        return;
      }
      const job = createJob(data);
      sendJson(res, 202, { ok: true, job_id: job.id, status: job.status });
      return;
    }
    sendJson(res, 404, { ok: false, error: "接口不存在" });
    return;
  }

  sendJson(res, 405, { ok: false, error: "方法不支持" });
}

export function createPriceLensServer() {
  return createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: "服务内部错误" });
      else res.end();
      console.error("[server] request failed:", err && err.message ? err.message : err);
    });
  });
}

export async function startServer({ host = process.env.HOST || "0.0.0.0", port = Number(process.env.PORT) || 8000 } = {}) {
  await buildBootstrap();
  const server = createPriceLensServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 8000;
  const host = process.env.HOST || "0.0.0.0";
  startServer({ host, port }).then((server) => {
    const addr = server.address();
    console.log(`竞价 PriceLens 服务已启动 http://0.0.0.0:${addr.port}`);
    console.log(`初始化示例：「${DEFAULT_KEYWORD}」 · 35 条原始数据 → 29 款有效商品（演示数据）`);
    const stop = () => server.close(() => process.exit(0));
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
  }).catch((err) => {
    console.error("服务启动失败：", err && err.message ? err.message : err);
    process.exit(1);
  });
}
