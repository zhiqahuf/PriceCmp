// 性价比评分、推荐标注、平台横向对比与价格趋势组装（移植自 Python pricelens/analyzer.py）。
import { syntheticHistory } from "./history.mjs";
import { DATA_ORIGIN_LABELS, PLATFORMS, PLATFORM_META, ROLE_LABELS, SORT_LABELS, VALUE_WEIGHTS } from "./models.mjs";
import { formatPrice, formatRating, formatSales, last30Dates, platformLabel, roundTo, stableInt } from "./utils.mjs";

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

function median(values) {
  if (!values.length) return 0;
  const arr = [...values].sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function sortKey(sort) {
  if (sort === "value") return (a, b) => b.value_score - a.value_score || a.price - b.price;
  if (sort === "sales") return (a, b) => b.sales - a.sales || a.price - b.price;
  if (sort === "rating") {
    return (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.price - b.price;
  }
  return (a, b) => a.price - b.price || b.value_score - a.value_score;
}

function prepHistory(product) {
  let history = product._history;
  if (!Array.isArray(history) || history.length < 8) {
    history = syntheticHistory(product.price, stableInt(product.id), false);
    product.history_source = "estimate";
  }
  const values = history.slice(-30).map((v) => roundTo(Number(v), 2));
  while (values.length < 30) values.unshift(values[0]);
  product._history = values;
  return values;
}

function scoreProducts(products) {
  if (!products.length) return;
  const minPrice = Math.min(...products.map((p) => p.price));
  const maxSales = Math.max(...products.map((p) => p.sales));
  const logMaxSales = maxSales > 0 ? Math.log1p(maxSales) : 0;
  const medianSales = median(products.map((p) => p.sales));
  const avgPrice = mean(products.map((p) => p.price));

  for (const product of products) {
    const history = prepHistory(product);
    const low = Math.min(...history);
    const high = Math.max(...history);
    const price = product.price;
    const spanRel = low > 0 ? (high - low) / low : 0;
    const nearLow = price <= low * 1.006 && spanRel >= 0.02;

    const original = product.original_price;
    let discountPct = 0;
    let dealComp = 0;
    if (original && original > price) {
      discountPct = Math.round((1 - price / original) * 100);
      dealComp = clamp01((original - price) / original / 0.3);
    }

    const priceComp = price > 0 ? clamp01(minPrice / price) : 0;
    const salesComp = logMaxSales > 0 ? clamp01(Math.log1p(product.sales) / logMaxSales) : 0;
    const rating = product.rating;
    const ratingComp = rating !== null && rating !== undefined ? clamp01((rating - 4.2) / 0.8) : 0.55;
    const lowComp = high > low ? clamp01((high - price) / (high - low)) : 1;

    const score = 100 * (
      VALUE_WEIGHTS.price * priceComp +
      VALUE_WEIGHTS.sales * salesComp +
      VALUE_WEIGHTS.rating * ratingComp +
      VALUE_WEIGHTS.deal * dealComp +
      VALUE_WEIGHTS.low * lowComp
    );

    const tags = [];
    if (nearLow) tags.push({ type: "low", label: "近30天低价" });
    if (discountPct >= 15) tags.push({ type: "discount", label: `直降 ${discountPct}%` });
    if (rating !== null && rating !== undefined && rating >= 4.8) tags.push({ type: "rating", label: `评分 ${rating.toFixed(1)}` });
    if (product.sales >= 100000) tags.push({ type: "hot", label: "10万+ 热销" });

    product.discount_pct = discountPct;
    product.low_30d = roundTo(low, 2);
    product.high_30d = roundTo(high, 2);
    product.near_low = nearLow;
    product.value_score = roundTo(score, 1);
    product.score_parts = {
      price: roundTo(priceComp, 3),
      sales: roundTo(salesComp, 3),
      rating: roundTo(ratingComp, 3),
      deal: roundTo(dealComp, 3),
      low: roundTo(lowComp, 3),
    };
    product.tags = tags;
    product.recommendation = null;
    product._median_sales = medianSales;
    product._avg_price = avgPrice;
  }
}

function recSnapshot(product, role, reason) {
  return {
    role,
    label: ROLE_LABELS[role],
    product_id: product.id,
    title: product.title,
    short_title: product.short_title,
    platform: product.platform,
    platform_label: platformLabel(product.platform),
    shop: product.shop,
    price: product.price,
    original_price: product.original_price,
    discount_pct: product.discount_pct,
    sales: product.sales,
    rating: product.rating,
    value_score: product.value_score,
    near_low: product.near_low,
    low_30d: product.low_30d,
    tags: product.tags.map((t) => ({ ...t })),
    origin: product.origin,
    url: product.url,
    reason,
  };
}

function selectRecommendations(products) {
  if (!products.length) return [];
  const medianSales = products[0]._median_sales;
  const avgPrice = products[0]._avg_price;
  const usedIds = new Set();
  const usedModels = new Set();
  const chosen = {};

  function take(role, candidates, respectModel = true) {
    for (const product of candidates) {
      if (usedIds.has(product.id)) continue;
      const model = String(product.model_key || "").toLowerCase();
      if (respectModel && usedModels.has(model)) continue;
      usedIds.add(product.id);
      usedModels.add(model);
      chosen[role] = product;
      return product;
    }
    return null;
  }

  take("best_value", [...products].sort((a, b) => b.value_score - a.value_score || a.price - b.price));

  let eligible = products.filter((p) => (p.rating === null || p.rating === undefined || p.rating >= 4.5) && p.sales >= medianSales);
  if (!eligible.length) eligible = [...products];
  const sortedEligible = [...eligible].sort((a, b) => a.price - b.price || b.value_score - a.value_score);
  if (!take("low_price", sortedEligible)) take("low_price", sortedEligible, false);

  const byRating = [...products].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.value_score - a.value_score);
  if (!take("top_rated", byRating)) take("top_rated", byRating, false);

  const bySales = [...products].sort((a, b) => b.sales - a.sales || a.price - b.price);
  if (!take("best_seller", bySales)) take("best_seller", bySales, false);

  const items = [];
  for (const role of ["best_value", "low_price", "top_rated", "best_seller"]) {
    const product = chosen[role];
    if (!product) continue;
    const price = product.price;
    const salesText = formatSales(product.sales);
    const ratingText = formatRating(product.rating);
    const scoreText = product.value_score.toFixed(1);
    let reason;
    if (role === "best_value") {
      reason = `到手价 ${formatPrice(price)}，低于同组均价 ${Math.max(0, (1 - price / avgPrice) * 100).toFixed(0)}%；`
        + `销量 ${salesText}、店铺评分 ${ratingText}，综合性价比分 ${scoreText} 位列第一。`;
      if (product.near_low) reason += "当前处于近 30 天低位。";
    } else if (role === "low_price") {
      reason = `在店铺评分 ≥ 4.5 且销量高于中位数的商品中，到手价 ${formatPrice(price)} 最低；`
        + `销量 ${salesText}、评分 ${ratingText}。`;
      if (product.discount_pct >= 15) reason += `较原价低 ${product.discount_pct}%。`;
    } else if (role === "top_rated") {
      reason = `店铺评分 ${ratingText} 为同组最高，到手价 ${formatPrice(price)}，销量 ${salesText}，性价比分 ${scoreText}。`;
      if (product.near_low) reason += "同时处于近 30 天低价。";
    } else {
      reason = `销量 ${salesText} 为同组最高，到手价 ${formatPrice(price)}，店铺评分 ${ratingText}，性价比分 ${scoreText}。`;
      if (product.near_low) reason += "当前为近 30 天低价。";
    }
    product.recommendation = { role, label: ROLE_LABELS[role], reason };
    items.push(recSnapshot(product, role, reason));
  }
  return items;
}

function platformComparison(products) {
  const rows = [];
  for (const platform of PLATFORMS) {
    const items = products.filter((p) => p.platform === platform);
    if (!items.length) continue;
    const lowest = [...items].sort((a, b) => a.price - b.price || b.value_score - a.value_score)[0];
    const ratings = items.filter((p) => p.rating !== null && p.rating !== undefined).map((p) => p.rating);
    const scores = items.map((p) => p.value_score);
    const best = [...items].sort((a, b) => b.value_score - a.value_score || a.price - b.price)[0];
    rows.push({
      platform,
      label: platformLabel(platform),
      color: PLATFORM_META[platform].color,
      count: items.length,
      min_price: roundTo(lowest.price, 2),
      avg_price: roundTo(mean(items.map((p) => p.price)), 2),
      median_price: roundTo(median(items.map((p) => p.price)), 2),
      max_price: roundTo(Math.max(...items.map((p) => p.price)), 2),
      avg_rating: ratings.length ? roundTo(mean(ratings), 2) : null,
      avg_score: roundTo(mean(scores), 1),
      sales_total: Math.trunc(items.reduce((a, p) => a + p.sales, 0)),
      sales_median: Math.trunc(median(items.map((p) => p.sales))),
      min_product_id: lowest.id,
      min_product_title: lowest.title,
      min_product_short: lowest.short_title,
      top_score: roundTo(best.value_score, 1),
      top_product_id: best.id,
    });
  }
  return rows;
}

function buildStats(products, platformRows) {
  if (!products.length) {
    return {
      item_count: 0, platform_count: 0, min_price: null, max_price: null, avg_price: null, median_price: null,
      avg_rating: null, avg_score: null, total_sales: 0, median_sales: 0, near_low_count: 0,
      cross_platform_models: 0, lowest_product_id: null, lowest_product_title: null, lowest_product_short: null,
      lowest_platform: null,
    };
  }
  const lowest = [...products].sort((a, b) => a.price - b.price || b.value_score - a.value_score)[0];
  const ratings = products.filter((p) => p.rating !== null && p.rating !== undefined).map((p) => p.rating);
  const prices = products.map((p) => p.price);
  const scores = products.map((p) => p.value_score);
  const modelPlatforms = new Map();
  for (const product of products) {
    const key = String(product.model_key).toLowerCase();
    if (!modelPlatforms.has(key)) modelPlatforms.set(key, new Set());
    modelPlatforms.get(key).add(product.platform);
  }
  const crossModels = [...modelPlatforms.values()].filter((set) => set.size >= 2);
  return {
    item_count: products.length,
    platform_count: platformRows.length,
    min_price: roundTo(Math.min(...prices), 2),
    max_price: roundTo(Math.max(...prices), 2),
    avg_price: roundTo(mean(prices), 2),
    median_price: roundTo(median(prices), 2),
    avg_rating: ratings.length ? roundTo(mean(ratings), 2) : null,
    avg_score: roundTo(mean(scores), 1),
    total_sales: Math.trunc(products.reduce((a, p) => a + p.sales, 0)),
    median_sales: Math.trunc(median(products.map((p) => p.sales))),
    near_low_count: products.filter((p) => p.near_low).length,
    cross_platform_models: crossModels.length,
    lowest_product_id: lowest.id,
    lowest_product_title: lowest.title,
    lowest_product_short: lowest.short_title,
    lowest_platform: lowest.platform,
  };
}

function buildInsights(products, platformRows, stats) {
  const insights = [];
  if (!products.length) return insights;

  if (platformRows.length >= 2) {
    const cheapest = [...platformRows].sort((a, b) => a.avg_price - b.avg_price)[0];
    const gap = stats.avg_price ? (1 - cheapest.avg_price / stats.avg_price) * 100 : 0;
    let text = `${cheapest.label}均价 ${formatPrice(cheapest.avg_price)}，低于全组均价 ${Math.max(0, gap).toFixed(0)}%，价格优势最明显`;
    const rated = platformRows.filter((r) => r.avg_rating !== null);
    if (rated.length) {
      const topRated = [...rated].sort((a, b) => b.avg_rating - a.avg_rating)[0];
      if (topRated.platform !== cheapest.platform) text += `；${topRated.label}平均评分 ${topRated.avg_rating.toFixed(2)}，口碑领先`;
    }
    insights.push(`${text}。`);
  }

  const groups = new Map();
  for (const product of products) {
    const key = String(product.model_key).toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(product);
  }
  const spreads = [];
  for (const group of groups.values()) {
    const platformsIn = new Set(group.map((p) => p.platform));
    if (platformsIn.size >= 2) {
      const prices = group.map((p) => p.price);
      spreads.push([Math.max(...prices) - Math.min(...prices), platformsIn.size, group]);
    }
  }
  if (spreads.length) {
    spreads.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const [spread, , group] = spreads[0];
    if (spread > 0) {
      const byPlatform = new Map();
      for (const p of group) byPlatform.set(p.platform, p);
      const byPrice = [...byPlatform.values()].sort((a, b) => a.price - b.price);
      const parts = byPrice.map((p) => `${platformLabel(p.platform)} ${formatPrice(p.price)}`).join(" / ");
      insights.push(
        `${spreads.length} 组同型号商品跨平台在售，最大价差出现在「${byPrice[0].short_title}」：¥${spread.toFixed(2)}（${parts}）。`,
      );
    }
  }

  if (stats.near_low_count) {
    insights.push(
      `${stats.item_count} 款有效商品中有 ${stats.near_low_count} 款处于近 30 天低价，可优先关注带「近30天低价」标记的推荐位。`,
    );
  }
  return insights.slice(0, 3);
}

function buildTrend(products, dates, recommendations) {
  const series = [];
  for (const product of products) {
    let values = product._history;
    delete product._history;
    if (!Array.isArray(values) || !values.length) {
      values = syntheticHistory(product.price, stableInt(product.id), false);
      product.history_source = "estimate";
      values = values.map((v) => roundTo(v, 2));
    }
    series.push({
      id: product.id,
      title: product.title,
      short_title: product.short_title,
      platform: product.platform,
      platform_label: platformLabel(product.platform),
      values: values.map((v) => roundTo(Number(v), 2)),
      current: product.price,
      min: product.low_30d,
      max: product.high_30d,
      history_source: product.history_source || "estimate",
      origin: product.origin,
    });
  }

  const platformSeries = [];
  for (const platform of PLATFORMS) {
    const group = series.filter((s) => s.platform === platform);
    if (!group.length) continue;
    const values = [];
    for (let i = 0; i < 30; i += 1) values.push(roundTo(mean(group.map((s) => s.values[i])), 2));
    platformSeries.push({ platform, label: platformLabel(platform), values });
  }

  let groupAvg = [];
  let groupMin = [];
  if (series.length) {
    for (let i = 0; i < 30; i += 1) {
      groupAvg.push(roundTo(mean(series.map((s) => s.values[i])), 2));
      groupMin.push(roundTo(Math.min(...series.map((s) => s.values[i])), 2));
    }
  } else {
    groupAvg = [];
    groupMin = [];
  }

  const sourceCounts = {};
  for (const item of series) sourceCounts[item.history_source] = (sourceCounts[item.history_source] || 0) + 1;
  const origins = new Set(series.map((s) => s.origin));
  let trendNote;
  if (origins.size === 1 && origins.has("demo")) {
    trendNote = "演示数据：30 天走势由内置价格模型生成，用于展示趋势分析能力。";
  } else if (origins.size === 1 && origins.has("live")) {
    if (Object.keys(sourceCounts).length === 1 && sourceCounts.snapshot) trendNote = "实时数据：30 天走势来自本地价格快照的逐日累积。";
    else trendNote = "实时数据：30 天走势使用参考估算补齐（线上版不保存历史快照）。";
  } else {
    trendNote = "混合数据：走势来源因商品而异，详见商品详情与采集诊断。";
  }

  let defaultIds = recommendations.slice(0, 3).map((r) => r.product_id);
  if (!defaultIds.length) defaultIds = series.slice(0, 3).map((s) => s.id);

  const sources = {};
  for (const [k, v] of Object.entries(sourceCounts)) {
    sources[k] = { count: v, label: DATA_ORIGIN_LABELS[k] || k };
  }
  return {
    dates,
    series,
    platform_series: platformSeries,
    group_avg: groupAvg,
    group_min: groupMin,
    default_series_ids: defaultIds,
    sources,
    trend_note: trendNote,
  };
}

export function analyze(products, { sort = "price", keyword = "" } = {}) {
  const activeSort = Object.prototype.hasOwnProperty.call(SORT_LABELS, sort) ? sort : "price";
  const dates = last30Dates();

  scoreProducts(products);
  const recommendations = selectRecommendations(products);
  const sortedProducts = [...products].sort(sortKey(activeSort));
  sortedProducts.forEach((product, index) => { product.rank = index + 1; });
  for (const product of sortedProducts) {
    delete product._median_sales;
    delete product._avg_price;
    delete product._title_key;
  }

  const platformRows = platformComparison(sortedProducts);
  const stats = buildStats(sortedProducts, platformRows);
  const insights = buildInsights(sortedProducts, platformRows, stats);
  const trend = buildTrend(sortedProducts, dates, recommendations);
  return {
    products: sortedProducts,
    recommendations,
    platform_comparison: platformRows,
    price_trend: trend,
    stats,
    insights,
    sort: activeSort,
    sort_label: SORT_LABELS[activeSort],
  };
}
