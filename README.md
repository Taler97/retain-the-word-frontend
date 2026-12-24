# Retain / 留住 · 前端

> 读到的，留下来。

本仓库有两个前端：`app/` 是 v2「卡片目录」前端，原生 ES Module，无框架、无构建步骤、无 npm 依赖，已调用同源的真实后端 API，覆盖账户、今日任务、阅读列表、词条、生词本、词书、学习流程和统计。`reader/` 是 React 19 + TypeScript + Vite 7 的 Reader SPA，提供阅读画布、L2 语法拆分与点词查词，由网关挂在 `/reader/`；它同样属于本仓库，并与 `app/` 共享后端 API 和登录态。

## 入口与路由

- 生产入口：`/app/today`；未登录会跳到 `/app/login`，登录后回到原目标。
- 页面：`/app/login`、`/app/today`、`/app/read`、`/app/review`（`/app/new` 同义）、`/app/quick-known`、`/app/word?word_id=...`、`/app/notebook`、`/app/books`、`/app/progress`、`/app/settings`。
- 文章打开 `/reader/articles/<article_uid>`，由独立 Reader SPA 渲染。
- 无扩展名的路径由服务端回退到 `app/index.html`；资源相对 `/app/` 提供。

## 已接入的真实行为

- **账户**：`POST /auth/login`、`POST /auth/email/code`（向邮箱发送 6 位注册验证码）、`POST /auth/register`（邮箱、8–128 密码、可选昵称、6 位邮箱验证码）、`POST /auth/refresh`、`GET /auth/me`；验证码入口只在注册时显示，发送后有冷却倒计时；登录不要求验证码。「记住我」把会话放 localStorage，否则放 sessionStorage；401 时自动刷新一次，失败回登录页。打开 Reader 时把 access token 和用户摘要写入 sessionStorage 的 `retain_reader.access_token` / `retain_reader.user`；Reader 的登录态也可反向供本应用采用。
- **今天**：`GET /srs/today` 只读查看计划，不会因为打开页面就建计划；同时读取设置、streak、`/stats/today`、当前词书和一篇推荐。没有计划时按 `daily_remember_limit` 显示今日名额。
- **今日学习**：进入 `/app/review` 时先读 `GET /srs/today`，没有当天计划才 `POST /srs/study/enter`。每张单词卡展示「秒了 / 不认识 / 认识」三选一：点击后用 `performance.now()` 计算 `elapsed_ms`（上限 10000）并提交 `{word_uid, choice, elapsed_ms, operation_id}`，不向服务端回传 rating。10 秒到点只停表、不自动提交，三个选项仍可点。answer 成功前「下一个」不可用；网络错误 / 503 会锁定已选 payload，重试用同一个 `operation_id`。`POST /srs/study/next` 只带 `{word_uid}`，从不计入或触发计算；结果、完成页进度与当前词条均以服务端响应为准。409 / 10002 会重新进入最新队列。
- **词条详情**：answer 成功后进入同词的详情页（释义、例句、词形与词根、近反义词），并读取 `GET /words/{id}`；字段缺失显示「暂无」。刷新时 `current_head.phase === detail` 直接回到详情页，不再计时。详情加载失败或 404 不会撤销已接受的答案：仍可「下一个」，重试只重读词条。停在详情页时进度计入 `answered_count`，`next` 之后进入下一个词或完成页。
- **秒了与秒杀名单**：所有词都有「秒了」选项。服务端会将它移出当前的学习和复习，仍计当天完成；`/app/quick-known` 用 `GET /srs/quick-known?page=&page_size=` 分页展示词条、词性、释义和秒了时间，有加载失败、空态与越界页提示。今日页也显示秒杀名单总数。秒杀名单每一项（包括词条服务暂缺、`word=null` 的旧词）都有可见的「恢复」按钮，调用 `POST /srs/quick-known/{word_id}/restore`；成功后刷新并移除该词，`restored:false` 时提示并刷新。恢复只回到未学候选，之后按正常规则安排，不会立即加入当天已生成的计划。逐项恢复的失败提示留在行内，可直接重试。
- **新用户词汇清单**：选书后、首次学习前，今日页在 `GET /srs/word-checklist` 返回 `available` 时展示邀请；用户可开始勾选认识的词，再提交 `POST /srs/word-checklist/complete`，或直接 `POST /srs/word-checklist/skip` 先不测试。完成只记录清单结果并把勾选的词标记为秒杀（进入秒杀名单，可逐个恢复），不生成计划、不改动已有进度。`completed` / `skipped` 重新进入时仍展示结果，`unavailable`（如 flag 关闭）时隐藏且不阻塞今日页；加载中、提交中（防重复提交）、失败可重试与 409 后重读服务端终态都有明确状态。请求的 `checklist_version`、`book_id` 来自服务端响应；完成可提交空数组。词汇清单依赖的 word-service 暂不可用时，接口返回 `503 / 90002` 只影响清单，不挡选书和今日学习。
- **阅读列表**：`GET /read/articles` 分页、排序（推荐 / 最新）与难度筛选，主内容来自服务端；每篇进入 Reader。
- **词条与生词本**：`GET /words/{id}` 的真实释义、例句、词形、关系与 `GET /srs/state/{id}` 掌握状态；`/srs/notebook` 分页按来源筛选，词条页可加入或移出生词本（`source: manual`）。移除前会确认，不再有本地「5 秒撤销」。
- **词书**：`GET /srs/books`、`POST /srs/books/{id}/join`。切换当前词书前用对话框确认；已有词与今天已生成的学习计划保留。
- **进度**：`/stats/today` 的日指标加 `/stats/learning/curve?days=30` 的 30 日曲线与掌握分布。`correct_rate` 是 0–1 的数，空值显示为 「—」而不是 0；所有请求带 `X-User-TZ`。
- **设置**：`GET/PUT /users/me/settings`；每日任务词数滑块（`daily_remember_limit`，5–50，步长 1）、自动弹出和学习提示开关按差异保存；保存成功 / 失败 / 重试有明确状态。词数只影响之后生成的计划，不改写已生成的今日计划。学习提示开关仅保存 `hint_enabled`；契约尚未定义 l1–l3 的提示文案，因此页面不提供三档提示。
- **统计口径**：新学 / 复习 / 正确率 / streak 来自 SRS `study_attempts`；都随时间与日期筛选查询，不在浏览器伪装。

## 本地运行

需要 Node.js 20+（用 v24.14 验证），没有安装步骤。`server.mjs` 是一个零依赖的同源开发代理：静态提供 `app/`，并把 `/auth /users /srs /words /read /stats /reader` 转给 `API_ORIGIN`。`npm run check` 检查 JS 语法，`npm test` 用 Node 内置测试运行 `tests/` 下的静态验收。PowerShell：

```powershell
$env:API_ORIGIN = "http://127.0.0.1:8080"   # 网关地址，同源代理的转发目标
$env:PORT = 4173
node server.mjs
# http://127.0.0.1:4173/app/today
```

默认只监听 `127.0.0.1`。没有 `API_ORIGIN` 时 API 路由会返回明确的 502，不会假装有数据。生产不经过 `server.mjs`：网关直接提供静态文件并反代 API。

## Reader SPA（`reader/`）

`reader/` 是阅读画布前端，挂载路径 `/reader/`，提供文章列表、L0 正文与 L1 画布、L2 语法拆分、点词查词和加入生词本。接口、测试与目录说明见 [reader/README.md](reader/README.md)。

本地开发（Node.js >= 22.12）：

```powershell
cd reader
npm ci
npm run dev
# http://127.0.0.1:5174/reader/
```

`reader/` 的 Vite 开发服务器自己代理 `/read/`、`/auth/`、`/srs/`；根目录 `server.mjs` 仍只静态服务 `app/` 并代理 API 与现有 `/reader/` 静态站，不构建 Reader。生产构建在 `reader/` 执行 `npm run build`，产物 `reader/dist/` 的**内容**部署到 `/opt/reader/`；网关配置在后端仓库的 [deploy/gateway/README.md](https://github.com/Taler97/retain-the-word/blob/main/deploy/gateway/README.md)。

## 生产部署

- 将 `app/index.html`、`main.js`、`app.css`、`styles.css`、`tokens.css`、`fonts/` 放到 `/opt/app/`；`app/data.js` 是早期本地演示的遗留数据，不被加载，也不要打进发布包。
- 在 `reader/` 执行 `npm ci && npm run build`，把 `reader/dist/` 的**内容**复制到 `/opt/reader/`（保留 `index.html` 与 `assets/`）；网关 `/reader/` 静态托管并回退到 `/reader/index.html`，配置见后端仓库的 `deploy/gateway/nginx.conf`。
- 网关还需要 `/app/` 的 SPA 回退（找不到文件回 `/app/index.html`）与后端 API 同源反代；参考配置在后端仓库的 `deploy/gateway/nginx.conf`。当前配置在 `/app/` 上加 CSP 等响应头，并允许 `style-src 'unsafe-inline'` 与自托管字体 / data 图片。
- 部署依赖后端统一学习流程 v3（`/srs/study/answer`、`/srs/study/next`、`GET /srs/quick-known` 与 `/train/fsrs/compute-batch`）、user `daily_remember_limit`、stats `study_attempts` 导出和阅读画布；如果 `stats-service` 的客户端没有 `srs:attempts:export` scope，进度页会收到 403。语法 parse 还需在 read-service 的受保护 env 配置 `GRAMMAR_LLM_API_KEY`；没有 key 时只有该接口返回 `502 / 90004`，不是前端故障。

## 文件

```text
app/index.html        登录与应用屏的静态骨架（数据由 JS 载入）
app/main.js           路由、API 客户端、学习状态机与各页渲染
app/app.css           后加的状态、对话框、加载、学习结果与错误样式
app/styles.css        v2 原视觉与响应式基线
app/tokens.css        颜色/字族令牌
app/fonts/            自托管字体子集
server.mjs            零依赖本地静态 + 同源 API 代理
reader/               Reader SPA（React 19、TypeScript、Vite 7）
package.json          npm run dev / start / check / test（无第三方依赖）
tests/                Node 内置测试（词汇清单与秒杀恢复的源码、文案、样式契约）
design/ docs/         设计依据与历史文档（不是运行入口）
app-shots/            早期本地演示的旧截图，不代表当前 API 版本
app/data.js           旧本地演示数据，当前未引用，生产不分发
.local/               验收入口、QA 脚本与诊断，已被 gitignore
```

## 验证与已知边界

2026-12-19 用本地静态站点 + 网络 mock 在 Chrome 以 1440×1100 和 390×844 两个视口跑完整浏览器 QA：124/124 通过，覆盖三选一提交与真实 10 秒倒计时（到点不自动提交）、answer 后详情与同词刷新、详情失败 / 404 仍可下一个、next 503 重试、最后一条 answer 的 503 重试与整批回滚、秒杀名单分页 / 空态 / 越界、Today 与 Progress 的 v3 字段，以及移动端无横向溢出。空 `correct_rate` 显示 「—」，没有未捕获页面错误。这是 mock 验收，不等于生产验证；测试脚本只在本机 `.local/`，没有随仓库分发。

2026-12-24 又用本地静态站点 + Playwright 路由 mock 在 Chrome 验证了邮箱验证码注册：19 项检查通过，覆盖注册/登录字段显隐、邮箱归一化、发送中与冷却倒计时、换邮箱后重试、非数字过滤与前导零保留、缺失/过短验证码拦截、400/20006、503/90002、429/20005 错误提示与重试、成功注册后登录态写入与跳转；1440×900、390×844、320×780 三档宽度无横向溢出，无未捕获页面错误。这是 mock 验收，真实投递与生产验收仍待上线后完成。

2026-12-24 用本地静态站点 + Playwright 路由 mock（Edge headless）验证新用户词汇清单与秒杀恢复：39 项检查通过，覆盖邀请/加载/开始勾选与实时计数/空选提交/完成与跳过成功态/重进 `completed` 与 `skipped`/提交 503 后重试/409 重读终态/`unavailable` 与 GET 503 隐藏且不阻塞今日页/秒杀 `word=null` 旧词逐项恢复、失败行内重试、成功后移除、`restored:false` 刷新到空态；1440×1000 与 390×844 无横向溢出、开始/恢复按钮和清单行触达至少 44px、无未捕获页面错误。脚本与截图只在本机 `.local/`，未随仓库分发；依赖真实后端和真实选择的联合验收仍待上线后完成。这是 mock 验收，不代表生产验证。

上线后的生产验收 / 仍待处理：其它浏览器的响应式布局与无障碍实测；提示层级 UI（契约未定义）；没有 LLM key 的语法 parse（预期 502 / 90004）；公开注册的邮箱验证码需要后端先上线对应接口；没有自助找回密码入口，界面不承诺。新用户词汇清单依赖同批后端 `GET /srs/word-checklist`、`POST /srs/word-checklist/complete|skip` 与 `POST /srs/quick-known/{word_id}/restore` 上线；后端未部署或 flag 关闭时清单应安全隐藏，秒杀恢复的 `restored:false` 与错误提示只在本机 mock 验收过。**字体许可**仍待确认：`app/fonts` 沿用 v2 子集 woff2，授权和允许用户输入文案后的字形覆盖需要在公开商用前复核。早期 `app-shots/` 是旧的本地演示截图，不能作为当前上线验收证据。
