// 四平台实时适配器（Node.js 20 内置 fetch 移植自 Python 版 adapters/*.py）。
import { sleep } from "./utils.mjs";

const DESKTOP_UAS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
];
export const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

export class AdapterError extends Error {
  constructor(message, { suggestion = null, httpStatus = null, finalUrl = null, code = "error" } = {}) {
    super(message);
    this.name = "AdapterError";
    this.message = message;
    this.suggestion = suggestion;
    this.httpStatus = httpStatus;
    this.finalUrl = finalUrl;
    this.code = code || "error";
  }
}

export class AccessBlockedError extends AdapterError {
  constructor(message, opts = {}) {
    super(message, { ...opts, code: "blocked" });
    this.code = "blocked";
  }
}

export class EmptyResultError extends AdapterError {
  constructor(message, opts = {}) {
    super(message, { ...opts, code: "empty" });
    this.code = "empty";
  }
}

const lastRequest = new Map();

async function waitSlot(host, minInterval) {
  if (!minInterval) return;
  const now = Date.now();
  const last = lastRequest.get(host) || 0;
  const wait = minInterval - (now - last);
  if (wait > 0) await sleep(wait);
  lastRequest.set(host, Date.now());
}

function pickDesktopUa() {
  return DESKTOP_UAS[Math.floor(Math.random() * DESKTOP_UAS.length)];
}

async function httpGet(url, { headers = {}, timeoutSec = 6, cookie = "", minInterval = 600 } = {}) {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch { /* ignore */ }
  await waitSlot(host, minInterval);
  const reqHeaders = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
    "User-Agent": pickDesktopUa(),
    ...(cookie ? { Cookie: cookie } : {}),
    ...headers,
  };
  const started = Date.now();
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: reqHeaders,
      redirect: "follow",
      signal: AbortSignal.timeout(Math.max(1000, Math.round(timeoutSec * 1000))),
    });
    const text = await resp.text();
    return {
      status: resp.status,
      finalUrl: resp.url || url,
      text,
      headers: {},
      elapsedMs: Date.now() - started,
      title: extractTitle(text),
    };
  } catch (err) {
    const reason = err && err.cause && (err.cause.code || err.cause.message) ? (err.cause.code || err.cause.message) : (err && err.message) || "fetch failed";
    throw new AdapterError(`网络请求失败：${reason}`, { code: "network", finalUrl: url });
  }
}

function extractTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || "");
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

export function extractBalancedJson(text, marker) {
  const idx = (text || "").indexOf(marker);
  if (idx < 0) return null;
  let start = -1;
  const limit = Math.min((text || "").length, idx + marker.length + 800);
  for (let i = idx + marker.length; i < limit; i += 1) {
    if (text[i] === "{" || text[i] === "[") { start = i; break; }
  }
  if (start < 0) return null;
  const opening = text[start];
  const closing = opening === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === opening) depth += 1;
    else if (ch === closing) {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

export function decodeJsString(value) {
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return String(value).replace(/\\"/g, '"').replace(/\\\//g, "/").replace(/\\\\/g, "\\");
  }
}

// ----------------------------- 京东 -----------------------------
const JD_SUGGESTION = "京东会要求登录并校验 h5st / 设备指纹；请在「平台登录」中打开京东官方登录页，登录后粘贴 Cookie 保存；或使用演示模式。请勿绕过验证码或高频抓取。";
const JD_LI_OPEN_RE = /<li\b[^>]*>/gi;
const JD_SKU_RE = /data-sku="(\d+)"/i;
const JD_TITLE_RE = /class="p-name[^"]*"[\s\S]*?<em>([\s\S]*?)<\/em>/i;
const JD_PRICE_DATA_RE = /data-price="([\d.]+)"/i;
const JD_PRICE_FALLBACK_RE = /class="p-price[^"]*"[\s\S]*?<i[^>]*>([\d.]+)<\/i>/i;
const JD_SHOP_RE = /class="p-shop[^"]*"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i;
const JD_SHOP_ALT_RE = /class="curr-shop[^"]*"[^>]*>([\s\S]*?)<\/span>/i;
const JD_COMMIT_RE = /class="p-commit[^"]*"[\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i;

function jdText(value) {
  if (!value) return "";
  return String(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function parseJdSearchHtml(html) {
  const source = html || "";
  const items = [];
  const starts = [];
  let m;
  JD_LI_OPEN_RE.lastIndex = 0;
  while ((m = JD_LI_OPEN_RE.exec(source)) !== null) {
    const tag = m[0];
    const nearby = source.slice(m.index + tag.length, m.index + tag.length + 4000);
    if (tag.includes("gl-item") || (tag.includes("data-sku") && nearby.includes("p-name"))) {
      starts.push({ start: m.index, end: m.index + tag.length, tag });
    }
  }
  starts.forEach((item, index) => {
    const blockEnd = index + 1 < starts.length ? starts[index + 1].start : source.length;
    const block = source.slice(item.end, Math.min(blockEnd, item.end + 20000));
    const skuMatch = JD_SKU_RE.exec(item.tag) || JD_SKU_RE.exec(block.slice(0, 300));
    if (!skuMatch) return;
    const sku = skuMatch[1];
    const titleMatch = JD_TITLE_RE.exec(block);
    const title = jdText(titleMatch ? titleMatch[1] : "");
    if (!title) return;
    const priceMatch = JD_PRICE_DATA_RE.exec(block) || JD_PRICE_FALLBACK_RE.exec(block);
    const price = priceMatch ? priceMatch[1] : null;
    const shopMatch = JD_SHOP_RE.exec(block) || JD_SHOP_ALT_RE.exec(block);
    const shop = jdText(shopMatch ? shopMatch[1] : "") || "京东店铺";
    const commitMatch = JD_COMMIT_RE.exec(block);
    const commit = jdText(commitMatch ? commitMatch[1] : "");
    items.push({
      platform: "jd", title, price, original_price: null, sales: commit || 0,
      sales_basis: "评价数（近似销量）", rating: null, shop,
      url: `https://item.jd.com/${sku}.html`, item_id: sku, origin: "live", category: "精选好物",
    });
  });
  return items;
}

class JDAdapter {
  constructor({ limit = 12, pages = 1, timeout = 6, cookie = "" } = {}) {
    this.limit = Math.max(1, Number(limit) || 12);
    this.pages = Math.max(1, Number(pages) || 1);
    this.timeout = Number(timeout) || 6;
    this.cookie = cookie || "";
    this.platform = "jd";
    this.label = "京东";
  }

  async search(keyword) {
    const records = [];
    const seen = new Set();
    for (let page = 0; page < this.pages; page += 1) {
      const query = new URLSearchParams({ keyword, enc: "utf-8", page: String(2 * page + 1) });
      const url = `https://search.jd.com/Search?${query}`;
      const resp = await httpGet(url, {
        timeoutSec: this.timeout, cookie: this.cookie, minInterval: 800,
        headers: { "User-Agent": pickDesktopUa(), Referer: "https://www.jd.com/" },
      });
      this._checkBlocked(resp);
      const items = parseJdSearchHtml(resp.text);
      if (!items.length) {
        throw new EmptyResultError("京东搜索页可访问，但未解析到商品列表，页面结构可能已更新", {
          httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: "可检查 search.jd.com 的页面结构变化，或切换到演示模式。",
        });
      }
      for (const item of items) {
        if (seen.has(item.item_id)) continue;
        seen.add(item.item_id);
        records.push(item);
        if (records.length >= this.limit) break;
      }
      if (records.length >= this.limit) break;
    }
    const missing = records.filter((r) => !r.price);
    if (missing.length) {
      const prices = await this._fetchPrices(missing.map((r) => r.item_id));
      for (const record of missing) if (prices[record.item_id]) record.price = prices[record.item_id];
    }
    return records.slice(0, this.limit);
  }

  _checkBlocked(resp) {
    const finalUrl = (resp.finalUrl || "").toLowerCase();
    const head = (resp.text || "").slice(0, 12000);
    if (finalUrl.includes("risk_handler") || head.includes("risk_handler") || finalUrl.includes("cfe.m.jd.com")) {
      throw new AccessBlockedError("触发京东风控校验（risk_handler 跳转）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: JD_SUGGESTION });
    }
    if (["passport.jd.com", "plogin.m.jd.com", "login.jd.com"].some((host) => finalUrl.includes(host))) {
      throw new AccessBlockedError("京东要求登录后才能查看搜索结果", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: JD_SUGGESTION });
    }
    if (resp.title.includes("欢迎登录") || resp.title.includes("京东登录注册")) {
      throw new AccessBlockedError("京东返回登录页面", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: JD_SUGGESTION });
    }
    if ([401, 403, 429].includes(resp.status)) {
      throw new AccessBlockedError(`京东返回限流或拒绝访问（HTTP ${resp.status}）`, { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: JD_SUGGESTION });
    }
  }

  async _fetchPrices(skus) {
    const result = {};
    try {
      const ids = skus.slice(0, 20).map((sku) => `J_${sku}`).join(",");
      const resp = await httpGet(`https://p.3.cn/prices/mgets?skuIds=${ids}&type=1`, {
        timeoutSec: Math.min(2.5, this.timeout), cookie: this.cookie, minInterval: 600, headers: { Referer: "https://item.jd.com/" },
      });
      const payload = JSON.parse(resp.text);
      if (Array.isArray(payload)) {
        payload.forEach((item, i) => {
          const price = String(item.p || "").trim();
          if (price && price !== "-1" && skus[i]) result[skus[i]] = price;
        });
      }
    } catch { /* 忽略补价失败 */ }
    return result;
  }
}

// ----------------------------- 淘宝 -----------------------------
const TB_SUGGESTION = "淘宝搜索需要登录并校验 x5sec / sign；请在「平台登录」中打开淘宝官方登录页，登录后粘贴 Cookie 保存；或使用演示模式。请勿绕过验证码或高频抓取。";
const TB_RAW_TITLE_RE = /"raw_title"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
const TB_VIEW_PRICE_RE = /"view_price"\s*:\s*"([^"]+)"/;
const TB_VIEW_SALES_RE = /"view_sales"\s*:\s*"([^"]+)"/;
const TB_NICK_RE = /"nick"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const TB_DETAIL_RE = /"detail_url"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const TB_NID_RE = /"(?:nid|item_id|itemId)"\s*:\s*"?(\d+)"?/;
const TB_BLOCK_MARKERS = ["login.taobao.com", "亲，请登录", "x5sec", "punish", "baxia", "captcha", "滑动验证", "验证码"];

function tbRecord(title, price, sales, nick, detailUrl, nid) {
  title = String(title || "").trim();
  if (!title) return null;
  let url = String(detailUrl || "").trim();
  if (url.startsWith("//")) url = `https:${url}`;
  if (!url.startsWith("http") && nid) url = `https://item.taobao.com/item.htm?id=${nid}`;
  if (!url.startsWith("http")) return null;
  return {
    platform: "taobao", title, price, original_price: null, sales: sales || 0, sales_basis: "销量", rating: null,
    shop: String(nick || "").trim() || "淘宝店铺", url, item_id: nid || null, origin: "live", category: "精选好物",
  };
}

function parseTaobaoFromPageConfig(html) {
  const config = extractBalancedJson(html, "g_page_config");
  if (!config || typeof config !== "object") return [];
  const auctions = config?.mods?.itemlist?.data?.auctions;
  if (!Array.isArray(auctions)) return [];
  const records = [];
  for (const item of auctions) {
    if (!item || typeof item !== "object") continue;
    const nid = String(item.nid ?? item.item_id ?? item.itemId ?? "");
    const raw = tbRecord(
      String(item.raw_title ?? item.title ?? ""), String(item.view_price ?? item.price ?? ""),
      String(item.view_sales ?? item.realSales ?? ""), String(item.nick ?? item.shopName ?? ""),
      String(item.detail_url ?? ""), nid,
    );
    if (raw) records.push(raw);
  }
  return records;
}

function parseTaobaoFromPairs(html) {
  const records = [];
  const matches = [];
  let m;
  TB_RAW_TITLE_RE.lastIndex = 0;
  while ((m = TB_RAW_TITLE_RE.exec(html)) !== null) matches.push({ index: m.index, end: m.index + m[0].length, title: m[1] });
  matches.forEach((match, i) => {
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : html.length;
    const windowText = html.slice(match.index, Math.min(nextStart, match.index + 6000));
    const before = html.slice(Math.max(0, match.index - 800), match.index);
    const priceMatch = TB_VIEW_PRICE_RE.exec(windowText) || TB_VIEW_PRICE_RE.exec(before);
    const salesMatch = TB_VIEW_SALES_RE.exec(windowText);
    const nickMatch = TB_NICK_RE.exec(windowText);
    const detailMatch = TB_DETAIL_RE.exec(windowText);
    const nidMatch = TB_NID_RE.exec(windowText) || TB_NID_RE.exec(before);
    const raw = tbRecord(
      decodeJsString(match.title), priceMatch ? priceMatch[1] : "", salesMatch ? salesMatch[1] : "",
      nickMatch ? decodeJsString(nickMatch[1]) : "", detailMatch ? decodeJsString(detailMatch[1]) : "",
      nidMatch ? nidMatch[1] : "",
    );
    if (raw) records.push(raw);
  });
  return records;
}

export function parseTaobaoSearchHtml(html) {
  const records = parseTaobaoFromPageConfig(html).length ? parseTaobaoFromPageConfig(html) : parseTaobaoFromPairs(html);
  const deduped = [];
  const seen = new Set();
  for (const record of records) {
    const key = record.item_id || record.url;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(record);
  }
  return deduped;
}

class TaobaoAdapter {
  constructor({ limit = 12, pages = 1, timeout = 6, cookie = "" } = {}) {
    this.limit = Math.max(1, Number(limit) || 12);
    this.pages = Math.max(1, Number(pages) || 1);
    this.timeout = Number(timeout) || 6;
    this.cookie = cookie || "";
    this.platform = "taobao";
    this.label = "淘宝";
  }

  async search(keyword) {
    const records = [];
    const seen = new Set();
    let lastResp = null;
    for (let page = 0; page < this.pages; page += 1) {
      const query = new URLSearchParams({ q: keyword, s: String(page * 44) });
      const resp = await httpGet(`https://s.taobao.com/search?${query}`, {
        timeoutSec: this.timeout, cookie: this.cookie, minInterval: 800,
        headers: { "User-Agent": pickDesktopUa(), Referer: "https://www.taobao.com/" },
      });
      lastResp = resp;
      const items = parseTaobaoSearchHtml(resp.text);
      if (!items.length) this._raiseForEmpty(resp);
      for (const item of items) {
        const key = item.item_id || item.url;
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(item);
        if (records.length >= this.limit) break;
      }
      if (records.length >= this.limit) break;
    }
    if (!records.length && lastResp) this._raiseForEmpty(lastResp);
    return records.slice(0, this.limit);
  }

  _raiseForEmpty(resp) {
    const finalUrl = (resp.finalUrl || "").toLowerCase();
    const html = resp.text || "";
    if ([401, 403, 429].includes(resp.status) || ["login.taobao", "login.m.taobao", "punish", "sec.taobao"].some((x) => finalUrl.includes(x))) {
      throw new AccessBlockedError("淘宝要求登录或触发安全验证", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: TB_SUGGESTION });
    }
    if (TB_BLOCK_MARKERS.some((marker) => html.includes(marker))) {
      throw new AccessBlockedError("搜索页返回登录提示或安全验证（x5sec / login）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: TB_SUGGESTION });
    }
    throw new EmptyResultError("淘宝搜索页可访问，但未解析到内嵌商品数据（可能为动态渲染或页面改版）", {
      httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: "淘宝结果依赖登录态与动态接口；可使用演示模式查看数据。",
    });
  }
}

// ----------------------------- 拼多多 -----------------------------
const PDD_SUGGESTION = "拼多多搜索依赖登录态与 anti_content 签名；请在「平台登录」中打开拼多多官方登录页，登录后粘贴 Cookie 保存；或使用演示模式。请勿绕过验证码或高频抓取。";
const PDD_GOODS_NAME_RE = /"goodsName"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
const PDD_GOODS_ID_RE = /"goodsId"\s*:\s*"?(\d+)"?/;
const PDD_PRICE_RE = /"(?:minGroupPrice|min_group_price|groupPrice|price|normalPrice|normal_price)"\s*:\s*"?([\d.]+)"?/;
const PDD_SALES_RE = /"(?:salesTip|sales_tip|sales)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const PDD_MALL_RE = /"(?:mallName|mall_name|shopName|shop_name)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const PDD_LOGIN_MARKERS = ["手机登录", "扫码登录", "platform-login", "login.html", "请先登录", "验证码登录"];
const PDD_TITLE_KEYS = ["goodsName", "goods_name", "shortName", "short_name", "goodsTitle", "title"];
const PDD_ID_KEYS = ["goodsId", "goods_id", "goodsID"];
const PDD_PRICE_KEYS = ["minGroupPrice", "min_group_price", "groupPrice", "group_price", "minOnSaleGroupPrice", "min_on_sale_group_price", "normalPrice", "normal_price", "price", "soldPrice"];
const PDD_SALES_KEYS = ["salesTip", "sales_tip", "sales", "cnt"];
const PDD_SHOP_KEYS = ["mallName", "mall_name", "shopName", "shop_name", "mall"];

function pddAsPrice(value, key) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  const text = String(value).trim().replace(/,/g, "").replace(/[¥￥]/g, "").replace(/起/g, "");
  const match = /\d+(?:\.\d+)?/.exec(text);
  if (!match) return null;
  let num = Number(match[0]);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (key.includes("_") && num >= 100) num /= 100;
  return Math.round(num * 100) / 100;
}

function pddGoodsFromDict(node) {
  let title = "";
  for (const key of PDD_TITLE_KEYS) {
    if (typeof node[key] === "string" && node[key].trim()) { title = node[key].trim(); break; }
  }
  if (!title) return null;
  let price = null;
  for (const key of PDD_PRICE_KEYS) {
    if (key in node) {
      price = pddAsPrice(node[key], key);
      if (price !== null) break;
    }
  }
  let goodsId = "";
  for (const key of PDD_ID_KEYS) {
    if (node[key] !== null && node[key] !== undefined && node[key] !== "") { goodsId = String(node[key]); break; }
  }
  if (price === null && !goodsId) return null;
  let sales = "";
  for (const key of PDD_SALES_KEYS) {
    if (node[key] !== null && node[key] !== undefined && node[key] !== "") { sales = String(node[key]); break; }
  }
  let shop = "";
  for (const key of PDD_SHOP_KEYS) {
    if (typeof node[key] === "string" && node[key].trim()) { shop = node[key].trim(); break; }
  }
  if (!goodsId) return null;
  return {
    platform: "pdd", title, price: price !== null ? price : "", original_price: null, sales: sales || 0,
    sales_basis: "销量", rating: null, shop: shop || "拼多多店铺",
    url: `https://mobile.yangkeduo.com/goods.html?goods_id=${goodsId}`, item_id: goodsId, origin: "live", category: "精选好物",
  };
}

function walkPddGoods(node, found, depth = 0) {
  if (depth > 14) return;
  if (Array.isArray(node)) {
    for (const value of node) walkPddGoods(value, found, depth + 1);
  } else if (node && typeof node === "object") {
    const record = pddGoodsFromDict(node);
    if (record) { found.push(record); return; }
    for (const value of Object.values(node)) walkPddGoods(value, found, depth + 1);
  }
}

function parsePddFromRawData(html) {
  const found = [];
  for (const marker of ["window.rawData", "rawData", "window.__INIT_DATA__", "window.__INITIAL_STATE__", "__NEXT_DATA__"]) {
    const data = extractBalancedJson(html, marker);
    if (data !== null) walkPddGoods(data, found);
  }
  return found;
}

function parsePddFromPairs(html) {
  const records = [];
  const matches = [];
  let m;
  PDD_GOODS_NAME_RE.lastIndex = 0;
  while ((m = PDD_GOODS_NAME_RE.exec(html)) !== null) matches.push({ index: m.index, end: m.index + m[0].length, name: m[1] });
  matches.forEach((match, i) => {
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : html.length;
    const windowText = html.slice(match.index, Math.min(nextStart, match.index + 5000));
    const before = html.slice(Math.max(0, match.index - 1500), match.index);
    const scope = !PDD_GOODS_ID_RE.test(windowText) ? before + windowText : windowText;
    const idMatch = PDD_GOODS_ID_RE.exec(scope);
    if (!idMatch) return;
    const title = decodeJsString(match.name).trim();
    if (!title) return;
    const priceMatch = PDD_PRICE_RE.exec(windowText);
    const salesMatch = PDD_SALES_RE.exec(windowText);
    const mallMatch = PDD_MALL_RE.exec(windowText);
    const priceKeyMatch = /"((?:minGroupPrice|min_group_price|groupPrice|price|normalPrice|normal_price))"\s*:/.exec(windowText);
    const price = priceMatch ? pddAsPrice(priceMatch[1], priceKeyMatch ? priceKeyMatch[1] : "price") : "";
    records.push({
      platform: "pdd", title, price: price !== null ? price : "", original_price: null,
      sales: salesMatch ? decodeJsString(salesMatch[1]) : 0, sales_basis: "销量", rating: null,
      shop: mallMatch ? decodeJsString(mallMatch[1]) : "拼多多店铺",
      url: `https://mobile.yangkeduo.com/goods.html?goods_id=${idMatch[1]}`, item_id: idMatch[1],
      origin: "live", category: "精选好物",
    });
  });
  return records;
}

export function parsePddSearchHtml(html) {
  const raw = parsePddFromRawData(html);
  const records = raw.length ? raw : parsePddFromPairs(html);
  const deduped = [];
  const seen = new Set();
  for (const record of records) {
    const key = record.item_id || record.url;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(record);
  }
  return deduped;
}

class PDDAdapter {
  constructor({ limit = 12, pages = 1, timeout = 6, cookie = "" } = {}) {
    this.limit = Math.max(1, Number(limit) || 12);
    this.pages = Math.max(1, Number(pages) || 1);
    this.timeout = Number(timeout) || 6;
    this.cookie = cookie || "";
    this.platform = "pdd";
    this.label = "拼多多";
  }

  async search(keyword) {
    const records = [];
    const seen = new Set();
    let lastResp = null;
    for (let page = 0; page < this.pages; page += 1) {
      const query = new URLSearchParams({ search_key: keyword, page: String(page + 1), page_from: "0" });
      const resp = await httpGet(`https://mobile.yangkeduo.com/search_result.html?${query}`, {
        timeoutSec: this.timeout, cookie: this.cookie, minInterval: 800,
        headers: { "User-Agent": MOBILE_UA, Referer: "https://mobile.yangkeduo.com/" },
      });
      lastResp = resp;
      const items = parsePddSearchHtml(resp.text);
      if (!items.length) this._raiseForEmpty(resp);
      for (const item of items) {
        const key = item.item_id || item.url;
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(item);
        if (records.length >= this.limit) break;
      }
      if (records.length >= this.limit) break;
    }
    if (!records.length && lastResp) this._raiseForEmpty(lastResp);
    return records.slice(0, this.limit);
  }

  _raiseForEmpty(resp) {
    const finalUrl = (resp.finalUrl || "").toLowerCase();
    const html = resp.text || "";
    if ([401, 403, 429].includes(resp.status) || ["login.html", "login", "verify"].some((x) => finalUrl.includes(x))) {
      throw new AccessBlockedError("拼多多要求登录后访问搜索页", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: PDD_SUGGESTION });
    }
    if (html.includes("<title>登录</title>") || PDD_LOGIN_MARKERS.filter((marker) => html.includes(marker)).length >= 2) {
      throw new AccessBlockedError("拼多多搜索返回登录页（需要登录态与 anti_content 签名）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: PDD_SUGGESTION });
    }
    if (html.length > 5000 && (html.includes("login.html") || html.includes("__NEXT_DATA__") || html.includes('id="main"'))) {
      throw new AccessBlockedError("仅返回前端渲染壳，未包含商品数据（需登录态与 anti_content 签名）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: PDD_SUGGESTION });
    }
    throw new EmptyResultError("页面可访问，但未解析到内嵌商品数据（页面结构可能已更新）", {
      httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: "可尝试提供合规登录 Cookie，或使用演示模式查看数据。",
    });
  }
}

// ----------------------------- 抖音 -----------------------------
const DY_SUGGESTION = "抖音商城搜索依赖登录态与 a_bogus / msToken 签名；请在「平台登录」中打开抖音官方登录页，登录后粘贴 Cookie 保存；或使用演示模式。请勿绕过验证码或高频抓取。";
const DY_TITLE_KEYS = ["goods_name", "product_name", "goods_title", "goodsName", "productName"];
const DY_ID_KEYS = ["product_id", "promotion_id", "goods_id", "productId", "promotionId", "goodsId"];
const DY_PRICE_KEYS = ["price_str", "format_price", "min_price", "promotion_price", "discount_price", "price", "market_price"];
const DY_FEN_KEYS = new Set(["min_price", "promotion_price", "discount_price", "price", "market_price"]);
const DY_SALES_KEYS = ["sales", "sold_count", "sales_count", "sold_num", "sell_num"];
const DY_SHOP_KEYS = ["shop_name", "seller_name", "mall_name", "store_name", "shopName"];
const DY_RENDER_DATA_RE = /<script[^>]*id=["']RENDER_DATA["'][^>]*>([\s\S]*?)<\/script>/i;
const DY_PAIR_TITLE_RE = /"(?:goods_name|product_name|goods_title)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
const DY_PAIR_ID_RE = /"(?:product_id|promotion_id|goods_id)"\s*:\s*"?([0-9A-Za-z_-]+)"?/;
const DY_PAIR_PRICE_RE = /"(price_str|format_price|min_price|promotion_price|discount_price|price)"\s*:\s*"?([\d.]+)"?/;
const DY_PAIR_SALES_RE = /"(?:sales|sold_count|sales_count|sold_num)"\s*:\s*"?([^",}]+)"?/;
const DY_PAIR_SHOP_RE = /"(?:shop_name|seller_name|mall_name|store_name)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const DY_LOGIN_MARKERS = ["扫码登录", "手机号登录", "验证码登录", "请先登录", "登录后查看", "登录后购买"];
const DY_JS_CHALLENGE_MARKERS = ["_$jsvmprt", "byted_acrawler", "secsdk-captcha", "baxia-dialog"];
const DY_SHELL_MARKERS = ["ecom-xiaodian-cdn", "xiaodian-archive", "haohuo.jinritemai.com", "douyinstatic"];

function dyAsPrice(value, key) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  const text = String(value).trim().replace(/,/g, "").replace(/[¥￥]/g, "").replace(/起/g, "");
  const match = /\d+(?:\.\d+)?/.exec(text);
  if (!match) return null;
  let num = Number(match[0]);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (DY_FEN_KEYS.has(key) && !match[0].includes(".") && num >= 100) num /= 100;
  return Math.round(num * 100) / 100;
}

function dyMakeRecord(title, price, sales, shop, itemId) {
  title = String(title || "").trim();
  itemId = String(itemId || "").trim();
  if (!title || !itemId) return null;
  return {
    platform: "douyin", title, price: price !== null && price !== undefined && price !== "" ? price : "", original_price: null,
    sales: sales !== null && sales !== undefined && sales !== "" ? sales : 0, sales_basis: "销量", rating: null,
    shop: String(shop || "").trim() || "抖音商城店铺",
    url: `https://haohuo.jinritemai.com/views/product/item2?id=${itemId}`, item_id: itemId, origin: "live", category: "精选好物",
  };
}

function dyGoodsFromDict(node) {
  let title = "";
  for (const key of DY_TITLE_KEYS) {
    if (typeof node[key] === "string" && node[key].trim()) { title = node[key].trim(); break; }
  }
  if (!title) return null;
  let itemId = "";
  for (const key of DY_ID_KEYS) {
    if (node[key] !== null && node[key] !== undefined && node[key] !== "") { itemId = String(node[key]); break; }
  }
  if (!itemId) return null;
  let price = null;
  for (const key of DY_PRICE_KEYS) {
    if (key in node) {
      price = dyAsPrice(node[key], key);
      if (price !== null) break;
    }
  }
  let sales = "";
  for (const key of DY_SALES_KEYS) {
    if (node[key] !== null && node[key] !== undefined && node[key] !== "") { sales = node[key]; break; }
  }
  let shop = "";
  for (const key of DY_SHOP_KEYS) {
    if (typeof node[key] === "string" && node[key].trim()) { shop = node[key].trim(); break; }
  }
  return dyMakeRecord(title, price !== null ? price : "", sales, shop, itemId);
}

function walkDyGoods(node, found, depth = 0) {
  if (depth > 14) return;
  if (Array.isArray(node)) {
    for (const value of node) walkDyGoods(value, found, depth + 1);
  } else if (node && typeof node === "object") {
    const record = dyGoodsFromDict(node);
    if (record) { found.push(record); return; }
    for (const value of Object.values(node)) walkDyGoods(value, found, depth + 1);
  }
}

function parseDyFromRenderData(html) {
  const match = DY_RENDER_DATA_RE.exec(html);
  if (!match) return [];
  const raw = match[1].trim();
  for (const candidate of [raw, decodeURIComponent(raw)]) {
    try {
      const payload = JSON.parse(candidate);
      const found = [];
      walkDyGoods(payload, found);
      if (found.length) return found;
    } catch { /* try next */ }
  }
  return [];
}

function parseDyFromEmbeddedJson(html) {
  const found = parseDyFromRenderData(html);
  if (found.length) return found;
  for (const marker of ["window._ROUTER_DATA", "window.__INITIAL_STATE__", "window.__INIT_DATA__", "window.rawData", "__NEXT_DATA__"]) {
    const payload = extractBalancedJson(html, marker);
    if (payload !== null) walkDyGoods(payload, found);
  }
  return found;
}

function parseDyFromPairs(html) {
  const records = [];
  const matches = [];
  let m;
  DY_PAIR_TITLE_RE.lastIndex = 0;
  while ((m = DY_PAIR_TITLE_RE.exec(html)) !== null) matches.push({ index: m.index, end: m.index + m[0].length, title: m[1] });
  matches.forEach((match, i) => {
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : html.length;
    const windowText = html.slice(match.index, Math.min(nextStart, match.index + 5000));
    const before = html.slice(Math.max(0, match.index - 800), match.index);
    const idMatch = DY_PAIR_ID_RE.exec(windowText) || DY_PAIR_ID_RE.exec(before);
    if (!idMatch) return;
    const priceMatch = DY_PAIR_PRICE_RE.exec(windowText);
    const price = priceMatch ? dyAsPrice(priceMatch[2], priceMatch[1]) : "";
    const salesMatch = DY_PAIR_SALES_RE.exec(windowText);
    const shopMatch = DY_PAIR_SHOP_RE.exec(windowText);
    const record = dyMakeRecord(
      decodeJsString(match.title), price !== null ? price : "", salesMatch ? salesMatch[1].trim() : 0,
      shopMatch ? decodeJsString(shopMatch[1]) : "", idMatch[1],
    );
    if (record) records.push(record);
  });
  return records;
}

export function parseDouyinSearchHtml(html) {
  const embedded = parseDyFromEmbeddedJson(html);
  const records = embedded.length ? embedded : parseDyFromPairs(html);
  const deduped = [];
  const seen = new Set();
  for (const record of records) {
    const key = record.item_id || record.url;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(record);
  }
  return deduped;
}

class DouyinAdapter {
  constructor({ limit = 12, pages = 1, timeout = 6, cookie = "" } = {}) {
    this.limit = Math.max(1, Number(limit) || 12);
    this.pages = Math.max(1, Number(pages) || 1);
    this.timeout = Number(timeout) || 6;
    this.cookie = cookie || "";
    this.platform = "douyin";
    this.label = "抖音";
  }

  async search(keyword) {
    const records = [];
    const seen = new Set();
    let lastResp = null;
    for (let page = 0; page < this.pages; page += 1) {
      const query = new URLSearchParams({ search_key: keyword, page: String(page + 1) });
      const resp = await httpGet(`https://haohuo.jinritemai.com/views/search/index?${query}`, {
        timeoutSec: this.timeout, cookie: this.cookie, minInterval: 800,
        headers: { "User-Agent": MOBILE_UA, Referer: "https://haohuo.jinritemai.com/" },
      });
      lastResp = resp;
      const items = parseDouyinSearchHtml(resp.text);
      if (!items.length) this._raiseForEmpty(resp);
      for (const item of items) {
        const key = item.item_id || item.url;
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(item);
        if (records.length >= this.limit) break;
      }
      if (records.length >= this.limit) break;
    }
    if (!records.length && lastResp) this._raiseForEmpty(lastResp);
    return records.slice(0, this.limit);
  }

  _raiseForEmpty(resp) {
    const finalUrl = (resp.finalUrl || "").toLowerCase();
    const html = resp.text || "";
    if ([401, 403, 429].includes(resp.status) || ["login", "passport", "verify", "captcha"].some((x) => finalUrl.includes(x))) {
      throw new AccessBlockedError("抖音要求登录或触发安全验证后才能查看搜索结果", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: DY_SUGGESTION });
    }
    if (DY_JS_CHALLENGE_MARKERS.some((marker) => html.includes(marker))) {
      throw new AccessBlockedError("抖音返回反爬 JS 挑战页面，未包含商品数据（需登录态与 a_bogus / msToken 签名）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: DY_SUGGESTION });
    }
    if (DY_LOGIN_MARKERS.filter((marker) => html.includes(marker)).length >= 2 || html.includes("<title>登录</title>")) {
      throw new AccessBlockedError("抖音搜索返回登录页（需要登录态与接口签名）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: DY_SUGGESTION });
    }
    if (html.includes('id="app"') && DY_SHELL_MARKERS.some((marker) => html.includes(marker))) {
      throw new AccessBlockedError("仅返回前端渲染壳，未包含商品数据（需登录态与接口签名）", { httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: DY_SUGGESTION });
    }
    throw new EmptyResultError("抖音搜索页可访问，但未解析到内嵌商品数据（页面结构可能已更新）", {
      httpStatus: resp.status, finalUrl: resp.finalUrl, suggestion: "可尝试提供合规登录 Cookie，或使用演示模式查看数据。",
    });
  }
}

export const LIVE_ADAPTERS = {
  jd: JDAdapter,
  taobao: TaobaoAdapter,
  pdd: PDDAdapter,
  douyin: DouyinAdapter,
};

export const ADAPTER_SUGGESTIONS = {
  jd: JD_SUGGESTION,
  taobao: TB_SUGGESTION,
  pdd: PDD_SUGGESTION,
  douyin: DY_SUGGESTION,
};
