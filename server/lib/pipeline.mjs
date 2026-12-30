// 采集调度流水线（Node.js 20 版，与 Python pipeline.collect 保持同一结果载荷）。
import { AccessBlockedError, AdapterError, EmptyResultError, LIVE_ADAPTERS } from "./adapters.mjs";
import { analyze } from "./analyzer.mjs";
import { cleanRecords } from "./cleaner.mjs";
import { generateDemoDataset, profileForKeyword } from "./demo.mjs";
import {
  MODE_LABELS, MODES, PLATFORM_ALIASES, PLATFORM_META, PLATFORMS, SORT_LABELS, SORTS, VERSION,
} from "./models.mjs";
import { collapseWs, last30Dates, nowIso, nowLabel, platformLabel } from "./utils.mjs";

const TOOL_NAME = "竞价 PriceLens";

export function normalizePlatforms(platforms) {
  if (!platforms || !platforms.length) return [...PLATFORMS];
  const cleaned = [];
  for (const item of platforms) {
    const key = String(item ?? "").trim().toLowerCase();
    if (key && Object.prototype.hasOwnProperty.call(PLATFORM_META, key) && !cleaned.includes(key)) cleaned.push(key);
  }
  if (!cleaned.length) throw new Error("至少需要选择一个有效平台（jd / taobao / pdd / douyin）");
  return PLATFORMS.filter((p) => cleaned.includes(p));
}

export function normalizeCookieMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const k = String(key).trim().toLowerCase();
    let canonical = null;
    if (Object.prototype.hasOwnProperty.call(PLATFORM_META, k)) canonical = k;
    else if (Object.prototype.hasOwnProperty.call(PLATFORM_ALIASES, k)) canonical = PLATFORM_ALIASES[k];
    if (canonical && typeof value === "string") {
      const v = value.trim();
      if (v) out[canonical] = v.slice(0, 16384);
    }
  }
  return out;
}

function buildRawSample(rawRecords, perPlatform = 4) {
  const byPlatform = {};
  for (const record of rawRecords) {
    if (!record || typeof record !== "object") continue;
    const platform = record.platform;
    let canonical = null;
    for (const [p, meta] of Object.entries(PLATFORM_META)) {
      if ([p, meta.label, meta.en].includes(platform)) { canonical = p; break; }
    }
    if (!canonical) continue;
    if (!byPlatform[canonical]) byPlatform[canonical] = [];
    byPlatform[canonical].push(record);
  }
  const sample = [];
  for (const platform of PLATFORMS) {
    for (const record of (byPlatform[platform] || []).slice(0, perPlatform)) {
      sample.push({
        platform: record.platform,
        title: record.title,
        price: record.price,
        original_price: record.original_price,
        sales: record.sales,
        rating: record.rating,
        shop: record.shop,
        url: record.url,
        item_id: record.item_id,
        origin: record.origin || "live",
      });
    }
  }
  return sample;
}

function emptyStats() {
  return {
    item_count: 0, platform_count: 0, min_price: null, max_price: null, avg_price: null, median_price: null,
    avg_rating: null, avg_score: null, total_sales: 0, median_sales: 0, near_low_count: 0, cross_platform_models: 0,
    lowest_product_id: null, lowest_product_title: null, lowest_product_short: null, lowest_platform: null,
  };
}

function emptyAnalysis(sort) {
  return {
    products: [],
    recommendations: [],
    platform_comparison: [],
    price_trend: {
      dates: last30Dates(), series: [], platform_series: [], group_avg: [], group_min: [],
      default_series_ids: [], sources: {}, trend_note: "暂无可用于生成趋势的商品数据。",
    },
    stats: emptyStats(),
    insights: [],
    sort: SORTS.includes(sort) ? sort : "price",
    sort_label: SORT_LABELS[sort] || SORT_LABELS.price,
  };
}

function liveStatus(platform, outcome, elapsed) {
  return {
    platform,
    label: platformLabel(platform),
    color: PLATFORM_META[platform].color,
    status: "live_ok",
    origin: "live",
    raw_count: (outcome.raw || []).length,
    clean_count: 0,
    elapsed_ms: outcome.elapsed_ms ?? elapsed,
    http_status: outcome.http_status ?? null,
    final_url: outcome.final_url ?? null,
    message: "实时采集成功",
    error_code: null,
    suggestion: null,
    live_error: null,
  };
}

function failurePayload(outcome) {
  return {
    reason: outcome.message || "实时采集失败",
    suggestion: outcome.suggestion ?? null,
    http_status: outcome.http_status ?? null,
    final_url: outcome.final_url ?? null,
    code: outcome.kind || "error",
  };
}

function noticeForResult(meta, statuses) {
  const fallback = statuses.filter((s) => s.status === "fallback");
  const blocked = statuses.filter((s) => s.status === "blocked" || s.status === "error");
  const liveOk = statuses.filter((s) => s.status === "live_ok");
  const effective = meta.mode_effective;

  if (!meta.has_data) {
    const parts = statuses.map((s) => `${s.label}：${s.message}`).join("；");
    return `实时采集未获得有效商品。${parts}。可查看采集诊断，或切换到智能模式 / 演示模式查看示例结果。`;
  }
  if (effective === "demo") {
    if (fallback.length) {
      const parts = fallback.map((s) => `${s.label}：${(s.live_error && s.live_error.reason) || "实时采集失败"}`).join("；");
      return `实时采集未成功 — ${parts}。已自动回退为内置演示数据，以下结果用于展示完整采集、清洗与可视化流程，不代表真实报价。`;
    }
    return `当前为演示数据：${meta.total_raw} 条原始记录经清洗去重后得到 ${meta.total_clean} 款商品，用于展示完整采集、清洗与可视化流程，不代表真实报价。`;
  }
  if (effective === "live") {
    if (blocked.length) {
      const missing = blocked.map((s) => s.label).join("、");
      return `实时采集部分完成：${liveOk.length} 个平台成功，${missing} 未获取到数据（详见采集诊断）。价格为平台搜索页实时展示，以下单页为准。`;
    }
    return "实时采集成功：商品信息来自各平台公开搜索页，价格、销量与评分以平台实时展示为准。";
  }
  if (effective === "mixed") {
    const liveLabels = liveOk.map((s) => s.label).join("、");
    const fallbackLabels = fallback.map((s) => s.label).join("、");
    return `混合数据：${liveLabels} 为实时采集，${fallbackLabels} 实时采集未成功并回退为演示数据。`;
  }
  return "未获取到有效商品数据。";
}

export async function collect(keywordInput, {
  platforms = null, mode = "auto", limit = 12, pages = 1, timeout = 6, sort = "price", cookies = null, progress = null,
} = {}) {
  const started = Date.now();
  let keyword = collapseWs(keywordInput);
  if (!keyword) throw new Error("关键词不能为空");
  if (keyword.length > 80) keyword = keyword.slice(0, 80);
  const platformList = normalizePlatforms(platforms);
  mode = String(mode || "auto").trim().toLowerCase();
  if (!MODES.includes(mode)) throw new Error("mode 仅支持 auto / live / demo");
  if (!SORTS.includes(sort)) sort = "price";
  limit = Math.max(1, Math.min(50, Number(limit) || 12));
  pages = Math.max(1, Math.min(5, Number(pages) || 1));
  timeout = Math.max(1, Math.min(30, Number(timeout) || 6));

  const emit = (stage, message, percent) => {
    if (typeof progress !== "function") return;
    try { progress(stage, message, Math.max(0, Math.min(100, Math.round(percent)))); } catch { /* ignore */ }
  };

  const labelsText = platformList.map((p) => platformLabel(p)).join(" / ");
  emit("init", `启动任务：关键词「${keyword}」 · 平台 ${labelsText} · ${MODE_LABELS[mode]}`, 4);

  const statuses = {};
  const rawRecords = [];
  let demoCache = null;
  const demoRecords = (platform) => {
    if (!demoCache) demoCache = generateDemoDataset(keyword, limit);
    return demoCache[platform] || [];
  };

  if (mode === "demo") {
    platformList.forEach((platform, index) => {
      const raw = demoRecords(platform);
      rawRecords.push(...raw);
      statuses[platform] = {
        platform, label: platformLabel(platform), color: PLATFORM_META[platform].color,
        status: "demo", origin: "demo", raw_count: raw.length, clean_count: 0, elapsed_ms: 0,
        http_status: null, final_url: null, message: "使用内置演示数据（合成样本，不代表真实报价）",
        error_code: null, suggestion: null, live_error: null,
      };
      emit("acquire", `${platformLabel(platform)}：载入内置演示数据，原始记录 ${raw.length} 条`, 14 + index * 12);
    });
  } else {
    emit("acquire", `正在并发尝试实时搜索：${labelsText}（单平台超时 ${timeout}s）`, 8);
    const resolvedCookies = normalizeCookieMap(cookies);

    const worker = async (platform) => {
      const t0 = Date.now();
      const AdapterClass = LIVE_ADAPTERS[platform];
      const adapter = new AdapterClass({ limit, pages, timeout, cookie: resolvedCookies[platform] || "" });
      try {
        const raw = await adapter.search(keyword);
        return { kind: "ok", raw: raw || [], elapsed_ms: Date.now() - t0, http_status: null, final_url: null, message: "实时采集成功" };
      } catch (err) {
        const elapsed = Date.now() - t0;
        if (err instanceof AccessBlockedError || err instanceof EmptyResultError || err instanceof AdapterError) {
          const kind = err.code === "blocked" ? "blocked" : err.code === "empty" ? "empty" : err.code === "network" ? "network" : "error";
          return {
            kind, raw: [], elapsed_ms: elapsed, http_status: err.httpStatus ?? null, final_url: err.finalUrl ?? null,
            message: err.message, suggestion: err.suggestion ?? null,
          };
        }
        return {
          kind: "error", raw: [], elapsed_ms: elapsed, http_status: null, final_url: null,
          message: `适配器内部异常：${err && err.name ? err.name : "Error"}: ${err && err.message ? err.message : String(err)}`,
          suggestion: null,
        };
      }
    };

    const results = await Promise.all(platformList.map(async (platform) => [platform, await worker(platform)]));
    const outcomes = Object.fromEntries(results);

    platformList.forEach((platform, index) => {
      const label = platformLabel(platform);
      let outcome = outcomes[platform];
      const pct = 18 + index * 12;
      if (outcome.kind === "ok" && outcome.raw.length) {
        const status = liveStatus(platform, outcome, 0);
        statuses[platform] = status;
        rawRecords.push(...outcome.raw);
        emit("acquire", `${label}：实时采集成功，获取原始记录 ${status.raw_count} 条（${status.elapsed_ms}ms）`, pct);
      } else {
        if (outcome.kind === "ok") outcome = { ...outcome, kind: "empty", message: "实时搜索未返回任何商品数据" };
        const failure = failurePayload(outcome);
        const elapsed = outcome.elapsed_ms || 0;
        if (mode === "auto") {
          const raw = demoRecords(platform);
          rawRecords.push(...raw);
          statuses[platform] = {
            platform, label, color: PLATFORM_META[platform].color, status: "fallback", origin: "demo",
            raw_count: raw.length, clean_count: 0, elapsed_ms: elapsed, http_status: outcome.http_status ?? null,
            final_url: outcome.final_url ?? null, message: `实时采集未成功（${failure.reason}），已自动回退演示数据`,
            error_code: outcome.kind, suggestion: outcome.suggestion ?? null, live_error: failure,
          };
          emit("acquire", `${label}：实时未成功 — ${failure.reason} → 回退演示数据（原始 ${raw.length} 条）`, pct);
        } else {
          const blocked = outcome.kind === "blocked";
          statuses[platform] = {
            platform, label, color: PLATFORM_META[platform].color, status: blocked ? "blocked" : "error", origin: null,
            raw_count: 0, clean_count: 0, elapsed_ms: elapsed, http_status: outcome.http_status ?? null,
            final_url: outcome.final_url ?? null, message: failure.reason, error_code: outcome.kind || "error",
            suggestion: outcome.suggestion ?? null, live_error: failure,
          };
          emit("acquire", `${label}：实时未成功 — ${failure.reason}，已跳过`, pct);
        }
      }
    });
  }

  emit("clean", "正在执行字段规范化、无效记录剔除与去重…", 58);
  const cleaned = cleanRecords(rawRecords);
  const products = cleaned.products;
  const report = cleaned.report;

  const cleanCounts = {};
  for (const product of products) cleanCounts[product.platform] = (cleanCounts[product.platform] || 0) + 1;
  for (const status of Object.values(statuses)) status.clean_count = cleanCounts[status.platform] || 0;

  const rawCountByPlatform = Object.fromEntries(platformList.map((p) => [p, statuses[p].raw_count]));
  const cleanCountByPlatform = Object.fromEntries(platformList.map((p) => [p, statuses[p].clean_count]));
  const invalidCount = report.invalid_count;
  const duplicateCount = report.duplicate_count;
  emit(
    "clean",
    `清洗完成：${report.raw_count} 条原始 → ${report.final_count} 款有效（剔除无效 ${invalidCount} 条，去重 ${duplicateCount} 条；价格/销量/评分已统一格式）`,
    68,
  );

  let analysis;
  if (products.length) {
    const hasLive = products.some((p) => p.origin === "live");
    if (hasLive) emit("trend", "正在为实时商品整理 30 天价格走势（参考估算）…", 78);
    else emit("trend", "正在整理 30 天价格走势（演示模型生成）…", 78);
    emit("analyze", "正在计算性价比评分、推荐标注与平台横向对比…", 84);
    analysis = analyze(products, { sort, keyword });
    emit("report", "正在汇总清洗报告、原始样本与可视化数据…", 94);
  } else {
    analysis = emptyAnalysis(sort);
  }

  const statusesList = platformList.map((p) => statuses[p]);
  const livePlatforms = statusesList.filter((s) => s.status === "live_ok").map((s) => s.platform);
  const fallbackPlatforms = statusesList.filter((s) => s.status === "fallback").map((s) => s.platform);
  const demoPlatforms = statusesList.filter((s) => s.origin === "demo").map((s) => s.platform);
  let effective = "empty";
  if (livePlatforms.length && !demoPlatforms.length) effective = "live";
  else if (livePlatforms.length && demoPlatforms.length) effective = "mixed";
  else if (demoPlatforms.length) effective = "demo";

  const elapsedMs = Date.now() - started;
  const profile = profileForKeyword(keyword);
  const meta = {
    tool: TOOL_NAME,
    version: VERSION,
    keyword,
    category: profile.category || "精选好物",
    icon: profile.icon || "box",
    generated_at: nowIso(),
    generated_at_label: nowLabel(),
    mode_requested: mode,
    mode_label: MODE_LABELS[mode],
    mode_effective: effective,
    is_live: livePlatforms.length > 0,
    platforms: platformList,
    limit,
    pages,
    sort: analysis.sort,
    sort_label: analysis.sort_label,
    total_raw: report.raw_count,
    total_clean: report.final_count,
    invalid_removed: invalidCount,
    duplicates_removed: duplicateCount,
    raw_count_by_platform: rawCountByPlatform,
    clean_count_by_platform: cleanCountByPlatform,
    live_platforms: livePlatforms,
    fallback_platforms: fallbackPlatforms,
    demo_platforms: demoPlatforms,
    elapsed_ms: elapsedMs,
    has_data: products.length > 0,
    ok: products.length > 0,
  };
  meta.data_notice = noticeForResult(meta, statusesList);

  const result = {
    meta,
    adapter_status: statusesList,
    clean_report: report,
    raw_sample: buildRawSample(rawRecords),
    stats: analysis.stats,
    products: analysis.products,
    recommendations: analysis.recommendations,
    platform_comparison: analysis.platform_comparison,
    price_trend: analysis.price_trend,
    insights: analysis.insights,
  };

  if (products.length) {
    emit("done", `任务完成：${report.final_count} 款有效商品，${analysis.recommendations.length} 个推荐位，耗时 ${(elapsedMs / 1000).toFixed(2)}s`, 100);
  } else {
    emit("done", `任务结束：未获取到有效商品（耗时 ${(elapsedMs / 1000).toFixed(2)}s），请查看采集诊断`, 100);
  }
  return result;
}

export async function validatePlatform(platform, cookie) {
  const key = String(platform || "").trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(PLATFORM_META, key)) throw new Error("不支持的平台");
  const text = String(cookie ?? "").trim();
  if (!text) throw new Error("请粘贴 Cookie 后再验证");
  if (text.length > 16384) throw new Error("Cookie 内容过长");
  const result = await collect("无线耳机", {
    platforms: [key], mode: "live", limit: 3, pages: 1, timeout: 6, sort: "price", cookies: { [key]: text },
  });
  const status = result.adapter_status[0];
  const valid = status.status === "live_ok" && result.products.length > 0;
  let code = "error";
  if (valid) code = "ok";
  else if (status.error_code === "empty") code = "empty";
  else if (status.error_code === "network") code = "network";
  else if (status.status === "blocked") code = "blocked";
  return {
    platform: key,
    valid,
    status: code,
    message: valid ? `登录态有效，已获取 ${result.products.length} 款商品` : status.message,
    http_status: status.http_status ?? null,
    final_url: status.final_url ?? null,
    item_count: result.products.length,
    sample_titles: result.products.slice(0, 3).map((p) => p.title),
    elapsed_ms: status.elapsed_ms ?? 0,
  };
}
