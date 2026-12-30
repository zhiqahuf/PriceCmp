import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  parseDouyinSearchHtml, parseJdSearchHtml, parsePddSearchHtml, parseTaobaoSearchHtml,
} from "../lib/adapters.mjs";
import { cleanRecords, parsePrice, parseRating, parseSales } from "../lib/cleaner.mjs";
import { collect } from "../lib/pipeline.mjs";
import { buildBootstrap, startServer, validateJobPayload } from "../server.mjs";

test("cleaner parses dirty formats", () => {
  assert.equal(parsePrice("¥1,299.00"), 1299.0);
  assert.equal(parsePrice("券后价 ¥59.90"), 59.9);
  assert.equal(parseSales("2.3万+"), 23000);
  assert.equal(parseRating("98%好评"), 4.9);
  assert.equal(parseRating("9.9"), null);

  const cleaned = cleanRecords([
    { platform: "京东", title: "声屿 Air 测试蓝牙耳机 主动降噪", price: "¥129.00", sales: "1.2万+", rating: "4.8分", shop: "测试店", url: "https://search.jd.com/Search?keyword=test", item_id: "A1", origin: "demo" },
    { platform: "抖音", title: "【直播专享】声屿 Air 测试蓝牙耳机 主动降噪", price: "129.00元", sales: "1.2万+", rating: "96%好评", shop: "测试店", url: "https://www.douyin.com/search/test?type=general", item_id: "D1", origin: "demo" },
    { platform: "抖音", title: "【直播专享】声屿 Air 测试蓝牙耳机 主动降噪", price: "直播价 ¥129.00", sales: "1.2万+", rating: "96%好评", shop: "测试店", url: "https://www.douyin.com/search/test?type=general", item_id: "D2", origin: "demo" },
    { platform: "京东", title: "无效报价耳机", price: "暂无报价", sales: "100", rating: "4.5", shop: "店铺", url: "https://search.jd.com/Search?keyword=test", item_id: "A2" },
  ]);
  assert.equal(cleaned.report.final_count, 2);
  assert.equal(cleaned.report.invalid_count, 1);
  assert.equal(cleaned.report.duplicate_count, 1);
  assert.equal(cleaned.products.find((p) => p.platform === "douyin").rating, 4.8);
});

test("adapters parse embedded pages", () => {
  const jd = parseJdSearchHtml('<ul><li class="gl-item" data-sku="100012345678"><div class="p-name"><em>测试降噪蓝牙耳机 长续航</em></div><div class="p-price"><i data-price="199.00"></i></div><div class="p-shop"><a href="#">测试数码专营店</a></div><div class="p-commit"><strong>2.3万+</strong></div></li></ul>');
  assert.equal(jd.length, 1);
  assert.equal(jd[0].price, "199.00");
  assert.equal(jd[0].url, "https://item.jd.com/100012345678.html");

  const tb = parseTaobaoSearchHtml('<script>window.g_page_config = {"mods":{"itemlist":{"data":{"auctions":[{"raw_title":"测试复古蓝牙耳机","view_price":"159.00","view_sales":"1.2万+人付款","nick":"测试旗舰店","detail_url":"//item.taobao.com/item.htm?id=778899","nid":"778899"}]}}}};</script>');
  assert.equal(tb.length, 1);
  assert.equal(tb[0].item_id, "778899");

  const pdd = parsePddSearchHtml('<script>window.rawData = {"goods_list":[{"goodsName":"测试无线蓝牙耳机","goodsId":66778899,"minGroupPrice":"59.90","salesTip":"已拼10万+件","mallName":"测试官方旗舰店"}]};</script>');
  assert.equal(pdd.length, 1);
  assert.equal(pdd[0].price, 59.9);

  const dy = parseDouyinSearchHtml('<script>window._ROUTER_DATA = {"data":{"goods_list":[{"product_id":"3712345678901234567","goods_name":"测试抖音蓝牙耳机","price":5990,"sales":12000,"shop_name":"测试抖音旗舰店"}],"other":{"product_id":"3712345678901234567","goods_name":"测试抖音蓝牙耳机","price":5990}}};</script>');
  assert.equal(dy.length, 1);
  assert.equal(dy[0].platform, "douyin");
  assert.equal(dy[0].price, 59.9);
  assert.equal(dy[0].url, "https://haohuo.jinritemai.com/views/product/item2?id=3712345678901234567");
});

test("curated demo dataset matches expected counts and recommendations", async () => {
  const result = await collect("无线耳机", { mode: "demo" });
  const meta = result.meta;
  assert.equal(meta.tool, "竞价 PriceLens");
  assert.equal(meta.total_raw, 35);
  assert.equal(meta.total_clean, 29);
  assert.equal(meta.invalid_removed, 2);
  assert.equal(meta.duplicates_removed, 4);
  assert.deepEqual(meta.platforms, ["jd", "taobao", "pdd", "douyin"]);
  assert.equal(result.raw_sample.length, 16);
  assert.deepEqual(
    result.recommendations.map((r) => [r.role, r.short_title, r.platform, r.price, r.value_score]),
    [
      ["best_value", "云雀 Lite", "pdd", 59.9, 78.1],
      ["low_price", "青禾 mini", "jd", 69, 68.1],
      ["top_rated", "极昼 Pods", "douyin", 139, 72.1],
      ["best_seller", "墨羽 Buds S", "pdd", 99, 69.6],
    ],
  );
  assert.equal(result.price_trend.series.length, 29);
  assert.equal(result.price_trend.platform_series.length, 4);
  assert.deepEqual(result.products.map((p) => p.rank), Array.from({ length: 29 }, (_, i) => i + 1));
  assert.ok(result.products.every((p, i) => i === 0 || result.products[i - 1].price <= p.price));
});

test("generic keyword demo and payload validation", async () => {
  const result = await collect("机械键盘", { mode: "demo" });
  assert.equal(result.meta.total_raw, 30);
  assert.equal(result.meta.total_clean, 24);
  assert.equal(result.meta.duplicates_removed, 4);
  assert.equal(result.meta.invalid_removed, 2);
  assert.ok(result.products.every((p) => p.title.includes("机械键盘")));
  assert.equal(result.price_trend.series.length, 24);

  const ok = validateJobPayload({ keyword: "  无线耳机 ", platforms: ["douyin", "jd", "jd"], mode: "auto", cookies: { jd: " a=1 ", evil: "x", douyin: "" } });
  assert.equal(ok.error, undefined);
  assert.equal(ok.data.keyword, "无线耳机");
  assert.deepEqual(ok.data.platforms, ["jd", "douyin"]);
  assert.deepEqual(ok.data.cookies, { jd: "a=1" });
  assert.ok(validateJobPayload({ keyword: " ", platforms: ["jd"] }).error);
  assert.ok(validateJobPayload({ keyword: "耳机", platforms: [] }).error);
  assert.ok(validateJobPayload({ keyword: "耳机", platforms: ["foo"] }).error);
  assert.ok(validateJobPayload({ keyword: "耳机", platforms: ["jd"], mode: "fast" }).error);
});

let server;
let baseUrl;

before(async () => {
  server = await startServer({ host: "127.0.0.1", port: 0 });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test("http api: static, bootstrap, jobs, auth validation errors", async () => {
  const html = await (await fetch(`${baseUrl}/`)).text();
  assert.ok(html.includes("竞价"));
  assert.ok(!html.includes("view-architecture"));

  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.runtime, "nodejs");

  const boot = await (await fetch(`${baseUrl}/api/bootstrap`)).json();
  assert.equal(boot.example.result.meta.total_clean, 29);
  assert.deepEqual(boot.options.platforms.map((p) => p.id), ["jd", "taobao", "pdd", "douyin"]);
  assert.equal((await buildBootstrap()).example.keyword, "无线耳机");

  const bad = await fetch(`${baseUrl}/api/auth/validate`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: "jd", cookie: "" }),
  });
  assert.equal(bad.status, 400);

  const created = await fetch(`${baseUrl}/api/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keyword: "无线耳机", platforms: ["jd", "taobao", "pdd", "douyin"], mode: "demo", limit: 12, sort: "price" }),
  });
  assert.equal(created.status, 202);
  const { job_id: jobId } = await created.json();
  let snapshot;
  for (let i = 0; i < 60; i += 1) {
    snapshot = await (await fetch(`${baseUrl}/api/jobs/${jobId}?since=0`)).json();
    if (snapshot.status !== "running") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(snapshot.status, "done");
  assert.equal(snapshot.exit_code, 0);
  assert.equal(snapshot.result.meta.total_clean, 29);
  assert.ok(snapshot.logs.length >= 5);
  assert.equal(snapshot.cookies, undefined);
});
