// 通用小工具：时间、文本、链接、格式化。
import { createHash } from "node:crypto";
import { PLATFORM_META } from "./models.mjs";

const WS_RE = /\s+/g;
const TAG_RE = /<[^>]+>/g;
const CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\ufeff]/g;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function localOffset(date) {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

export function nowIso(date = new Date()) {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}${localOffset(date)}`
  );
}

export function nowLabel(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function last30Dates(end = new Date()) {
  const dates = [];
  const base = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    dates.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`);
  }
  return dates;
}

export function stableInt(text) {
  const hex = createHash("md5").update(String(text), "utf8").digest("hex").slice(0, 10);
  return parseInt(hex, 16);
}

export function stripHtml(value) {
  const text = String(value ?? "")
    .replace(TAG_RE, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
  return text.replace(CTRL_RE, "").replace(WS_RE, " ").trim();
}

export function collapseWs(value) {
  return String(value ?? "").replace(CTRL_RE, "").replace(WS_RE, " ").trim();
}

export function commas(intText) {
  return intText.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatPrice(price) {
  if (price === null || price === undefined) return "—";
  const fixed = Number(price).toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  return `¥${commas(intPart)}.${decPart}`;
}

export function formatSales(sales) {
  if (!sales) return "0";
  const value = Number(sales);
  if (value >= 100000000) {
    return `${(value / 100000000).toFixed(1)}亿`.replace(".0亿", "亿");
  }
  if (value >= 10000) {
    return `${(value / 10000).toFixed(1)}万`.replace(".0万", "万");
  }
  return commas(String(Math.round(value)));
}

export function formatRating(rating) {
  return rating === null || rating === undefined ? "—" : Number(rating).toFixed(1);
}

export function platformLabel(platform) {
  return (PLATFORM_META[platform] && PLATFORM_META[platform].label) || platform || "未知平台";
}

export function platformSearchUrl(platform, keyword) {
  const kw = encodeURIComponent(collapseWs(keyword));
  if (platform === "jd") return `https://search.jd.com/Search?keyword=${kw}&enc=utf-8`;
  if (platform === "taobao") return `https://s.taobao.com/search?q=${kw}`;
  if (platform === "pdd") return `https://mobile.yangkeduo.com/search_result.html?search_key=${kw}`;
  if (platform === "douyin") return `https://www.douyin.com/search/${kw}?type=general`;
  return `https://www.baidu.com/s?wd=${kw}`;
}

export function roundTo(value, digits = 2) {
  const factor = 10 ** digits;
  const n = Number(value);
  const scaled = n * factor;
  // 兼容 Python round 的常见场景：远离零方向四舍五入后按位数输出
  return Math.round((scaled + Math.sign(scaled) * 1e-9) ) / factor;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
