# v2 修订画布 · 今天 + 复习

这是对 [原 v2 设计稿](../v2/index.html) 做完产品 / 前端评审后的第一轮高保真修订稿。目标只有一个：**每屏只保留一个主角，把核心链路与危险状态讲清楚。**

原 v2 目录未改动；本轮新增都在本目录。画布依赖 [原 v2 的 tokens.css](../v2/tokens.css) 与字体资源，所以请把整个仓库作为服务根目录，不要单独移动此文件夹。

## 打开画布

在仓库根目录启动本地静态服务：

```powershell
python -m http.server 8766 --bind 127.0.0.1 --directory .
```

然后访问：**http://127.0.0.1:8766/design/v2-revision-canvas/**

请用本地 HTTP 打开，不要直接双击 HTML 走 `file://`：画布需要同源读取 iframe，才能让状态按钮、画布里的点击和说明文字保持同步。若 8766 被占用，换一个端口即可。

## 先看这三处

- [index.html](./index.html)：第 1 屏是画布入口；四个章节 `#today`、`#review`、`#settings`、`#scope` 可跳转。状态按钮切到哪个状态，桌面与手机两个 iframe 就一起切过去，下方说明文字也会同步。
- [today.html](./today.html)：把“今天”收敛为一张主卡 + 一个主动作。
- [review.html](./review.html)：先回忆、再看答案；答案默认确实不在画面里，选完评分再提交。
- [settings-states.html](./settings-states.html)：设置从初始、脏数据、保存中、已保存到失败的五态。

## 状态深链

`?state=` 只决定进入页面时的状态；进入后仍可继续点击、用键盘操作。点击操作也会回写给画布。

### 复习：五态

| 状态 | 你会看到 | 直达 |
| --- | --- | --- |
| `recall` | 只有单词、音标和发音；意思是隐藏的，只有一个「显示答案」按钮 | [review.html?state=recall](./review.html?state=recall) |
| `reveal` | 答案出现，同时出现四档自评；未选档位时提交按钮不可用 | [review.html?state=reveal](./review.html?state=reveal) |
| `saved` | 评分已提交；显示这次记录、下次见面日期与依据 | [review.html?state=saved](./review.html?state=saved) |
| `adjusted` | 你选了「良好」，但系统按「困难」记录；明确解释原因，不偷偷改 | [review.html?state=adjusted](./review.html?state=adjusted) |
| `degraded` | 评分已记下，间隔暂未计算；说明稍后会自动补上，不需要重新作答 | [review.html?state=degraded](./review.html?state=degraded) |

自评支持键盘 `1`–`4`；提交后焦点落到评分结果上。「继续下一个」回到 recall，「回到今天」回 [today.html](./today.html)。

### 设置：五态 + 离页守卫

| 状态 | 你会看到 | 直达 |
| --- | --- | --- |
| `clean` | 初始已保存：每日新词 20 个、高亮生词开 | [settings-states.html?state=clean](./settings-states.html?state=clean) |
| `dirty` | 改成了 30 但未保存；保留当前生效仍是 20 的说明 | [settings-states.html?state=dirty](./settings-states.html?state=dirty) |
| `saving` | 表单锁定，按钮显示「正在保存…」，只有服务端确认后才说已保存 | [settings-states.html?state=saving](./settings-states.html?state=saving) |
| `saved` | 这次保存 30 已生效；表单与生效版本一致 | [settings-states.html?state=saved](./settings-states.html?state=saved) |
| `failed` | 保存失败，但 30 还在；有可重试的错误提示与「重试保存」 | [settings-states.html?state=failed](./settings-states.html?state=failed) |

在 `dirty` / `failed` / `saving` 时点返回，会弹出离页确认；`saved` 或 `clean` 时直接回到今天。每日新词只接受 5–100 的整数；空值、越界不是「已保存」。真实浏览器关闭 / 刷新也会在未保存时触发原生确认。

## 这轮改了什么

- **今天**：不再把词书、阅读、进度、连续学习都摆成同等分量的卡片。主卡是「今天还剩 26 个词」与「开始复习」，下面才是今日完成进度和两条轻量入口。
- **导航**：桌面从 7 个入口收为「今天 / 阅读 / 词库 / 进度」+ 设置；手机固定 5 项底栏（今天 / 阅读 / 词库 / 进度 / 设置），补上了之前移动端完全消失的设置入口。
- **复习**：答案默认不显示；必须经过 先回忆 → 看答案 → 选评分 → 提交 → 看反馈。保存中、已保存、服务端按实际难度调整、只记录未算间隔都有对应状态，不是一句均码的成功文案。
- **设置**：去掉「打开就写设置已保存」的谎报。dirty / saving / saved / failed 各自有明确差异；失败不会丢编辑，保存中不可再改，离开未保存会确认。
- **手机**：390 px 下复习单词字号改为随宽度缩放，避免之前 93.6 px 字号把 390 宽撑到 399 宽；主要触控目标 ≥ 44 px。

**未纳入本轮的主导航是占位**：画布内「阅读 / 词库 / 进度」只阻止默认跳转。它们是原 v2 里还需要重做的页面，不是本轮完成的新页面。

## 范围边界

- 已做：今天桌面 / 手机；复习 5 态与键盘；设置 5 态、校验、保存失败与离页确认；390 px 实测。
- 未做：新词卡、学新词、全部完成、阅读 / 词书 / 进度 / 生词本页面、删除撤销、词书切换警告、真实接口 / 同步冲突 / 持久化。
- 下一轮：新词卡复用复习的节奏；阅读移动端「词条」与同步入口；收口 P1；完整眯眼测试。

### 已知可再收口

`review.html` 的三个条件视图各有一个 `<h1>`（同一时刻只显示一个，可访问性树中也只暴露当前一个）。这轮未为了形式去拆语义，后续如要严格单 h1 可在一起收口。

所有数字、日期、单词均为 2026-12-16 的设计示例，不连接真实接口。

## 验证

Chrome 无头模式，在 1440×960 / 1440×1000 / 390×844 以及响应式回归宽度 1440、1024、768、390、320 上注册过自动检查：

- 主交互 QA：**78 PASS / 0 FAIL**。覆盖状态切换、iframe 回写、焦点、键 1–4 评分、保存状态机、校验、失败重试、丢弃、离页守卫。
- 响应式：**55 PASS**。所有页面与状态的横向滚动宽度都不超过视口。
- 直接页可访问性 / 键盘 / 弹窗：**19 PASS**。含答案后焦点、Tab 顺序、`focus-visible`、Enter 提交、真实点击弹窗、beforeunload。
- 无 console error / page error / request failure；字体已加载；不依赖网络资源。
- 20 张最终截图在 [images/](./images/)，截图前已等字体加载，并关闭了动画。

验证脚本和日志只留在本工作区 `.local/`（临时，不属于画布交付）。这些是自动验收，不等于已经做过人工视觉满意度的最终判断。

## 截图速览

![画布入口 1440](./images/canvas-1440.png)

![今天 1440](./images/today-1440.png)

![复习 recall 1440](./images/review-recall-1440.png)

![复习 reveal 1440](./images/review-reveal-1440.png)

![设置失败态 390](./images/settings-states-failed-390.png)

其余：画布 `canvas-1440-full.png` / `canvas-390.png`，今天 390，复习五态 1440 + recall / reveal / saved 390，设置五态 1440 + failed 390，以及 `settings-leave-dialog-390.png`。
