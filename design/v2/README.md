# Retain / 留住 · v2「卡片目录」

无依赖的 HTML 视觉评审稿。中性卡纸、图书馆蓝、衬线大标题和 11 个页面；业务范围与 v0.1 相同。

- 交互原型：[`index.html`](index.html)
- 一页看全方向： [`overview.html`](overview.html)
- 设计说明：[`../../docs/07-v2-视觉重做.md`](../../docs/07-v2-视觉重做.md)
- 截图：[`shots/`](shots/)

## 打开

直接用浏览器打开 `index.html`。如果 `file://` 下字库被拦截，在仓库根目录起一个静态服务器：

```powershell
python -m http.server 8080
# http://localhost:8080/design/v2/index.html
```

这只是文件服务器，不是产品后端。页面不发网络请求，也没有构建步骤。

- 切屏：底部黑色画面条，或单击 rail 导航；按钮和筛选是演示交互。
- 直达：`index.html?screen=reader`。`screen` 取值：`today` `review` `new` `read` `reader` `word` `notebook` `books` `progress` `settings` `auth`。
- 隐藏画面条：再加 `&bare=1`，例如 `index.html?screen=today&bare=1`；截图即这样拍。
- 尊重浏览器历史：画面切换会 pushState，浏览器返回会回到上一个画面。
- 本地演示状态只在内存里，刷新回到示例数据；不写 localStorage，不接 API。

## 目录

```text
index.html      11 屏结构与示例内容（一次只显示一屏）
tokens.css      颜色、字族、尺寸与 @font-face
styles.css      全局、11 屏、组件、响应式（1180 / 1060 / 980 / 900 / 800 / 640 / 420）
app.js          画面切换、生词本筛选、设置表单、评分、词书与书架筛选
overview.html   视觉评审板：方向、色板、字体、11 屏 × 桌面/手机缩略图
shots/          11 屏 × desktop(1440×1000) / mobile(390×844)，整页截图；另有 overview 截图
fonts/          当前文案子集：Newsreader、Noto Serif SC、Noto Sans SC、IBM Plex Mono
```

## 三件需要知道的事

1. **截图的桌面视口是 1440×1000，手机是 390×844，不是固定高度。** `*-desktop.png` / `*-mobile.png` 是整页截图：桌面只有 word（1116）、reader（1004）、settings（1211）高过视口，其余 1000；手机整页高度 887–2144。
2. **中文字库只是原型子集。** `noto-sans-sc-subset.woff2` / `noto-serif-sc-subset.woff2` 覆盖本稿的 652 个字符（CJK 520 个）。新增文案、用户输入或进入生产前必须替换为完整字库 / 动态子集，并确认许可证。
3. **这是设计原型，不是产品。** 数据是示例；评分提交后不会有真实间隔，设置只做乐观保存演示，生词本计数也不影响复习计划。真实接口边界见 [`../../docs/04-状态文案与适配.md`](../../docs/04-状态文案与适配.md) 与 [`../../docs/06-验证与评审问题.md`](../../docs/06-验证与评审问题.md)。

## 已验证

- 本地 Chromium headless，1440 / 1024 / 768 / 390 / 320 宽 × 11 屏：无页面横向溢出、无被裁的文本文本节点、无 `< 11px` 叶子文字；只有活动屏在布局中。
- 四种字族的当前文案字体都加载；无网络失败或 pageerror。
- 29 项演示交互回归通过（切屏、历史、键盘评分、筛选、生词本、设置保存等）。完整记录见 [docs/07](../../docs/07-v2-视觉重做.md)。
- `overview.html` 在五个宽度通过相同几何检查，22 张缩略图全部加载。

未做人工逐张视觉签收、屏幕阅读器实测、Firefox / Safari / 真实手机、真实用户测试或性能测量。
