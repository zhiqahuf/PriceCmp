# agent.md — 竞价 PriceLens 开发指南（面向后续 Agent）

本文件帮助后续接手的 Agent 快速理解项目结构、关键约定与改动路径。开始修改前请先读完本文件与 `README.md`。

## 1. 项目速览

- **仓库名**：`PriceCmp`（GitHub: `zhiqahuf/PriceCmp`）；**产品名**：竞价 PriceLens；**Python 包名 / CLI 名**：`pricelens`；**Node 服务目录**：`server/`。
- **定位**：电商商品价格自动化采集与对比个人工具，包含零依赖 CLI（`collect` / `batch` / `web`）、手机优先单页前端（含四平台登录）、以及可部署到站点托管的 Node.js 20 单服务版。
- **技术栈**：Python 3.10+ 标准库；Node.js ≥ 20 标准库（`server/`，零第三方依赖）；前端原生 HTML / CSS / JS + 手写 SVG 图表（无构建、无 CDN、CSP `script-src 'self'`）。
- **测试**：`tests/test_pricelens.py`（18 个 Python `unittest`）+ `server/test/server.test.mjs`（5 个 `node:test`），均不联网。
- **登录**：右上角「平台登录」→ 官方登录页自行登录 → 复制 Cookie → 粘贴（支持「从剪贴板粘贴」一键读取，`normalizeCookieText` 去除 `Cookie:` 前缀并规范化）→ 保存并校验（`POST /api/auth/validate`）；Cookie 存浏览器 `localStorage`，服务端不保存；实时采集（智能/实时）至少需登录一个平台，演示模式无需登录。纯网页无法自动读取官方域名的 HttpOnly Cookie，因此不提供自动获取。
- **默认目录**：仓库根目录下的 `pricelens/` 为代码包，`pricelens/static/` 为网页静态资源，`data/` 与 `reports/` 是运行产物（已 `.gitignore`）。
- **重要事实**：当前普通网络环境下京东 / 淘宝 / 拼多多 / 抖音实时搜索均会被登录或风控拦截（抖音商城 H5 搜索页仅返回前端渲染壳，抖音站内搜索页返回反爬 JS 挑战页）；默认 `auto` 模式会回退到内置演示数据并明确标记。不要试图绕过验证码、签名或风控；不要把演示数据伪装成实时结果。

## 2. 常用命令

```powershell
# 运行测试（提交前必跑）
python -m unittest discover -s tests -v

# 语法检查
python -m compileall -q pricelens
node --check pricelens/static/app.js

# CLI
python -m pricelens collect "无线耳机" --mode demo --show-raw
python -m pricelens collect "无线耳机" --format json --output out.json
python -m pricelens batch "无线耳机" "机械键盘" --mode demo --out reports/test

# 演示网页（端口可能被占用，以终端打印为准；开发时加 --no-browser）
python -m pricelens web --no-browser --port 8765

# Node.js 20 服务版（线上部署 / 本机；默认 0.0.0.0:8000）
$env:PORT = "8000" ; node server/server.mjs
node --test server/test/server.test.mjs
```

- 网页机器验证：可用无头 Chrome + CDP（`websocket-client` 仅用于本地开发验证，不是运行时依赖）检查 DOM 计数、计算样式、`scrollWidth/clientWidth`、控制台错误与交互；**不要生成截图**（用户偏好以可复现的客观证据验证）。
- 启动后台服务后用 `netstat -ano | findstr :8766` 确认端口；Windows 下 `StopCommand` 可能不会杀掉子进程，收尾时按 PID 精确清理，不要误杀其他进程。

## 3. 架构地图

| 文件 | 职责 | 改动注意 |
|---|---|---|
| `pricelens/models.py` | 平台元数据、模式、排序、推荐角色、`VALUE_WEIGHTS` | 权重改动需同步 4 处，见“红线” |
| `pricelens/cleaner.py` | 解析与规范化（价格 / 销量 / 评分 / 平台 / 标题 / 链接）、校验、精确 + 模糊去重、清洗报告 | 改去重规则时保持跨平台不去重；`title_key` 噪声词可扩展但不要吞掉型号词 |
| `pricelens/demo.py` | 无线耳机 29 款精选蓝本（京东 8 / 淘宝 7 / 拼多多 7 / 抖音 7）+ 通用品类画像 + 脏格式/重复/无效注入 | 演示输出是“脏原始记录”，统一交给 `cleaner`；不要绕过 cleaner 直接产出干净结果；保持确定性（`stable_int` 种子） |
| `pricelens/history.py` | `synthetic_history` 生成 30 天走势；`PriceHistoryStore` 读写 `data/price_history.json` | 30 天、末点必须等于当前价；`at_low=True` 时前面各点 > 当前价 |
| `pricelens/adapters/base.py` | `HttpClient`（超时、限速、gzip、解码）、异常体系、`extract_balanced_json` | 适配器只做解析与抛异常，不在适配器里重试/回退 |
| `pricelens/adapters/jd.py` / `taobao.py` / `pdd.py` / `douyin.py` | 公开搜索页请求与解析；`parse_*_search_html` 可在单测中直接验证（抖音解析 `RENDER_DATA`（URL 编码 JSON）/ `_ROUTER_DATA` 等内嵌 JSON，`price` 整数按分换算） | 不绕过验证；平台返回登录/壳页面时抛 `AccessBlockedError` 或 `EmptyResultError`；缺少的字段（如评分）保留空，不编造 |
| `pricelens/adapters/__init__.py` | `LIVE_ADAPTERS` 注册表（jd / taobao / pdd / douyin） | 新增平台需同步 `models.PLATFORMS`、`PLATFORM_META`、`PLATFORM_ALIASES`、前端 `PLATFORM` / `THUMB` / CSS 平台色 |
| `pricelens/pipeline.py` | 并发采集、模式决策、来源标记、raw_sample 抽取、结果组装 | 必须维护 `origin` / `status` / `live_error` / `mode_effective` / `data_notice`；不要破坏统一载荷 |
| `pricelens/analyzer.py` | 评分、推荐角色、平台对比、洞察、趋势序列、排序与 `rank` | `_rec_snapshot` 字段被前端直接使用；新增字段同步前端与测试 |
| `pricelens/exporter.py` | CSV 文本（列与前端 `app.js` 的 `CSV_HEADERS` 保持一致） | 改列时两处一起改 |
| `pricelens/cli.py` | `collect` / `batch` / `web`、终端报告、ANSI 颜色、CJK 宽度换行 | `--progress` 必须写 `stderr`；`--format json/csv` 时 `stdout` 只能有纯结果；退出码见 README |
| `pricelens/web.py` | HTTP 服务、`/api/bootstrap`、`/api/auth/validate`、`/api/jobs`（子进程运行 CLI，Cookie 写入子进程环境变量）、增量日志、端口探测与独占绑定 | 子进程使用参数列表（禁止 `shell=True`）；任务快照不得返回 Cookie；响应载荷与 CLI JSON 完全一致 |
| `pricelens/static/index.html` | 手机优先单页工作台 + 平台登录弹窗骨架（无架构说明页） | 顶部右侧为 `#login-open`；静态图标用 `data-icon` 占位，由 `hydrateIcons()` 注入 |
| `pricelens/static/styles.css` | 全部样式与响应式；文件末尾为「个人工具 · 平台登录与手机优先样式」 | 设计变量在 `:root`；卡片圆角 22–30px；手机断点 820 / 640 |
| `pricelens/static/app.js` | 状态、平台登录 Cookie（`localStorage` 键 `pricelens.cookies.v1`）、渲染、SVG 趋势图与悬停、对比、弹窗、导出、任务轮询 | 事件委托挂在 `#results` / `#compare-dock` / `#modal-root` 上；登录动作通过 `data-action="login-*"` 委托；实时采集前检查已选平台是否有 Cookie |
| `server/server.mjs` + `server/lib/*.mjs` | Node.js 20 单服务版：静态文件 + health/bootstrap/auth validate/jobs；移植清洗、演示、分析、四平台适配器与流水线 | 与 Python 结果载荷、示例数据计数和推荐结果保持一致；无第三方依赖；不写磁盘（任务仅存内存）；运行时只监听 `PORT` 与 `0.0.0.0` |
| `tests/test_pricelens.py` | 18 个单测（解析器、清洗、去重、示例数据、推荐、趋势、导出、参数校验、Cookie 校验参数） | 改示例数据计数或推荐结果时同步更新断言 |
| `server/test/server.test.mjs` | 5 个 `node:test`（清洗、四平台解析、精选/通用演示数据、参数校验、HTTP 接口与演示任务） | Node 版改逻辑时同步更新 |

## 4. 结果载荷（前后端契约）

顶层键：`meta, adapter_status, clean_report, raw_sample, stats, products, recommendations, platform_comparison, price_trend, insights`。

- `meta.mode_requested`：`auto | live | demo`；`meta.mode_effective`：`demo | live | mixed | empty`；`meta.has_data` 决定前端渲染结果页还是空状态。
- `adapter_status[].status`：`live_ok | fallback | blocked | error | demo`；`origin`：`live | demo | null`。
- `products[]`：`id, native_id, platform, title, short_title, shop, price, original_price, discount_pct, sales, sales_basis, rating, url, category, origin, fetched_at, model_key, history_source, low_30d, high_30d, near_low, value_score, score_parts, tags, recommendation, rank`。**产品本身不携带 30 天数组**，走势在 `price_trend.series[].values`（前端用 `state.seriesMap` 映射）。
- `recommendations[]`：`role, label, product_id, title, short_title, platform, platform_label, shop, price, original_price, discount_pct, sales, rating, value_score, near_low, low_30d, tags, origin, url, reason`。
- `price_trend`：`dates(30), series[], platform_series[], group_avg, group_min, default_series_ids(前 3 个推荐位), sources, trend_note`。
- 新增字段时：更新 `pipeline.py` / `analyzer.py` → 更新 `app.js` 渲染 → 更新 `README.md` 数据结构表 → 必要时加测试。

## 5. 红线与不变式

1. **数据来源诚实**
   - `auto` 回退必须：平台 `status="fallback"`、`origin="demo"`、保留 `live_error`、头部提示条与诊断可见；不得把 `demo` 标为 `live`。
   - `live` 模式全部失败：`mode_effective="empty"`、`has_data=false`、无商品、CLI 退出码 2、网页显示空状态与诊断，不得偷偷回退演示数据。
   - 演示数据的 `origin="demo"`、`history_source="demo_model"`；链接跳转对应平台真实搜索页，不伪造商品详情页。
2. **合规采集**：不破解/伪造 h5st、sign、x5sec、anti_content；不绕过验证码或登录；不提高请求频率做激进抓取。
3. **零运行时依赖 / 离线可用**：后端只用标准库；前端不得引入 CDN、外部字体、外部图片、内联脚本（CSP 限制）。
4. **默认按价格升序**；推荐位先算再排序，排序变化不得改变推荐位。
5. **推荐角色互斥 + 同型号不重复占位**：顺序为 `best_value → low_price → top_rated → best_seller`；`low_price` 需评分 ≥ 4.5 且销量 ≥ 中位数。
6. **评分模型同步**（当前权重 34 / 22 / 26 / 10 / 8，评分分项 `(rating-4.2)/0.8`，缺失 0.55）必须同时改：
   - `pricelens/models.py::VALUE_WEIGHTS`
   - `pricelens/analyzer.py::_score_products`
   - `server/lib/models.mjs` 与 `server/lib/analyzer.mjs`
   - `pricelens/static/app.js::renderModelContent` 与权重、公式文案
   - `README.md` 模型章节；并跑单测（`test_recommendation_roles_and_model_dedup` 等）。
7. **清洗口径**：价格 / 销量 / 评分解析与去重要保持单测覆盖；`parse_rating` 仅对带 `%` 或“好评”的文本做 `/20` 换算，裸数字 >5 视为无效（避免把 9.9 误判为 0.5）。
8. **前端文案中文**；视觉保持 iOS 风格（连续大圆角、玻璃质感、克制配色、对齐一致），不添加多余装饰标签；关键操作使用 Toast / 弹窗反馈。
9. **手机优先不回归**：至少检查 390 / 360 宽度下 `document.documentElement.scrollWidth <= clientWidth`；平台按钮四列等宽、模式三列、登录弹窗单列、按钮高度 ≥ 40px；表格、对比弹窗、样本表允许各自容器内横向滚动。
10. **登录与隐私**：Cookie 只保存在浏览器 `localStorage`（`pricelens.cookies.v1`），服务端不落盘、不写日志、不在 `/api/jobs/<id>` 响应中返回；前端实时采集（`mode !== "demo"`）必须至少有一个已选平台保存了 Cookie，否则提示并打开登录弹窗；演示模式无需登录。官方登录页链接集中在 `app.js::LOGIN_URLS`。
11. **双后端同步**：修改清洗、评分、演示数据、适配器或接口时，Python（`pricelens/`）与 Node（`server/lib/`、`server/server.mjs`）都要同步，并保证精选示例 35 条原始 → 29 款、4 个推荐位一致（Node 移植了 Python MT19937 以保持走势与分数可复现）。

## 6. 常见开发任务

### A. 修改 / 新增平台适配器
- 继承 `adapters.base.BaseAdapter`，实现 `search(keyword)`，返回原始记录 `dict` 列表；失败抛 `AccessBlockedError`（带 `suggestion`、`http_status`、`final_url`）/ `EmptyResultError` / `AdapterError`。
- 在 `adapters/__init__.py` 注册 `LIVE_ADAPTERS`；在 `pipeline.py` 的 `ENV_COOKIE_KEYS` 增加环境变量名；同步 `models.py` 的 `PLATFORMS` / `PLATFORM_META` / `PLATFORM_ALIASES`、`utils.platform_search_url`、`cli.py` 的 `PLATFORM_ANSI` 与平台别名、`demo.py` 的 `_ASSIGNMENTS` / 平台系数 / `_SHOP_SUFFIXES`、前端 `PLATFORM` / `THUMB` / CSS 变量；README 同步平台表与 Cookie 说明。
- 解析器写成纯函数（如 `parse_jd_search_html`），在 `tests/test_pricelens.py` 加构造片段测试；不要联网单测。

### B. 调整演示数据 / 增加品类
- 精选蓝本在 `demo.py::_EARPHONE_BLUEPRINTS`（29 款：京东 8 + 淘宝 7 + 拼多多 7 + 抖音 7，跨平台型号共享 `brand + model` 作为 `model_key`）；另有 4 条重复 + 2 条无效，共 35 条原始 → 29 款有效。
- 通用品类在 `_PROFILES` 中按 `tokens` 匹配；未命中时走 `_pick_profile` 的通用模板，锚点价格由关键词稳定哈希决定。
- 每个通用数据集固定为 24 款有效（4 平台 × 6）+ 4 重复 + 2 无效 = 30 条原始；若改变数量，更新 `tests` 与 `README.md`。
- 保持 `_make_raw` 输出脏格式（价格为字符串、销量含 `万+`、评分为 `%好评` 等），由 `cleaner` 统一清洗；`at_low` / 历史走势需与 `near_low` 逻辑自洽。

### C. 数据可视化 / 前端
- 趋势图在 `paintTrendChart()`：SVG `viewBox` 宽度动态取容器像素宽（300–900），高度 252（窄屏）/ 318，**不要再硬编码 760 宽**，否则移动端 11px 坐标文字会被等比缩小到不可读。窗口 resize 有 180ms 防抖重绘；悬停使用透明 `#trend-hover-capture` 与 `#trend-tooltip`。
- 图例最多 4 个商品；`trendSelected` 初始取 `price_trend.default_series_ids`（3 个）；「平台均价」模式使用平台品牌色。
- `renderTableSection()` 每次过滤 / 排序 / 展开都会替换 `#table-section` 的 `outerHTML`；勾选对比只就地更新 `.is-selected` / `aria-checked` 与底部 dock。
- 弹窗统一走 `showModalContent()` / `refreshModal()`；弹窗类型：`sample`（`raw / clean / diagnose` 三个 tab）、`compare`（依赖 `state.compareIds` 2–3 个）、`model`、`login`（平台登录）。登录卡片按钮的 `data-action` 为 `login-save` / `login-paste` / `login-validate` / `login-clear`，在 `#modal-root` 上委托处理；粘贴逻辑见 `handleLoginAction` 与 `normalizeCookieText`，Clipboard API 不可用或拒绝时回退为提示手动粘贴。
- 导出 CSV 的列顺序在 `app.js::CSV_HEADERS` 与 `exporter.CSV_COLUMNS` 两边保持一致；CSV 带 BOM，JSON 用 `JSON.stringify(result, null, 2)`。
- 改样式时优先复用 `:root` 变量和现有类；新增交互后同步检查手机端布局（`styles.css` 末尾有「个人工具 · 平台登录与手机优先样式」，断点 820 / 640）。架构说明页已删除，不要再加回长说明文案。

### D. Web 服务与任务
- `POST /api/jobs` 校验：关键词 1–40 字符、平台非空且合法、模式 `auto/demo/live`、`limit` 1–30、`sort` 合法、`cookies`（可选 `{平台: Cookie}` 映射，≤16KB/平台，仅保留合法平台键）；最多 3 个运行中任务；任务保留内存中最近 60 个 / 2 小时。响应不返回 Cookie。
- `POST /api/auth/validate`：`{platform, cookie}` → 调用一次最小实时请求（`limit=3`, `mode=live`, 单平台）返回 `{valid, status, message, http_status, final_url, item_count, sample_titles, elapsed_ms}`；Python 版在 `web.py::validate_platform_cookie`，Node 版在 `server/lib/pipeline.mjs::validatePlatform`。
- Python 子进程命令固定为：`python -m pricelens collect <kw> --platforms ... --mode ... --limit ... --pages 1 --sort ... --format json --progress --no-color`；`stdout` 是 JSON，`stderr` 是 `[ pct%] 日志`，由 `_PROGRESS_RE` 解析；任务 Cookie 通过 `ENV_COOKIE_KEYS` 对应的环境变量传入子进程。
- Node 版 `server/server.mjs` 用内存任务表（同样的 `/api/jobs` 快照结构），进程内直接调用 `lib/pipeline.mjs::collect`；静态文件目录优先 `server/static`（部署构建产物），本地回退 `../pricelens/static`；读取 `PORT`（默认 `8000`）并绑定 `0.0.0.0`；不写磁盘。
- 前端轮询 `/api/jobs/<id>?since=N`，维护 `job.since` 增量追加日志；任务完成前至少有 900ms（demo）/ 1100ms 的最短展示时间，保证进度与倒计时可见。
- 端口被占用会自动 +1 尝试 20 次（Python 版）；`PriceLensHTTPServer` 在 Windows 下设置 `SO_EXCLUSIVEADDRUSE` 并预探测，避免多进程共用端口。
- 静态文件响应 `Cache-Control: no-store`，修改前端文件无需重启服务；修改 Python 代码需要重启 Web 服务（子进程任务每次会重新加载 CLI 代码），修改 Node 代码需要重启 Node 服务。

## 7. 提交前验证清单

```powershell
python -m unittest discover -s tests -v          # 18 tests OK
python -m compileall -q pricelens
node --check pricelens/static/app.js
node --test server/test/server.test.mjs           # 5 tests OK
python -m pricelens collect "无线耳机" --mode demo
python -m pricelens collect "无线耳机" --format json | python -c "import sys,json; d=json.load(sys.stdin); print(d['meta']['total_clean'], len(d['products']))"
```

网页端（启动 `python -m pricelens web --no-browser --port 8765` 或 `PORT=8000 node server/server.mjs`，以实际打印端口为准）用无头浏览器或手工重点回归（Python 与 Node 双后端各 20 项）：

1. 初始化：手机 390px 下标题「竞价」、35 原始 → 29 款、4 个推荐位、8 行表格 + 展开 29 行、无横向溢出、无「架构与方案」入口、无控制台报错。
2. 平台登录：右上角入口显示 `0/4`；点击打开登录弹窗（4 张平台卡片、4 个官方登录链接、4 个 Cookie 输入框）；未登录时点击实时采集被拦截并弹出登录弹窗；保存模拟 Cookie 调 `/api/auth/validate` 后显示校验结果、计数变为 `1/4`、`localStorage` 持久化、刷新后保持。
3. 现场运行：登录后智能模式任务执行并显示「演示数据 · 自动回退」与各平台原因；演示模式无需登录（如「防晒霜」→ 24 款）；仅实时模式（空状态、导出禁用、可一键切回演示）。
4. 样本弹窗：原始 16 条；清洗结果包含 2 条剔除 + 4 条去重；诊断 4 个平台卡片。
5. 对比：勾选 3 款出现 dock，第 4 款提示上限；弹窗 11 行、5 个高亮项；Esc / 关闭按钮正常。
6. 图表：推荐商品 3 条线 + 参考虚线，增删图例、添加商品、切换平台均价；悬停 tooltip 不超出容器；移动端 390px 标签仍为 11px 物理字号。
7. 手机布局：360 / 390px 无页面级横向溢出；登录弹窗单列、按钮高度 ≥ 40px；表格、弹窗内表格各自容器可滚动。
8. 导出：CSV / JSON 文件名、BOM、列头与内容正确。

## 8. 已知坑与注意事项

- **Windows / PowerShell 5**：不支持 `&&`；`gh api --jq` 的表达式用单引号；`StopCommand` 可能不杀子进程，按 netstat PID 清理。
- **端口 8765 可能被其他程序占用**：以启动日志为准；不要误杀 `netstat` 中不是本项目的 PID。
- **演示数据计数耦合测试**：修改 `demo.py` 蓝本数量、重复/无效注入或评分权重会影响单测断言与 README 示例；Node 版 `server/lib/demo.mjs`、`server/lib/analyzer.mjs` 与 `server/test/server.test.mjs` 需一起更新。
- **真实登录页面未做端到端商品级验证**：当前环境四平台无 Cookie 及模拟 Cookie 均被拦截；若未来在带 Cookie 环境调试，先看登录弹窗校验结果、`/api/bootstrap` 诊断与 `--mode live --progress` 输出，确认是 `blocked` 还是 `empty`（`empty` 通常意味着页面结构变化需要更新解析器）。
- **Node 版与 Python 版需保持同步**：`server/` 是独立移植（含 Python 兼容的 MT19937 随机数，保证演示数据分数与推荐位一致），改核心逻辑时两边都要跑测试。
- **Cookie 安全**：前端 `localStorage` 保存明文 Cookie 是个人工具取舍；不要公开分享浏览器配置，不要将 Cookie 写入仓库、日志或部署配置。
- **不要把 `.screenshots/`、`data/`、`reports/`、`__pycache__` 提交进仓库**（已在 `.gitignore`）。

## 9. 仓库与协作

- GitHub 仓库：`zhiqahuf/PriceCmp`；默认分支 `main`；许可证 MIT；产品显示名为「竞价 PriceLens」。
- 线上托管：Node.js 20 单服务（`server/`）部署到站点托管，仅自己可见；部署源由临时目录组装（`package.json`、`server.mjs`、`lib/`、`static/`、`build.sh`、`run.sh`），不把部署脚本复制回仓库。
- README 与 GitHub About 使用中文；代码注释、CLI / 网页文案使用中文；变量名、字段名、API 路径使用英文。
- 提交前先跑完测试与关键冒烟，提交信息建议使用中文或中英混合的祈使句（例：`feat: 支持自定义关键词演示数据`）。
