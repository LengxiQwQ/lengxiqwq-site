# 全站架构与改动归属

本文定义长期职责。日常修改先看第 1、2 节，按需要查第 3 节接口、第 4 节壁纸、第 5 节切页或第 6 节扩展。表中路径是迁移起点，实际代码与[实施记录](site-refactor-status.md)决定现状。目标目录和计划不能当作已实现的能力。

## 1. 先保住用户的操作

1. **先原样保留各入口已经好用的行为。** 对照点击路径、手势、键盘、即时反馈、加载失败、焦点、返回位置和播放连续性。共享代码不能以少一个入口、多一次点击、丢状态或多等一拍为代价。
2. 两处有意不同的行为，用同一能力配不同参数或保留局部呈现。**确实只能有一种行为时，优先当前仓中原版流萤的对应操作，其次手账。** 先记录差异和理由。流萤缺少某功能时保留现有能力。涉及删功能、改业务或额外交互取舍，先列给用户决定。
3. **默认主题是手账**（`macaron-journal`）。仅在没有有效选择时使用默认值。已有访客的有效主题、外链与偏好继续有效。默认展示和交互参照是两个独立决定。
4. 本次明确的产品变化是**站点主题与主壁纸绑定**。聊天室纳入全站，内部视觉本期只同步颜色。重构不顺带改文案、排序、触发时机、动效时长、设备断点或功能开关。

### 操作反馈与提示

- 点击、触摸或键盘触发后立即反馈。资料、弹窗和抽屉先显示框架，内部数据再加载。已有数据直接显示。加载中能取消或关闭，失败能就地重试或退出。
- 筛选、排序和刷新时在原控件内或旁边预留反馈位置，不插入一行把已有内容挤下去。首屏空列表、追加分页和错误状态可单独处理。
- 清楚的文字按钮和反复出现的常见操作无需重复提示。确有帮助时使用现有自定义 Tooltip，避免与原生 `title` 重叠。图标按钮保留明确的 `aria-label` 和键盘焦点。

## 2. 收到需求先查这张表

从用户实际点击的入口追到事件、状态写入和渲染位置。下表给出迁移前的定位线索。代码移动时更新本表，避免后续 AI 按旧路径重建副本。

| 需要改变的东西 | 当前起点 | 唯一负责方与边界 |
| --- | --- | --- |
| 三端断点、网格、控件度量和样式层级 | [全站三端样式与响应式架构标准](site-responsive-architecture.md) · [整改后的源码复审](site-refactor-main-review.md) | 宿主统一轨道与区域，组件按可用空间排列，皮肤只改材质与具名部件。三端标准是专项迁移目标，日常修改不顺带改断点 |
| 全站切页、进度、取消、后退、锚点 | [Swup 配置](../astro.config.mjs)、[切页](../src/utils/swup-transitions.ts)、[滚动](../src/utils/swup-scroll-transition.ts) | 核心导航。家族可提供动效参数或滚动目标，不能另注册一套导航 |
| 首帧、常驻区域、站点状态栏、全站弹窗 | [Layout](../src/layouts/Layout.astro)、[MainGridLayout](../src/layouts/MainGridLayout.astro)、[宿主适配器](../src/layouts/siteHostAdapter.ts)、[常驻宿主网格](../src/styles/host-persistent-grid.css)、[工作区外壳](../src/styles/host-workspace.css)、[边缘色](../src/core/browserChrome.ts)、[独立浮层宿主](../src/components/layout/SiteOverlayHost.svelte)、[槽位](../src/components/home-themes/ThemeChromeSlot.svelte) | 宿主负责空间、外壳边界、浏览器边缘色与文档寿命。全站搜索、设置面板（`#site-overlay-layer`）、明暗面板与全局 Toast 独立挂载，不藏在被隐藏的页脚或顶栏里 |
| 新增页面、首页分页、404、工作区、中立数据 | [页面描述](../src/core/pageDescriptor.ts)、[中立数据服务](../src/services/siteData.ts)、[首页状态交接](../src/core/homeFeedState.ts)、[路由规则](../src/components/home-themes/routes.ts)、[路由页](../src/pages/) | 页面显式声明类型（如 `404.astro` / `chat.astro`），宿主按路由切片提供中立数据并由家族 `resolvePresentation` 决定有效布局。跨家族以稳定文章 ID 交接位置，不强行统一每页条数 |
| 切换主题、首帧识别、单一真源与存储迁移 | [契约](../src/themes/contracts/)、[单一目录](../src/themes/registry.ts)、[生产静态组装](../src/themes/assembly.ts)、[选择真源](../src/core/selectionStore.ts)、[同源解析](../src/core/themeResolver.ts)、[首帧](../src/components/home-themes/HomeThemeInit.astro)、[运行时](../src/components/home-themes/state.ts)、[切换器](../src/components/home-themes/SiteStyleSwitcher.svelte) | 单一主题目录、生产静态组装（DEV 样例经编译期虚拟模块剥离）与单一提交入口。选择器经 `siteActions.selectTheme` 提交并消费结构化结果，不维护第二份名单 |
| 更换站点壁纸、Hero 圆点、流萤选图 | [壁纸目录](../src/themes/wallpaperCatalog.ts)、[SSR 壁纸桥](../src/services/siteWallpaperCatalog.ts)、[壁纸引擎](../src/themes/wallpaperBinding.ts)、[壁纸决策器](../src/core/wallpaperSelector.ts)、[站点动作](../src/core/siteActions.ts)、[手账 Hero](../src/components/home-themes/macaron/ZakkaGrandHero.svelte)、[流萤壁纸](../src/components/layout/WallpaperSection.astro)、[取色防过期](../src/utils/color-extract-utils.ts)、[设置](../src/components/controls/DisplaySettingsIntegrated.svelte) | 主题与主壁纸灵活多对多（M:N，当前 5 张配图为暂定）。多图/单图/Hero/Layout 统一消费同一决策器；预览（`previewOnly`）不写正式偏好；跨主题选图原子单次提交。个人图片及覆写归内容仓 |
| 搜索、快捷键、导航抽屉、网站设置、浮层锁 | [纯核心站点动作](../src/core/siteActions.ts)、[宿主浮层状态](../src/core/siteOverlayState.svelte.ts)、[浮层协调](../src/core/overlayCoordinator.ts)、[宿主适配器](../src/layouts/siteHostAdapter.ts)、[搜索服务](../src/services/searchService.ts)、[流萤控件](../src/components/controls/)、[手账服务](../src/components/home-themes/services/) | `src/core/` 零反向依赖 `components/`；动作适配器、快捷键 `Ctrl+K`、搜索弹窗、Toast 与滚动锁按文档寿命归宿主持有；家族只提供触发入口并保留原有搜索范围与焦点归还 |
| 播放、歌词进度、歌单状态、音频互斥 | [音频协调](../src/core/audioCoordinator.ts)、[公共音频服务](../src/services/audioService.ts)、[MusicManager](../src/components/features/MusicManager.astro)、[播放器视图](../src/components/features/MusicPlayerView.astro)、[手账音乐桥](../src/components/home-themes/macaron/musicStore.svelte.ts)、[手账播放器](../src/components/home-themes/macaron/MacaronMusicPlayer.svelte) | 播放状态归唯一 `<audio>` 与 `audioService` 共享边界（手账桥接与流萤视图共同消费），皮肤只按 `visualParts` 换视觉部件。聊天点歌经 `pauseSiteMusic` 互斥 |
| 只改流萤及其分支的导航、侧栏、文章卡 | [流萤家族](../src/themes/families/firefly/)、[流萤布局](../src/components/layout/)、[小部件](../src/components/widget/) | 流萤家族（与手账平级）。涉及两家共用的动作向上提取，不把流萤 DOM 当公共接口 |
| 手账全系列的按钮、卡片、字距、页脚 | [手账家族](../src/themes/families/macaron/)、[手账组件](../src/components/home-themes/macaron/)、[家族样式与原语](../src/styles/home-themes/)（含 `kit.css` 与 `isolation.css`） | 手账家族。先查实际消费方，确认四套都走该组件或规则。只改一个公共定义 |
| 只改汽水的图案或霓虹播放器外观 | [皮肤目录](../src/components/home-themes/skins/) | 该皮肤的变量、资源或 `visualParts` 具名视觉部件（未声明槽位自动逐项回退手账默认部件）。禁止改其他皮肤、宿主、页面和 Swup |
| 文章正文、归档、某个子页结构 | [子页样式](../src/styles/pages/)、[首屏样式入口](../src/styles/pages-bundle.css)、[页面组件](../src/components/pages/) | 页面拥有内容结构和功能，家族提供表面样式。避免在每个页面写一份主题分支 |
| 聊天室顶栏、边缘颜色、键盘、气泡与连接 | [页面](../src/pages/chat.astro)、[聊天偏好单源](../src/components/pages/chat/chatPreferences.ts)、[ChatApp](../src/components/pages/chat/ChatApp.svelte)、[皮肤映射](../src/styles/pages/chat/theme-skins.css)、[聊天室指南](chat-page-implementation-plan.md) | 站点动作与外层工作区外壳归宿主，聊天内部滚动、偏好与输入归工作区，连接归引擎。内部消费中立 `--site-*` 语义色（0 `--mj-*`）自动跟色 |
| 文章、站点导航数据、个人壁纸与私有配置 | [双仓说明](../AGENTS.md)、[配置说明](../src/config/README.md) | 改内容仓源数据。禁止手改同步影子、把私人资源清单写进公共组件或从主仓反向同步 |

**找不到位置时**，先回答“谁创建它、谁写状态、哪些页面复用、什么时候释放”。只在两个以上调用方确认具有同一种语义时提取共同逻辑。需要某个家族的例外，放回家族的呈现或配置。仍不明确就列出分歧，不能先加 URL、元素 ID 或主题名特判止痛。

## 3. 依赖与状态的边界

```text
用户操作 → 站点动作或页面动作 → 对应的状态拥有者 → 视图
                                      ↓
页面信息 + 已选主题 + 个人偏好 + 可用视口 → 呈现结果
                                      ↓
             常驻宿主 → 家族布局 → 页面内容与皮肤装饰
```

| 模块 | 负责 | 不得承担 |
| --- | --- | --- |
| 核心与公共服务 | Swup、进度、滚动、主题解析、视口、音频协调、搜索、全站浮层 | 认识某款皮肤、依赖聊天内部组件、复制私有配置 |
| 宿主 | 首帧、常驻区域、页面挂载点、文档属性与浏览器边缘颜色 | 读取某家族内部 DOM 决定行为 |
| 页面 | 路由语义、数据、业务、页面状态、内部滚动与清理 | 复制导航外壳、绕开全站主题写根变量 |
| 界面家族 | 布局、家族组件、交互呈现、视觉默认值和可替换部件 | 再建路由、播放器、搜索索引或整站状态机 |
| 皮肤 | 固定壁纸、颜色、材质、素材、局部装饰和视觉部件 | 业务分叉、直接改全局事件、跨组件选择器改结构 |
| 用户偏好 | 明暗、音效、字号、密度、聊天布局等已有设置 | 与主题争夺站点主壁纸 |

**依赖方向**。核心只依赖中立类型和浏览器能力。宿主负责组装家族、页面和服务。页面与家族通过数据、插槽和动作协作，不互相导入内部实现。皮肤由所属家族消费。主题登记或兼容迁移可以包含具体 ID，公共运行逻辑不按具体 ID 分支。跨家族数据类型不得直接别名成手账专属数据。

**寿命**。全站服务随文档存在，家族装饰随家族释放，页面业务随真正的页面离开释放，菜单与拖拽等临时状态随交互结束释放。使用明确的清理函数取消监听、计时器、观察器和过期任务。换肤不能给整个站点、正文或 ChatApp 加按主题重建的 key。跨岛共享实例在浏览器内复用，服务端不得共享访客状态。

### 目标目录和最小接口

以下路径用于安排迁移。保留有用的现有实现，优先在原位置明确接口。只有当旧职责已迁完才移动目录并更新定位表。不要先建一批空目录或并行的第二套框架。

```text
src/
├── layouts/                           Astro 文档、常驻区域与内容挂载点
├── core/                              导航、过渡、滚动、主题选择、生命周期、视口
├── services/                          搜索、音频、设置、通知等公共动作
├── components/
│   ├── common/、shared/                跨家族的控件与共享功能
│   └── pages/<feature>/               页面内部状态和交互，含 chat/
├── themes/
│   ├── contracts/                     家族和页面共用的中立类型
│   ├── registry.ts                    从声明汇集目录，供首帧和运行时消费
│   └── families/<family>/
│       ├── family.ts                  区域、布局、默认视觉部件
│       ├── layouts/、components/、styles/
│       └── skins/<skin>/              声明、变量、装饰、可选视觉部件
├── pages/                             Astro 路由、页面元数据和静态内容
└── styles/                            公共语义变量、基础样式和页面结构
```

| 约定 | 最少要能表达 | 使用方 |
| --- | --- | --- |
| 页面描述 | 页面种类、是否首页、当前分页、标题和内容锚点、布局需求、滚动归属 | Astro 首帧与 Swup 读取同一描述。页面无须知道当前皮肤 |
| 主题声明 | 公开主题 ID、家族、皮肤、主壁纸引用、菜单预览、旧标识兼容 | 由一份声明派生轻量目录，首帧无需加载所有交互组件 |
| 家族呈现 | 输入页面描述和偏好，给出区域可见性、布局、标题栏及可选部件 | 宿主应用呈现结果，家族不得自行切页或操作其他家族 |
| 站点动作 | 选择主题、选择主壁纸、打开搜索或设置、关闭与恢复焦点 | 点击、触摸、键盘与聊天栏共用同一动作，保留各自触发方式 |
| 状态交接 | 捕获与恢复锚点、挂载、取消、离开和释放 | 导航统一协调，页面只清理自己的资源。切换颜色无需调用页面离开 |

例如点击汽水主壁纸，选图入口按壁纸标识反查主题 ID，调用和主题菜单相同的选择动作。站点核对资源与当前请求，应用新主题，手账播放器只更新外观，聊天室只继承颜色。任一入口都无需知道汽水的图片路径、播放器造型或聊天气泡类名。

## 4. 主题目录与固定壁纸

### 一个用户选择，对应一份定义

| 保留的公开 ID | 家族 | 皮肤或定位 |
| --- | --- | --- |
| `macaron-journal` | Macaron | `zakka-paper`，默认手账 |
| `macaron-v01` | Macaron | `strawberry-lace`，草莓 |
| `theme-ocean-soda` | Macaron | `ocean-soda`，汽水 |
| `theme-cyber-vapor` | Macaron | `cyber-vapor`，霓虹 |
| `classic-firefly` | Firefly | 原版流萤，兼容旧 `native` 标识 |

流萤与手账平级。以后流萤分支复用流萤家族，手账新皮肤复用手账家族。渲染方式与家族身份分开，家族相等就按同族切换，不依赖 `native-ssr` 或 `custom-svelte`。电影等不同布局单独成家族，不继承手账网格。

每个可选主题声明稳定 ID、家族、皮肤、展示名称和预览、固定站点壁纸标识、所需资源及可选装饰。每个家族声明区域布局、可用部件和默认样式。构建时从声明派生首帧数据、选择菜单、资源索引、壁纸反查和类型。禁止在选择器、首页、聊天室、CSS 显隐规则里手抄枚举。

纯元数据与组件构造函数分开。皮肤可提供具名视觉部件，使用父 `.svelte` 静态导入，必要时由构建期生成等价的静态入口。禁止把组件构造函数放进 `.svelte.ts` 注册表或 `$state`。先验证现有构建和 HMR 能力，普通配色皮肤无需额外生成器。

### 主题与站点主壁纸采用灵活多对多配置

- **多对多关系**：一个主题可声明 1 张（单图固定）或多张（该主题内自由切换）站点主壁纸（`wallpapers: { defaultWallpaperId, wallpaperIds }`），同一张壁纸也可被多个主题共同引用；桌面与手机裁切属于同一壁纸标识，切设备、刷新或切明暗不随机乱换图。无 Hero 的页面仅隐藏展示区域，保留当前选择。
- **选图动作分流**：当选中的壁纸在当前主题的可选列表内时，原地切换当前主题的壁纸并记忆；当该壁纸不属于当前主题且唯一归属单个主题时，通过同一主题选择动作无缝切换目标主题并应用该壁纸；若被多个其他主题共享则由调用方显式指定目标主题，不靠猜测。壁纸显示模式、透明度与取色等设置不能偷偷改选中主题。
- **初始暂定分配与扩展**：当前 5 套公开主题按配色和谐各分配 1 张初始默认壁纸（暂定方案，未定稿，见 `src/themes/registry.ts` 与 `src/themes/wallpaperCatalog.ts`），绝不据此锁死 1 对 1；后续在任意主题的 `wallpaperIds` 增删或由内容仓覆写即可灵活切换单图/多图或跨主题共享；旧随机或自动轮播偏好保留旧值与可回退路径。
- **局部背景独立**：聊天室已有按面板选取的本地背景、裁切、密度和材质继续保留，选择这些局部背景不会联动全站。文章封面、相册和装饰图不参与站点主壁纸反查。

### 首帧、旧选择和失败

首帧在本地存储可用时按有效 `?theme=`、有效 `lengxi-home-theme`、可唯一迁移的旧主壁纸选择、默认手账的顺序解析。保留有效主题链接的既有记忆行为。旧主题与旧壁纸冲突时以主题为准。仅当旧壁纸确实代表用户主动选择且匹配唯一时才迁移，不能把历史默认值当作偏好。兼容 `lengxi-hero-wallpaper-v2`、流萤壁纸相关选项和旧属性，保留回退所需的原值。`theme` 明暗设置、代码高亮 `data-theme` 均不能占用为网站主题 ID。

静态 HTML 无法预知本地偏好。Astro 输出可靠的默认结构、页面信息和必要样式，首帧脚本消费同源轻量数据，再交给运行时。禁止启动时两套解析互相覆盖。无存储、损坏值、失效 ID、旧缓存或资源失败时仍可导航。切换先准备目标所需资源，再一次提交界面及选择，失败保留旧界面和选择。冷启动资源缺失用稳定的同主题底色或占位，不把其他主题图片写回偏好。

## 5. 导航、滚动与视觉隔离

- 继续使用 Astro 静态输出、Svelte 交互和一套 Swup。普通站点页面走 `Layout.astro → MainGridLayout.astro`。保留站点头部、内容锚点、必要的常驻区域和独立浮层。普通切页保留外围实例，同族换肤只更新必要变量与装饰，跨族先准备后切换差异区域。禁止并行运行多套完整外壳。
- 当前 Swup 配置除 `#swup-container` 外还有横幅、侧栏动态区与悬浮目录。先查每个区域的更新责任和实际插件行为，再收敛。不得直接删配置或宣称已完成单容器迁移。保留 `visit.animation.wait` 的防提前白屏效果。
- 目标页面提供类型、布局需求和滚动归属，路径只作预判。首页与数字分页显示手账 Hero，排除 404。处理真实不存在的 URL、锚点、查询串和历史恢复。`/chat/` 是 `workspace`，`/404/` 是 `single`。保留后台、嵌入评论和分析页现有豁免范围。
- 导航与换肤分开准备，统一协调最终提交。变更开始立即反馈，旧内容保留到新内容可用。过期异步结果不得覆盖较新的页面或主题，取消和失败都要结束进度、解除临时锁、恢复可交互状态。动画只作用于变化的区域，尊重减少动态效果设置。
- 每次只有一个滚动负责人。新页面按其规则定位，前进后退恢复历史，锚点保留深链。换肤优先保住可见内容锚点及偏移。聊天消息区独立滚动，键盘、安全区和滚动锁按[工作区规则](chat-page-implementation-plan.md)交接。
- 全站弹窗与搜索面板独立于页脚和侧栏，挂到可继承正确主题的浮层。保持键盘可达、Esc、点外关闭、焦点归还、滚动锁和多层弹窗顺序。浏览器边缘、状态栏颜色和安全区交由宿主协调，遵守设备能力。
- 公共样式定义语义颜色与控件行为，家族限定布局、变量和材质，皮肤只覆盖允许的变量和部件，页面负责局部结构。使用明确作用域与层叠顺序，检查实际计算样式及弹窗。禁止依靠更长选择器、循环覆盖和新增全局 `!important` 掩盖归属冲突。保留[手账性能与三端约束](design-macaron-zakka-journal.md)。

### 已发生过的回归

- **点击菜单链接整页重载**。Swup 在 document 上委托处理。条件渲染的下拉、抽屉、搜索结果中的链接必须留在 DOM 中直到委托收到点击。保留 `setTimeout(..., 0)` 延后收起及 `swup:content:replace` 清理，避免在 `onclick` 里同步销毁链接。用真实点击和修饰键复验。
- **水合或热更新后状态分裂**。坚持第 4 节的纯静态元数据与组件导入边界。保留 `shellDataStore`、`themeRuntime`、`musicBridge` 在浏览器端通过 `globalThis[Symbol.for(...)]` 复用单例的保证。验证重复挂载和卸载后无额外监听。
- **长文换肤和首帧跳动**。全站禁止 `[class*="..."]` 和 `html.is-theme-switching *` 这类选择器，使用精确类名，保留离屏代码块 `content-visibility: auto` 和 `scrollbar-gutter: auto`。禁止用遮罩、定时器或滚过 Hero 修正非首页首帧。手账三端网格与侧栏保护见[家族规范](design-macaron-zakka-journal.md)。

## 6. 扩展前做一次反向检查

| 目标 | 正常改动范围 | 出现以下情况就先检查边界 |
| --- | --- | --- |
| 调整公共按钮反馈 | 真正被调用的共同控件及其测试 | 要在每款皮肤复制 hover、焦点或按压逻辑 |
| 新增流萤分支或手账皮肤 | 一个皮肤包，固定壁纸引用，必要的个人素材在内容仓 | 要改 Swup、聊天颜色表、其他皮肤或一串主题白名单 |
| 改某一款唱机造型 | 皮肤视觉部件 | 新增音频元素、进度计时器或第二套播放状态 |
| 新增普通页面 | 页面、数据、局部结构样式 | 要复制顶栏、页脚、搜索或注册每个主题的路由 |
| 新增电影家族 | 家族定义、区域布局、组件、视觉与首个皮肤 | 要改流萤或手账内部布局，或为电影模式复制聊天室 |
| 扩展聊天布局 | 聊天布局预设、已有组件和状态适配 | 重建引擎、改变消息协议、增加全局主题开关 |

迁移中若旧实现暂时不支持这些范围，先补齐缺失的共同能力，记录兼容入口、负责人和移除条件。避免为了目录外观提前搬空文件夹、引入通用插件系统或改写全部 Astro 页面。
