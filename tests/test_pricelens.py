"""竞价 PriceLens 核心逻辑测试（仅使用标准库 unittest，不依赖网络）。"""

from __future__ import annotations

import json
import unittest
from urllib.parse import quote

from pricelens.adapters.douyin import parse_douyin_search_html
from pricelens.adapters.jd import parse_jd_search_html
from pricelens.adapters.pdd import parse_pdd_search_html
from pricelens.adapters.taobao import parse_taobao_search_html
from pricelens.cleaner import clean_records, parse_price, parse_rating, parse_sales, title_key
from pricelens.exporter import build_csv_text
from pricelens.pipeline import collect
from pricelens.web import _validate_job_payload, build_bootstrap


class CleanerParserTests(unittest.TestCase):
    def test_parse_price(self) -> None:
        self.assertEqual(parse_price("¥1,299.00"), 1299.0)
        self.assertEqual(parse_price("券后价 ¥59.90"), 59.9)
        self.assertEqual(parse_price("88元"), 88.0)
        self.assertEqual(parse_price(129), 129.0)
        self.assertEqual(parse_price("1.2万"), 12000.0)
        self.assertIsNone(parse_price("暂无报价"))
        self.assertIsNone(parse_price(0))
        self.assertIsNone(parse_price(None))

    def test_parse_sales(self) -> None:
        self.assertEqual(parse_sales("2.3万+"), 23000)
        self.assertEqual(parse_sales("已拼10万+件"), 100000)
        self.assertEqual(parse_sales("5,800+人付款"), 5800)
        self.assertEqual(parse_sales(32000), 32000)
        self.assertEqual(parse_sales("暂无"), 0)

    def test_parse_rating(self) -> None:
        self.assertEqual(parse_rating("4.9分"), 4.9)
        self.assertEqual(parse_rating("98%好评"), 4.9)
        self.assertEqual(parse_rating(4.7), 4.7)
        self.assertEqual(parse_rating("4.8"), 4.8)
        self.assertIsNone(parse_rating("暂无评分"))
        self.assertIsNone(parse_rating("9.9"))

    def test_title_key_removes_marketing_noise(self) -> None:
        base = "墨羽 Buds S 真无线蓝牙耳机 半入耳式 通话降噪 低延迟 学生党"
        noisy = "【正品保证】墨羽 Buds S 真无线蓝牙耳机 半入耳式 通话降噪 低延迟 学生党 官方正品"
        self.assertEqual(title_key(base), title_key(noisy))
        self.assertNotEqual(title_key("墨羽 Buds S 真无线蓝牙耳机"), title_key("墨羽 Max 头戴式蓝牙耳机"))

    def test_clean_records_dedupes_and_keeps_cross_platform(self) -> None:
        raw = [
            {"platform": "京东", "title": "声屿 Air 测试蓝牙耳机 主动降噪", "price": "¥129.00", "sales": "1.2万+", "rating": "4.8分", "shop": "声屿京东自营旗舰店", "url": "https://search.jd.com/Search?keyword=test", "item_id": "A1", "origin": "demo"},
            {"platform": "拼多多", "title": "声屿 Air 测试蓝牙耳机 主动降噪", "price": "99.00元", "sales": "2.1万+", "rating": "92%好评", "shop": "声屿官方旗舰店", "url": "https://mobile.yangkeduo.com/search_result.html?search_key=test", "item_id": "B1", "origin": "demo"},
            {"platform": "京东", "title": "声屿 Air 测试蓝牙耳机 主动降噪", "price": "125.00", "sales": "1.2万+", "rating": "4.8", "shop": "声屿京东自营旗舰店", "url": "https://search.jd.com/Search?keyword=test", "item_id": "A1", "origin": "demo"},
            {"platform": "京东", "title": "【正品保证】声屿 Air 测试蓝牙耳机 主动降噪 官方正品", "price": "125.00元", "sales": "1.2万+", "rating": "4.8", "shop": "声屿京东自营旗舰店", "url": "https://search.jd.com/Search?keyword=test", "origin": "demo"},
            {"platform": "京东", "title": "无效报价耳机", "price": "暂无报价", "sales": "100", "rating": "4.5", "shop": "店铺", "url": "https://search.jd.com/Search?keyword=test", "item_id": "A2"},
            {"platform": "拼多多", "title": "", "price": "39.90", "sales": "10万+", "rating": "4.6", "shop": "店铺", "url": "https://mobile.yangkeduo.com/search_result.html?search_key=test", "item_id": "B2"},
        ]
        result = clean_records(raw)
        report = result["report"]
        products = result["products"]
        self.assertEqual(report["raw_count"], 6)
        self.assertEqual(report["final_count"], 2)
        self.assertEqual(report["invalid_count"], 2)
        self.assertEqual(report["duplicate_count"], 2)
        by_platform = {p["platform"]: p for p in products}
        # 同平台重复记录采纳更低到手价；跨平台同款不去重
        self.assertEqual(by_platform["jd"]["price"], 125.0)
        self.assertEqual(by_platform["pdd"]["price"], 99.0)
        self.assertEqual(by_platform["pdd"]["rating"], 4.6)


class AdapterParserTests(unittest.TestCase):
    def test_parse_jd_search_html(self) -> None:
        html = """
        <ul><li class="gl-item" data-sku="100012345678">
          <div class="p-name p-name-type-2"><em>测试降噪蓝牙耳机 长续航</em></div>
          <div class="p-price"><i data-price="199.00"></i></div>
          <div class="p-shop"><a href="#">测试数码专营店</a></div>
          <div class="p-commit"><strong>2.3万+</strong></div>
        </li></ul>
        """
        items = parse_jd_search_html(html)
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item["platform"], "jd")
        self.assertEqual(item["item_id"], "100012345678")
        self.assertIn("测试降噪蓝牙耳机", item["title"])
        self.assertEqual(item["price"], "199.00")
        self.assertEqual(item["shop"], "测试数码专营店")
        self.assertEqual(item["url"], "https://item.jd.com/100012345678.html")

    def test_parse_taobao_search_html(self) -> None:
        html = (
            '<script>window.g_page_config = {"mods":{"itemlist":{"data":{"auctions":['
            '{"raw_title":"测试复古蓝牙耳机","view_price":"159.00","view_sales":"1.2万+人付款",'
            '"nick":"测试旗舰店","detail_url":"//item.taobao.com/item.htm?id=778899","nid":"778899"}'
            ']}}}};</script>'
        )
        items = parse_taobao_search_html(html)
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item["platform"], "taobao")
        self.assertEqual(item["title"], "测试复古蓝牙耳机")
        self.assertEqual(item["price"], "159.00")
        self.assertEqual(item["item_id"], "778899")
        self.assertEqual(item["shop"], "测试旗舰店")
        self.assertTrue(item["url"].startswith("https://item.taobao.com/"))

    def test_parse_pdd_search_html(self) -> None:
        html = (
            '<script>window.rawData = {"goods_list":[{'
            '"goodsName":"测试无线蓝牙耳机","goodsId":66778899,"minGroupPrice":"59.90",'
            '"salesTip":"已拼10万+件","mallName":"测试官方旗舰店"}],'
            '"other":{"goodsName":"测试无线蓝牙耳机","goodsId":66778899,"price":"59.90"}};</script>'
        )
        items = parse_pdd_search_html(html)
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item["platform"], "pdd")
        self.assertEqual(item["title"], "测试无线蓝牙耳机")
        self.assertEqual(item["item_id"], "66778899")
        self.assertEqual(item["price"], 59.9)
        self.assertEqual(item["sales"], "已拼10万+件")
        self.assertEqual(item["url"], "https://mobile.yangkeduo.com/goods.html?goods_id=66778899")

    def test_parse_douyin_search_html(self) -> None:
        html = (
            '<script>window._ROUTER_DATA = {"data":{"goods_list":[{'
            '"product_id":"3712345678901234567","goods_name":"测试抖音蓝牙耳机","price":5990,'
            '"sales":12000,"shop_name":"测试抖音旗舰店"}],'
            '"other":{"product_id":"3712345678901234567","goods_name":"测试抖音蓝牙耳机","price":5990}}};</script>'
        )
        items = parse_douyin_search_html(html)
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item["platform"], "douyin")
        self.assertEqual(item["title"], "测试抖音蓝牙耳机")
        self.assertEqual(item["item_id"], "3712345678901234567")
        self.assertEqual(item["price"], 59.9)
        self.assertEqual(item["shop"], "测试抖音旗舰店")
        self.assertEqual(item["url"], "https://haohuo.jinritemai.com/views/product/item2?id=3712345678901234567")

        # RENDER_DATA（URL 编码 JSON）同样可以解析；price_str 已是元，不做分换算
        render = quote(
            json.dumps(
                {
                    "goods": [
                        {
                            "promotion_id": "3799888777666555",
                            "goods_title": "测试直播蓝牙耳机",
                            "price_str": "¥99.00",
                            "sold_count": 8000,
                            "seller_name": "测试直播店",
                        }
                    ]
                },
                ensure_ascii=False,
            )
        )
        items2 = parse_douyin_search_html(f'<script id="RENDER_DATA" type="application/json">{render}</script>')
        self.assertEqual(len(items2), 1)
        self.assertEqual(items2[0]["item_id"], "3799888777666555")
        self.assertEqual(items2[0]["price"], 99.0)
        self.assertEqual(items2[0]["shop"], "测试直播店")


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.earphones = collect("无线耳机", mode="demo")
        cls.keyboards = collect("机械键盘", mode="demo")

    def test_curated_demo_dataset(self) -> None:
        result = self.earphones
        meta = result["meta"]
        self.assertEqual(meta["mode_effective"], "demo")
        self.assertFalse(meta["is_live"])
        self.assertEqual(meta["total_raw"], 35)
        self.assertEqual(meta["total_clean"], 29)
        self.assertEqual(meta["invalid_removed"], 2)
        self.assertEqual(meta["duplicates_removed"], 4)
        self.assertTrue(meta["has_data"])
        self.assertIn("演示数据", meta["data_notice"])

        statuses = {s["platform"]: s for s in result["adapter_status"]}
        self.assertEqual([(p, statuses[p]["raw_count"], statuses[p]["clean_count"]) for p in ("jd", "taobao", "pdd", "douyin")],
                         [("jd", 10, 8), ("taobao", 8, 7), ("pdd", 9, 7), ("douyin", 8, 7)])
        self.assertTrue(all(s["status"] == "demo" and s["origin"] == "demo" for s in result["adapter_status"]))

    def test_cleaning_report_and_raw_sample(self) -> None:
        report = self.earphones["clean_report"]
        self.assertEqual(len(report["invalid_records"]), 2)
        self.assertEqual(len(report["duplicates"]), 4)
        reasons = " ".join(d["reason"] for d in report["duplicates"])
        self.assertIn("商品 ID 重复", reasons)
        self.assertIn("标题归一化", reasons)
        self.assertGreater(report["changes"]["price"], 0)
        self.assertGreater(report["changes"]["sales"], 0)
        self.assertGreater(report["changes"]["rating"], 0)

        raw_sample = self.earphones["raw_sample"]
        self.assertEqual(len(raw_sample), 16)
        self.assertTrue(any(isinstance(item["price"], str) and "¥" in item["price"] or "￥" in item["price"] or "元" in item["price"] for item in raw_sample))
        self.assertTrue(any("%好评" in str(item["rating"]) or "万" in str(item["sales"]) for item in raw_sample))

    def test_products_sorted_price_ascending_with_origin(self) -> None:
        products = self.earphones["products"]
        prices = [p["price"] for p in products]
        self.assertEqual(prices, sorted(prices))
        self.assertEqual([p["rank"] for p in products], list(range(1, len(products) + 1)))
        for product in products:
            self.assertEqual(product["origin"], "demo")
            self.assertEqual(product["history_source"], "demo_model")
            self.assertLessEqual(product["low_30d"], product["price"])
            self.assertGreaterEqual(product["high_30d"], product["price"])
            self.assertGreaterEqual(product["value_score"], 0)
            self.assertLessEqual(product["value_score"], 100)

    def test_recommendation_roles_and_model_dedup(self) -> None:
        recs = self.earphones["recommendations"]
        self.assertEqual([r["label"] for r in recs], ["性价比首选", "低价优选", "口碑之选", "销量爆款"])
        self.assertEqual(recs[0]["short_title"], "云雀 Lite")
        self.assertEqual(recs[0]["platform"], "pdd")
        self.assertAlmostEqual(recs[0]["price"], 59.9)
        self.assertAlmostEqual(recs[0]["value_score"], 78.1, places=1)
        # 抖音加入后口碑之选来自抖音（极昼 Pods ¥139.00 性价比分 72.1 高于淘宝同款）
        self.assertEqual(recs[2]["platform"], "douyin")
        self.assertEqual(recs[2]["short_title"], "极昼 Pods")
        self.assertAlmostEqual(recs[2]["price"], 139.0)
        self.assertAlmostEqual(recs[2]["value_score"], 72.1, places=1)
        rec_ids = [r["product_id"] for r in recs]
        self.assertEqual(len(rec_ids), len(set(rec_ids)))
        model_keys = [p["model_key"].lower() for p in self.earphones["products"] if p["id"] in rec_ids]
        self.assertEqual(len(model_keys), len(set(model_keys)))
        self.assertTrue(all(r["reason"] for r in recs))
        self.assertTrue(all(r["origin"] == "demo" for r in recs))

    def test_trend_and_platform_stats(self) -> None:
        trend = self.earphones["price_trend"]
        self.assertEqual(len(trend["dates"]), 30)
        self.assertEqual(len(trend["series"]), 29)
        self.assertEqual(len(trend["platform_series"]), 4)
        self.assertEqual(len(trend["default_series_ids"]), 3)
        self.assertTrue(all(len(s["values"]) == 30 for s in trend["series"]))
        self.assertTrue(all(len(s["values"]) == 30 for s in trend["platform_series"]))
        self.assertIn("演示数据", trend["trend_note"])
        self.assertEqual(sorted(trend["sources"].keys()), ["demo_model"])

        platforms = {row["platform"]: row for row in self.earphones["platform_comparison"]}
        self.assertEqual(platforms["pdd"]["count"], 7)
        self.assertEqual(platforms["douyin"]["count"], 7)
        self.assertLess(platforms["pdd"]["avg_price"], platforms["douyin"]["avg_price"])
        self.assertLess(platforms["douyin"]["avg_price"], platforms["jd"]["avg_price"])
        insights = " ".join(self.earphones["insights"])
        self.assertIn("拼多多", insights)
        self.assertIn("声屿 Air Pro", insights)
        self.assertIn("抖音", insights)

    def test_csv_export(self) -> None:
        csv_text = build_csv_text(self.earphones)
        lines = csv_text.strip().splitlines()
        self.assertEqual(len(lines), 1 + 29)
        self.assertTrue(lines[0].startswith("排名,平台,商品名称"))
        self.assertIn("云雀 Lite", csv_text)
        self.assertIn("抖音", csv_text)

    def test_generic_keyword_demo(self) -> None:
        result = self.keyboards
        meta = result["meta"]
        self.assertEqual(meta["total_raw"], 30)
        self.assertEqual(meta["total_clean"], 24)
        self.assertEqual(meta["invalid_removed"], 2)
        self.assertEqual(meta["duplicates_removed"], 4)
        self.assertEqual(len(result["products"]), 24)
        self.assertEqual(len(result["platform_comparison"]), 4)
        self.assertTrue(all(row["count"] == 6 for row in result["platform_comparison"]))
        self.assertEqual(len(result["recommendations"]), 4)
        self.assertTrue(all("机械键盘" in p["title"] for p in result["products"]))
        self.assertEqual(len(result["price_trend"]["series"]), 24)

    def test_alternate_sort_value(self) -> None:
        result = collect("无线耳机", mode="demo", sort="value")
        scores = [p["value_score"] for p in result["products"]]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertEqual(result["meta"]["sort"], "value")
        self.assertEqual(result["meta"]["sort_label"], "性价比从高到低")
        # 排序不改变推荐位选择
        self.assertEqual(result["recommendations"][0]["short_title"], "云雀 Lite")

    def test_bootstrap_and_job_validation(self) -> None:
        boot = build_bootstrap()
        self.assertEqual(boot["example"]["keyword"], "无线耳机")
        self.assertEqual(boot["example"]["result"]["meta"]["total_clean"], 29)
        self.assertEqual(len(boot["quick_keywords"]), 5)
        self.assertEqual(boot["options"]["default_mode"], "auto")
        self.assertEqual([p["id"] for p in boot["options"]["platforms"]], ["jd", "taobao", "pdd", "douyin"])

        data, error = _validate_job_payload({"keyword": "  机械键盘  ", "platforms": ["pdd", "jd", "pdd"], "mode": "auto"})
        self.assertIsNone(error)
        self.assertEqual(data["keyword"], "机械键盘")
        self.assertEqual(data["platforms"], ["jd", "pdd"])
        self.assertEqual(data["limit"], 12)
        self.assertEqual(data["sort"], "price")

        data, error = _validate_job_payload({"keyword": "无线耳机", "platforms": ["douyin", "jd"]})
        self.assertIsNone(error)
        self.assertEqual(data["platforms"], ["jd", "douyin"])

        data, error = _validate_job_payload({
            "keyword": "无线耳机",
            "platforms": ["jd"],
            "cookies": {"jd": " a=1 ", "douyin": "", "evil": "x", "taobao": 123},
        })
        self.assertIsNone(error)
        self.assertEqual(data["cookies"], {"jd": "a=1"})

        self.assertIsNotNone(_validate_job_payload({"keyword": " ", "platforms": ["jd"]})[1])
        self.assertIsNotNone(_validate_job_payload({"keyword": "x" * 41, "platforms": ["jd"]})[1])
        self.assertIsNotNone(_validate_job_payload({"keyword": "耳机", "platforms": []})[1])
        self.assertIsNotNone(_validate_job_payload({"keyword": "耳机", "platforms": ["jd"], "mode": "fast"})[1])
        self.assertIsNotNone(_validate_job_payload({"keyword": "耳机", "platforms": ["foo"]})[1])


if __name__ == "__main__":
    unittest.main()
