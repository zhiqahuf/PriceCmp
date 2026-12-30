"""领域常量与轻量数据约定。"""

from __future__ import annotations

PLATFORMS = ("jd", "taobao", "pdd", "douyin")

PLATFORM_META = {
    "jd": {
        "label": "京东",
        "en": "JD",
        "color": "#E5484D",
        "soft": "#FDECEC",
    },
    "taobao": {
        "label": "淘宝",
        "en": "Taobao",
        "color": "#E8872C",
        "soft": "#FDF1E4",
    },
    "pdd": {
        "label": "拼多多",
        "en": "Pinduoduo",
        "color": "#D6336C",
        "soft": "#FBE9F0",
    },
    "douyin": {
        "label": "抖音",
        "en": "Douyin",
        "color": "#2B3445",
        "soft": "#ECEFF4",
    },
}

PLATFORM_ALIASES = {
    "jd": "jd",
    "京东": "jd",
    "京东自营": "jd",
    "jingdong": "jd",
    "taobao": "taobao",
    "淘宝": "taobao",
    "天猫": "taobao",
    "tmall": "taobao",
    "pdd": "pdd",
    "拼多多": "pdd",
    "pinduoduo": "pdd",
    "yangkeduo": "pdd",
    "douyin": "douyin",
    "抖音": "douyin",
    "抖音商城": "douyin",
    "抖音小店": "douyin",
    "抖音电商": "douyin",
    "haohuo": "douyin",
}

MODES = ("auto", "live", "demo")
MODE_LABELS = {
    "auto": "智能模式（实时优先，被拦截自动回退演示数据）",
    "live": "仅实时模式（不加载演示数据）",
    "demo": "演示模式（使用内置样本数据）",
}

SORTS = ("price", "value", "sales", "rating")
SORT_LABELS = {
    "price": "价格从低到高",
    "value": "性价比从高到低",
    "sales": "销量从高到低",
    "rating": "店铺评分从高到低",
}

ROLE_LABELS = {
    "best_value": "性价比首选",
    "low_price": "低价优选",
    "top_rated": "口碑之选",
    "best_seller": "销量爆款",
}

VALUE_WEIGHTS = {
    "price": 0.34,
    "sales": 0.22,
    "rating": 0.26,
    "deal": 0.10,
    "low": 0.08,
}

VALUE_WEIGHT_LABELS = {
    "price": "价格竞争力",
    "sales": "销量表现",
    "rating": "店铺评分",
    "deal": "优惠力度",
    "low": "近 30 天低位",
}

# 允许作为“实时数据”展示的来源；演示数据永远带有 origin=demo 标记。
ORIGIN_LABELS = {
    "live": "实时采集",
    "demo": "演示数据",
    "fallback": "演示数据（自动回退）",
}

DATA_ORIGIN_LABELS = {
    "demo_model": "演示模型生成",
    "snapshot": "本地价格快照",
    "estimate": "参考估算",
}
