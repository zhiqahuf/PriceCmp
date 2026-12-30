"""内置演示数据引擎。

说明：演示数据用于完整展示“采集 → 清洗 → 去重 → 排序 → 推荐 → 可视化”链路，
其中品牌、型号、价格、销量、评分均为合成的示例数据，不代表任何真实商品或报价。
原始记录刻意保留脏格式（¥ 符号、千分位、万+ 销量、百分比好评、营销词、重复上架、无效报价），
以便清洗与去重逻辑在初始化示例中即可被验证。
"""

from __future__ import annotations

import copy
import math
import random

from .history import synthetic_history
from .models import PLATFORM_META, PLATFORMS
from .utils import now_iso, platform_search_url, stable_int

# ---------------------------------------------------------------------------
# 精选样本：无线耳机（29 款有效商品 + 4 条重复 + 2 条无效 = 35 条原始记录）
# ---------------------------------------------------------------------------

_EARPHONE_BLUEPRINTS = [
    # ---- 京东（8 款有效） ----
    {"platform": "jd", "brand": "声屿", "model": "Air Pro", "price": 299, "list_price": 399, "sales": 32000, "rating": 4.9, "at_low": False,
     "shop": "声屿京东自营旗舰店", "title": "声屿 Air Pro 主动降噪蓝牙耳机 50dB 深度降噪 蓝牙5.4 长续航 通用苹果华为小米"},
    {"platform": "jd", "brand": "墨羽", "model": "Buds S", "price": 129, "list_price": 169, "sales": 58000, "rating": 4.7, "at_low": False,
     "shop": "墨羽数码京东自营店", "title": "墨羽 Buds S 真无线蓝牙耳机 半入耳式 通话降噪 低延迟 学生党"},
    {"platform": "jd", "brand": "听澜", "model": "Quiet", "price": 599, "list_price": 799, "sales": 8600, "rating": 4.8, "at_low": False,
     "shop": "听澜京东自营旗舰店", "title": "听澜 Quiet 头戴式主动降噪耳机 无线蓝牙 40h 续航 电脑手机通用"},
    {"platform": "jd", "brand": "云雀", "model": "Lite", "price": 89, "list_price": 129, "sales": 120000, "rating": 4.6, "at_low": True,
     "shop": "云雀数码专营店", "title": "云雀 Lite 蓝牙耳机 入耳式 运动防水 超长续航 2026 新款"},
    {"platform": "jd", "brand": "极昼", "model": "Studio", "price": 459, "list_price": 529, "sales": 12000, "rating": 4.8, "at_low": False,
     "shop": "极昼影音京东自营旗舰店", "title": "极昼 Studio 无线降噪耳机 空间音频 电竞低延迟 双设备连接"},
    {"platform": "jd", "brand": "青禾", "model": "mini", "price": 69, "list_price": 99, "sales": 75000, "rating": 4.5, "at_low": False,
     "shop": "青禾生活京东自营店", "title": "青禾 mini 睡眠蓝牙耳机 侧睡不压耳 隐形迷你 超小"},
    {"platform": "jd", "brand": "声屿", "model": "Open", "price": 269, "list_price": 329, "sales": 21000, "rating": 4.8, "at_low": False,
     "shop": "声屿京东自营旗舰店", "title": "声屿 Open 开放式蓝牙耳机 不入耳 运动跑步 挂耳式"},
    {"platform": "jd", "brand": "墨羽", "model": "Max", "price": 199, "list_price": 259, "sales": 19000, "rating": 4.6, "at_low": False,
     "shop": "墨羽数码京东自营店", "title": "墨羽 Max 头戴式蓝牙耳机 60h 续航 重低音 可折叠"},
    # ---- 淘宝（7 款有效） ----
    {"platform": "taobao", "brand": "声屿", "model": "Air Pro", "price": 319, "list_price": 399, "sales": 24000, "rating": 4.9, "at_low": False,
     "shop": "声屿官方旗舰店", "title": "声屿 Air Pro 主动降噪蓝牙耳机 50dB 深度降噪 蓝牙5.4 长续航 适用苹果华为"},
    {"platform": "taobao", "brand": "云雀", "model": "Clip", "price": 159, "list_price": 219, "sales": 43000, "rating": 4.7, "at_low": False,
     "shop": "云雀旗舰店", "title": "云雀 Clip 耳夹式蓝牙耳机 开放不入耳 久戴不痛 2026 新款"},
    {"platform": "taobao", "brand": "听澜", "model": "Air", "price": 239, "list_price": 299, "sales": 16000, "rating": 4.8, "at_low": False,
     "shop": "听澜音频旗舰店", "title": "听澜 Air 真无线蓝牙耳机 半入耳 通透模式 长续航 高音质"},
    {"platform": "taobao", "brand": "拾光", "model": "Retro", "price": 189, "list_price": 259, "sales": 9800, "rating": 4.6, "at_low": False,
     "shop": "拾光造物社", "title": "拾光 Retro 复古头戴式蓝牙耳机 潮流穿搭 无线降噪"},
    {"platform": "taobao", "brand": "青禾", "model": "kids", "price": 139, "list_price": 189, "sales": 6800, "rating": 4.7, "at_low": False,
     "shop": "青禾母婴专营店", "title": "青禾 kids 儿童蓝牙耳机 护耳音量限制 网课学习专用"},
    {"platform": "taobao", "brand": "墨羽", "model": "Sport", "price": 179, "list_price": 239, "sales": 14000, "rating": 4.6, "at_low": False,
     "shop": "墨羽运动户外店", "title": "墨羽 Sport 骨传导概念蓝牙耳机 运动跑步 防水防汗 不入耳"},
    {"platform": "taobao", "brand": "极昼", "model": "Pods", "price": 149, "list_price": 199, "sales": 39000, "rating": 4.9, "at_low": True,
     "shop": "极昼数码专营店", "title": "极昼 Pods 真无线蓝牙耳机 入耳式 游戏模式 低延迟 50ms"},
    # ---- 拼多多（7 款有效） ----
    {"platform": "pdd", "brand": "云雀", "model": "Lite", "price": 59.9, "list_price": 129, "sales": 210000, "rating": 4.5, "at_low": True,
     "shop": "云雀数码官方旗舰店", "title": "云雀 Lite 蓝牙耳机 入耳式 运动防水 超长续航 2026 新款 官方正品"},
    {"platform": "pdd", "brand": "青禾", "model": "mini", "price": 49.9, "list_price": 99, "sales": 180000, "rating": 4.3, "at_low": True,
     "shop": "青禾生活官方旗舰店", "title": "青禾 mini 睡眠蓝牙耳机 侧睡不压耳 隐形迷你 超小 2026 新款"},
    {"platform": "pdd", "brand": "声屿", "model": "Air Pro", "price": 289, "list_price": 399, "sales": 86000, "rating": 4.8, "at_low": True,
     "shop": "声屿官方旗舰店", "title": "声屿 Air Pro 主动降噪蓝牙耳机 50dB 深度降噪 蓝牙5.4 百亿补贴"},
    {"platform": "pdd", "brand": "墨羽", "model": "Buds S", "price": 99, "list_price": 169, "sales": 160000, "rating": 4.6, "at_low": True,
     "shop": "墨羽数码旗舰店", "title": "墨羽 Buds S 真无线蓝牙耳机 半入耳式 通话降噪 低延迟 学生党"},
    {"platform": "pdd", "brand": "听澜", "model": "Bass", "price": 79, "list_price": 129, "sales": 95000, "rating": 4.5, "at_low": True,
     "shop": "听澜音频旗舰店", "title": "听澜 Bass 重低音蓝牙耳机 入耳式 运动降噪 长续航"},
    {"platform": "pdd", "brand": "极昼", "model": "Air", "price": 119, "list_price": 159, "sales": 72000, "rating": 4.7, "at_low": False,
     "shop": "极昼数码旗舰店", "title": "极昼 Air 真无线蓝牙耳机 通话降噪 小巧便携 学生党"},
    {"platform": "pdd", "brand": "云雀", "model": "Open", "price": 109, "list_price": 169, "sales": 64000, "rating": 4.6, "at_low": False,
     "shop": "云雀运动官方店", "title": "云雀 Open 挂耳式蓝牙耳机 不入耳 运动跑步 2026 新款"},
    # ---- 抖音（7 款有效） ----
    {"platform": "douyin", "brand": "声屿", "model": "Air Pro", "price": 279, "list_price": 399, "sales": 26000, "rating": 4.8, "at_low": False,
     "shop": "声屿抖音官方旗舰店", "title": "声屿 Air Pro 主动降噪蓝牙耳机 50dB 深度降噪 蓝牙5.4 直播专享"},
    {"platform": "douyin", "brand": "极昼", "model": "Pods", "price": 139, "list_price": 199, "sales": 42000, "rating": 4.9, "at_low": True,
     "shop": "极昼影音抖音旗舰店", "title": "极昼 Pods 真无线蓝牙耳机 入耳式 游戏模式 低延迟 50ms 官方旗舰"},
    {"platform": "douyin", "brand": "云雀", "model": "Clip", "price": 149, "list_price": 219, "sales": 47000, "rating": 4.7, "at_low": False,
     "shop": "云雀数码抖音旗舰店", "title": "云雀 Clip 耳夹式蓝牙耳机 开放不入耳 久戴不痛 2026 新款"},
    {"platform": "douyin", "brand": "墨羽", "model": "Buds S", "price": 109, "list_price": 169, "sales": 105000, "rating": 4.6, "at_low": False,
     "shop": "墨羽数码抖音旗舰店", "title": "墨羽 Buds S 真无线蓝牙耳机 半入耳式 通话降噪 低延迟 学生党"},
    {"platform": "douyin", "brand": "听澜", "model": "Bass", "price": 89, "list_price": 129, "sales": 61000, "rating": 4.5, "at_low": False,
     "shop": "听澜音频抖音旗舰店", "title": "听澜 Bass 重低音蓝牙耳机 入耳式 运动降噪 长续航"},
    {"platform": "douyin", "brand": "拾光", "model": "Retro", "price": 179, "list_price": 259, "sales": 15000, "rating": 4.7, "at_low": False,
     "shop": "拾光造物抖音旗舰店", "title": "拾光 Retro 复古头戴式蓝牙耳机 潮流穿搭 无线降噪"},
    {"platform": "douyin", "brand": "青禾", "model": "mini", "price": 55.9, "list_price": 99, "sales": 150000, "rating": 4.4, "at_low": True,
     "shop": "青禾生活抖音旗舰店", "title": "青禾 mini 睡眠蓝牙耳机 侧睡不压耳 隐形迷你 超小 2026 新款"},
]

# ---------------------------------------------------------------------------
# 通用品类画像：让任意关键词都能得到结构合理、可用于对比的示例数据
# ---------------------------------------------------------------------------

_PROFILES = [
    {
        "tokens": ("耳机", "耳麦", "headset", "earbuds"),
        "category": "数码影音", "icon": "headphones", "anchor": 159,
        "multipliers": [0.38, 0.55, 0.78, 1.0, 1.35, 1.85, 2.6],
        "brands": ["声屿", "墨羽", "听澜", "云雀", "极昼", "青禾"],
        "models": ["Air 青春版", "Buds Pro", "Lite 轻享款", "Max 旗舰款", "Open 挂耳款", "Studio 降噪款", "Clip 耳夹款"],
        "features": ["主动降噪", "超长续航", "蓝牙5.4", "运动防水", "通话降噪", "低延迟游戏模式", "久戴不痛"],
    },
    {
        "tokens": ("键盘", "keyboard", "鼠标", "mouse"),
        "category": "数码外设", "icon": "keyboard", "anchor": 279,
        "multipliers": [0.38, 0.55, 0.8, 1.0, 1.4, 1.9, 2.7],
        "brands": ["墨轴", "星轨", "Keytron", "回声", "轴研社", "极昼"],
        "models": ["K87 机械键盘", "K98 三模键盘", "G75 客制化键盘", "K68 电竞键盘", "Air 矮轴键盘", "Pad 数字小键盘", "K104 全尺寸键盘"],
        "features": ["Gasket 结构", "热插拔轴体", "三模连接", "RGB 背光", "静音红轴", "PBT 键帽", "铝合金机身"],
    },
    {
        "tokens": ("防晒", "sun"),
        "category": "美妆个护", "icon": "sun", "anchor": 89,
        "multipliers": [0.45, 0.6, 0.78, 1.0, 1.3, 1.7, 2.2],
        "brands": ["澄夏", "青禾", "雪见", "慕光", "白露", "岛屿"],
        "models": ["清透防晒乳", "水感防晒霜", "小金瓶防晒", "物理防晒霜", "修护防晒乳", "儿童防晒霜", "素颜防晒霜"],
        "features": ["SPF50+ PA++++", "清爽不搓泥", "敏感肌可用", "防水防汗", "50ml 装", "提亮不假白", "养肤配方"],
    },
    {
        "tokens": ("咖啡", "coffee"),
        "category": "食品饮料", "icon": "coffee", "anchor": 79,
        "multipliers": [0.5, 0.65, 0.82, 1.0, 1.25, 1.6, 2.0],
        "brands": ["山丘", "晨雾", "北纬", "深巷", "木星", "烘豆研究所"],
        "models": ["中深烘咖啡豆", "耶加雪菲 SOE", "意式拼配豆", "冷萃专用豆", "挂耳咖啡礼盒", "云南小粒咖啡", "低因咖啡豆"],
        "features": ["500g 装", "新鲜烘焙", "阿拉比卡", "坚果焦糖风味", "手冲意式通用", "氮气锁鲜", "当季新豆"],
    },
    {
        "tokens": ("牙刷", "toothbrush"),
        "category": "个护家清", "icon": "toothbrush", "anchor": 199,
        "multipliers": [0.4, 0.55, 0.75, 1.0, 1.3, 1.75, 2.4],
        "brands": ["净界", "声波", "白鲸", "晨露", "云杉", "微光"],
        "models": ["声波电动牙刷", "P1 入门款", "Pro 旗舰款", "儿童电动牙刷", "便携旅行牙刷", "U 型电动牙刷", "Max 长续航款"],
        "features": ["IPX7 防水", "90 天续航", "4 种清洁模式", "杜邦软毛", "磁悬浮马达", "压力感应", "无线充电"],
    },
    {
        "tokens": ("面霜", "护肤", "精华", "口红", "面膜", "洗面奶", "香水", "粉底"),
        "category": "美妆个护", "icon": "bottle", "anchor": 129,
        "multipliers": [0.42, 0.6, 0.8, 1.0, 1.3, 1.75, 2.3],
        "brands": ["澄夏", "青禾", "雪见", "慕光", "白露", "岛屿"],
        "models": ["修护面霜", "玻尿酸精华", "氨基酸洁面", "水光面膜", "轻柔口红", "紧致眼霜", "清透防晒"],
        "features": ["温和不刺激", "敏感肌适用", "补水保湿", "清爽不黏腻", "50ml 装", "礼盒装", "2026 升级版"],
    },
    {
        "tokens": ("空气炸锅", "电饭煲", "吹风机", "吸尘器", "加湿器", "电水壶", "烤箱", "榨汁杯", "电风扇", "家电"),
        "category": "家用电器", "icon": "box", "anchor": 299,
        "multipliers": [0.42, 0.58, 0.8, 1.0, 1.32, 1.8, 2.5],
        "brands": ["云匠", "小森", "和风", "一禾", "拾光", "极简"],
        "models": ["Pro 旗舰款", "轻享版", "Max 大容量", "Mini 便携款", "智能触控款", "经典款", "升级款"],
        "features": ["智能预约", "低噪运行", "不粘涂层", "节能省电", "可视窗口", "一键自清洁", "2026 新款"],
    },
    {
        "tokens": ("跑鞋", "运动鞋", "鞋", "跑步", "瑜伽", "健身", "户外"),
        "category": "运动户外", "icon": "box", "anchor": 269,
        "multipliers": [0.42, 0.58, 0.78, 1.0, 1.3, 1.75, 2.4],
        "brands": ["野径", "风行", "踏步", "轻野", "山岚", "逐日"],
        "models": ["缓震跑鞋", "轻量训练鞋", "复古休闲鞋", "越野跑鞋", "健步鞋", "速干运动套装", "瑜伽垫"],
        "features": ["透气飞织", "回弹中底", "防滑耐磨", "轻量舒适", "2026 新品", "宽楦不挤脚", "日常通勤"],
    },
    {
        "tokens": ("手机", "充电宝", "音箱", "平板", "电脑", "显示器", "相机", "数据线", "充电器", "硬盘"),
        "category": "数码影音", "icon": "box", "anchor": 199,
        "multipliers": [0.4, 0.58, 0.8, 1.0, 1.35, 1.85, 2.5],
        "brands": ["极昼", "墨羽", "声屿", "云雀", "听澜", "青禾"],
        "models": ["Pro 旗舰款", "Air 轻享版", "Max 增强款", "Mini 便携款", "2026 新款", "Plus 全能款", "Ultra 尊享款"],
        "features": ["长续航", "快充协议", "轻薄便携", "智能兼容", "低延迟", "高刷屏", "质感金属机身"],
    },
    {
        "tokens": ("保温杯", "水杯", "杯子", "收纳", "枕头", "床垫", "台灯", "椅子", "锅", "刀具", "毛巾", "纸巾", "家居"),
        "category": "家居日用", "icon": "box", "anchor": 99,
        "multipliers": [0.45, 0.62, 0.8, 1.0, 1.28, 1.7, 2.25],
        "brands": ["一禾", "木白", "日和", "简物", "山岚", "青禾"],
        "models": ["轻享款", "Pro 升级款", "大容量款", "便携款", "礼盒装", "家用款", "2026 新款"],
        "features": ["食品级材质", "长效保温", "极简设计", "耐用易清洁", "居家必备", "轻盈便携", "多色可选"],
    },
    {
        "tokens": ("猫粮", "狗粮", "猫砂", "宠物", "猫", "狗"),
        "category": "宠物生活", "icon": "box", "anchor": 129,
        "multipliers": [0.45, 0.62, 0.8, 1.0, 1.3, 1.7, 2.2],
        "brands": ["毛球", "爪印", "小兽", "山野", "鲜食", "日和"],
        "models": ["全价成猫粮", "冻干双拼粮", "无谷猫砂", "主食罐头", "幼猫奶糕粮", "宠物零食礼盒", "益生菌猫条"],
        "features": ["高蛋白配方", "无谷低敏", "鲜肉直灌", "5kg 装", "益生菌添加", "适口性好", "营养均衡"],
    },
    {
        "tokens": ("牛奶", "零食", "坚果", "茶", "饮料", "面包", "大米", "食用油", "水果", "酸奶"),
        "category": "食品饮料", "icon": "box", "anchor": 69,
        "multipliers": [0.5, 0.65, 0.82, 1.0, 1.25, 1.6, 2.0],
        "brands": ["山丘", "北纬", "日和", "一禾", "晨雾", "鲜食"],
        "models": ["每日坚果", "纯牛奶整箱", "原叶茶包", "气泡水", "全麦面包", "当季水果礼盒", "低温酸奶"],
        "features": ["0 蔗糖", "新鲜日期", "家庭装", "独立小包装", "源头直采", "高钙高蛋白", "2026 新货"],
    },
]

_PLATFORM_PRICE_FACTOR = {"jd": 1.0, "taobao": 0.98, "pdd": 0.88, "douyin": 0.93}
_PLATFORM_RATING_ADJ = {"jd": 0.15, "taobao": 0.05, "pdd": -0.1, "douyin": 0.0}
_PLATFORM_SALES_FACTOR = {"jd": 0.95, "taobao": 0.8, "pdd": 1.55, "douyin": 1.2}
_SHOP_SUFFIXES = {
    "jd": ["京东自营旗舰店", "官方旗舰店", "数码专营店"],
    "taobao": ["官方旗舰店", "旗舰店", "品牌集合店"],
    "pdd": ["官方旗舰店", "百亿补贴店", "品牌旗舰店"],
    "douyin": ["官方旗舰店", "抖音旗舰店", "直播优选店"],
}
_GENERIC_BRANDS = ["一禾", "山岚", "日和", "简物", "青禾", "拾光"]
_GENERIC_MODELS = ["轻享款", "Pro 升级版", "Max 旗舰款", "Air 便携款", "Plus 增强款", "2026 新款", "礼盒装"]
_GENERIC_FEATURES = ["官方正品", "高性价比", "2026 新款", "品质严选", "升级材质", "轻巧便携", "家庭装"]

_ASSIGNMENTS = {
    "jd": [0, 1, 2, 3, 4, 5],
    "taobao": [0, 1, 2, 3, 4, 6],
    "pdd": [0, 1, 2, 3, 5, 6],
    "douyin": [0, 1, 2, 4, 5, 6],
}


def _half_up(value: float, digits: int = 1) -> float:
    factor = 10 ** digits
    return math.floor(value * factor + 0.5) / factor


def _attractive_price(value: float) -> float:
    price = round(value, 1)
    if price >= 50 and abs(price - round(price)) < 1e-9:
        price = round(price - 0.1, 2)
    return max(9.9, price)


def _native_id(platform: str, seed_text: str) -> str:
    h = stable_int(seed_text)
    if platform == "jd":
        return "100" + str(h % 10**9).zfill(9)
    if platform == "taobao":
        return "7" + str(h % 10**11).zfill(11)
    if platform == "douyin":
        return "37" + str(h % 10**12).zfill(12)
    return "6" + str(h % 10**8).zfill(8)


def _dirty_price(price: float, rng: random.Random) -> str:
    options = [
        f"¥{price:,.2f}",
        f"￥{price:.2f}",
        f"{price:.2f}元",
        f"券后价 ¥{price:.2f}",
    ]
    return rng.choice(options)


def _dirty_sales(sales: int, rng: random.Random, platform: str = "") -> str:
    if sales >= 10000:
        text = f"{sales / 10000:.1f}万+".replace(".0万", "万")
        if platform == "douyin":
            return rng.choice([text, text + "人付款", "已售" + text + "件"])
        return rng.choice([text, text + "人付款", "已拼" + text + "件"])
    if sales >= 1000:
        return rng.choice([f"{sales}+", f"{sales}+人付款", f"{sales}人付款"])
    return str(sales)


def _dirty_rating(rating: float, rng: random.Random) -> str:
    percent = int(round(rating * 20))
    return rng.choice([f"{rating:.1f}", f"{rating:.1f}分", f"{percent}%好评"])


def _make_raw(
    *,
    platform: str,
    title: str,
    price: float,
    list_price: float | None,
    sales: int,
    rating: float | None,
    shop: str,
    item_id: str | None,
    url_query: str,
    keyword: str,
    model_key: str,
    short_title: str,
    category: str,
    history: list[float] | None,
    rng: random.Random,
) -> dict:
    return {
        "platform": PLATFORM_META[platform]["label"],
        "title": title,
        "price": _dirty_price(price, rng),
        "original_price": (f"¥{list_price:,.0f}" if list_price else None),
        "sales": _dirty_sales(sales, rng, platform),
        "rating": (_dirty_rating(rating, rng) if rating is not None else None),
        "shop": shop,
        "url": platform_search_url(platform, url_query),
        "item_id": item_id,
        "origin": "demo",
        "category": category,
        "model_key": model_key,
        "short_title": short_title,
        "history": history,
        "history_source": "demo_model" if history else None,
        "sales_basis": "销量",
        "fetched_at": now_iso(),
    }


def _build_curated(keyword: str) -> dict[str, list[dict]]:
    by_platform: dict[str, list[dict]] = {p: [] for p in PLATFORMS}
    for bp in _EARPHONE_BLUEPRINTS:
        platform = bp["platform"]
        idx = len(by_platform[platform])
        rng = random.Random(stable_int(f"{keyword}|{platform}|{bp['model']}|{idx}"))
        short_title = f"{bp['brand']} {bp['model']}"
        model_key = short_title
        history = synthetic_history(bp["price"], stable_int(f"{keyword}|{model_key}|{platform}"), at_low=bp["at_low"])
        native = _native_id(platform, f"{keyword}|{bp['title']}|{platform}")
        raw = _make_raw(
            platform=platform,
            title=bp["title"],
            price=bp["price"],
            list_price=bp["list_price"],
            sales=bp["sales"],
            rating=bp["rating"],
            shop=bp["shop"],
            item_id=native,
            url_query=f"{keyword} {short_title}",
            keyword=keyword,
            model_key=model_key,
            short_title=short_title,
            category="数码影音",
            history=history,
            rng=rng,
        )
        by_platform[platform].append(raw)

    # 京东：同商品重复上架（无 item_id，标题带营销前缀，价格格式不同）
    jd_clean = by_platform["jd"]
    jd_target = next(r for r in jd_clean if "墨羽 Buds S" in r["title"])
    jd_dup = copy.deepcopy(jd_target)
    jd_dup.pop("item_id", None)
    jd_dup["title"] = "【正品保证】" + jd_target["title"]
    jd_dup["price"] = "￥129.00"
    jd_dup["sales"] = "5.8万+"
    jd_dup["rating"] = "94%好评"
    # 京东：无效报价记录
    jd_invalid = {
        "platform": "京东",
        "title": "云雀 Pro 蓝牙耳机 主动降噪 旗舰款 限时特惠",
        "price": "暂无报价",
        "original_price": "¥299",
        "sales": "2.1万+",
        "rating": "4.8分",
        "shop": "云雀数码专营店",
        "url": platform_search_url("jd", f"{keyword} 云雀 Pro"),
        "item_id": _native_id("jd", f"{keyword}|invalid-jd"),
        "origin": "demo",
        "category": "数码影音",
        "model_key": "云雀 Pro",
        "short_title": "云雀 Pro",
        "history": None,
        "history_source": None,
        "sales_basis": "销量",
        "fetched_at": now_iso(),
    }
    by_platform["jd"].extend([jd_dup, jd_invalid])

    # 淘宝：同商品重复上架（不同 item_id，标题带“官方正品”后缀）
    tb_target = next(r for r in by_platform["taobao"] if "云雀 Clip" in r["title"])
    tb_dup = copy.deepcopy(tb_target)
    tb_dup["item_id"] = _native_id("taobao", f"{keyword}|dup-tb-clip")
    tb_dup["title"] = tb_target["title"] + " 官方正品"
    tb_dup["price"] = f"￥{159:.2f}"
    by_platform["taobao"].append(tb_dup)

    # 拼多多：同商品 ID 重复（标题多空格，价格格式不同）
    pdd_target = next(r for r in by_platform["pdd"] if "墨羽 Buds S" in r["title"])
    pdd_dup = copy.deepcopy(pdd_target)
    pdd_dup["title"] = "  " + pdd_target["title"].replace(" 真无线", "  真无线") + " "
    pdd_dup["price"] = "99.00元"
    pdd_dup["sales"] = "16万+"
    pdd_dup["rating"] = "92%好评"
    # 拼多多：标题缺失的无效记录
    pdd_invalid = {
        "platform": "拼多多",
        "title": "",
        "price": "39.90",
        "original_price": "¥99",
        "sales": "10万+",
        "rating": "4.6",
        "shop": "拾光好物官方旗舰店",
        "url": platform_search_url("pdd", f"{keyword} 蓝牙耳机"),
        "item_id": _native_id("pdd", f"{keyword}|invalid-pdd"),
        "origin": "demo",
        "category": "数码影音",
        "model_key": "未知",
        "short_title": "未知",
        "history": None,
        "history_source": None,
        "sales_basis": "销量",
        "fetched_at": now_iso(),
    }
    by_platform["pdd"].extend([pdd_dup, pdd_invalid])

    # 抖音：同商品重复上架（不同 item_id，标题带“直播专享”前缀，价格带“直播价”字样）
    dy_target = next(r for r in by_platform["douyin"] if "墨羽 Buds S" in r["title"])
    dy_dup = copy.deepcopy(dy_target)
    dy_dup["item_id"] = _native_id("douyin", f"{keyword}|dup-dy-buds")
    dy_dup["title"] = "【直播专享】" + dy_target["title"]
    dy_dup["price"] = "直播价 ¥109.00"
    dy_dup["sales"] = "10.5万+"
    dy_dup["rating"] = "92%好评"
    by_platform["douyin"].append(dy_dup)
    return by_platform


def _pick_profile(keyword: str) -> dict:
    lowered = keyword.lower()
    for profile in _PROFILES:
        if any(token in lowered for token in profile["tokens"]):
            return profile
    return {
        "category": "精选好物",
        "icon": "box",
        "anchor": 59 + stable_int(keyword) % 300,
        "multipliers": [0.45, 0.62, 0.8, 1.0, 1.3, 1.75, 2.3],
        "brands": _GENERIC_BRANDS,
        "models": _GENERIC_MODELS,
        "features": _GENERIC_FEATURES,
    }


def _build_generated(keyword: str) -> dict[str, list[dict]]:
    profile = _pick_profile(keyword)
    by_platform: dict[str, list[dict]] = {p: [] for p in PLATFORMS}
    base_sales = [120000, 86000, 62000, 41000, 24000, 13000, 6000]
    base_ratings = [4.7, 4.6, 4.5, 4.6, 4.4, 4.7, 4.5]

    for p_idx, platform in enumerate(PLATFORMS):
        for i in _ASSIGNMENTS[platform]:
            seed = stable_int(f"{keyword}|{platform}|{i}")
            rng = random.Random(seed)
            brand = profile["brands"][i % len(profile["brands"])]
            model = profile["models"][i]
            feature_a = profile["features"][(i + p_idx) % len(profile["features"])]
            feature_b = profile["features"][(i + p_idx + 2) % len(profile["features"])]
            if keyword.lower() in model.lower():
                title = f"{brand} {model} {feature_a} {feature_b}"
            else:
                title = f"{brand} {keyword} {model} {feature_a} {feature_b}"
            short_title = f"{brand} {model.split(' ')[0]}"
            model_key = f"{brand} {model}"

            base_price = profile["anchor"] * profile["multipliers"][i]
            jitter = 0.98 + ((seed % 5) * 0.01)
            factor = _PLATFORM_PRICE_FACTOR[platform] + (0.04 if i % 3 == 0 else 0.0)
            price = _attractive_price(base_price * factor * jitter)
            list_price = _attractive_price(price * (1.25 + (seed % 37) / 100.0))
            if list_price <= price * 1.08:
                list_price = _attractive_price(price * 1.3)

            sales = int(round(base_sales[i] * _PLATFORM_SALES_FACTOR[platform] * (0.88 + (seed % 25) / 100.0)))
            if sales >= 1000:
                sales = int(round(sales / 100.0) * 100)
            rating = _half_up(min(4.9, max(4.2, base_ratings[i] + _PLATFORM_RATING_ADJ[platform])), 1)
            at_low = (i + p_idx) % 3 == 0 or (i == 1 and platform == "pdd")
            history = synthetic_history(price, seed, at_low=at_low)
            shop_suffix = _SHOP_SUFFIXES[platform][(i + p_idx) % 3]
            native = _native_id(platform, f"{keyword}|{model_key}|{platform}")
            raw = _make_raw(
                platform=platform,
                title=title,
                price=price,
                list_price=list_price,
                sales=sales,
                rating=rating,
                shop=f"{brand}{shop_suffix}",
                item_id=native,
                url_query=f"{keyword} {short_title}",
                keyword=keyword,
                model_key=model_key,
                short_title=short_title,
                category=profile["category"],
                history=history,
                rng=rng,
            )
            by_platform[platform].append(raw)

    # 每个平台注入 1 条重复上架记录
    for platform in PLATFORMS:
        records = by_platform[platform]
        if not records:
            continue
        dup = copy.deepcopy(records[0])
        if platform == "jd":
            dup.pop("item_id", None)
            dup["title"] = "【官方正品】" + dup["title"]
            dup["price"] = f"￥{_parse_raw_price_for_dup(dup['price']):.2f}"
        elif platform == "taobao":
            dup["item_id"] = _native_id("taobao", f"{keyword}|dup|{dup['title']}")
            dup["title"] = dup["title"] + " 官方正品 包邮"
            dup["price"] = f"券后价 ¥{_parse_raw_price_for_dup(dup['price']):.2f}"
        elif platform == "pdd":
            dup["title"] = " " + dup["title"].replace(" ", "  ", 1) + " "
            dup["price"] = f"{_parse_raw_price_for_dup(dup['price']):.2f}元"
        else:
            # 抖音：同商品 ID 重复上架，标题带“直播专享”前缀、价格带“直播价”字样
            dup["title"] = "【直播专享】" + dup["title"]
            dup["price"] = f"直播价 ¥{_parse_raw_price_for_dup(dup['price']):.2f}"
        records.append(dup)

    # 注入 2 条无效记录：无效报价 + 标题缺失
    by_platform["jd"].append(
        {
            "platform": "京东",
            "title": f"{keyword} 2026 旗舰款 限时秒杀",
            "price": "暂无报价",
            "original_price": "¥299",
            "sales": "1.2万+",
            "rating": "4.7分",
            "shop": "精选好物专营店",
            "url": platform_search_url("jd", f"{keyword} 旗舰款"),
            "item_id": _native_id("jd", f"{keyword}|invalid-price"),
            "origin": "demo",
            "category": profile["category"],
            "model_key": "invalid",
            "short_title": "无效报价",
            "history": None,
            "history_source": None,
            "sales_basis": "销量",
            "fetched_at": now_iso(),
        }
    )
    by_platform["pdd"].append(
        {
            "platform": "拼多多",
            "title": "",
            "price": "19.90",
            "original_price": "¥59",
            "sales": "5000+",
            "rating": "4.5",
            "shop": "好物优选官方店",
            "url": platform_search_url("pdd", f"{keyword} 好物"),
            "item_id": _native_id("pdd", f"{keyword}|invalid-title"),
            "origin": "demo",
            "category": profile["category"],
            "model_key": "invalid",
            "short_title": "标题缺失",
            "history": None,
            "history_source": None,
            "sales_basis": "销量",
            "fetched_at": now_iso(),
        }
    )
    return by_platform


def _parse_raw_price_for_dup(value: str) -> float:
    import re

    match = re.search(r"(\d+(?:\.\d+)?)", str(value).replace(",", ""))
    return float(match.group(1)) if match else 0.0


_CURATED_KEYWORDS = {"无线耳机", "蓝牙耳机", "降噪耳机"}


def generate_demo_dataset(keyword: str, limit_per_platform: int = 12) -> dict[str, list[dict]]:
    """生成指定关键词的演示原始记录（按平台分组）。

    返回值中的每条记录都模拟真实采集器产出的“脏数据”，后续统一交由 cleaner 处理。
    """
    normalized = " ".join(str(keyword or "").split())
    if normalized in _CURATED_KEYWORDS:
        dataset = _build_curated(normalized)
        # 精选样本的文案围绕“无线耳机”撰写；其他近义关键词仍使用同一套商品，仅替换链接关键词
        if normalized != "无线耳机":
            for records in dataset.values():
                for record in records:
                    if record.get("url") and record.get("origin") == "demo":
                        platform = next((p for p, meta in PLATFORM_META.items() if meta["label"] == record.get("platform")), "jd")
                        short = record.get("short_title") or normalized
                        record["url"] = platform_search_url(platform, f"{normalized} {short}")
        dataset = {p: records[:limit_per_platform] for p, records in dataset.items()}
        return dataset

    dataset = _build_generated(normalized)
    return {p: records[:limit_per_platform] for p, records in dataset.items()}


def profile_for_keyword(keyword: str) -> dict:
    """供前端展示品类图标：返回当前关键词匹配的画像摘要。"""
    normalized = " ".join(str(keyword or "").split())
    if normalized in _CURATED_KEYWORDS:
        return {"category": "数码影音", "icon": "headphones"}
    profile = _pick_profile(normalized)
    return {"category": profile["category"], "icon": profile["icon"]}
