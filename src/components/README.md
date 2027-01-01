# 📦 Components 组件目录

先查[需求与代码定位表](../../docs/site-architecture.md)。下列路径记录当前组件，新增代码前要确认实际使用者。目标职责见[实施手册](../../docs/site-refactor.md)，不要因旧目录仍在就复制第二份实现。

## 组件放在哪里

| 需求 | 位置与边界 |
| --- | --- |
| 所有页面都用的站点动作 | 查 `src/core/`（`siteActions`、`audioCoordinator`、`overlayCoordinator`）、`src/services/`（`searchService`、`audioService`）、`layout/SiteOverlayHost.svelte` 与 `features/`。组件调用动作，不注册第二个 Swup、音频管理器或主题存储 |
| 跨家族基础控件 | 从 `common/` 和 `shared/` 找真实调用方。保留键盘、焦点、点击目标和即时反馈。已有 `shared/emoji/` 供评论与聊天复用 |
| 流萤与未来分支 | `layout/`、`widget/`、`controls/` 与 `src/themes/families/firefly/`。流萤布局留在家族，站点级动作抽到公共服务 |
| 手账四款共同导航、卡片、播放器 | `home-themes/macaron/` 与 `src/themes/families/macaron/`，公共样式收口于 `src/styles/home-themes/{tokens,primitives,kit,isolation,subpage-skin}.css`（规范见[手账规范](../../docs/design-macaron-zakka-journal.md)） |
| 单一皮肤专属图案和动画 | `home-themes/skins/<skin-id>/`（皮肤元数据静态注册在 `macaronSkinRegistry.svelte.ts`，组件静态导入）。不得复制整套交互或修改其他皮肤 |
| 聊天室 | `pages/chat/` 持有内部状态与布局（`default`/`focus` 共用单实例 `DefaultChatShell.svelte`）。[工作区指南](../../docs/chat-page-implementation-plan.md)规定全站动作入口、颜色和换肤连续性 |

默认展示手账。先保留现有交互，必须统一时先参考流萤，再参考手账。站点壁纸入口走同一主题选择。不要按皮肤名写业务分支。

## 动态组件

- `widget/Dynamic.astro`：显示最新动态的侧边栏组件。
- `pages/dynamic/DynamicFeed.svelte`：负责动态 JSON 加载、搜索、年份筛选和分页。
- `pages/dynamic/DynamicGallery.astro`：动态图片网格、轮播和灯箱。
- `pages/dynamic/DynamicInlineComments.astro`：单条动态的按需评论区。
- `pages/dynamic/DynamicItem.astro`：动态条目的服务端渲染组件。
- `pages/dynamic/DynamicItemTemplate.astro`：动态条目的客户端渲染模板。

## 📁 目录结构

### 🏗️ layout/ - 页面布局组件

负责整体页面框架和布局结构的组件。

- `CategoryBar.astro` - 分类栏组件
- `ConfigCarrier.astro` - 配置载体组件
- `DropdownMenu.astro` - 下拉菜单组件
- `Footer.astro` - 页脚组件
- `Navbar.astro` - 导航栏组件
- `NavMenuPanel.astro` - 导航菜单面板
- `PostCard.astro` - 文章卡片组件
- `PostMeta.astro` - 文章元数据组件
- `PostPage.astro` - 文章页面布局组件
- `SideBar.astro` - 侧边栏组件

### 🎮 controls/ - 导航和交互控件

页面导航和用户交互功能组件。

**导航控件**
- `BackToComment.astro` - 返回评论区按钮
- `BackToHome.astro` - 返回主页按钮
- `BackToTop.astro` - 返回顶部按钮
- `FloatingControls.astro` - 右下角悬浮控件容器
- `FloatingTOC.astro` - 浮动目录组件
- `ScrollDownIndicator.astro` - 向下滚动指示器
- `ArchivePanel.astro` - 归档面板组件（服务端渲染 + 客户端筛选/折叠）

**交互组件**
- `DisplaySettingsIntegrated.svelte` - 站点设置与壁纸入口
- `LightDarkSwitch.svelte` - 明暗模式
- `Search.svelte` - 搜索功能
- `ImmersiveReading.astro` / `ImmersiveTOC.astro` - 沉浸阅读和目录

### 🔧 common/ - 公共可复用组件

通用的 UI 组件和工具组件，支持跨项目复用。

**基础 UI 组件**
- `ButtonLink.astro` - 链接按钮
- `ButtonTag.astro` - 标签按钮
- `DropdownItem.astro` / `.svelte` - 下拉选项
- `DropdownPanel.astro` / `.svelte` - 下拉面板容器
- `FloatingButton.astro` - 悬浮按钮基础组件
- `Icon.svelte` - 图标组件（带加载状态和错误处理）
- `WidgetLayout.astro` - 小部件布局容器

**内容和展示组件**
- `CoverImage.astro` - 封面图组件（支持本地图片和随机图API）
- `ImageWrapper.astro` - 图片包装器（支持本地和远程图片）
- `Markdown.astro` - Markdown 内容样式包装器
- `PioMessageBox.astro` - 消息框组件（Live2D/Spine 消息显示）
- `Timeline.astro` / `TimelineItem.astro` - MDX 时间线组件（左侧竖线节点，条目支持日期/标题/正文 Markdown、节点换色和内置图标）
- `Steps.astro` / `StepItem.astro` / `Badge.astro`  - MDX 内容组件（编号步骤条、内联徽章）

**分页组件**
- `ClientPagination.svelte` - 客户端分页（JavaScript 控制）
- `Pagination.astro` - 静态路由分页（Astro 原生）

**列表与筛选组件**
- `FilterControls.svelte` - 筛选控制组件（胶囊筛选按钮，bangumi/vndb/mal 共用）
- `TabNav.svelte` - 标签导航组件（支持 URL hash 深链，bangumi/vndb/mal/bilibili 共用）
- `GridSkeleton.svelte` - 媒体网格加载骨架

### 🧩 widget/ - 小部件

侧边栏中使用的各种功能小部件。

- `Advertisement.astro` - 广告组件
- `Announcement.astro` - 公告组件
- `Calendar.astro` - 日历组件
- `Categories.astro` - 分类组件
- `Music.astro` - 音乐播放器小部件
- `Profile.astro` - 个人信息/社交链接小部件
- `SidebarTOC.astro` - 侧边栏目录组件
- `SiteInfo.astro` - 站点信息组件
- `SiteStats.astro` - 站点统计组件
- `SpineModel.astro` - Spine 看板娘组件
- `Tags.astro` - 标签组件

### ✨ features/ - 全局功能特效组件

全局加载的功能增强和特效组件。

**管理器（初始化和管理功能）**
- `FancyboxManager.astro` - Fancybox 图片查看器管理
- `FontSetup.astro` - 字体加载和管理（基于 Astro Font API）
- `KatexManager.astro` - Katex 数学公式渲染管理
- `MusicManager.astro` - 全局音乐播放管理器（单例，管理唯一 audio 元素和播放状态，通过 CustomEvent 同步所有 MusicPlayer 视图实例）

**功能组件**
- `EncryptedContent.astro` - 加密内容组件
- `EncryptedPost.astro` - 加密文章组件
- `Live2DWidget.astro` - Live2D 看板娘组件
- `MusicPlayer.astro` / `MusicPlayerView.astro` - 音乐播放器呈现，委托 MusicManager 管理播放
- `SakuraEffect.astro` - 樱花飘落特效
- `SpineModel.astro` - Spine 看板娘组件
- `TypewriterText.astro` - 打字机动画效果

### 📃 pages/ - 页面特定组件

特定页面使用的组件，不用于其他页面。

- `AdvancedSearch.svelte` - 高级搜索组件

**pages/bangumi/** - 番组计划页面组件
- `BangumiGrid.svelte` - 番组网格布局组件
- `BangumiSection.svelte` - 番组分类展示组件
- `Card.svelte` - 番组卡片组件

**pages/gallery/** - 相册页面组件
- `AlbumCard.astro` - 相册卡片组件
- `PhotoCard.astro` - 照片卡片组件

### 💬 comment/ - 评论系统组件

第三方评论系统集成组件。

- `index.astro` - 评论主组件
- `Artalk.astro` - Artalk 评论集成
- `Disqus.astro` - Disqus 评论集成
- `Giscus.astro` - Giscus 评论集成（GitHub 讨论）
- `Twikoo.astro` - Twikoo 评论集成
- `Waline.astro` - Waline 评论集成

### 📊 analytics/ - 数据统计组件

网站分析和统计集成组件。

- `GoogleAnalytics.astro` - Google Analytics
- `La51Analytics.astro` - 51la 统计
- `MicrosoftClarity.astro` - Microsoft Clarity
- `UmamiAnalytics.astro` - Umami 统计

### 🔧 misc/ - 杂项工具组件

其他辅助和工具类组件。

- `License.astro` - 许可证信息显示
- `RecommendedPost.astro` - 推荐文章组件
- `SharePoster.svelte` - 分享海报生成

---

## 🗂️ 分类原则

| 分类 | 用途 | 特点 |
|------|------|------|
| **layout/** | 页面布局和结构 | 决定整体页面框架 |
| **controls/** | 导航和交互 | 用户交互功能 |
| **common/** | 通用可复用组件 | 跨多个页面/组件使用 |
| **widget/** | 侧边栏小部件 | 侧边栏特定组件 |
| **features/** | 全局功能特效 | 全局加载的增强功能 |
| **pages/** | 页面特定组件 | 仅在特定页面使用 |
| **comment/** | 评论系统 | 第三方服务集成 |
| **analytics/** | 数据统计 | 分析和统计服务 |
| **misc/** | 工具和辅助 | 其他杂项功能 |
