# 竞价 PriceLens（PriceCmp）

> 电商商品价格自动化采集与对比工具：输入一个关键词，看清京东、淘宝、拼多多、抖音的价格、销量、店铺评分与 30 天价格走势，并标出真正值得买的那一个。

[![License](https://img.shields.io/badge/license-MIT-0b9b78.svg)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.10%2B-2f6fed.svg)](pyproject.toml)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-e8872c.svg)](pyproject.toml)
[![Tests](https://img.shields.io/badge/tests-18%20passed-0b9b78.svg)](tests/test_pricelens.py)

竞价 PriceLens 是一个可直接运行的命令行工具 + 本地演示网页。它把「关键词搜索采集 → 字段清洗与去重 → 价格升序排序 → 性价比评分与推荐标注 → 平台横向对比 → 30 天价格趋势 → 导出 / 可视化」串成一条透明、可复现的流水线。

项目运行时**零第三方依赖**：采集、清洗、分析、服务端与终端渲染全部使用 Python 标准库，演示网页使用原生 HTML / CSS / JS 与自绘 SVG 图表，无 CDN、无前端构建步骤。

同时提供 **Node.js 20 单服务版**（`server/`）：与同一套手机优先静态页面一起部署到站点托管，接口与 Python 版一致，适合手机浏览器访问的个人在线版。

> 网页端为**个人工具**形态：手机优先的单页工作台，无营销文案与架构说明页。右上角「平台登录」提供京东 / 淘宝 / 拼多多 / 抖音官方登录页入口，用户自行登录后粘贴 Cookie 保存并校验；Cookie 仅保存在本机浏览器 `localStorage`，采集时随请求发送，服务端不保存。实时采集需至少登录一个平台，演示模式无需登录。

---

## 目录

- [功能特性](#功能特性)
- [快速开始](#快速开始)
- [演示网页说明](#演示网页说明)
- [数据来源、实时采集与合规说明](#数据来源实时采集与合规说明)
- [整体架构设计](#整体架构设计)
- [数据获取核心逻辑](#数据获取核心逻辑)
- [清洗、去重与排序规则](#清洗去重与排序规则)
- [性价比模型与推荐标注](#性价比模型与推荐标注)
- [数据可视化方案](#数据可视化方案)
- [初始化示例：数据与结果](#初始化示例数据与结果)
- [CLI 命令参考](#cli-命令参考)
- [结果数据结构与导出](#结果数据结构与导出)
- [项目结构](#项目结构)
- [测试与验证](#测试与验证)
- [已知限制](#已知限制)
- [许可证](#许可证)

---

## 功能特性

- **多平台采集**：京东、淘宝、拼多多、抖音四个实时适配器 + 内置演示数据引擎；支持按关键词搜索采集，也支持批量关键词（`batch` / `--file`）。
- **真实优先、失败透明**：默认 `auto` 模式并发请求各平台公开搜索页；遇到登录、风控或页面结构变化时，不绕过验证，而是记录诊断并自动回退演示数据，结果中始终保留来源标记（`live` / `demo`）与平台状态（`live_ok` / `fallback` / `blocked` / `error` / `demo`）。
- **自动清洗去重**：统一价格、销量、评分、平台、标题、链接格式；剔除无效记录；同平台同商品 ID 精确去重 + 标题指纹与价差模糊去重；跨平台同款保留用于比价。
- **默认按价格从低到高排序**：同时支持按性价比、销量、店铺评分排序（CLI `--sort` 与网页表头排序）。
- **可解释的性价比推荐**：五维加权评分（价格、销量、评分、优惠力度、近 30 天低位），给出「性价比首选 / 低价优选 / 口碑之选 / 销量爆款」四个互斥推荐位，并自动生成推荐理由。
- **横向对比**：平台均价 / 最低价 / 平均评分 / 平均性价比对比；商品明细表支持平台筛选、排序、行内迷你趋势图，并最多勾选 3 款打开并排对比弹窗，逐项高亮最优值。
- **30 天价格趋势**：多商品折线对比（最多 4 款，可增删）、切换「平台均价」、悬停十字线读取每日价格、自动标注近 30 天低位；实时商品优先使用本地价格快照库累积真实走势。
- **可直接运行的 CLI**：终端报告（表格 + Unicode 趋势图 + 推荐位 + 洞察）、JSON、CSV、批量汇总。
- **演示网页（手机优先）**：初始化即展示完整示例（35 条原始数据 → 29 款结果）；输入关键词后由服务端现场运行采集（Python 版启动子进程执行 CLI，Node 版进程内执行），前端轮询真实进度日志与结果；支持查看原始数据样本、清洗报告与采集诊断。
- **四平台登录**：网页「平台登录」提供官方登录页入口，用户自行登录后粘贴 Cookie 保存并校验（`POST /api/auth/validate`）；实时采集自动携带已保存 Cookie，未登录时引导先登录。
- **双后端**：Python（本地 CLI / 本地 Web）与 Node.js 20（`server/`，可部署到站点托管）共享同一结果载荷与同一份静态前端。
- **零第三方依赖**：Python ≥ 3.10、Node.js 仅用于可选的 JS 语法检查；`requirements.txt` 为空。

---

## 快速开始

环境要求：Python 3.10 及以上（已在 Python 3.15 / Windows 11 / PowerShell 5 验证）。无需安装任何第三方包。

```powershell
# 1. 启动演示网页（默认 127.0.0.1:8765，端口被占用会自动递增并打印实际地址）
python -m pricelens web

# 2. 不自动打开浏览器 / 指定端口
python -m pricelens web --no-browser --port 9000

# 3. 命令行采集（默认智能模式：实时优先，失败回退演示数据）
python -m pricelens collect "无线耳机"

# 4. 查看清洗前的原始数据样本
python -m pricelens collect "无线耳机" --mode demo --show-raw

# 5. 导出 JSON / CSV
python -m pricelens collect "机械键盘" --format json --output out.json
python -m pricelens collect "机械键盘" --format csv --output out.csv

# 6. 批量采集多个关键词（自动保存每个关键词的 JSON / CSV 与汇总表）
python -m pricelens batch "无线耳机" "机械键盘" "防晒霜" --mode auto --out reports/demo
python -m pricelens batch --file keywords.txt --out reports/batch

# 7. Node.js 20 服务版（部署 / 本机均可；默认监听 0.0.0.0:8000）
$env:PORT = "8000"
node server/server.mjs
```

可选：安装为本地命令（需要 setuptools ≥ 77，首次安装可能需要联网拉取构建依赖）：

```powershell
pip install -e .
pricelens web
pricelens collect "无线耳机"
```

说明：直接 `python -m pricelens ...` 不需要任何安装，是最轻量的运行方式。

---

## 演示网页说明

启动 Python 版：`python -m pricelens web`（默认 `http://127.0.0.1:8765`）；或启动 Node 版：`PORT=8000 node server/server.mjs`。两者使用同一份手机优先单页前端。

- **手机优先 · 个人工具**：单页工作台（已去掉架构说明页、营销文案与冗余脚注），顶部为品牌与「平台登录」入口；390px / 360px 宽度无横向溢出，平台按钮四列等宽、模式切换三列等宽、登录弹窗单列布局，按钮高度 ≥ 40px。
- **初始化示例（无需任何操作）**：页面加载时请求 `/api/bootstrap`，展示服务端启动时用演示模式预计算的完整结果——关键词「无线耳机」、原始 35 条记录、清洗去重后 29 款商品、4 个推荐位、30 天趋势与平台对比。页面明确标记「初始化示例」「演示数据」。
- **平台登录**：点击右上角「平台登录」打开登录弹窗，弹窗顶部为三步提示（打开登录页 → 复制 Cookie → 粘贴并验证），四个平台卡片分别提供「打开官方登录页」（京东 / 淘宝 / 拼多多 / 抖音官方页面，新窗口打开）、Cookie 输入框、「保存并验证」「从剪贴板粘贴」「仅验证」「退出登录」。「从剪贴板粘贴」调用浏览器 Clipboard API 一键读取并自动规范化（去掉 `Cookie:` 前缀、换行折叠、分号后补空格）；浏览器不支持或拒绝授权时提示长按输入框手动粘贴。验证请求 `POST /api/auth/validate` 会携带该 Cookie 做一次最小实时请求并返回结果（有效 / 被拦截 / 未解析到商品 / 网络异常），卡片上显示「验证通过：… / 验证未通过：…」与最近验证时间；登录状态持久化在浏览器 `localStorage`，服务端不保存。实时采集（智能 / 实时）需至少登录一个平台，未登录时点击采集会提示并自动弹出登录弹窗；演示模式无需登录。
- **现场运行采集**：输入关键词、勾选平台、选择模式（智能 / 演示 / 实时）后点击「开始比价」或热门关键词。前端调用 `POST /api/jobs`（携带已选平台的 Cookie 映射），Python 版服务端启动子进程执行 `python -m pricelens collect ... --format json --progress`，Node 版进程内执行同一流水线；前端每 280ms 轮询 `GET /api/jobs/<id>?since=N`，增量显示进度日志与预计剩余时间，完成后刷新整个工作台。
- **结果区**：
  - 结果头：数据来源标签（演示数据 / 演示数据·自动回退 / 实时采集 / 混合数据 / 无有效数据）、生成时间、原始→清洗后统计、数据样本与诊断、导出 CSV / JSON。
  - 提示条：本次数据来源说明 + 各平台状态胶囊 + 「采集诊断」入口。
  - 4 个 KPI 卡片：最低到手价、同组均价、性价比首选、覆盖平台。
  - 性价比推荐：深色主推荐卡 + 三个角色卡，附推荐理由与属性标签。
  - 数据洞察带：3 条自动生成的价格 / 口碑 / 价差洞察。
  - 图表区：30 天价格趋势（推荐商品 / 平台均价切换、图例增删、悬停提示）+ 平台横向对比（均价条 + 最低价刻度 + 平台小结）。
  - 商品横向对比表：默认按价格升序；平台筛选；四种排序；行内 30 天迷你走势；性价比分与推荐标签；勾选 2–3 款出现底部浮动对比栏，打开并排对比弹窗。
- **数据样本与采集诊断弹窗**：`原始数据`（每平台 4 条脏数据）、`清洗结果`（前后计数、剔除/去重明细、前 10 款结果）、`采集诊断`（各平台状态 / HTTP 状态 / 最终地址 / 失败原因 / 处理建议）。
- **评分模型弹窗**：展示五维权重、计算方式与四个推荐位规则。

### 网页后端接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/`、`/static/*` | 手机优先前端与静态资源（带 CSP：`script-src 'self'`） |
| GET | `/api/health` | 健康检查 |
| GET | `/api/bootstrap` | 初始化示例数据、热门关键词、可选平台 / 模式 / 排序 |
| POST | `/api/auth/validate` | 请求体 `{platform, cookie}`；用该 Cookie 做一次最小实时请求并返回 `{valid, status, message, http_status, final_url, item_count, sample_titles}`；不保存 Cookie |
| POST | `/api/jobs` | 请求体 `{keyword, platforms, mode, limit, sort, cookies?}`；创建采集任务，最多 3 个并发任务；Python 版把 `cookies` 写入子进程环境变量，Node 版直接传入流水线 |
| GET | `/api/jobs/<id>?since=N` | 轮询任务状态、增量日志与最终结果（不返回 Cookie） |

Python 版服务默认仅监听 `127.0.0.1`；Node 版默认监听 `0.0.0.0` 与 `PORT`（默认 `8000`），便于站点托管与手机访问。两者都没有账号体系，请自行控制访问范围。

---

## 数据来源、实时采集与合规说明

这是本项目最重要的约定：**实时采集优先，失败透明诊断，演示数据始终明确标记，绝不把演示数据伪装成实时结果。**

### 当前联网实测（2026-12 / Windows）

在未携带登录态的普通网络环境下，四个平台均会对搜索页施加登录或反爬校验：

| 平台 | 实时请求行为 | 工具诊断结果 |
|---|---|---|
| 京东 | `search.jd.com/Search` 302 跳转至 `cfe.m.jd.com/.../risk_handler` 风控页 | `blocked`：触发京东风控校验（risk_handler 跳转） |
| 淘宝 | 搜索页返回登录提示 / 安全验证壳，需要登录态与 x5sec 校验 | `blocked`：搜索页返回登录提示或安全验证（x5sec / login） |
| 拼多多 | 移动搜索页仅返回前端渲染壳，实际渲染为登录页（依赖登录态与 anti_content 签名） | `blocked`：仅返回前端渲染壳，未包含商品数据（需登录态与 anti_content 签名） |
| 抖音 | 抖音商城 H5 搜索页（`haohuo.jinritemai.com/views/search/index`）仅返回前端渲染壳（JS 动态渲染，依赖登录态与 a_bogus / msToken 接口签名）；抖音站内搜索页 `www.douyin.com/search/...` 返回反爬 JS 挑战页 | `blocked`：仅返回前端渲染壳，未包含商品数据（需登录态与接口签名） |

因此默认 `auto` 模式会快速失败并回退到内置演示数据；结果中会显示：

- 来源标签：`演示数据 · 自动回退`
- 提示条：逐平台列出被拦截原因
- 各平台状态：`已回退演示`
- 采集诊断：HTTP 状态、最终地址、合规建议

若使用 `--mode live`（网页中的「实时」模式），不加载演示数据：全部平台失败时返回完整诊断、有效商品为 0、CLI 退出码为 `2`，网页展示「本次实时采集没有拿到有效商品」空状态，并允许一键切换演示模式查看示例结果。

### 如何提高实时成功率

本工具**只做合规的公开页面解析**，不破解加密参数、不绕过验证码、不模拟客户端签名。可选的合规做法：

1. 在浏览器中正常登录对应平台后，导出自己的 Cookie（网页端推荐：右上角「平台登录」→ 打开官方登录页 → 粘贴 Cookie → 保存并验证）；
2. 通过环境变量提供（优先级低于显式参数）：

   ```powershell
   $env:PRICELENS_JD_COOKIE = "..."
   $env:PRICELENS_TAOBAO_COOKIE = "..."
   $env:PRICELENS_PDD_COOKIE = "..."
   $env:PRICELENS_DOUYIN_COOKIE = "..."
   python -m pricelens collect "无线耳机" --mode auto
   ```

3. 或通过 `--cookies cookies.json` 传入 JSON 文件（键支持 `jd` / `taobao` / `pdd` / `douyin` 及中文平台名）：

   ```json
   {
     "jd": "your_cookie_string",
     "taobao": "your_cookie_string",
     "pdd": "your_cookie_string",
     "douyin": "your_cookie_string"
   }
   ```

即使提供 Cookie，平台页面结构与风控策略也可能随时变化。适配器会记录 `HTTP 状态`、最终地址与失败原因；若解析失败会归类为 `blocked` 或 `error` 并在结果中明确说明，不会伪造数据。

### 合规提醒

- 本项目仅用于学习、研究与个人比价演示；请遵守目标平台的用户协议、robots 协议及当地法律法规。
- 请勿高频请求、绕过验证码或风控、抓取非公开数据或用于商业转售。
- 实时适配器内置同域名请求最小间隔（京东 / 淘宝 / 拼多多 / 抖音 0.8s，公共客户端默认 0.6s）与单平台超时（默认 6s）；`batch` 单次最多 50 个关键词。
- **所有演示数据均为合成样本**：品牌（声屿、墨羽、听澜、云雀、极昼、青禾、拾光等）、型号、价格、销量、评分、店铺名都是虚构的，不代表任何真实商品或报价。演示条目的「商品链接」指向对应平台的真实搜索页，方便查看同类商品。

---

## 整体架构设计

### 分层架构

```mermaid
flowchart LR
    subgraph IN["输入层"]
        A1["CLI collect / batch"]
        A2["Web 工作台<br/>POST /api/jobs"]
    end
    subgraph ORCH["采集调度层 pipeline.py"]
        B1["参数校验与归一化"]
        B2["线程池并发 + 单平台超时 + 域名限速"]
        B3["模式决策：auto 回退 / live 跳过 / demo 直出"]
    end
    subgraph ADP["适配器层 adapters/"]
        C1["JDAdapter<br/>公开搜索页解析"]
        C2["TaobaoAdapter<br/>内嵌商品数据解析"]
        C3["PDDAdapter<br/>移动搜索页 / rawData 解析"]
        C4["DouyinAdapter<br/>商城 H5 搜索页 / 内嵌 JSON 解析"]
        C5["DemoAdapter / demo.py<br/>精选样本 + 通用品类生成"]
    end
    subgraph CORE["清洗与分析层"]
        D1["cleaner.py<br/>规范化 / 校验 / 双层去重"]
        D2["history.py<br/>30 天走势模型 + 实时快照库"]
        D3["analyzer.py<br/>性价比评分 / 推荐 / 平台对比 / 趋势 / 洞察"]
    end
    subgraph OUT["输出层"]
        E1["终端报告 table"]
        E2["JSON / CSV / 批量汇总"]
        E3["Web 工作台（原生 JS + 自绘 SVG）"]
    end
    IN --> ORCH --> ADP --> CORE --> OUT
    ADP -.->|"blocked / empty / network 诊断"| ORCH
```

### 设计原则

1. **单一内核，多端复用**：CLI、批量任务与网页共用 `pipeline.collect()` 返回的同一份结果载荷；网页的「现场运行」也是启动子进程运行 CLI，而不是前端另写一套假逻辑。
2. **适配器只做两件事**：合规解析公开页面，或抛出分类异常（`AccessBlockedError` / `EmptyResultError` / `AdapterError`）。重试、回退、来源标记全部由调度层处理。
3. **每一条数据都可追溯**：商品带 `origin`（`live` / `demo`）、走势带 `history_source`（`snapshot` / `estimate` / `demo_model`）、平台带 `status` 与诊断字段、结果带 `mode_requested` / `mode_effective` / `data_notice`。
4. **零运行时依赖**：采集使用 `urllib` / `http.cookiejar` 等价标准库能力，Web 使用 `http.server.ThreadingHTTPServer`，图表使用手写 SVG，前端无任何外部资源请求。

### 模块职责

| 模块 | 职责 |
|---|---|
| `pricelens/cli.py` | 参数解析、`collect` / `batch` / `web` 三个子命令、终端报告渲染（CJK 宽度表格、Unicode 趋势图、ANSI 色彩） |
| `pricelens/pipeline.py` | 并发采集调度、超时与回退、来源决策、原始样本抽取、结果载荷组装 |
| `pricelens/adapters/base.py` | `HttpClient`（超时、限速、解码、gzip）、异常体系、`extract_balanced_json` 等解析辅助 |
| `pricelens/adapters/jd.py` / `taobao.py` / `pdd.py` / `douyin.py` | 各平台公开搜索页请求、拦截识别与解析 |
| `pricelens/demo.py` | 无线耳机精选蓝本（29 款 + 4 条重复 + 2 条无效记录）、通用品类画像与确定性生成、脏格式编码 |
| `pricelens/cleaner.py` | 价格 / 销量 / 评分 / 平台 / 标题 / 链接规范化，有效性校验，精确 + 模糊去重，清洗报告 |
| `pricelens/history.py` | 30 天合成走势模型；`PriceHistoryStore` 实时价格快照库（JSON） |
| `pricelens/analyzer.py` | 五维评分、角色推荐、平台横向对比、洞察、趋势序列组装、排序与排名 |
| `pricelens/exporter.py` | CSV 文本构建与安全文件名 |
| `pricelens/web.py` | 标准库 HTTP 服务、初始化示例缓存、任务管理器、子进程执行与日志流式读取、Cookie 校验接口、端口独占绑定 |
| `pricelens/static/` | 手机优先原生前端：`index.html`、`styles.css`、`app.js`、`favicon.svg`（含平台登录弹窗与 Cookie 本地存储） |
| `server/` | Node.js 20 单服务版（`server.mjs` + `lib/*.mjs` + `test/`）：移植采集、清洗、演示、分析、任务与登录校验接口，零第三方依赖，用于站点托管 |

---

## 数据获取核心逻辑

### 1. 输入与调度

- 关键词去首尾空白、折叠连续空格，网页限制 40 字符，流水线兜底截断 80 字符。
- 平台列表去重并按固定顺序 `jd → taobao → pdd → douyin` 排列；至少选择一个平台。
- 实时模式下使用 `ThreadPoolExecutor` 并发请求各平台，整体耗时取决于最慢平台；单平台默认超时 6 秒，域名级最小请求间隔 0.6–0.8 秒。

### 2. 平台适配器行为

| 适配器 | 请求地址 | 解析策略 | 当前拦截识别 |
|---|---|---|---|
| 京东 | `https://search.jd.com/Search?keyword=...&enc=utf-8&page=...` | 解析 `li.gl-item` 块：`data-sku`、`p-name em` 标题、`data-price` / 价格接口补全、`p-shop`、`p-commit`（作为「评价数（近似销量）」口径） | 最终地址 / 页面含 `risk_handler`、跳转 `passport.jd.com` / `plogin`、登录页标题、HTTP 401/403/429 |
| 淘宝 | `https://s.taobao.com/search?q=...&s=...` | 优先解析 `g_page_config` 内嵌 JSON 的 `auctions`，其次按 `raw_title` 邻近字段提取商品；解析 `view_price`、`view_sales`、`nick`、`detail_url`、`nid` | 登录跳转、`亲，请登录`、`x5sec`、`punish`、`baxia`、`captcha` 等；仅当页面没有解析出商品且命中标记时判为拦截 |
| 拼多多 | `https://mobile.yangkeduo.com/search_result.html?search_key=...` | 解析 `window.rawData` / `__NEXT_DATA__` 等内嵌 JSON，递归查找含 `goodsName` 的商品节点；正则兜底；支持 `min_group_price`（分）换算 | 跳转登录 / 验证页、页面含登录标记、大页面仅含 `login.html` 等前端壳标记 |
| 抖音 | `https://haohuo.jinritemai.com/views/search/index?search_key=...` | 优先解析 `RENDER_DATA`（URL 编码 JSON），其次 `window._ROUTER_DATA` / `__INITIAL_STATE__` / `__NEXT_DATA__` 等内嵌 JSON，递归查找同时含商品 ID 与标题的节点；正则兜底；`price` 等整数字段按「分」换算，`price_str` 视为「元」 | 跳转登录 / 验证页、`_$jsvmprt` / `byted_acrawler` 等反爬 JS 挑战页、`id="app"` + 抖音商城静态资源标记的前端壳、HTTP 401/403/429 |

解析结果统一为原始记录（仍可能是脏格式）：`platform`、`title`、`price`、`original_price`、`sales`、`rating`、`shop`、`url`、`item_id`、`origin`、`category`、`model_key`、`short_title` 等。平台页面未提供的字段（例如搜索页通常没有店铺评分）保留为空，由清洗器校验与分析器降级处理，不编造实时字段。

### 3. 异常分类与模式决策

| 异常 | 含义 | `auto` 模式 | `live` 模式 | `demo` 模式 |
|---|---|---|---|---|
| 解析成功 | 返回商品记录 | `status=live_ok`，`origin=live` | 同左 | 不适用 |
| `AccessBlockedError` | 登录、风控、验证码、前端壳 | 回退演示数据：`status=fallback`，`origin=demo`，保留 `live_error` 诊断 | `status=blocked`，`origin=null`，跳过 | 不发起请求 |
| `EmptyResultError` | 页面可访问但未解析到商品 | 回退演示数据：`fallback` | `status=error`，跳过 | 不发起请求 |
| `AdapterError(network)` | 超时 / 网络失败 | 回退演示数据：`fallback` | `status=error`，跳过 | 不发起请求 |
| 适配器内部异常 | 兜底捕获，不中断其他平台 | 回退演示数据：`fallback` | `status=error`，跳过 | 不发起请求 |

`meta.mode_effective` 取值：

- `demo`：没有任何实时商品；来源可能是纯演示模式或全部回退（看 `fallback_platforms` 是否非空）
- `live`：至少一个平台实时成功，且没有使用演示数据（`live` 模式下可能有平台被跳过，见 `blocked` 状态）
- `mixed`：既有实时商品，也有平台回退演示数据
- `empty`：`live` 模式全部失败，没有有效商品（`has_data=false`，CLI 退出码 2）

### 4. 原始数据样本（示例）

初始化示例中每平台保留前 4 条原始记录用于前端「数据样本」展示，例如：

| 平台（原始值） | 原始价格 | 原始销量 | 原始评分 | 说明 |
|---|---|---|---|---|
| 京东 | `299.00元` | `3.2万+人付款` | `98%好评` | 价格带单位、销量带「万+」、评分为百分比好评 |
| 淘宝 | `￥159.00` | `4.3万+` | `4.7分` | 全角货币符号、中文评分后缀 |
| 拼多多 | `券后价 ¥59.90` | `21万+人付款` | `90%好评` | 营销前缀 + 万级销量 + 百分比好评 |
| 抖音 | `￥279.00` | `2.6万+` | `96%好评` | 全角货币符号 + 万级销量 + 百分比好评 |

清洗前的原始共 35 条，其中还包含 4 条重复记录与 2 条无效记录（详见下一节与清洗报告）。

---

## 清洗、去重与排序规则

### 字段规范化（`cleaner.py`）

| 字段 | 规则 | 示例 |
|---|---|---|
| 平台 | 别名映射：`京东`/`jingdong` → `jd`；`淘宝`/`天猫`/`tmall` → `taobao`；`拼多多`/`pinduoduo` → `pdd`；`抖音`/`抖音商城`/`douyin` → `douyin` | `京东` → `jd` |
| 价格 | 去货币符号、千分位、营销前缀，取第一个数字；支持 `万/千/亿/w/k` 单位；保留 2 位小数；≤0 或 >200 万视为无效 | `¥1,299.00` → `1299.0`；`券后价 ¥59.90` → `59.9` |
| 原价 | 同价格解析；若原价 ≤ 到手价则丢弃（`null`） | `¥399` → `399.0` |
| 销量 | 解析 `万/亿/千/w/k` 单位并取整；无法解析记 0；实时京东的 `p-commit` 以 `sales_basis="评价数（近似销量）"` 标记口径 | `2.3万+` → `23000`；`已拼10万+件` → `100000` |
| 评分 | 统一 5 分制；`98%好评` / 含 `%` 文本按 `÷20` 换算；支持 `4.9分`、`4.8`；超出 (0, 5] 视为无效 | `98%好评` → `4.9` |
| 标题 | HTML 反转义、去标签、去零宽字符、折叠空白；清洗后长度 < 2 判为无效 | `<em>商品</em>` → `商品` |
| 链接 | 仅接受 `http(s)`；补全 `//` 协议；域名需含点；去掉 `utm_*`、`spm`、`scm`、`ali_trackid` 等追踪参数与片段，查询参数排序 | 规范化链接 |
| 店铺 | 清洗后为空时记为 `未知店铺` | — |

### 有效性校验

以下任一情况记入 `clean_report.invalid_records` 并剔除：

1. 记录不是对象 / 平台无法识别
2. 商品标题缺失（清洗后长度 < 2）
3. 价格缺失或无效（`None`、`0`、负数、超过 200 万）
4. 商品链接无效

### 双层去重

只对**同一平台**去重；跨平台同款不去重，因为它们是横向比价的核心对象。

1. **精确去重**：同平台 + 同 `item_id` → 判重。
2. **模糊去重**：同平台 + 标题指纹 `title_key` 完全一致 + 价差 ≤ `max(0.5 元, 较小价格的 3%)` → 判重。

`title_key` 的生成：转小写 → 去标点 / 括号 / 空格 → 去除营销噪声词（官方正品、正品保证、百亿补贴、直播专享、2026新款、旗舰店、专营店、自营、包邮、现货、限时、秒杀、特价、券后价、学生党、同款、新款、热卖、爆款等），保留品牌、型号（Pro / Max 等）与规格词。

合并重复记录时：补全缺失字段；若价格不同，采纳**更低的到手价**并在 `duplicates` 报告中记录重复价与保留价。

### 排序与排名

- 默认 `price`：价格升序，同价时性价比分高者在前。
- 可选：`value` 性价比降序、`sales` 销量降序、`rating` 店铺评分降序（缺失评分的排在后面）。
- 排序后写入 `rank`（1 起）。推荐位独立于排序计算（同一批商品先算推荐，再排序），因此按性价比排序不会改变推荐结果。

### 初始化示例的清洗结果

| 阶段 | 京东 | 淘宝 | 拼多多 | 抖音 | 合计 |
|---|---:|---:|---:|---:|---:|
| 原始记录 | 10 | 8 | 9 | 8 | **35** |
| 剔除无效 | 1（暂无报价） | 0 | 1（空标题） | 0 | **2** |
| 去重 | 1（标题指纹 + 价差） | 1（标题指纹 + 价差） | 1（商品 ID 重复） | 1（标题指纹 + 价差） | **4** |
| 有效商品 | **8** | **7** | **7** | **7** | **29** |

---

## 性价比模型与推荐标注

性价比分只用于**同一关键词、同一批结果内部**的相对比较，不代表绝对质量结论。

### 五维加权模型

```text
value_score = 100 × (0.34 × price + 0.22 × sales + 0.26 × rating + 0.10 × deal + 0.08 × low)
```

| 维度 | 权重 | 分项计算 | 说明 |
|---|---:|---|---|
| 价格竞争力 | 34% | `同组最低价 ÷ 到手价` | 最低价商品记 1.00，越贵得分越低 |
| 销量表现 | 22% | `ln(1 + 销量) ÷ ln(1 + 同组最高销量)` | 对数归一化，避免头部销量一家独大 |
| 店铺评分 | 26% | `clamp((评分 − 4.2) ÷ 0.8, 0, 1)` | 4.2 分记 0 分、5.0 分记满分；评分缺失按 0.55 计 |
| 优惠力度 | 10% | `clamp((原价 − 到手价) ÷ 原价 ÷ 0.30, 0, 1)` | 直降 30% 即封顶；无原价记 0 |
| 近 30 天低位 | 8% | `clamp((30 天最高价 − 当前价) ÷ (最高价 − 最低价), 0, 1)` | 越接近 30 天低点得分越高 |

`score_parts` 字段保存各分项 0–1 得分，便于二次分析。前端表格与评分模型弹窗展示 34 / 22 / 26 / 10 / 8 的权重；**修改权重或分项公式时必须同步更新** `pricelens/models.py`、`pricelens/analyzer.py`、`pricelens/static/app.js`、`pricelens/static/index.html` 与本文档。

### 推荐位规则与互斥

按以下顺序选出，已入选商品及其同型号（`model_key` 相同）不再参与后续推荐位，避免同款跨平台重复霸榜；推荐位不会选到同一款商品：

| 顺序 | 推荐位 | 规则 | 自动理由要点 |
|---:|---|---|---|
| 1 | 性价比首选 | 综合分最高 | 到手价、低于均价幅度、销量、评分、性价比分、近 30 天低位 |
| 2 | 低价优选 | 店铺评分 ≥ 4.5 且销量 ≥ 同组中位数的商品中，到手价最低 | 说明筛选条件、销量、评分、折扣 |
| 3 | 口碑之选 | 评分最高一档中，综合性价比分最高 | 最高评分、到手价、销量、性价比分、是否近低 |
| 4 | 销量爆款 | 同组销量最高 | 最高销量、到手价、评分、性价比分、是否近低 |

若某角色因同型号去重无可选对象，会放宽同型号限制再尝试；若商品数量过少，可能少于 4 个推荐位，前端与 CLI 均按实际数量展示。

### 属性标签

独立于推荐位，按规则自动附加到商品 `tags`：

- `近30天低价`：当前价 ≤ 30 天最低价 × 1.006，且 30 天区间振幅 ≥ 2%（`type=low`）
- `直降 N%`：相对原价折扣 ≥ 15%（`type=discount`）
- `评分 4.9`：店铺评分 ≥ 4.8（`type=rating`）
- `10万+ 热销`：销量 ≥ 100,000（`type=hot`）

---

## 数据可视化方案

整体遵循「先看结论，再看证据，最后可审计」的阅读顺序，桌面端以 1240px 内容宽度组织，移动端自适应为单列 / 双列，并保证页面级无横向溢出。

| 区块 | 图形 / 组件 | 编码与交互 | 解决的问题 |
|---|---|---|---|
| 结果头 + 提示条 | 来源胶囊、状态胶囊、提示条 | 颜色区分演示 / 回退 / 实时 / 混合 / 空；平台状态逐项展示 | 数据是否真实、是否发生回退、为什么回退 |
| KPI 概览 | 4 个指标卡 | 最低价、均价、性价比首选得分、覆盖平台；脚注给出均价差、中位数、最高价、近低数量 | 3 秒内掌握核心结论 |
| 性价比推荐 | 深色主推荐卡 + 3 张角色卡 | 主卡用环形进度显示 0–100 分，大号价格、划线原价、直降标签、推荐理由、属性标签；侧卡用角色色条与图标区分 | 买哪个、为什么、是否近期低点 |
| 数据洞察 | 3 条洞察带 | 由平台均价差、最高平均评分、跨平台同型号最大价差、近低数量自动生成 | 把数字变成可读结论 |
| 30 天价格趋势 | 多线折线图（手写 SVG） | 默认展示前 3 个推荐位商品（最多 4 款，可增删）；可切换「平台均价」；虚线为同组均价参考；平滑曲线 + 面积渐变 + 网点；悬停十字线与浮层显示每日价格；近 30 天低价在商品表与推荐中同步标注；SVG `viewBox` 宽度贴合容器像素宽度，保证移动端 11px 坐标文字不被缩小 | 现在是不是好价、不同商品 / 平台走势差异 |
| 平台横向对比 | 条形 + 刻度 | 条长 = 平台均价，竖线 = 平台最低价；下方小结最低均价平台与最高评分平台 | 哪个平台整体更便宜、口碑更好 |
| 商品横向对比表 | 数据表 + 行内迷你图 | 默认按价格升序；平台筛选；4 种排序；商品缩略图（按品类图标与平台配色）、到手价 / 原价、销量口径、评分、30 天火花线、性价比分条与推荐标签；默认展示 8 行，可展开全部 | 逐项核对、筛选候选 |
| 并排对比弹窗 | 最多 3 列对比表 | 勾选 2–3 款后从底部浮动栏打开；行项目：到手价、优惠力度、销量、店铺评分、性价比分、30 天区间、30 天走势、推荐标注、推荐理由、链接；每行最优值绿色高亮并带标签 | 最终二选一 / 三选一 |
| 数据样本与诊断弹窗 | 标签页 + 表格 + 诊断卡 | 原始脏数据 / 清洗前后与明细 / 平台诊断三层可审计信息 | 验证数据质量与采集真实性 |

### 视觉与实现细节

- **风格**：iOS 风格浅色画布、连续大圆角（卡片 22–30px）、半透明玻璃质感（`backdrop-filter`）、柔和分层阴影、克制的暖橙 / 薄荷绿 / 蓝紫点缀。
- **色彩语义**：平台色 `jd #E5484D` / `taobao #E8872C` / `pdd #D6336C` / `douyin #2B3445`；推荐角色绿 / 蓝 / 紫 / 琥珀；实时绿、回退琥珀、空状态红。趋势折线图使用独立 4 色序列（薄荷绿、蓝、琥珀、紫），避免多平台暖色在折线场景下难以区分。
- **字体**：系统字体栈（SF Pro / PingFang SC / HarmonyOS Sans / MiSans / Microsoft YaHei UI），数字使用 `tabular-nums`；不加载外部字体。
- **无障碍与反馈**：所有操作按钮为原生 `<button>` / `<a>`，有 `aria-label`、`aria-pressed` / `aria-checked`、弹窗 `role="dialog"`、Esc 关闭、焦点循环；运行进度面板带阶段步骤、实时日志与预计剩余秒数；操作结果以轻提示条（Toast）与弹窗反馈；尊重 `prefers-reduced-motion`。
- **响应式断点**：1120px（图表双列变单列、架构双列变单列）、1040px（KPI 2×2、推荐主卡与侧卡上下排列）、820px（侧卡单列、弹窗底部抽屉化）、700px（窄屏导航、表格/跨栏适配）、560px（移动端字号与间距收紧）。表格、架构流程图、并排对比表、弹窗内样本表在窄屏下各自横向滚动，页面本身不产生横向溢出。
- **无外部依赖**：图表、图标（内联 SVG Symbol 字符串）、动效全部本地实现；页面 CSP 为 `script-src 'self'`，无内联脚本。

---

## 初始化示例：数据与结果

网页初始化加载「无线耳机」示例（演示模式预计算）；CLI 运行 `python -m pricelens collect "无线耳机" --mode demo` 可得到同一份结果。

### 数据概览

- 原始 35 条 → 有效记录 33 条 → 去重后 **29 款**
- 剔除无效 2 条：京东「暂无报价」、拼多多空标题
- 去重 4 条：京东模糊重复（标题带「正品保证」且无 item_id）、淘宝模糊重复（标题带「官方正品」后缀、不同 item_id）、拼多多精确重复（同商品 ID）、抖音模糊重复（标题带「直播专享」前缀、不同 item_id）
- 8 组同型号跨平台在售：声屿 Air Pro（京东 / 淘宝 / 拼多多 / 抖音）、墨羽 Buds S（京东 / 拼多多 / 抖音）、青禾 mini（京东 / 拼多多 / 抖音）、云雀 Lite（京东 / 拼多多）、听澜 Bass（拼多多 / 抖音）、极昼 Pods（淘宝 / 抖音）、云雀 Clip（淘宝 / 抖音）、拾光 Retro（淘宝 / 抖音）
- 价格区间 ¥49.90 – ¥599.00，均价 ¥182.40，中位数 ¥149.00；9 款处于近 30 天低价

### 推荐结果

| 推荐位 | 商品 | 平台 | 到手价 | 评分 | 销量 | 性价比分 | 推荐理由摘要 |
|---|---|---|---:|---:|---:|---:|---|
| 性价比首选 | 云雀 Lite 蓝牙耳机 | 拼多多 | ¥59.90 | 4.5 | 21万 | 78.1 | 低于同组均价 67%，销量 21万、评分 4.5，近 30 天低位 |
| 低价优选 | 青禾 mini 睡眠蓝牙耳机 | 京东 | ¥69.00 | 4.5 | 7.5万 | 68.1 | 评分 ≥ 4.5 且销量高于中位数中到手价最低，较原价低 30% |
| 口碑之选 | 极昼 Pods 真无线蓝牙耳机 | 抖音 | ¥139.00 | 4.9 | 4.2万 | 72.1 | 评分 4.9 同组最高，同时处于近 30 天低价 |
| 销量爆款 | 墨羽 Buds S 真无线蓝牙耳机 | 拼多多 | ¥99.00 | 4.6 | 16万 | 69.6 | 销量 16万 同组最高，近 30 天低价 |

### 价格从低到高（前 8 款，共 29 款）

| 排名 | 商品 | 平台 | 到手价 | 销量 | 评分 | 性价比 | 推荐 |
|---:|---|---|---:|---:|---:|---:|---|
| 1 | 青禾 mini 睡眠蓝牙耳机 | 拼多多 | ¥49.90 | 18万 | 4.3 | 77.0 | — |
| 2 | 青禾 mini 睡眠蓝牙耳机 | 抖音 | ¥55.90 | 15万 | 4.4 | 76.2 | — |
| 3 | 云雀 Lite 蓝牙耳机 | 拼多多 | ¥59.90 | 21万 | 4.5 | 78.1 | 性价比首选 |
| 4 | 青禾 mini 睡眠蓝牙耳机 | 京东 | ¥69.00 | 7.5万 | 4.5 | 68.1 | 低价优选 |
| 5 | 听澜 Bass 重低音蓝牙耳机 | 拼多多 | ¥79.00 | 9.5万 | 4.5 | 69.8 | — |
| 6 | 云雀 Lite 蓝牙耳机 | 京东 | ¥89.00 | 12万 | 4.6 | 71.1 | — |
| 7 | 听澜 Bass 重低音蓝牙耳机 | 抖音 | ¥89.00 | 6.1万 | 4.5 | 62.8 | — |
| 8 | 墨羽 Buds S 真无线蓝牙耳机 | 拼多多 | ¥99.00 | 16万 | 4.6 | 69.6 | 销量爆款 |

> 以上均为合成演示数据。其他关键词（如机械键盘、防晒霜、咖啡豆、电动牙刷、猫粮，或任意自定义关键词）会在演示模式下生成 30 条原始记录 → 24 款有效商品（4 平台 × 6 款），并复用同一套清洗、评分、趋势与可视化流程。

---

## CLI 命令参考

```text
python -m pricelens [--version] <collect|batch|web> ...
```

### `collect`：单关键词采集

```powershell
python -m pricelens collect "无线耳机" [选项]
```

| 参数 | 默认值 | 说明 |
|---|---|---|
| `关键词` | 必填 | 商品关键词；网页端限制 40 字符 |
| `--platforms LIST` | `jd,taobao,pdd,douyin` | 平台列表，逗号分隔；支持 `all` 或中文平台名 |
| `--mode` | `auto` | `auto` 实时优先并回退演示；`live` 仅实时；`demo` 仅演示数据 |
| `--limit N` | `12` | 每个平台最多采集 / 生成的原始记录数（1–50） |
| `--pages N` | `1` | 实时模式翻页数（1–5） |
| `--timeout SEC` | `6` | 单平台实时请求超时秒数（1–30） |
| `--sort` | `price` | `price` 价格升序；`value` / `sales` / `rating` 降序 |
| `--format` | `table` | `table` 终端报告、`json`、`csv` |
| `--output PATH` | — | 写入文件；JSON 用 UTF-8，CSV 写入文件时带 BOM 便于 Excel 打开 |
| `--show-raw` | 关闭 | 终端报告附加清洗前原始数据样本（前 6 条） |
| `--progress` | 关闭 | 将 `[进度%] 日志` 实时输出到 `stderr`（不污染 stdout 的 JSON/CSV） |
| `--cookies FILE` | — | JSON 文件：`{平台: 已登录 Cookie}`，可配合环境变量使用 |
| `--no-color` | 关闭 | 关闭 ANSI 颜色（非 TTY 自动关闭） |

退出码：`0` 成功（含 `auto` 回退演示）；`2` 参数错误或 `live` 模式未获得有效商品；`130` 用户中断。

### `batch`：批量关键词采集

```powershell
python -m pricelens batch "无线耳机" "机械键盘" "防晒霜" --out reports/demo
python -m pricelens batch --file keywords.txt --mode auto
```

- 位置参数与 `--file` 可同时使用；文件每行一个关键词，`#` 开头为注释；自动去重；单次最多 50 个。
- 支持 `collect` 的全部采集选项（不含 `--format` / `--output`），另有 `--out DIR`（默认 `reports/batch_时间戳`）。
- 每个关键词输出 `<序号>_<关键词>.json` 与 `.csv`，并生成 `summary.json`、`summary.csv` 与终端汇总表。
- 关键词文件示例（`keywords.txt`）：

  ```text
  # 每行一个关键词
  无线耳机
  机械键盘
  防晒霜
  ```

### `web`：启动演示网页

```powershell
python -m pricelens web [--host 127.0.0.1] [--port 8765] [--no-browser]
```

- 端口被占用时自动尝试后续 20 个端口并打印实际地址；Windows 下使用独占绑定避免多进程共用端口。
- 启动时预计算初始化示例，随后按请求创建子进程任务；每个任务默认最多运行 3 个并发。

### 终端报告内容

1. 标题、采集时间、数据来源、耗时、排序方式、原始→清洗后统计
2. 采集与清洗表（平台 / 状态 / 原始 / 有效 / 耗时 / 说明）+ 来源提示 + 字段规范化计数
3. 性价比推荐（主推荐位 + 3 个角色，含完整理由）
4. 商品横向对比表（价格从低到高：排名、到手价、销量、评分、性价比、平台、推荐、商品）
5. 30 天价格趋势（Unicode 块字符火花线：`▁` 低 → `█` 高，末点为当前价）
6. 平台横向对比表（商品数、最低价、均价、平均评分、平均性价比、最低价商品）
7. 数据洞察
8. 可选原始数据样本（`--show-raw`）

---

## 结果数据结构与导出

CLI `--format json`、`GET /api/jobs/<id>` 返回的 `result` 与网页导出 JSON 使用同一结构：

| 字段 | 说明 |
|---|---|
| `meta` | 工具版本、关键词、品类 / 图标、生成时间、`mode_requested`、`mode_effective`、`is_live`、平台列表、排序、`total_raw` / `total_clean` / `invalid_removed` / `duplicates_removed`、平台计数、`live_platforms` / `fallback_platforms` / `demo_platforms`、`elapsed_ms`、`has_data`、`data_notice` |
| `adapter_status[]` | 每平台：`platform`、`label`、`status`、`origin`、`raw_count`、`clean_count`、`elapsed_ms`、`http_status`、`final_url`、`message`、`error_code`、`suggestion`、`live_error{reason, suggestion, http_status, final_url, code}` |
| `clean_report` | `raw_count`、`valid_count`、`invalid_count`、`duplicate_count`、`final_count`、`changes{platform,title,price,sales,rating,url}`、`invalid_records[]`、`duplicates[]` |
| `raw_sample[]` | 每平台前 4 条清洗前原始记录（不含历史走势） |
| `stats` | 最低 / 最高 / 均价 / 中位数、平均评分、平均性价比、总销量 / 中位销量、近低数量、跨平台型号数、最低价商品等 |
| `products[]` | 排序后的商品：`id`、`native_id`、`platform`、`title`、`short_title`、`shop`、`price`、`original_price`、`discount_pct`、`sales`、`sales_basis`、`rating`、`url`、`category`、`origin`、`fetched_at`、`model_key`、`history_source`、`low_30d`、`high_30d`、`near_low`、`value_score`、`score_parts`、`tags[]`、`recommendation`、`rank` |
| `recommendations[]` | 按角色顺序的快照：`role`、`label`、`product_id`、`title`、`short_title`、`platform`、`platform_label`、`shop`、`price`、`original_price`、`discount_pct`、`sales`、`rating`、`value_score`、`near_low`、`low_30d`、`tags[]`、`origin`、`url`、`reason` |
| `platform_comparison[]` | 每平台：数量、最低 / 均价 / 中位 / 最高价、平均评分、平均性价比、总销量 / 中位销量、最低价商品、最高性价比商品 |
| `price_trend` | `dates[30]`、`series[]`（`id`、`title`、`short_title`、`platform`、`values[30]`、`current`、`min`、`max`、`history_source`、`origin`）、`platform_series[]`、`group_avg[30]`、`group_min[30]`、`default_series_ids`、`sources`、`trend_note` |
| `insights[]` | 最多 3 条中文洞察 |

CSV 列（CLI 与网页导出一致）：`排名, 平台, 商品名称, 店铺, 到手价(元), 原价(元), 折扣(%), 销量, 销量口径, 店铺评分, 性价比分, 推荐标签, 商品标签, 近30天最低价(元), 30天最高价(元), 数据来源, 商品链接`。

### 价格历史与走势来源

- **演示商品**：`history_source = "demo_model"`，由 `history.py::synthetic_history` 按价格、种子及「近低 / 非近低」形态生成 30 天曲线，末点严格等于当前价。`at_low=True` 时前 29 天均高于当前价并带波动，最后一天降至当前价；否则中段存在更低价，当前价不是 30 天最低。
- **实时商品**：`PriceHistoryStore` 将每日价格写入 `data/price_history.json`（可通过环境变量 `PRICELENS_DATA_DIR` 修改数据目录）。同一商品至少积累 2 个不同日期的快照后，`history_source = "snapshot"`，用已知快照向前填充 30 天；不足 2 天时以 `estimate` 参考估算展示并在 `trend_note` 中说明。
- 快照库写入失败不会阻断采集；相应商品会由分析器自动改用参考估算。

---

## 项目结构

```text
PriceCmp/
├── README.md                  # 中文项目说明（本文件）
├── agent.md                   # 面向后续开发 Agent 的项目指南
├── LICENSE                    # MIT License
├── pyproject.toml             # 可选安装配置（pricelens 命令）
├── .gitignore
├── pricelens/
│   ├── __init__.py            # 版本号
│   ├── __main__.py            # python -m pricelens
│   ├── cli.py                 # collect / batch / web 与终端报告
│   ├── pipeline.py            # 并发采集、回退、载荷组装
│   ├── models.py              # 平台、模式、权重、角色等常量
│   ├── utils.py               # 时间、格式化、CJK 宽度、平台搜索链接
│   ├── adapters/
│   │   ├── base.py            # HttpClient、异常、JSON 截取
│   │   ├── jd.py              # 京东实时适配器
│   │   ├── taobao.py          # 淘宝实时适配器
│   │   ├── pdd.py             # 拼多多实时适配器
│   │   └── douyin.py          # 抖音（抖音商城）实时适配器
│   ├── demo.py                # 精选样本与通用品类生成器
│   ├── cleaner.py             # 清洗、校验、去重
│   ├── history.py             # 30 天走势模型与快照库
│   ├── analyzer.py            # 评分、推荐、平台对比、趋势、洞察
│   ├── exporter.py            # CSV 导出
│   ├── web.py                 # HTTP 服务、任务管理、子进程运行
│   └── static/
│       ├── index.html         # 手机优先单页工作台 + 平台登录弹窗
│       ├── styles.css         # iOS 风格样式 + 手机端适配
│       ├── app.js             # 交互、登录 Cookie、渲染、SVG 图表、弹窗、导出、任务轮询
│       └── favicon.svg
├── server/
│   ├── package.json           # Node.js ≥ 20、type=module、无第三方依赖
│   ├── server.mjs             # HTTP 服务：静态文件 + health/bootstrap/auth/jobs
│   ├── lib/
│   │   ├── models.mjs / utils.mjs / history.mjs
│   │   ├── cleaner.mjs / demo.mjs / analyzer.mjs
│   │   ├── adapters.mjs       # 四平台实时适配器（Node fetch 版）
│   │   └── pipeline.mjs       # 采集调度与 Cookie 校验
│   └── test/
│       └── server.test.mjs    # 5 个 node:test 用例
└── tests/
    └── test_pricelens.py      # 18 个标准库 unittest 用例
```

---

## 测试与验证

以下命令均已在本地执行通过（Python 3.15 / Windows 11 / PowerShell 5）：

```powershell
# Python 编译检查
python -m compileall -q pricelens

# 前端 JS 语法检查（可选，需要 Node.js）
node --check pricelens/static/app.js

# 单元测试：解析器、清洗去重、示例数据、推荐模型、趋势、导出、参数校验（不联网）
python -m unittest discover -s tests -v
# Ran 18 tests ... OK

# Node 服务端测试（不联网；含 HTTP 接口与任务流程）
node --test server/test/server.test.mjs
# tests 5 ... pass 5

# CLI 冒烟
python -m pricelens collect "无线耳机" --mode demo --show-raw
python -m pricelens collect "无线耳机" --format json --output out.json
python -m pricelens collect "无线耳机" --format csv --output out.csv
python -m pricelens batch "无线耳机" "机械键盘" --mode demo --out reports/test
python -m pricelens collect "咖啡豆" --mode live --format json ; echo "exit=$LASTEXITCODE"   # 当前网络下退出码 2

# 网页服务与接口
python -m pricelens web --no-browser --port 8765
# 或 Node 版：
$env:PORT = "8000" ; node server/server.mjs
# 另开终端：
Invoke-WebRequest http://127.0.0.1:8765/api/health -UseBasicParsing
Invoke-WebRequest http://127.0.0.1:8765/api/bootstrap -UseBasicParsing
```

网页端已通过 Chrome 无头浏览器在 **Python 与 Node 双后端** 各 20 项检查（未生成截图）：手机 390px 初始化渲染、四平台按钮、未登录采集拦截并弹出登录弹窗、官方登录入口与 Cookie 保存校验（模拟 Cookie 校验结果写入 `localStorage` 并刷新后保持）、登录后智能模式任务与透明回退、演示模式无需登录、登录弹窗单列布局、360px 无横向溢出、无控制台错误；架构页已移除。

> 验证偏好：以可复现的 DOM 计数、计算样式、接口返回、日志与退出码为准，不依赖截图；浏览器自动化可用无头 Chrome + CDP 完成。

---

## 已知限制

- **实时采集受平台策略影响**：四大平台均可能要求登录、验证码、客户端签名或动态渲染；项目不绕过这些机制。适配器的 HTML / JSON 解析策略基于公开页面结构编写，平台改版后可能失效；错误会被归类并写入诊断，不会静默伪造数据。
- **搜索页字段有限**：实时模式下，京东销量以评价数近似、淘宝 / 拼多多 / 抖音搜索页通常不含店铺评分；这些字段会显示 `—` 或带口径说明。少数字段缺失时评分模型按缺失规则计分。
- **实时趋势需要时间积累**：`snapshot` 走势需要同一商品多日快照；首次实时运行只显示参考估算（`estimate`），前端与 `trend_note` 会明确标注。
- **演示数据为合成样本**：`demo.py` 中的品牌、价格、销量、评分与店铺均为虚构；通用品类生成器会把关键词套入模板（例如 `一禾 空气净化器 轻享版 ...`），仅用于展示流程。
- **Cookie 登录的边界**：网页端「平台登录」只保存用户自行登录后粘贴的 Cookie（浏览器 `localStorage`），不代登录、不破解加密参数、不绕过验证码。即使带 Cookie，云端服务器 IP 也可能触发平台风控而校验失败或回退演示数据；校验结果与失败原因会在登录卡片和采集诊断中如实显示。
- **线上 Node 版不持久化**：Node 服务不保存 Cookie 与价格快照，实时商品走势使用参考估算（`estimate`）；Python 本地版仍支持 `data/price_history.json` 快照库。
- **默认访问控制**：Python 版默认仅监听 `127.0.0.1`；Node 版监听 `0.0.0.0`，托管站点通过访问策略控制为仅自己可见。工具没有账号体系，请勿公开分享含 Cookie 的浏览器或链接。
- **端口与 Windows 环境**：端口被占用会自动递增，请以终端打印的地址为准；已修复 Windows 下 `SO_REUSEADDR` 导致多进程共用端口的问题（使用 `SO_EXCLUSIVEADDRUSE` 并预探测）。
- **未对真实登录态页面做端到端回归**：受当前环境限制，实时适配器尚未在带 Cookie 的真实登录页面中完成商品级解析验证；`tests/test_pricelens.py` 使用构造的页面片段验证解析器逻辑。

---

## 许可证

本项目采用 [MIT License](LICENSE) 开源。

欢迎用于学习、研究与个人项目；使用采集功能时请遵守目标平台规则与当地法律法规。演示数据为合成样本，不代表任何真实商品或报价。
