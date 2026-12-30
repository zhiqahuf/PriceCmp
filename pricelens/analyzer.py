"""性价比评分、推荐标注、平台横向对比与价格趋势组装。"""

from __future__ import annotations

import math
import statistics
from typing import Any

from .history import synthetic_history
from .models import (
    DATA_ORIGIN_LABELS,
    PLATFORM_META,
    PLATFORMS,
    ROLE_LABELS,
    SORT_LABELS,
    VALUE_WEIGHTS,
)
from .utils import format_price, format_rating, format_sales, last_30_dates, platform_label, stable_int


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _sort_key(sort: str):
    if sort == "value":
        return lambda p: (-p["value_score"], p["price"])
    if sort == "sales":
        return lambda p: (-p["sales"], p["price"])
    if sort == "rating":
        return lambda p: (-(p["rating"] if p["rating"] is not None else 0.0), p["price"])
    return lambda p: (p["price"], -p["value_score"])


def _prep_history(product: dict) -> list[float]:
    history = product.get("_history")
    if not isinstance(history, list) or len(history) < 8:
        history = synthetic_history(product["price"], stable_int(product["id"]), at_low=False)
        product["history_source"] = "estimate"
    values = [round(float(v), 2) for v in history[-30:]]
    while len(values) < 30:
        values.insert(0, values[0])
    product["_history"] = values
    return values


def _score_products(products: list[dict]) -> None:
    if not products:
        return
    min_price = min(p["price"] for p in products)
    max_sales = max(p["sales"] for p in products)
    log_max_sales = math.log1p(max_sales) if max_sales > 0 else 0.0
    median_sales = statistics.median(p["sales"] for p in products)
    avg_price = _mean([p["price"] for p in products])

    for product in products:
        history = _prep_history(product)
        low = min(history)
        high = max(history)
        price = product["price"]
        span_rel = (high - low) / low if low > 0 else 0.0
        near_low = price <= low * 1.006 and span_rel >= 0.02

        original = product.get("original_price")
        discount_pct = 0
        deal_comp = 0.0
        if original and original > price:
            discount_pct = int(round((1 - price / original) * 100))
            deal_comp = _clamp01(((original - price) / original) / 0.30)

        price_comp = _clamp01(min_price / price) if price > 0 else 0.0
        sales_comp = _clamp01(math.log1p(product["sales"]) / log_max_sales) if log_max_sales > 0 else 0.0
        rating = product.get("rating")
        # 4.2 分以下记 0 分，5.0 分记满分，放大高口碑商品的区分度
        rating_comp = _clamp01((rating - 4.2) / 0.8) if rating is not None else 0.55
        low_comp = _clamp01((high - price) / (high - low)) if high > low else 1.0

        score = 100 * (
            VALUE_WEIGHTS["price"] * price_comp
            + VALUE_WEIGHTS["sales"] * sales_comp
            + VALUE_WEIGHTS["rating"] * rating_comp
            + VALUE_WEIGHTS["deal"] * deal_comp
            + VALUE_WEIGHTS["low"] * low_comp
        )

        tags: list[dict] = []
        if near_low:
            tags.append({"type": "low", "label": "近30天低价"})
        if discount_pct >= 15:
            tags.append({"type": "discount", "label": f"直降 {discount_pct}%"})
        if rating is not None and rating >= 4.8:
            tags.append({"type": "rating", "label": f"评分 {rating:.1f}"})
        if product["sales"] >= 100_000:
            tags.append({"type": "hot", "label": "10万+ 热销"})

        product["discount_pct"] = discount_pct
        product["low_30d"] = round(low, 2)
        product["high_30d"] = round(high, 2)
        product["near_low"] = near_low
        product["value_score"] = round(score, 1)
        product["score_parts"] = {
            "price": round(price_comp, 3),
            "sales": round(sales_comp, 3),
            "rating": round(rating_comp, 3),
            "deal": round(deal_comp, 3),
            "low": round(low_comp, 3),
        }
        product["tags"] = tags
        product["recommendation"] = None
        product["_median_sales"] = median_sales
        product["_avg_price"] = avg_price


def _rec_snapshot(product: dict, role: str, reason: str) -> dict:
    return {
        "role": role,
        "label": ROLE_LABELS[role],
        "product_id": product["id"],
        "title": product["title"],
        "short_title": product["short_title"],
        "platform": product["platform"],
        "platform_label": platform_label(product["platform"]),
        "shop": product["shop"],
        "price": product["price"],
        "original_price": product["original_price"],
        "discount_pct": product["discount_pct"],
        "sales": product["sales"],
        "rating": product["rating"],
        "value_score": product["value_score"],
        "near_low": product["near_low"],
        "low_30d": product["low_30d"],
        "tags": list(product["tags"]),
        "origin": product["origin"],
        "url": product["url"],
        "reason": reason,
    }


def _select_recommendations(products: list[dict]) -> list[dict]:
    if not products:
        return []
    median_sales = products[0]["_median_sales"]
    avg_price = products[0]["_avg_price"]

    used_ids: set[str] = set()
    used_models: set[str] = set()
    chosen: dict[str, dict] = {}

    def take(role: str, candidates: list[dict], *, respect_model: bool = True) -> dict | None:
        for product in candidates:
            if product["id"] in used_ids:
                continue
            model = product["model_key"].lower()
            if respect_model and model in used_models:
                continue
            used_ids.add(product["id"])
            used_models.add(model)
            chosen[role] = product
            return product
        return None

    # 1) 性价比首选：综合分最高
    take("best_value", sorted(products, key=lambda p: (-p["value_score"], p["price"])))

    # 2) 低价优选：评分 ≥ 4.5 且销量不低于中位数的商品中，到手价最低
    eligible = [
        p
        for p in products
        if (p["rating"] is None or p["rating"] >= 4.5) and p["sales"] >= median_sales
    ]
    if not eligible:
        eligible = list(products)
    pick = take("low_price", sorted(eligible, key=lambda p: (p["price"], -p["value_score"])))
    if pick is None:
        take("low_price", sorted(eligible, key=lambda p: (p["price"], -p["value_score"])), respect_model=False)

    # 3) 口碑之选：评分最高一档中，综合性价比最高
    pick = take("top_rated", sorted(products, key=lambda p: (-(p["rating"] if p["rating"] is not None else 0.0), -p["value_score"])))
    if pick is None:
        take("top_rated", sorted(products, key=lambda p: (-(p["rating"] if p["rating"] is not None else 0.0), -p["value_score"])), respect_model=False)

    # 4) 销量爆款：销量最高
    pick = take("best_seller", sorted(products, key=lambda p: (-p["sales"], p["price"])))
    if pick is None:
        take("best_seller", sorted(products, key=lambda p: (-p["sales"], p["price"])), respect_model=False)

    items: list[dict] = []
    for role in ("best_value", "low_price", "top_rated", "best_seller"):
        product = chosen.get(role)
        if not product:
            continue
        price = product["price"]
        sales_text = format_sales(product["sales"])
        rating_text = format_rating(product["rating"])
        score_text = f"{product['value_score']:.1f}"

        if role == "best_value":
            reason = (
                f"到手价 {format_price(price)}，低于同组均价 {max(0.0, (1 - price / avg_price) * 100):.0f}%；"
                f"销量 {sales_text}、店铺评分 {rating_text}，综合性价比分 {score_text} 位列第一。"
            )
            if product["near_low"]:
                reason += "当前处于近 30 天低位。"
        elif role == "low_price":
            reason = (
                f"在店铺评分 ≥ 4.5 且销量高于中位数的商品中，到手价 {format_price(price)} 最低；"
                f"销量 {sales_text}、评分 {rating_text}。"
            )
            if product["discount_pct"] >= 15:
                reason += f"较原价低 {product['discount_pct']}%。"
        elif role == "top_rated":
            reason = f"店铺评分 {rating_text} 为同组最高，到手价 {format_price(price)}，销量 {sales_text}，性价比分 {score_text}。"
            if product["near_low"]:
                reason += "同时处于近 30 天低价。"
        else:
            reason = f"销量 {sales_text} 为同组最高，到手价 {format_price(price)}，店铺评分 {rating_text}，性价比分 {score_text}。"
            if product["near_low"]:
                reason += "当前为近 30 天低价。"

        product["recommendation"] = {"role": role, "label": ROLE_LABELS[role], "reason": reason}
        items.append(_rec_snapshot(product, role, reason))

    return items


def _platform_comparison(products: list[dict]) -> list[dict]:
    rows: list[dict] = []
    for platform in PLATFORMS:
        items = [p for p in products if p["platform"] == platform]
        if not items:
            continue
        lowest = min(items, key=lambda p: (p["price"], -p["value_score"]))
        ratings = [p["rating"] for p in items if p["rating"] is not None]
        scores = [p["value_score"] for p in items]
        best = max(items, key=lambda p: (p["value_score"], -p["price"]))
        rows.append(
            {
                "platform": platform,
                "label": platform_label(platform),
                "color": PLATFORM_META[platform]["color"],
                "count": len(items),
                "min_price": round(lowest["price"], 2),
                "avg_price": round(_mean([p["price"] for p in items]), 2),
                "median_price": round(statistics.median(p["price"] for p in items), 2),
                "max_price": round(max(p["price"] for p in items), 2),
                "avg_rating": round(_mean(ratings), 2) if ratings else None,
                "avg_score": round(_mean(scores), 1),
                "sales_total": int(sum(p["sales"] for p in items)),
                "sales_median": int(statistics.median(p["sales"] for p in items)),
                "min_product_id": lowest["id"],
                "min_product_title": lowest["title"],
                "min_product_short": lowest["short_title"],
                "top_score": round(best["value_score"], 1),
                "top_product_id": best["id"],
            }
        )
    return rows


def _stats(products: list[dict], platform_rows: list[dict]) -> dict:
    if not products:
        return {
            "item_count": 0,
            "platform_count": 0,
            "min_price": None,
            "max_price": None,
            "avg_price": None,
            "median_price": None,
            "avg_rating": None,
            "avg_score": None,
            "total_sales": 0,
            "median_sales": 0,
            "near_low_count": 0,
            "cross_platform_models": 0,
            "lowest_product_id": None,
            "lowest_product_title": None,
            "lowest_product_short": None,
            "lowest_platform": None,
        }
    lowest = min(products, key=lambda p: (p["price"], -p["value_score"]))
    ratings = [p["rating"] for p in products if p["rating"] is not None]
    prices = [p["price"] for p in products]
    scores = [p["value_score"] for p in products]
    model_platforms: dict[str, set[str]] = {}
    for product in products:
        model_platforms.setdefault(product["model_key"].lower(), set()).add(product["platform"])
    cross_models = [m for m, pset in model_platforms.items() if len(pset) >= 2]
    return {
        "item_count": len(products),
        "platform_count": len(platform_rows),
        "min_price": round(min(prices), 2),
        "max_price": round(max(prices), 2),
        "avg_price": round(_mean(prices), 2),
        "median_price": round(statistics.median(prices), 2),
        "avg_rating": round(_mean(ratings), 2) if ratings else None,
        "avg_score": round(_mean(scores), 1),
        "total_sales": int(sum(p["sales"] for p in products)),
        "median_sales": int(statistics.median(p["sales"] for p in products)),
        "near_low_count": sum(1 for p in products if p["near_low"]),
        "cross_platform_models": len(cross_models),
        "lowest_product_id": lowest["id"],
        "lowest_product_title": lowest["title"],
        "lowest_product_short": lowest["short_title"],
        "lowest_platform": lowest["platform"],
    }


def _build_insights(products: list[dict], platform_rows: list[dict], stats: dict) -> list[str]:
    insights: list[str] = []
    if not products:
        return insights

    if len(platform_rows) >= 2:
        cheapest = min(platform_rows, key=lambda r: r["avg_price"])
        gap = (1 - cheapest["avg_price"] / stats["avg_price"]) * 100 if stats["avg_price"] else 0.0
        text = (
            f"{cheapest['label']}均价 {format_price(cheapest['avg_price'])}，"
            f"低于全组均价 {max(0.0, gap):.0f}%，价格优势最明显"
        )
        rated = [r for r in platform_rows if r["avg_rating"] is not None]
        if rated:
            top_rated = max(rated, key=lambda r: r["avg_rating"])
            if top_rated["platform"] != cheapest["platform"]:
                text += f"；{top_rated['label']}平均评分 {top_rated['avg_rating']:.2f}，口碑领先"
        insights.append(text + "。")

    groups: dict[str, list[dict]] = {}
    for product in products:
        groups.setdefault(product["model_key"].lower(), []).append(product)
    spreads: list[tuple[float, int, list[dict]]] = []
    for group in groups.values():
        platforms_in = {p["platform"] for p in group}
        if len(platforms_in) >= 2:
            prices = [p["price"] for p in group]
            spreads.append((max(prices) - min(prices), len(platforms_in), group))
    if spreads:
        # 价差优先；价差相同时优先展示覆盖平台更多的型号
        spreads.sort(key=lambda item: (item[0], item[1]), reverse=True)
        spread, _, group = spreads[0]
        if spread > 0:
            by_price = sorted({p["platform"]: p for p in group}.values(), key=lambda p: p["price"])
            parts = " / ".join(f"{platform_label(p['platform'])} {format_price(p['price'])}" for p in by_price)
            insights.append(
                f"{len(spreads)} 组同型号商品跨平台在售，最大价差出现在「{by_price[0]['short_title']}」："
                f"¥{spread:.2f}（{parts}）。"
            )

    if stats["near_low_count"]:
        insights.append(
            f"{stats['item_count']} 款有效商品中有 {stats['near_low_count']} 款处于近 30 天低价，"
            "可优先关注带「近30天低价」标记的推荐位。"
        )
    return insights[:3]


def _build_trend(products: list[dict], dates: list[str], recommendations: list[dict]) -> dict:
    series: list[dict] = []
    for product in products:
        values = product.pop("_history", None)
        if not isinstance(values, list) or not values:
            values = synthetic_history(product["price"], stable_int(product["id"]), at_low=False)
            product["history_source"] = "estimate"
            values = [round(v, 2) for v in values]
        series.append(
            {
                "id": product["id"],
                "title": product["title"],
                "short_title": product["short_title"],
                "platform": product["platform"],
                "platform_label": platform_label(product["platform"]),
                "values": [round(float(v), 2) for v in values],
                "current": product["price"],
                "min": product["low_30d"],
                "max": product["high_30d"],
                "history_source": product.get("history_source") or "estimate",
                "origin": product["origin"],
            }
        )

    platform_series: list[dict] = []
    for platform in PLATFORMS:
        group = [s for s in series if s["platform"] == platform]
        if not group:
            continue
        values = [round(_mean([s["values"][i] for s in group]), 2) for i in range(30)]
        platform_series.append(
            {
                "platform": platform,
                "label": platform_label(platform),
                "values": values,
            }
        )

    if series:
        group_avg = [round(_mean([s["values"][i] for s in series]), 2) for i in range(30)]
        group_min = [round(min(s["values"][i] for s in series), 2) for i in range(30)]
    else:
        group_avg, group_min = [], []

    source_counts: dict[str, int] = {}
    for item in series:
        source_counts[item["history_source"]] = source_counts.get(item["history_source"], 0) + 1
    origins = {item["origin"] for item in series}
    if origins == {"demo"}:
        trend_note = "演示数据：30 天走势由内置价格模型生成，用于展示趋势分析能力。"
    elif origins == {"live"}:
        if set(source_counts) == {"snapshot"}:
            trend_note = "实时数据：30 天走势来自本地价格快照的逐日累积。"
        else:
            trend_note = "实时数据：优先使用本地快照，快照不足 2 天的商品以参考估算补齐。"
    else:
        trend_note = "混合数据：走势来源因商品而异，详见商品详情与采集诊断。"

    default_ids = [item["product_id"] for item in recommendations[:3]]
    if not default_ids:
        default_ids = [s["id"] for s in series[:3]]

    return {
        "dates": dates,
        "series": series,
        "platform_series": platform_series,
        "group_avg": group_avg,
        "group_min": group_min,
        "default_series_ids": default_ids,
        "sources": {k: {"count": v, "label": DATA_ORIGIN_LABELS.get(k, k)} for k, v in source_counts.items()},
        "trend_note": trend_note,
    }


def analyze(products: list[dict], *, sort: str = "price", keyword: str = "") -> dict[str, Any]:
    """对清洗后的商品做完整分析，返回可直接序列化的结果片段。"""
    sort = sort if sort in SORT_LABELS else "price"
    dates = last_30_dates()

    _score_products(products)
    recommendations = _select_recommendations(products)

    sorted_products = sorted(products, key=_sort_key(sort))
    for index, product in enumerate(sorted_products, start=1):
        product["rank"] = index

    for product in sorted_products:
        product.pop("_median_sales", None)
        product.pop("_avg_price", None)
        product.pop("_title_key", None)

    platform_rows = _platform_comparison(sorted_products)
    stats = _stats(sorted_products, platform_rows)
    insights = _build_insights(sorted_products, platform_rows, stats)
    trend = _build_trend(sorted_products, dates, recommendations)

    return {
        "products": sorted_products,
        "recommendations": recommendations,
        "platform_comparison": platform_rows,
        "price_trend": trend,
        "stats": stats,
        "insights": insights,
        "sort": sort,
        "sort_label": SORT_LABELS[sort],
    }
