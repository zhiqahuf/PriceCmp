// 领域常量与轻量数据约定（与 Python 版 pricelens/models.py 保持一致）。

export const PLATFORMS = ["jd", "taobao", "pdd", "douyin"];

export const PLATFORM_META = {
  jd: { label: "京东", en: "JD", color: "#E5484D", soft: "#FDECEC" },
  taobao: { label: "淘宝", en: "Taobao", color: "#E8872C", soft: "#FDF1E4" },
  pdd: { label: "拼多多", en: "Pinduoduo", color: "#D6336C", soft: "#FBE9F0" },
  douyin: { label: "抖音", en: "Douyin", color: "#2B3445", soft: "#ECEFF4" },
};

export const PLATFORM_ALIASES = {
  jd: "jd",
  京东: "jd",
  京东自营: "jd",
  jingdong: "jd",
  taobao: "taobao",
  淘宝: "taobao",
  天猫: "taobao",
  tmall: "taobao",
  pdd: "pdd",
  拼多多: "pdd",
  pinduoduo: "pdd",
  yangkeduo: "pdd",
  douyin: "douyin",
  抖音: "douyin",
  抖音商城: "douyin",
  抖音小店: "douyin",
  抖音电商: "douyin",
  haohuo: "douyin",
};

export const MODES = ["auto", "live", "demo"];
export const MODE_LABELS = {
  auto: "智能模式（实时优先，被拦截自动回退演示数据）",
  live: "仅实时模式（不加载演示数据）",
  demo: "演示模式（使用内置样本数据）",
};

export const SORTS = ["price", "value", "sales", "rating"];
export const SORT_LABELS = {
  price: "价格从低到高",
  value: "性价比从高到低",
  sales: "销量从高到低",
  rating: "店铺评分从高到低",
};

export const ROLE_LABELS = {
  best_value: "性价比首选",
  low_price: "低价优选",
  top_rated: "口碑之选",
  best_seller: "销量爆款",
};

export const VALUE_WEIGHTS = {
  price: 0.34,
  sales: 0.22,
  rating: 0.26,
  deal: 0.1,
  low: 0.08,
};

export const DATA_ORIGIN_LABELS = {
  demo_model: "演示模型生成",
  snapshot: "本地价格快照",
  estimate: "参考估算",
};

export const VERSION = "1.0.0";
