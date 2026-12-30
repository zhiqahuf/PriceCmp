// 数据清洗与去重（移植自 Python pricelens/cleaner.py）。
import { PLATFORM_ALIASES } from "./models.mjs";
import { collapseWs, nowIso, stableInt, stripHtml } from "./utils.mjs";

const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "spm", "scm", "ns",
  "abbucket", "ali_trackid", "pvid", "cu", "ck", "share_crt_v", "un", "shareurl", "short_name",
  "bxsign", "source", "from", "refer", "ref", "modal_id", "ug_source", "enter_from", "tt_from", "share_token",
]);

const TITLE_NOISE = [
  "官方正品", "正品保证", "假一赔十", "百亿补贴", "直播专享", "直播间专享", "2026新款", "2026",
  "旗舰店", "专营店", "自营", "官方", "正品", "包邮", "现货", "限时", "秒杀", "特价", "补贴",
  "券后价", "券后", "学生党", "同款", "新款", "新品", "热卖", "爆款",
];

const PUNCT_RE = /[【】\[\]（）(){}<>《》·•\-_/\\|,，.。:：;；!！?？+~～&＆"'“”‘’]/g;
const NUMBER_RE = /(\d+(?:\.\d+)?)/;
const NUMBER_UNIT_RE = /(\d+(?:\.\d+)?)\s*(万|亿|千|w|k)?/i;

function normalizeText(value) {
  return String(value ?? "").normalize("NFKC").trim();
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round((value * factor) + Math.sign(value) * 1e-9) / factor;
}

export function parsePrice(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  let price;
  if (typeof value === "number") {
    price = value;
  } else {
    const text = normalizeText(value).replace(/[,，]/g, "");
    const match = NUMBER_UNIT_RE.exec(text);
    if (!match) return null;
    price = Number(match[1]);
    const unit = (match[2] || "").toLowerCase();
    if (unit === "万" || unit === "w") price *= 10000;
    else if (unit === "千" || unit === "k") price *= 1000;
    else if (unit === "亿") price *= 100000000;
  }
  if (!Number.isFinite(price) || price <= 0 || price > 2000000) return null;
  return round(price, 2);
}

export function parseSales(value) {
  if (value === null || value === undefined || typeof value === "boolean") return 0;
  if (typeof value === "number") return Math.max(0, Math.round(value));
  const text = normalizeText(value).replace(/[,，]/g, "");
  const match = NUMBER_UNIT_RE.exec(text);
  if (!match) return 0;
  let number = Number(match[1]);
  const unit = (match[2] || "").toLowerCase();
  if (unit === "万" || unit === "w") number *= 10000;
  else if (unit === "千" || unit === "k") number *= 1000;
  else if (unit === "亿") number *= 100000000;
  return Math.max(0, Math.round(number));
}

export function parseRating(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  let rating;
  if (typeof value === "number") {
    rating = value;
  } else {
    const text = normalizeText(value).replace(/ /g, "");
    const match = NUMBER_RE.exec(text);
    if (!match) return null;
    const raw = Number(match[1]);
    rating = text.includes("%") || text.includes("好评") ? raw / 20 : raw;
  }
  if (!Number.isFinite(rating) || rating <= 0 || rating > 5) return null;
  return round(rating, 1);
}

export function parsePlatform(value) {
  const text = normalizeText(value).toLowerCase();
  if (Object.prototype.hasOwnProperty.call(PLATFORM_ALIASES, text)) return PLATFORM_ALIASES[text];
  for (const [alias, canonical] of Object.entries(PLATFORM_ALIASES)) {
    if (alias && text.includes(alias)) return canonical;
  }
  return null;
}

export function cleanTitle(value) {
  return stripHtml(value);
}

export function cleanUrl(value) {
  if (value === null || value === undefined) return null;
  let text = stripHtml(value).trim().replace(/^["']+|["']+$/g, "");
  if (!text) return null;
  if (text.startsWith("//")) text = `https:${text}`;
  if (!/^https?:\/\//i.test(text)) return null;
  let parts;
  try {
    parts = new URL(text);
  } catch {
    return null;
  }
  if (!parts.hostname || !parts.hostname.includes(".")) return null;
  const query = [];
  for (const [k, v] of parts.searchParams.entries()) {
    if (!TRACKING_PARAMS.has(k.toLowerCase())) query.push([k, v]);
  }
  query.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const qs = query
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g, "+")}`)
    .join("&");
  return `${parts.protocol.toLowerCase()}//${parts.host.toLowerCase()}${parts.pathname}${qs ? `?${qs}` : ""}`;
}

export function titleKey(title) {
  let text = cleanTitle(title).toLowerCase();
  text = text.replace(PUNCT_RE, "");
  text = text.replace(/\s+/g, "");
  for (const noise of TITLE_NOISE) text = text.split(noise.toLowerCase()).join("");
  return text;
}

function validateHistory(value) {
  if (!Array.isArray(value) || value.length < 8) return null;
  const out = [];
  for (const item of value.slice(-30)) {
    const num = Number(item);
    if (!Number.isFinite(num) || num <= 0) return null;
    out.push(round(num, 2));
  }
  while (out.length < 30) out.unshift(out[0]);
  return out;
}

function isMissing(value) {
  return value === null || value === undefined || value === "" || value === 0 || value === "未知店铺";
}

function moreComplete(kept, candidate) {
  const fields = ["rating", "original_price", "sales", "shop"];
  const keptScore = fields.filter((f) => !isMissing(kept[f])).length;
  const candScore = fields.filter((f) => !isMissing(candidate[f])).length;
  return candScore > keptScore;
}

function mergeDuplicate(kept, dup) {
  if (moreComplete(kept, dup)) {
    for (const field of ["rating", "original_price", "sales", "shop", "category", "model_key", "short_title"]) {
      if (isMissing(kept[field]) && !isMissing(dup[field])) kept[field] = dup[field];
    }
  }
  if (dup.price < kept.price) {
    kept.price = dup.price;
    if (dup.original_price) kept.original_price = dup.original_price;
    kept.url = dup.url;
  }
  if (kept._history == null && dup._history) {
    kept._history = dup._history;
    kept.history_source = dup.history_source;
  }
  if (kept.rating == null && dup.rating != null) kept.rating = dup.rating;
  if (kept.original_price == null && dup.original_price) kept.original_price = dup.original_price;
  if (!kept.sales && dup.sales) kept.sales = dup.sales;
}

export function cleanRecords(rawRecords) {
  const changes = { platform: 0, title: 0, price: 0, sales: 0, rating: 0, url: 0 };
  const invalid = [];
  const duplicates = [];
  const products = [];
  const idIndex = new Map();
  const titleIndex = new Map();

  for (const raw of rawRecords) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      invalid.push({ platform: "—", title: "—", reason: "记录格式无效", price_raw: "—" });
      continue;
    }
    const platformRaw = raw.platform;
    const platform = parsePlatform(platformRaw);
    const title = cleanTitle(raw.title);
    const price = parsePrice(raw.price);
    const url = cleanUrl(raw.url);

    if (platform === null) {
      invalid.push({ platform: String(platformRaw ?? "—"), title: title || "—", reason: "平台无法识别", price_raw: String(raw.price ?? "—") });
      continue;
    }
    if (title.length < 2) {
      invalid.push({ platform, title: title || "（空标题）", reason: "商品标题缺失", price_raw: String(raw.price ?? "—") });
      continue;
    }
    if (price === null) {
      invalid.push({ platform, title, reason: "价格缺失或无效", price_raw: String(raw.price ?? "—") });
      continue;
    }
    if (url === null) {
      invalid.push({ platform, title, reason: "商品链接无效", price_raw: String(raw.price ?? "—") });
      continue;
    }

    if (String(platformRaw ?? "").trim() !== platform) changes.platform += 1;
    const titleRaw = String(raw.title ?? "");
    if (titleRaw.trim() !== title) changes.title += 1;
    const priceRaw = raw.price;
    if (typeof priceRaw === "string" && priceRaw.trim() !== price.toFixed(2)) changes.price += 1;
    const salesRaw = raw.sales;
    const sales = parseSales(salesRaw);
    if (typeof salesRaw === "string") {
      const stripped = salesRaw.trim();
      if (stripped !== String(sales) && !(sales === 0 && (stripped === "0" || stripped === "0+"))) changes.sales += 1;
    }
    const ratingRaw = raw.rating;
    const rating = parseRating(ratingRaw);
    if (typeof ratingRaw === "string" && rating !== null) {
      if (ratingRaw.trim() !== rating.toFixed(1) && ratingRaw.trim() !== `${rating.toFixed(1)}分`) changes.rating += 1;
    }
    const urlRaw = String(raw.url ?? "");
    if (urlRaw.trim() !== url) changes.url += 1;

    let originalPrice = parsePrice(raw.original_price);
    if (originalPrice !== null && originalPrice <= price) originalPrice = null;

    const shop = cleanTitle(raw.shop) || "未知店铺";
    const nativeRaw = collapseWs(raw.item_id ?? raw.native_id ?? "");
    const nativeId = nativeRaw || null;
    const tkey = titleKey(title);
    const modelKey = collapseWs(raw.model_key ?? "") || tkey || title;
    const history = validateHistory(raw.history);
    const origin = raw.origin === "demo" || raw.origin === "live" ? raw.origin : "live";

    const product = {
      id: "",
      native_id: nativeId || "",
      platform,
      title,
      short_title: cleanTitle(raw.short_title) || title.slice(0, 16),
      shop,
      price,
      original_price: originalPrice,
      discount_pct: 0,
      sales,
      sales_basis: collapseWs(raw.sales_basis ?? "销量") || "销量",
      rating,
      url,
      category: cleanTitle(raw.category) || "精选好物",
      origin,
      fetched_at: raw.fetched_at || nowIso(),
      model_key: modelKey,
      _title_key: tkey,
      _history: history,
      history_source: history ? raw.history_source ?? null : null,
    };

    // 1) 同平台 + 同商品 ID
    const exactKey = nativeId ? `${platform}\u0000${nativeId}` : null;
    if (exactKey && idIndex.has(exactKey)) {
      const idx = idIndex.get(exactKey);
      const kept = products[idx];
      mergeDuplicate(kept, product);
      duplicates.push({ platform, title, kept_title: kept.title, price, kept_price: kept.price, reason: "同平台商品 ID 重复" });
      continue;
    }

    // 2) 同平台 + 标题指纹一致 + 价差 ≤ 3%
    let fuzzyHit = null;
    const tkeyIndexKey = `${platform}\u0000${tkey}`;
    if (tkey && titleIndex.has(tkeyIndexKey)) {
      for (const idx of titleIndex.get(tkeyIndexKey)) {
        const other = products[idx];
        const tolerance = Math.max(0.5, 0.03 * Math.min(other.price, price));
        if (Math.abs(other.price - price) <= tolerance) {
          fuzzyHit = idx;
          break;
        }
      }
    }
    if (fuzzyHit !== null) {
      const kept = products[fuzzyHit];
      mergeDuplicate(kept, product);
      duplicates.push({
        platform, title, kept_title: kept.title, price, kept_price: kept.price,
        reason: "标题归一化后与已有记录一致，且价差 ≤ 3%",
      });
      continue;
    }

    if (nativeId) product.id = `${platform}-${nativeId}`;
    else product.id = `${platform}-auto-${String(stableInt(platform + tkey + shop) % 100000000).padStart(8, "0")}`;
    const idx = products.length;
    products.push(product);
    if (exactKey) idIndex.set(exactKey, idx);
    if (tkey) {
      if (!titleIndex.has(tkeyIndexKey)) titleIndex.set(tkeyIndexKey, []);
      titleIndex.get(tkeyIndexKey).push(idx);
    }
  }

  const seenIds = new Set();
  for (const product of products) {
    if (seenIds.has(product.id)) {
      product.id = `${product.platform}-${stableInt(product.id + product.title) % 10000000000}`;
    }
    seenIds.add(product.id);
  }

  return {
    products,
    report: {
      raw_count: rawRecords.length,
      valid_count: rawRecords.length - invalid.length,
      duplicate_count: duplicates.length,
      invalid_count: invalid.length,
      final_count: products.length,
      changes,
      invalid_records: invalid,
      duplicates,
    },
  };
}
