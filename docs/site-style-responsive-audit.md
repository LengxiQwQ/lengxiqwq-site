# 全站样式体系、三端响应式与流萤基准深度审计报告

> **文档用途**：本报告为供下一位高级架构审查 / 设计 AI 审阅并重新敲定全站三端样式与响应式架构标准的完整事实基线。全部统计数据、源码行号与浏览器实测像素均于 2026-12-31 从主仓 `d:\Projects\lengxiqwq-site` 实测提取（严格只读扫描 70+ 样式与组件源码文件 + 隔离后台 Chrome 多端量测）。
>
> **当前代码状态分界**：
> - **已完成并部署上线**（`main@9f022863`）：多主题运行时架构、家族契约、纯核心协调、公共服务、壁纸多对多与聊天工作区解耦（对应 [site-refactor-status.md](site-refactor-status.md)）。
> - **正在验证并即将单独推送的 3 项纯 Bug 修复（非架构性）**：① 主页「翻开手账」及 `#mj-articles-anchor` 滚动压头；② 手机快滚/回滚慢加载（收窄 `main.css` `content-visibility: auto` 仅限 `.expressive-code`、移动端降级 `#mj-paper-edge` 与实时 `<feTurbulence>`、首屏封面 `eager` 与已缓存图零淡入直出）；③ 手机主页 Hero 贴纸数据驱动 5 枚安全槽位（消除右上裁边与 `:nth-child` 硬隐藏）。
> - **明确保留待重新定架构的系统性债务（本报告核心主题）**：全站根字号与字阶体系、三端断点与平板网格契约、CSS `@layer` 优先级与 `!important` 治理、`kit.css` 控件原语体系、5 套子页皮肤重复层、`z-index` 层级体系、触屏 `:hover` / 视口 `dvh` / 安全区 / 无障碍契约。

---

## 一、核心背景结论：为什么手账手机版与 iPad 版明显不如流萤顺手？

1. **底层多主题架构三端已打通，但视觉/排版体系仍是“桌面优先 + 零散手写”**：前两轮重构受「严禁借重构改变原有视觉、交互与布局」红线约束，原样保留了旧手账的样式与断点。
2. **「双重缩水」导致手机版全面偏小且难点击**：
   - [Layout.astro](../src/layouts/Layout.astro#L196) 在 `< 768px` 给 `<html>` 设了 `text-[14px] md:text-[16px]`（`1rem = 14px`）。
   - 流萤（`classic-firefly`）原版按 `14px` 校准且有 `--mobile-type-*` 兜底；而手账大量样式按桌面 `16px` 心智硬写超小 `rem`（`0.48rem ~ 0.84rem`），叠加 `<= 680px` 二次缩水，造成 **-12.5% ~ -25% 双重缩水**（实测首页 `< 36px` 交互元素高达 **242 个**，全自研源码 **81 处**字号在 `<768px` 实算 `< 10px`）。
   - 例外：文章详情与关于页 Markdown 正文由 [markdown.css](../src/styles/markdown.css) 锁定 `16px / 行高 27.2px`，与流萤持平。
3. **iPad 布局与流萤分裂为两套标准**：流萤在 `768px–1279px` 将双侧栏垂直合并到左单列（`"rail-start main" / "rail-end main"`）；手账在 `960px–1199px`（覆盖 iPad `1024 / 1080 / 1180 / 1194px` 横屏）另造了 `"rail-start main" / "rail-end rail-end"` + `column-count: 2` 右栏摊底规则，观感割裂。

---

## 二、原版流萤（Firefly）值得全站学习的 7 大工程支柱

### 支柱 1：CSS Cascade Layers 层级治理、低特异性基线与 O(1) 选择器防风暴
- **源码证据**：
  - [Layout.astro](../src/layouts/Layout.astro#L203-L205) 在 `<head>` 最前置内联 `@layer properties, theme, base, components, utilities;`，锁死全站级联顺序，不受 Astro CSS 产物拼接顺序影响。
  - [main.css](../src/styles/main.css#L16-L22) 在 `@layer base` 重置 `a, a:link, a:visited { color: inherit; text-decoration: inherit; }` 防 iOS Safari 强染蓝链且不压过 utility。
  - [main.css](../src/styles/main.css#L45-L58) 将移动端输入框防自动缩放（`font-size: var(--mobile-type-input) !important`）放进 `@layer base`——按 CSS Cascade Layers 规范，低层的 `!important` **高于**高层的 `!important`，单点压制旧控件任意内联字号类。
  - [main.css](../src/styles/main.css#L25) 用 `@custom-variant dark (&:where(.dark, .dark *));` 保证暗色变体零额外特异性；[main.css](../src/styles/main.css#L91-L109) 用 `:where(...):focus-visible` 建立零特异性可覆盖焦点基线（配套 `.focus-ring-inset`），[display-settings.css](../src/styles/display-settings.css#L79-L85) 用 `:has(> input:focus-visible)` 将滑块焦点抬升到外框。
  - [main.css](../src/styles/main.css#L184-L223) 用精确 O(1) 类列表取代 `[class*="..."]` 与 `*` 通配符，杜绝万字长文换肤样式失效风暴；[main.css](../src/styles/main.css#L61-L82) 用 Tailwind v4 `@utility expand-animation` 封装零布局影响的按压底纹。
- **架构启示**：优先级应由 `@layer` 层序决定，而非靠越写越长的选择器或 767 处 `!important` 军备竞赛。

### 支柱 2：OKLCH 单色相动态派生体系与首帧零闪烁暗色链路
- **源码证据**：
  - [variables.styl](../src/styles/variables.styl#L1-L165) 仅凭无单位 `--hue` 通过 `oklch(L C var(--hue))` 派生整套亮/暗语义色；[tags.css](../src/styles/tags.css#L7-L20)、[categories.css](../src/styles/categories.css#L3-L48)、[toc.css](../src/styles/toc.css#L50-L128) 用 `color-mix()` 零硬编码衍生交互态。
  - [Layout.astro](../src/layouts/Layout.astro#L807-L821) 明确规避 Astro `<style define:vars>`（会把变量挂到 `body` 内联样式从而遮蔽 `:root` 皮肤覆写）。
  - [Layout.astro](../src/layouts/Layout.astro#L201) + [L429-L466](../src/layouts/Layout.astro#L429-L466)（及 [setting-utils.ts](../src/utils/setting-utils.ts#L342)）首帧四联同步：`html.dark`、`colorScheme`（防 iOS Auto Dark Mode）、代码块 `data-theme` 与 `meta[name="theme-color"]`。
  - [expressive-code.css](../src/styles/expressive-code.css#L27-L44) 通过 `--ec-collapse-bg-color: var(--ec-frm-edBg)` 桥接第三方插件变量；[markdown-extend.styl](../src/styles/markdown-extend.styl#L21-L60) 用 `mask-image + currentColor` 染色单份 SVG。
- **架构启示**：所有页面与组件只消费跨家族中立语义层（`--site-*`），皮肤只填色板，绝不把皮肤变量或硬编码 hex/暖棕阴影渗入业务组件。

### 支柱 3：单一计算引擎驱动的三端布局网格契约
- **源码证据**：
  - [responsive-utils.ts](../src/utils/responsive-utils.ts#L139-L221) `computeGridColumns()` 是全站列几何唯一真源，SSR（[sidebar-effective-utils.ts](../src/utils/sidebar-effective-utils.ts#L36-L48)）与 Swup 软导航（[grid-layout-utils.ts](../src/utils/grid-layout-utils.ts#L28-L69)，带 `lastAppliedGeometry` 短路）共用同一纯函数。
  - 11 个 CSS 自定义属性（`--cols-md/xl`、`--areas-md/xl`、`--left/right-display-md/xl`、`--grid-sidebar-width`、`--content-ratio-md/xl`）挂在共同祖先 `#content-panel-inner`（[MainGridLayout.astro](../src/layouts/MainGridLayout.astro#L190)），让 `#main-grid` 与 `.site-footer` 共享同源宽度收窄比例。
  - [layout-base.css](../src/styles/layout-base.css#L29-L95) 纯 CSS 消费并保留 `--preset-*` 预设钩子；[SidebarColumn.astro](../src/components/layout/SidebarColumn.astro#L45-L67) 用 `display: contents` 透明化外壳，平板（`768–1279px`）用 `"rail-start main" "rail-end main"` 零 DOM 搬迁合并双侧栏；内容列固定 `min-w-0 overflow-x-clip overflow-y-visible`（防宽代码撑爆 `1fr`，又不破坏 `sticky` 与纵向浮层溢出）。
- **架构启示**：宿主网格契约必须唯一，`host-persistent-grid.css` 与 `layout-base.css` 应共享同一套 Named Grid Areas 与断点语义，彻底删除 `isolation.css` 重复网格规则。

### 支柱 4：声明式定位、合成层 FLIP 与滚动路径零 Reflow
- **源码证据**：
  - [Layout.astro](../src/layouts/Layout.astro#L765-L777) 解析期同步写属性与 `html[data-layout-init]` 首帧禁动画锁；[layout-base.css](../src/styles/layout-base.css#L6-L169) 纯 CSS 解析 `--content-top`，非首页横幅用 `transform: translateY(-20vh)` + 标题反向平移取代 `height` 过渡。
  - [swup-transitions.ts](../src/utils/swup-transitions.ts#L681-L720) 切页采用标准 FLIP 且明确**不挂持久 `will-change: transform`**（防软导航后文字发糊）；进度条用 WAAPI（[L56-L91](../src/utils/swup-transitions.ts#L56-L91)）彻底消灭 `void offsetWidth` 强制回流。
  - [grid-layout-utils.ts](../src/utils/grid-layout-utils.ts#L109-L155) 把 `offsetHeight` 布局读取抽离到切页缓存函数，滚动回调只做纯类切换。

### 支柱 5：规范级 `backdrop-filter` 防白闪工程
- **源码证据**：
  - [navbar.css](../src/styles/navbar.css#L25-L70) 将 `backdrop-filter` 下沉到 `#navbar > div::before`（`z-index: -1`）防祖先生成 backdrop root 截断子下拉菜单毛玻璃，并用 `@property --navbar-surface-blur` 平滑插值模糊半径。
  - [layout-base.css](../src/styles/layout-base.css#L202-L217) `.navbar-hidden` 只过渡 `translate`、严禁过渡 `opacity` 根治毛玻璃白闪。
  - [NavMenuPanel.astro](../src/components/layout/NavMenuPanel.astro#L142-L222) 在同一滑动容器内把毛玻璃底板、遮罩、抽屉内容拆成三层并覆盖 iOS Safari 底栏后方防闪白。

### 支柱 6：跨子页公共样式契约与零 CLS 防护
- **源码证据**：
  - [pages-bundle.css](../src/styles/pages-bundle.css#L1-L14) 用 `@import ... layer(components)` 首屏预收口 9 份子页结构样式，消除 Swup 切冷门页样式延迟注入且保证 utility 层权更高。
  - [common.css](../src/styles/pages/common.css)、[card-grid.css](../src/styles/pages/card-grid.css)（参数化 `--card-grid-min-width`）、[tags.css](../src/styles/tags.css) / [categories.css](../src/styles/categories.css)（视觉原语与尺寸解耦）。
  - [markdown.css](../src/styles/markdown.css#L113-L124) `.horizontal-scroll-container`（`overscroll-behavior-x: contain` 阻断横滑误触返回）；[Waline.astro](../src/components/comment/Waline.astro#L507-L656) 图片宽高哈希 `#vw=W&vh=H` 预留 `aspect-ratio` + 移动端取消盖楼二次左缩进（[L2081-L2084](../src/components/comment/Waline.astro#L2081-L2084)）。

### 支柱 7：声明式浮层无障碍状态机与触屏交互精细化
- **源码证据**：
  - [floating-panel-utils.ts](../src/utils/floating-panel-utils.ts) 以 `MutationObserver` 统一观测 `.float-panel-closed`，自动完成“先归还焦点再 `inert` + `aria-hidden`”、同步触发器 `aria-controls`/`aria-expanded`、`Escape` 归还、`guardFloatingPanelOpenThisTick()` 同 tick 冒泡保护、iOS `visualViewport` 定位与动画后双 rAF 解滚动锁。
  - [main.css](../src/styles/main.css#L34-L43) 用复合媒体查询 `(width < 768px), (height < 500px) and (width < 1024px) and (hover: none) and (pointer: coarse)` 覆盖横竖屏手机并建立 7 级 `--mobile-type-*`（`12px~18px` + `input 16px`）。
  - [expressive-code.css](../src/styles/expressive-code.css#L264-L292) 用 `@media (hover: none)` 实现触屏代码块首点显形复制钮且隐藏期 `pointer-events: none`。

---

## 三、原版流萤自身的 8 项局限与坑点（不能照搬，新标准须超越）

| # | 流萤局限 / 坑点 | 源码位置 | 危害 | 新架构建议如何超越 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **全局根字号双尺度陷阱（`14px` vs `16px`）** | [Layout.astro](../src/layouts/Layout.astro#L196) (`text-[14px] md:text-[16px]`) | `<768px` 下全站所有 `rem` 自动缩水 12.5%（`text-xs` 沦为 `10.5px`、`h-11` 缩成 `38.5px`），逼得流萤自己在 `main.css` / `display-settings.css` / `Waline.astro` 四处反向打 `px` 补丁 | **三端统一恒定 `html { font-size: 16px }`**，间距/热区/正文三端等尺，大标题用 `clamp()` 或语义字阶弹性缩放 |
| 2 | **`content-visibility: auto` 误伤交互容器** | [main.css](../src/styles/main.css#L200-L204)（已作为纯 Bug 收窄） | 隐式激活 `contain: layout style paint`，裁切溢出浮层并导致回滚重新空白重排 | 仅允许纯静态封闭块（离屏 `.expressive-code`、已折叠 `details`） |
| 3 | **封面图默认 `opacity-0` + `500ms` 淡入** | [CoverImage.astro](../src/components/common/CoverImage.astro#L60)、[ImageWrapper.astro](../src/components/common/ImageWrapper.astro#L100)（已作为纯 Bug 优化） | 已缓存图与首屏 LCP 被人为延迟半秒显示 | 首屏/已缓存图零淡入直出，仅未缓存懒图 `150ms` 短渐显 |
| 4 | **6 处 `max-width: 768px` 差 1px 重叠 + 15 个零散断点** | `main.css:678`、`toc.css:140`、`Waline.astro:1951`、`markdown-extend.styl:273,391,498`、`dynamic.css:959`、`fancybox-custom.css:87` | `768px`（iPad Mini）同时命中 `max-width: 768px` 与 `min-width: 768px` 打架 | 全站统一采用现代 CSS Range Syntax（`width < 768px` / `768px <= width < 1280px` / `width >= 1280px`） |
| 5 | **“纸面 Token”与实装割裂 + Stylus/CSS 双工具链** | [variables.styl](../src/styles/variables.styl#L226-L318) 定义 `--z-*` / 侧栏宽但全站几乎未消费 | 裸写 `z-50 / z-80 / z-1400 / z-9999`，Stylus 与 CSS 割裂不利于静态守卫 | 废弃死变量，迁入纯 CSS `@layer theme` 唯一真源 |
| 6 | **`--mobile-type-*` 覆盖盲区大 & 子页重复网格** | 全仓仅 9 文件引用 `--mobile-type-*`；`dynamic.css` 大量 `0.65~0.8rem`；`booknav/sponsor/friends` 重复 `.card-grid`；`media-grid.css` 绑祖先属性 + `!important` | 多子页手机字号跌破 `11px`；媒体栅格脱离流萤侧栏属性即错列 | 建立全站最小 `12px` 硬底线，统一收敛 `.card-grid`，`media-grid` 升级为 `@container` 容器查询 |
| 7 | **大量 `!important`、历史双份规则与减弱动效缺位** | `layout-styles.css:225-685`（60+ `!important`）；`banner-home.css` 12 段重复 `@media`；`main.css:484-519` 禁用态排除手账；多文件缺 `prefers-reduced-motion` | 难以演进，禁用态在多主题分裂，动效敏感用户缺全局保护 | `@layer` 替代 `!important`；`clamp()` 压缩横幅规则；禁用态与 `prefers-reduced-motion` 收归 `@layer base` 全家族共享 |
| 8 | **常驻 GPU 合成层 & 滚动双层 rAF** | `CoverImage.astro:192` 常驻 `translateZ(0)`；`waves.css:21-31` 常驻 `will-change`；`scroll-utils.ts:126-147` 双 rAF + 每帧 `getElementById` | 推高移动端显存占用、滚动响应滞后 1 帧 | `will-change` 仅限活动过渡窗口；滚动合入单 rAF 并缓存固定 DOM 引用 |

---

## 四、自研多主题/皮肤/组件 10 大反模式全量体检（70 文件去注释扫描）

### 总览量化表

| # | 审计维度 | 严重度 | 实测核心量化数据 | 代表性源码位置 |
| :-: | :--- | :-: | :--- | :--- |
| 1 | **字号与单位混乱** | **P0** | 自研 **213 处** `font-size`，**53 种**不重复值（`0.48rem~1.5rem` 按 `0.01rem` 乱写），**0 处**用变量或 `--mobile-type-*`；**112 处 `<0.75rem`**，**81 处 `<768px` 实算 `<10px`** | `HeroZakkaStamp.svelte:165` (`0.48rem=6.7px`)、`ThemeChromeSlot.svelte:678` (`0.58rem`)、`MacaronSearchModal.svelte:405-413`（用 `transform: scale(0.875)` 反向缩回 `14px` 对抗 `16px` 防缩放） |
| 2 | **断点无政府状态** | **P0** | 全范围 **26 个**不同 `px` 阈值、**56 种** `@media`；仅自研自造 **15 个宽度断点**（`1580/1560/1340/1200/1120/1024/960/900/880/768/767/720/680/640/480`）+ **4 处 JS 硬编码断点** | `MacaronFooter.svelte:821` (`1580`) vs `isolation.css:177` (`1560`) 差 20px 错位；`1200` vs 流萤 `1280` 导致 `media-grid.css` 错判列数；`1120` 导航变抽屉 vs `1024` JS 切移动端撕裂 |
| 3 | **控件绕开 `kit.css`** | **P0** | 自研 `.svelte` 共 **82 个 `<button>`**，仅 **3 个（3.7%）** 用 `.ui-btn`，**0 个**用 `.ui-icon-btn`，**79 个（96.3%）绕开**；`.ui-dropdown-surface` **0 处复用**反被复制 2 份 | [kit.css](../src/styles/home-themes/kit.css#L61-L78) 自身写死 `1.68/1.96/2.24rem` 零响应式且 `L154` 用 `transform: scale()` 破坏 `translateX(-50%)`；`MacaronCenterFeed` 手搓 8 套按钮；全站残留 **56 处** `.v01-lace-btn` 等旧类名 |
| 4 | **`!important` 滥用与缺 `@layer`** | **P0** | 共 **767 处 `!important`**（自研/宿主/皮肤 **493 处** + `pages/` **274 处**）；自研仅 **1 处** `@layer`（10 行） | `host-workspace.css`(131)、`isolation.css`(104)、`chat/responsive.css`(89)、`strawberry-lace/skin.css`(80)、`subpage-skin.css`(55)、`host-persistent-grid.css`(31)；`host-persistent-grid` 与 `isolation.css` 对 `#main-grid` 互相 `!important`；`body` 背景连盖 **5 重 `!important`** |
| 5 | **`z-index` 无体系（已冲突）** | **P1** | **0 处**用 `--z-*`；合并 **51 个**硬编码整数（自研 `-1~180` 共 162 处，`pages/` 飙到 `2147483646` 共 87 处） | **3 处真实冲突**：① `MacaronFooter.svelte:381` (`20`) > `#main-grid` (`10`) 页脚反超主网格；② 移动抽屉（`120`）被 `#theme-chrome-top` (`80`) 堆叠上下文锁死，低于 `#display-setting`(`145/165`) 与风格弹窗(`180`)；③ 搜索弹窗(`150`) 低于风格面板(`160/180`) |
| 6 | **间距/圆角/阴影/色值碎片化** | **P1** | `border-radius` **297 处 / 47 种**（仅 7.4% 用变量，含 `1px~15px` 全整数）；`gap` **61 种**（0.5% 变量）；`padding` **191 种**（0.4% 变量）；`box-shadow` **102 处**硬编码；`macaron/*.svelte` **30 行**硬编码 hex | 组件硬写暖棕 `rgba(84,58,42,...)` 阴影与 hex，切冷色皮肤渗脏影；`MacaronCenterFeed.svelte:1145,1194,1560` 混用 `rem` 左内边距与 `px` 装订线（`30px`），手机 `14px` 根下文字距装订红线仅剩 `5.7px` |
| 7 | **DRY 破坏、重复皮肤与死代码** | **P0** | 5 份子页皮肤 **3435 行**复制粘贴；**5 套**变量前缀（`--v01-*` 残留 **463 处**）；**27 处死选择器** `#macaron-journal-root`/`.mj-shell` | `subpage-skin.css`(607) + 4 份 `skins/*/skin.css`(344+922+771+791) 反复复写 `.card-base`/`.timeline-card`（已致 `ocean-soda:616` 与 `cyber-vapor:730` 残留 `.timeline-card` 外框回归）；`MacaronMusicPlayer.svelte:854` 重名覆盖 `primitives.css:499` 的 GPU `scaleY()` `@keyframes mjEqBar` 退化为触发重排的 `height` 动画 |
| 8 | **GPU 性能、悬停粘滞与动效断层** | **P0** | 自研 **213 处 `:hover` 中 0 处**用 `@media (hover: hover)`；5 份内联 `<feTurbulence>` + 1 个 4 级 SVG 位移滤镜；`chat` 含 21 处 `backdrop-filter` / 10 处常驻 `will-change` / 7 处 `transition: all` | 触屏点击后放大/粗框悬停态粘滞不消；`primitives.css:511` `prefers-reduced-motion` 绑在死选择器 `#macaron-journal-root/.mj-shell` 上，导致中栏文章流、搜索弹窗、风格切换器全部漏保护；`GinghamAvatarBoard.svelte:154` 静止态常驻 `will-change: transform` |
| 9 | **视口、安全区、锚点与 `:nth-child` Hack** | **P1** | 自研 **0 处 `env(safe-area-inset-*)`**；全范围 **20 处原始 `vh`**（自研 5 + `pages/` 15）；`scroll-margin-top` 4 套不一；**2 处 `:nth-child` 隐藏业务元素** | 移动抽屉、搜索弹窗、Hero 底栏、悬浮书签均无安全区避让；`isolation.css:48` `100vh` 与弹窗 `76vh` 在 iOS 软键盘/地址栏下裁切；`MacaronFooter.svelte:890` `:nth-child(5,6)` 隐藏店员 + `L166` JS `matchMedia(680px)` 强耦合 |
| 10 | **无障碍、焦点与微热区** | **P1** | `<div role="button">` 嵌套 `<button>`（WCAG 违规）；搜索框 `outline: none !important` 无替代态；焦点基线绑在死选择器漏盖中栏与弹窗 | `ZakkaGrandHero.svelte:1341,1379,2235` 贴纸嵌套删除键且 hover-only 触屏不可发现；`.mj-wp-dot` 与 `.mj-heat-cell` 仅 **`12×12px`** 无扩大热区；`isolation.css:460-475` 焦点环漏盖 `#swup-container` |

---

## 五、手机端（`390×844`）与 iPad（`768 / 1024 / 1180px`）真实 Chrome 像素对照

### 1. 手账 vs 流萤手机端关键指标实测

| 维度 / 控件 | 手账（`macaron-journal`）现状 | 流萤（`classic-firefly`）现状 | 差距评估 |
| :--- | :--- | :--- | :--- |
| HTML 根字号（`<768px`） | `14px`（按 16px 写的 rem 整体打 87.5 折） | `14px`（原生校准） | 手账偏小根源 |
| 顶栏功能按钮 | **`28.3 × 28.3px`**（风格按钮 `84 × 31px`） | **`39 × 39px`**（风格已收成图标） | 过小且占横向空间 |
| 首页文章标题 / 元信息 / 分类 | `16.0px` / `10.6px` / `9.9px` | `18.9px` / `14px` / `14px` | 全部明显偏小 |
| 首页精选项目描述 / 标签 | `11.6px` / `9.7px` | — | 跌破 12px 可读底线 |
| 首页筛选胶囊 / 分页按钮 | 高 `28px` / **`32 × 32px`** | — / **`44 × 44px`** | 点击易误触 |
| 侧栏简介 / 公告正文 | `11.2px` / `11.5px` | `14px` | 明显偏小 |
| 音乐播放器控件 | 静音 **`17px`** / 模式 `26px` / 切歌 `27px` / 播放 `32px` | 播放 `42px` / 切歌 `40px` / 模式 `32px` | 静音与切歌极难点击 |
| 文章详情 Markdown 正文 | `16px / lh 27.2px` | `16px / lh 27.2px` | 良好，与流萤持平 |
| 首页 `< 36px` 交互元素总数 | **242 个** | 显著更少 | 缺乏统一热区阶梯 |

### 2. 全站手机子页（`390×844`，全页 0 横向溢出）顺带发现的偏小控件
- **长文章 `/posts/...`**：Waline 提交钮 `49×28px (10.5px)`，右下悬浮控件内按钮 `23×23px`。
- **标签 `/tags/`**：36/46 个标签胶囊仅 `29px` 高（`12.25px`），篇数标注 `10.5px`。
- **项目 `/projects/` & 相册 `/gallery/`**：筛选胶囊 `29–31px` 高（相册 53/63 交互控件 `< 36px`），外部徽标 `10.5px`。
- **友链 `/friends/`**：排序切换钮 **`77×22px (10.5px)`**、类别徽标 **`9.1px`**、筛选钮 `31px`。
- **朋友圈 `/fcircle/`**：视图切换钮 `py-1 text-xs`（实算约 `26px` 高、`10.5px`）。
- **留言板 `/guestbook/`**：RSS 订阅与复制图标钮 `24×32px / 26×32px (10.5px)`。
- **关于 `/about/`**：底部统计/日志入口卡描述 `10–10.5px`。
- **公共浮层**：手账抽屉次级胶囊 `34px (11.5px)`、配色圆点 `27×27px`、音效钮 `60×27px (10.6px)`；风格面板副文 `10.2px` / 徽标 `9px`。
- **聊天室 `/chat/?mock=1`**：正文 `14px / 22.1px` 清晰无溢出；顶栏风格钮 `47×26px`、工具键 `32×32px`、回应胶囊 `24px` 高；列表含 5 处 `content-visibility: auto`。

### 3. iPad 实测布局现状
- `768×1024`（竖屏 iPad）：手账 `< 960px` 掉入单列堆叠（总高 `6647px`）；流萤已启用左单列合并双侧栏。
- `1024×768` / `1180×820`（横屏 iPad 9/10/Air/Pro 11"）：手账全部命中 `960–1199px`，左栏 `270px` 粘左、**右栏横跨底部 `973–1129px` 双列摊开（高 `942–968px`）**；流萤 `1024×768` 左单列自然合并双侧栏（`947px + 1935px = 2882px` 紧贴主栏 `2930px`）。

---

## 六、建议沉淀的全站通用基础设施标准总表（供下一位架构师审定）

| 基础设施维度 | 建议全站唯一真源标准 | 关键规范 / Token 建议 |
| :--- | :--- | :--- |
| **1. CSS `@layer` 总序** | [Layout.astro](../src/layouts/Layout.astro) 首帧锁定全局层序 | `@layer properties, theme, base, host-layout, skin, components, subpage-skin, skin-overrides, utilities;`（预计可消除自研 **~80% / 380–400 处 `!important`**） |
| **2. 根字号与 8 级字阶** | 废除 `<768px` 根 `14px` 缩水，全站恒定 `16px` 根字号 + 中立 `--site-type-*` | `--site-type-caption: 0.75rem (12px 硬底线)`、`meta: 13px`、`label: 14px`、`body: 15px`、`prose: 16px`、`input: 16px`、`section: 16–18px`、`title: clamp(1.25rem, 2.2vw, 1.5rem)`、`display: clamp(1.75rem, 4vw, 3rem)` |
| **3. 统一 4 档断点 + 单一 TS 常量** | 现代 Range Syntax 对齐流萤/Tailwind，彻底废除 15 个野生断点与 6 处 `max-width: 768px` | `sm: 640px`、`md: 768px`、`lg: 1024px`、`xl: 1280px` + `Mobile-Compact` 触屏横屏复合查询；组件内列数改 `@container` 或 `auto-fill + minmax()`；导出单一 `src/core/breakpoints.ts` 供 JS 消费 |
| **4. 统一宿主三端网格** | 合并 `isolation.css` 网格进 `host-persistent-grid.css`，与流萤 `layout-base.css` 语义对齐 | 桌面 `>= 1280px` 三栏（或 1100px 视审定）→ 平板 `768–1279px`（或 `960–1279px`）合并双侧栏到左单列（`"rail-start main" / "rail-end main"` + 右栏接 `stickyBottomRail`）→ 手机单列正文置顶；内容列恒定 `min-w-0 overflow-x-clip overflow-y-visible` |
| **5. 控件与热区阶梯（`kit.css` 升级）** | 升级 `.ui-btn` / `.ui-icon-btn` / `.ui-dropdown-surface`，收回 79 个散写按钮 | 桌面 `32 / 36 / 40px`，触屏最小 `36 / 40 / 44px`（视觉小钮用 `::after` 扩热区至 `40–44px`）；用独立 `scale` 属性替代 `transform: scale()` 防破坏定位；统一清退 56 处 `.v01-lace-btn` |
| **6. 9 层 `--z-*` 与间距/圆角/偏移/安全区** | 纯 CSS `@layer theme` 唯一定义，废除 51 个裸整数与 47 种圆角 | `--z-backdrop(-1) / base(1) / content(10) / decor(20) / sticky(40) / topbar(80) / floating(100) / drawer(200) / lightbox(300) / progress(400)`；4–5 档圆角、4px 间距网格、`--site-sticky-offset` 统一吸顶偏移、全浮层/抽屉补齐 `dvh/svh` + `env(safe-area-inset-*)` |
| **7. 皮肤瘦身与材质性能分层** | `subpage-skin.css` 改为单份变量驱动骨架 + 材质分层 Token | 删减 4 份 `skins/*/skin.css` 约 **1800–2000 行**重复子页选择器与 463 处 `--v01-*`；213 处 `:hover` 统一收口 `@media (hover: hover)`；清零 27 处死选择器恢复焦点与全局 `prefers-reduced-motion`；清理嵌套按钮与 `mjEqBar` 重排动画 |
| **8. 架构守卫升级** | 写入 `tests/refactor/architecture-guard.test.ts` | 静态拦截：新增自研 `!important`、未登记野生断点、无 `hover: hover` 缩放态、裸 `100vh`、`--v01-*` / `#macaron-journal-root` / `.mj-shell` 回流、裸大数 `z-index` |

---

## 七、建议交给下一位高级架构 AI 重点裁定的 6 个关键决策点

1. **全站根字号是否从 `text-[14px] md:text-[16px]` 彻底改为三端恒定 `16px`**？（评估对原版流萤现有 Tailwind 页面在手机端的视觉密度影响，是否需要配合微调流萤 2–3 处大容器内边距，换取全站永久消除 `rem` 缩水与双套字号体系。）
2. **平板（iPad）双栏合并断点定在 `768px <= width < 1280px`（100% 对齐流萤横竖屏）还是 `960px <= width < 1280px`（竖屏 iPad 保持宽幅单列）**？以及 11 寸横屏 iPad（`1180–1194px`）是否维持左合并双栏还是提前紧凑三栏？
3. **`@layer` 准确分层命名与 `host-workspace.css`（131 处 `!important`）的去 `!important` 边界**：如何在不回退聊天室隔离保护的前提下，将宿主层与皮肤层纳入正式级联。
4. **`subpage-skin.css` + 4 套 `skins/*/skin.css`（3435 行）的去重参数化契约**：具体抽象出哪 10–15 个 `--subpage-*` / `--mj-body-bg-*` 变量，既能砍掉 ~1800 行重复 CSS、消除 `.timeline-card` 这类跨皮肤漏修回归，又完整保留手账 / 草莓 / 汽水 / 霓虹各自的视觉气质差异。
5. **移动端手账顶栏「风格切换」按钮是否对齐流萤收敛为图标按钮**（释放 ~45px 空间让 5 枚按钮统一达标 `38–40px`），以及 79 个散写按钮回迁 `kit.css` 的分批边界（避免一次性回归面过大）。
6. **`MacaronNavbar` 移动抽屉的挂载层级**：当前抽屉渲染在 `z-index: 80` 的 `#theme-chrome-top` 内部被堆叠上下文锁死，是否将其迁入全局 `#site-overlay-layer`（`SiteOverlayHost.svelte`）或统一走 `data-floating-panel` 状态机彻底解决层级与焦点问题。
