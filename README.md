# Retain / 留住 · v2 前端

> 读到的，留下来。

@@app/@@ 是 v2「卡片目录」前端：原生 ES Module，无框架、无构建步骤、无 npm 依赖。它已从本地演示改为调用同源的真实后端 API，覆盖账户、今日任务、阅读列表、词条、生词本、词书、学习流程和统计。阅读画布与 L2 语法拆分是后端仓库 @@apps/reader@@ 的独立 SPA，由网关挂在 @@/reader/@@；本仓库只负责从阅读列表 / 生词链接到此，以及共享登录态。

## 入口与路由

- 生产入口：@@/app/today@@；未登录会跳到 @@/app/login@@，登录后回到原目标。
- 页面：@@/app/login@@、@@/app/today@@、@@/app/read@@、@@/app/review@@（@@/app/new@@ 同义）、@@/app/word?word_id=...@@、@@/app/notebook@@、@@/app/books@@、@@/app/progress@@、@@/app/settings@@。
- 文章打开 @@/reader/articles/<article_uid>@@，由独立 Reader SPA 渲染。
- 无扩展名的路径由服务端回退到 @@app/index.html@@；资源相对 @@/app/@@ 提供。

## 已接入的真实行为

- **账户**：@@POST /auth/login@@、@@POST /auth/register@@（邮箱、8–128 密码、可选昵称）、@@POST /auth/refresh@@、@@GET /auth/me@@；「记住我」把会话放 localStorage，否则放 sessionStorage；401 时自动刷新一次，失败回登录页。打开 Reader 时把 access token 和用户摘要写入 sessionStorage 的 @@retain_reader.access_token@@ / @@retain_reader.user@@；Reader 的登录态也可反向供本应用采用。
- **今天**：@@GET /srs/today@@ 只读查看计划，不会因为打开页面就建计划；同时读取设置、streak、@@/stats/today@@、当前词书和一篇推荐。没有计划时按 @@daily_remember_limit@@ 显示今日名额。
- **学习**：从今日进入 @@POST /srs/study/enter@@，按 @@current_head@@（响应字段 @@word_id@@，提交时作为 @@word_uid@@）走 学习 → 第一次回忆 → 到期复习。学习卡调用 @@learn-complete@@；第一次回忆仅 @@again / hard / good@@，复习有四档。每次写操作带 canonical UUID 的 @@operation_id@@；409 / 10002 重新进入最新队列，503 / 90002 或断网时保留同一操作编号供重试。结果、下次复习日期、完成页和 remembered 进度来自服务端响应。
- **新词四选一（2026-12-18）**：仅 @@learn@@ 阶段、取到词条后，用 @@GET /words/search?q=…@@ 的同场词条生成三个不重复的中文释义干扰项，与 @@senses[0].zh@@ 组成 A–D 选项（答案位置按词确定，刷新不变）。作答前不显示词性、释义或例句；点选后锁定，标出正确/所选，给出反馈并展示释义和例句，再点「学完了，开始回忆」调用 @@learn-complete@@ 进入第一次回忆。四选一只帮助认识新词，不计分，不改变 @@grade@@ 契约。候选不足或搜索失败时退回原来的读词卡。@@first_recall@@ 仍只有三档自评、@@review@@ 仍只有四档自评，两者均不显示选择题。
- **阅读列表**：@@GET /read/articles@@ 分页、排序（推荐 / 最新）与难度筛选，主内容来自服务端；每篇进入 Reader。
- **词条与生词本**：@@GET /words/{id}@@ 的真实释义、例句、词形、关系与 @@GET /srs/state/{id}@@ 掌握状态；@@/srs/notebook@@ 分页按来源筛选，词条页可加入或移出生词本（@@source: manual@@）。移除前会确认，不再有本地「5 秒撤销」。
- **词书**：@@GET /srs/books@@、@@POST /srs/books/{id}/join@@。切换当前词书前用对话框确认；已有词与今天已生成的学习计划保留。
- **进度**：@@/stats/today@@ 的日指标加 @@/stats/learning/curve?days=30@@ 的 30 日曲线与掌握分布。@@correct_rate@@ 是 0–1 的数，空值显示为 「—」而不是 0；所有请求带 @@X-User-TZ@@。
- **设置**：@@GET/PUT /users/me/settings@@；每日新词数滑块 5–50（步长 1）、自动弹出和学习提示开关按差异保存；保存成功 / 失败 / 重试有明确状态。学习提示开关仅保存 @@hint_enabled@@；契约尚未定义 l1–l3 的提示文案，因此页面不假装提供三档提示，grade 不传 @@hint_level@@（后端默认 none）。
- **统计口径**：新学 / 复习 / 正确率 / streak 来自 SRS v2 @@study_attempts@@；都随时间与日期筛选查询，不在浏览器伪装。

## 本地运行

需要 Node.js 20+（用 v24.14 验证），没有安装步骤。@@server.mjs@@ 是一个零依赖的同源开发代理：静态提供 @@app/@@，并把 @@/auth /users /srs /words /read /stats /reader@@ 转给 @@API_ORIGIN@@。PowerShell：

```powershell
$env:API_ORIGIN = "http://127.0.0.1:8080"   # 网关地址，同源代理的转发目标
$env:PORT = 4173
node server.mjs
# http://127.0.0.1:4173/app/today
```

默认只监听 @@127.0.0.1@@。没有 @@API_ORIGIN@@ 时 API 路由会返回明确的 502，不会假装有数据。生产不经过 @@server.mjs@@：网关直接提供静态文件并反代 API。

## 生产部署

- 将 @@app/index.html@@、@@main.js@@、@@app.css@@、@@styles.css@@、@@tokens.css@@、@@fonts/@@ 放到 @@/opt/app/@@；@@app/data.js@@ 是早期本地演示的遗留数据，不被加载，也不要打进发布包。
- 网关需要 @@/app/@@ 的 SPA 回退（找不到文件回 @@/app/index.html@@）、@@/reader/@@ 与后端 API 同源反代；参考配置在后端仓库的 @@deploy/gateway/nginx.conf@@。当前配置在 @@/app/@@ 上加 CSP 等响应头，并允许 @@style-src 'unsafe-inline'@@ 与自托管字体 / data 图片。
- 部署依赖后端的 SRS v2、user @@daily_remember_limit@@、stats @@study_attempts@@ 导出和阅读画布；如果 @@stats-service@@ 的客户端没有 @@srs:attempts:export@@ scope，进度页会收到 403。语法 parse 还需在 read-service 的受保护 env 配置 @@GRAMMAR_LLM_API_KEY@@；没有 key 时只有该接口返回 @@502 / 90004@@，不是前端故障。

## 文件

```text
app/index.html        登录与 9 个应用屏的静态骨架（数据由 JS 载入）
app/main.js           路由、API 客户端、学习状态机与各页渲染
app/app.css           后加的状态、对话框、加载、学习结果与错误样式
app/styles.css        v2 原视觉与响应式基线
app/tokens.css        颜色/字族令牌
app/fonts/            自托管字体子集
server.mjs            零依赖本地静态 + 同源 API 代理
package.json          npm run dev / start / check（无第三方依赖）
design/ docs/         设计依据与历史文档（不是运行入口）
app-shots/            早期本地演示的旧截图，不代表当前 API 版本
app/data.js           旧本地演示数据，当前未引用，生产不分发
.local/               验收入口、QA 脚本与诊断，已被 gitignore
```

## 验证与已知边界

2026-12-18 在生产网关后用一次性账号走通：注册 / 登录 / 刷新恢复、新账号无计划与无词书状态、选 CET4 并设每日 5 词、5 次 @@learn-complete@@ 后依次首次回忆与 grade、结果与完成页、Today / Progress 同步、词书切换与取消、设置保存与刷新、阅读筛选、进入 Reader、词条真数据与生词本状态。空 @@correct_rate@@ 显示 「—」，浏览器 console 无错误。测试脚本只在本机 @@.local/@@，没有随仓库分发。

未在本轮验证 / 仍待处理：其它浏览器的响应式布局与无障碍实测；提示层级 UI（契约未定义）；没有 LLM key 的语法 parse（预期 502 / 90004）；公开注册的邮件验证 / 找回密码不存在，界面不承诺。**字体许可**仍待确认：@@app/fonts@@ 沿用 v2 子集 woff2，授权和允许用户输入文案后的字形覆盖需要在公开商用前复核。早期 @@app-shots/@@ 是旧的本地演示截图，不能作为当前上线验收证据。
