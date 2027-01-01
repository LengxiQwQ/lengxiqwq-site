# 多主题重构独立架构终审

**结论为需修复。建议重开架构收口工作，保留现有界面和交互。** 流萤和手账能复用同一个站点宿主，四套手账也已经共享了大部分组件。离目标差得最远的是家族定义的效力。现在改一份家族定义，页面不会跟着变。真正决定布局、部件和切换行为的规则还留在多个宿主、脚本和样式中。

审查对象为主仓 `HEAD aff714f1` 上的本地工作区，含未跟踪的 `src/core`、`src/services`、`src/themes`、浮层宿主与 `tests/refactor`。按[长期架构](site-architecture.md)、[实施手册](site-refactor.md)和[聊天室分工](chat-page-implementation-plan.md)核对生产调用关系，再对照[内部交付记录](site-refactor-status.md)。以下只评价职责、依赖、状态归属及扩展成本，不重判各端功能验收。文件行号对应审查时工作区。

**产品边界**　无有效选择时默认手账。优先保留各入口的操作习惯，必须统一时先参考原版流萤，再参考手账。主题与站点主壁纸支持多对多，五套公开主题目前各配一张的方案仍是暂定。聊天内部本期只跟色，局部背景、密度、布局、会话和点歌保留自己的归属。

## 一、按以后实际会做的改动来判断

| 以后想做的事 | 现在能做到什么 | 还差什么 |
| --- | --- | --- |
| 给流萤加一款分支 | 复用原版 Astro 布局、导航和播放器的方向成立 | 样例还要在公共布局和加载表点名。家族声明无法决定区域或全站能力 |
| 统一改手账四款的交互 | 导航、列表、播放器控制和大部分侧栏已经共用，改这些共有逻辑有价值 | 部件分发和可见性还按具体皮肤枚举，无法只靠皮肤包声明新造型 |
| 给手账加一款纯配色或局部定制 | 抹茶样例证明能复用默认部件 | 只覆盖唱机、保留默认头像和铃铛的路径尚未打通 |
| 加入电影或第四种布局 | 已有独立首页、顶栏和页脚样例，能复用正文与聊天业务 | 每个新家族仍需修改核心判断、首帧、槽位和样式，电影还在提供手账变量 |
| 让聊天室和博客共用整站能力 | 同一宿主、工作区声明、聊天引擎及部分站点动作已接通 | 聊天样式仍接管外层布局，偏好写入重复，配色依赖手账变量 |
| 只改配置调整主题和壁纸的关系 | 多对多解析、反查和歧义处理已经有实现 | 图片清单、首帧、流萤轮播、手账 Hero 和选择提交还未归一 |
| 让切页、换肤、后退和浮层共用规则 | 有一套 Swup，已有部分取消和锁清理 | 缺少共同的最终提交检查，页面状态和控制权仍与家族组件绑定 |

**建议保留**　[Swup 的六个替换目标](../astro.config.mjs#L1033)及 `visit.animation.wait`、现有 Astro 正文、手账公共组件、[中立数据契约](../src/themes/contracts/page.ts)、[壁纸关系解析](../src/themes/wallpaperBinding.ts)、独立浮层挂载点、单一站点音乐引擎、聊天引擎和 [default / focus 复用的聊天外壳](../src/components/pages/chat/shells/registry.ts#L14)。保留静态首帧和必要的兼容读取。无需统一所有框架、强改单容器或重写业务页面。

## 二、先解决决定扩展成本的四个问题

建议的依赖方向如下。每行都应当能在生产代码里找到对应的调用方。

```text
页面声明 + 家族规则 + 主题包  →  宿主算出最终布局和部件  →  首帧、常驻区域、页面视图
用户操作  →  站点动作  →  负责该状态的服务  →  当前视图订阅结果
页面业务  →  自己的页面状态和生命周期  →  通过站点动作使用公共能力
```

宿主允许认识实现模块，核心只认识中立契约。家族可以复用服务，不导入兄弟家族的内部代码。皮肤只提供视觉差异与可选部件。

### A1　家族定义没有参与生产布局

[流萤](../src/themes/families/firefly/family.ts#L3)、[手账](../src/themes/families/macaron/family.ts#L1)、[电影](../src/themes/families/cinema/family.ts#L1)都声明了 `resolveRegions`。在 `src` 中找不到宿主调用，直接调用电影定义的是[样例测试](../tests/refactor/extension-samples.test.ts#L103)。公共的 `ThemeFamilyDefinition` 还定义在流萤内部，两个同级家族向它取类型。契约里的 `FamilyPresentation` 没有成为宿主输入。

实际执行链有三处分叉。

- [MainGridLayout](../src/layouts/MainGridLayout.astro#L176)直接组织流萤结构和五个主题槽。[ThemeChromeSlot](../src/components/home-themes/ThemeChromeSlot.svelte#L123)只放行手账和电影，第 338 行起再次决定挂载谁。[HomeThemeHost](../src/components/home-themes/HomeThemeHost.svelte#L29)预装了手账，按 `usesPersistentChrome` 决定是否挂自定义首页。
- [首帧](../src/components/home-themes/HomeThemeInit.astro#L199)与[运行时属性](../src/core/themeResolver.ts#L169)都特判电影为单栏。[响应式状态](../src/components/home-themes/services/themeRuntime.svelte.ts#L283)却直接取页面的 `page.layout`。于是同一个电影首页，根属性表达单栏，运行时布局仍表达三栏。页面需求和最终布局没有明确区分。
- 设想只登记第四个家族。即使声明需要常驻顶栏，槽位名单也不会接纳它。若关闭常驻标志，首页又会走流萤既有路径。一个布尔值同时决定了呈现方式、首页加载和多种服务行为。

**整改**　总负责人将家族接口放进中立契约。页面提供内容类型、布局需求和滚动归属，家族声明可用区域、布局策略与默认呈现。宿主组合出一份最终区域和布局结果，供首帧、响应式状态、槽位及样式共同读取。流萤可以继续使用 Astro 静态区域，手账可以继续用常驻岛。两种实现通过各自适配接入。把开发样例的注册、样式和组件引用留在开发组装入口。

**完成条件**　在已支持的区域内，只改家族声明即可改变实际挂载和有效布局。第四个家族能直接复用文章、工作区和导航，核心、首帧、既有家族以及通用槽位均无需增加该家族名。

### A2　目录能生成菜单，不能单独决定资源和部件

[主题声明](../src/themes/registry.ts#L151)已能派生选择器、别名和部分首帧样式。实际要加一款皮肤，还要弄清下面哪些名单要同步。

| 位置 | 当前职责和缺口 |
| --- | --- |
| [运行时登记](../src/components/home-themes/registry.ts#L61) | 另列家族首页和皮肤加载器。第 114–127 行提前复制函数到主题选项，第 148–159 行导出的注册函数只改原表，后注册不会更新已生成选项 |
| [预载表](../src/components/home-themes/skins/registerAllRetainedSkins.ts#L12)与[样式入口](../src/styles/home-themes/macaron-journal.css#L13) | 一个按主题 ID 点名四款，一个按皮肤目录逐个导入。开发皮肤另在 [Layout](../src/layouts/Layout.astro#L59) 和运行时登记表列举 |
| [手账皮肤配置](../src/components/home-themes/skins/macaronSkinRegistry.svelte.ts#L87) | 配置、保留名单、定制名单、判断函数分别维护。第 165 行注册只更新配置表，第 180 行枚举仍读固定名单 |
| [开发目录](../src/themes/registry.ts#L278) | 可追加声明，但运行时 `ALL_RUNTIME_THEMES` 是模块初始化时的快照。纯解析器看得到新条目，选择器和组件加载未必看得到 |

**整改**　选定一种组装时机。这个静态博客优先在构建时从主题包生成目录、预载清单、样式导入和加载器映射。手写也只留一个明确的组装点。首帧只取可序列化数据。需要静态导入的 Svelte 部件由父组件或等价的生成文件承接，遵守水合和热更新约束。停用没有实际接线的动态注册接口，先核对外部依赖。无需运行时插件系统。

**完成条件**　增加一款纯配色主题只交付皮肤包、主题声明和相应素材引用。菜单、首帧、缓存、暗色与默认部件使用同一份目录。公共布局不逐个导入开发样例。

### A3　手账家族已经共享行为，定制部件还按整套皮肤开关

[播放器](../src/components/home-themes/macaron/MacaronMusicPlayer.svelte#L290)、[头像区](../src/components/home-themes/macaron/MacaronLeftRail.svelte#L258)、[页脚铃铛](../src/components/home-themes/macaron/MacaronFooter.svelte#L240)都列出草莓、汽水、霓虹和默认部件。[公共 CSS](../src/styles/home-themes/isolation.css#L202)再按相同的三个 ID 一起隐藏默认部件。页脚第 34、379 行还单独处理草莓店员。现有回退能支持完全沿用默认部件的皮肤。

最小反例是下一款手账只想换唱机。把新 ID 加进整套自定义名单，会连默认头像和铃铛一起隐藏。只在播放器里新增模板，又没有对应的统一显隐规则。这正是以后要到处打补丁的来源。

**整改**　A 把播放器舞台、头像框、铃铛、店员等作为分别可选的部件，按每个部件独立回退到手账默认实现。播放、进度、点击、焦点和拖动仍由现有公共组件掌管。保留必要的静态首帧占位，显隐规则从部件声明派生。原有四款专属表现都应保留。

**完成条件**　增加一款只替换唱机的皮肤，不需要改头像、页脚、播放器控制代码和公共 CSS 名单。反过来，统一调整播放按钮只需改家族控制层。

### A4　核心反向依赖界面，公共动作还没有成为共同入口

[siteActions.ts](../src/core/siteActions.ts#L1)直接导入 `components/home-themes` 下的运行时、状态、开发样例和浮层工具。第 160–204、282–344 行识别面板 DOM ID、派发 `mj:*` 事件、判断哪套搜索入口可见。核心必须知道现有页面的按钮和面板结构。新增界面时，公共层就要跟着认识新 DOM。

- [流萤导航](../src/components/layout/Navbar.astro#L335)仍自行切换设置、菜单、音乐和明暗面板的类名。[聊天栏](../src/components/pages/chat/window/ChatWindowHeader.svelte#L1967)走站点动作。[浮层工具](../src/utils/floating-panel-utils.ts#L13)还需在同一点击冒泡末尾把面板重新打开。两条入口没有共用相同的开关负责人。
- [主题选择器](../src/components/home-themes/SiteStyleSwitcher.svelte#L87)直接调用底层切换函数以获得失败状态。[站点动作](../src/core/siteActions.ts#L373)也到达同一底层，但丢弃了切换结果，选图结果也被压成布尔值。`openSettings` 接受 `scope` 却没有使用它。接口不足以支持所有调用方。
- [独立浮层宿主](../src/components/layout/SiteOverlayHost.svelte#L139)已有搜索弹窗、明暗浮层和提示。[设置面板](../src/components/controls/DisplaySettingsIntegrated.svelte#L1741)已能移入宿主，但仍由流萤导航创建。[流萤搜索面板](../src/components/controls/Search.svelte#L208)与[明暗菜单](../src/components/controls/LightDarkSwitch.svelte#L128)仍各自维护。不能据此宣布全部浮层已归一。

**整改**　总负责人让核心保留动作含义、选择状态、取消、互斥与结果。宿主负责把动作接到现有视图。家族负责入口位置、弹出方式和锚点。共享面板由宿主创建一次，各入口只提交动作及触发元素，使用同一套关闭和焦点恢复规则。保留流萤桌面内联输入、手账弹窗和聊天手机菜单的入口差异。迁移时先让旧入口接入，再按调用关系移除旧监听和补偿代码。

## 三、把同一份状态的写入权收回来

### B1　页面描述、主题选择与切页尚未共用最终决定

[页面描述](../src/core/pageDescriptor.ts#L207)、路由规则序列化、404 和聊天的显式声明值得保留。以下问题会让后续修改在不同入口走出不同结果。

| 责任 | 代码证据 | 收口方式 |
| --- | --- | --- |
| 首帧与偏好 | [HomeThemeInit](../src/components/home-themes/HomeThemeInit.astro#L89)手写查询、旧值、路由、布局和属性逻辑。[state](../src/components/home-themes/state.ts#L72)再次读 URL 和存储，名为读取的函数还会写偏好。[themeRuntime](../src/components/home-themes/services/themeRuntime.svelte.ts#L277)收到更新又从环境重算 | 用一份纯规则产生可序列化初始值与最终布局。文档内的已提交选择是事实来源，URL 和存储只在明确的初始化、历史或外部变更边界输入。写存储失败时仍保留本次会话选择 |
| 切换和滚动 | [state](../src/components/home-themes/state.ts#L205)只用换肤序号，等待资源前保存路径、正文节点和 Y 值，第 309–312 行先恢复滚动才检查序号。[Swup](../src/utils/swup-transitions.ts#L450)和[滚动模块](../src/utils/swup-scroll-transition.ts#L312)另有快照和取消流程 | 导航和选肤各自准备，提交前核对当前页面实例和最新选择。允许选肤意图跨页保留，禁止旧节点、旧滚动和旧回调跨页提交。所有退出路径释放自己持有的临时状态 |
| 家族与工作区 | [state](../src/components/home-themes/state.ts#L301)将“属于同一家族”和“当前在聊天室”合并为同一个 `sameFamily` 标志。[Swup](../src/utils/swup-transitions.ts#L864)在换肤时点名流萤，还另行判断聊天路径和 DOM。`scrollOwner` 已写入根属性，实际滚动仍由多处分支决定 | 保留真实家族关系。把“页面实例保留”“谁滚动”“哪些区域变动”分开表达。宿主按目标页声明协调，家族只提交必要的动效、导航栏及锚点适配 |

这里不要求把所有事件放进一个大状态机。共用的是最终选择和提交条件，导航进度、皮肤资源加载、页面内部状态仍各自维护。

### B2　多对多模型成立，主壁纸还存在多条独立决定路径

[wallpaperBinding](../src/themes/wallpaperBinding.ts#L310)已处理当前主题可用、唯一归属、共享歧义和无效资源。缺口集中在谁选择、何时生效、谁负责提供素材。

1. [公共目录](../src/themes/registry.ts#L23)直接登记个人桌面和移动图片路径、备用图与配色。主仓没有跟踪 `public/wallpapers` 文件。主题代码应认识稳定资源 ID 和回退策略，个人图源、裁切及这座站点的实际配图由内容仓提供。没有个人配置时保留可用的模板默认值。**多对多已经确认，五张配图保留为暂定，不能据此锁死配对。**
2. [Hero](../src/components/home-themes/macaron/ZakkaGrandHero.svelte#L281)使用关系解析器。[Layout](../src/layouts/Layout.astro#L604)和流萤的[多图](../src/components/layout/WallpaperSection.astro#L580)、[单图](../src/components/layout/WallpaperSection.astro#L754)各自读偏好、判断成员关系和选设备图。[首帧](../src/components/home-themes/HomeThemeInit.astro#L246)另写一套旧 `data-hero-wp` 名单。兼容读取要保留，旧镜像不能充当当前选择。
3. [流萤轮播](../src/components/layout/WallpaperSection.astro#L412)的定时、键盘、触摸和旧事件按幻灯片索引切换，未从当前主题的允许集合派生。[预设调色工具](../src/components/controls/DisplaySettingsIntegrated.svelte#L2387)的上下一张是开发预览，需与正式选图分开。明确哪些动作只临时预览，哪些会改变站点偏好。保留原操作，正式选择统一经同一入口，多图轮播限定在允许集合内。
4. [站点选图](../src/core/siteActions.ts#L220)跨主题时先提交主题并通知，之后才保存壁纸和再通知。同主题选图不进入换肤序号。实际失败由 [Hero](../src/components/home-themes/macaron/ZakkaGrandHero.svelte#L478)局部处理。当前切换可以出现新主题与旧选图的中间状态，较早的跨主题请求也缺少被较晚同主题选图取消的机制。已有的[取色过期保护](../src/utils/color-extract-utils.ts#L11)应保留。

**整改**　统一计算目标主题、壁纸 ID、设备资源与选择来源。预览不写正式偏好。正式切换先准备该页面必需的资源，核对最新意图，只发布一次一致的选择结果。区分主动切换失败保留原选择和冷启动缺图用同主题底色。无 Hero 的页面只保存选择，不为统一流程预加载看不到的大图。出现共享图时区分“选图”和“明确选主题”，不按数组顺序猜测。

### B3　聊天室已接入站点，宿主和工作区的边界还要收紧

[chat.astro](../src/pages/chat.astro#L31)使用 `MainGridLayout` 和 `workspace`。[ChatApp](../src/components/pages/chat/ChatApp.svelte#L264)保留引擎挂载。站点选择与聊天内部布局已经分开，值得延续。下面三处会在未来加聊天样式时扩大改动范围。

- **外壳**　[聊天 layout.css](../src/styles/pages/chat/layout.css#L73)直接重置全站网格、Swup 容器、侧栏、页脚、流萤顶栏与站点面板。[手账 isolation.css](../src/styles/home-themes/isolation.css#L121)又规定工作区顶栏、网格与断点。把外部区域、顶栏占位和交接放回宿主，聊天只接收可用视口并管理内部滚动、键盘与局部弹窗。
- **颜色**　[聊天跟色](../src/styles/pages/chat/theme-skins.css#L397)对所有非流萤家族读取 `--mj-*`，连[电影样例](../src/themes/families/cinema/cinema.css#L3)也在定义手账变量。建立少量中立语义色，如表面、正文、边线、强调色、边缘背景。各家族做一次映射，聊天及公共浮层消费这些值。流萤原有聊天色相偏好仍可用，新家族无需模拟手账。
- **偏好**　[设置面板](../src/components/controls/DisplaySettingsIntegrated.svelte#L264)和[聊天偏好模块](../src/components/pages/chat/stores/chatTheme.svelte.ts#L191)均有校验、存储、根属性与事件写入实现。[首帧](../src/layouts/Layout.astro#L482)另有整段聊天解析。由聊天提供一份纯偏好解析和写入接口，设置面板调用该接口。首帧使用相同规则，宿主处理根属性交接与浏览器边缘颜色。连接、协议、草稿、面板背景和点歌不迁入站点全局状态。

### B4　站点服务已开始抽取，仍有一部分只换了入口名称

| 能力 | 保留的部分 | 尚未收回的职责 |
| --- | --- | --- |
| 音乐 | [MusicManager](../src/components/features/MusicManager.astro#L750)提供单一站点播放引擎，聊天已经通过 `pauseSiteMusic` 协调 | [audioService](../src/services/audioService.ts#L1)仅转出协调函数，当前未见生产调用方。流萤[播放器](../src/components/features/MusicPlayerView.astro#L59)与[手账桥接](../src/components/home-themes/macaron/musicStore.svelte.ts#L123)分别读全局对象。把订阅、命令和快照适配收在引擎边界，保留现有引擎和视觉层 |
| 搜索 | [元数据搜索](../src/services/searchService.ts#L132)已抽出，流萤 [Pagefind 全文检索](../src/components/controls/Search.svelte#L112)继续可用 | 手账[入口](../src/components/home-themes/ThemeChromeSlot.svelte#L374)及[快捷键](../src/components/home-themes/services/themeRuntime.svelte.ts#L394)仍直接改家族状态。统一动作、开关和焦点协调，检索范围与呈现方式按现有入口选择，保留两种检索能力 |
| 生命周期 | 跨岛复用与引用计数值得保留 | [themeRuntime](../src/components/home-themes/services/themeRuntime.svelte.ts#L139)兼管滚动锁、音乐桥、提示、搜索、手账音效和滚动。[槽位](../src/components/home-themes/ThemeChromeSlot.svelte#L235)决定何时取得这些能力。站点级服务由宿主按文档寿命持有，家族只订阅自身所需状态 |

### B5　数据类型已经中立，数据准备和页面状态仍绑在手账上

- [类型契约](../src/components/home-themes/contract.ts#L11)已改为站点类型，子页也有不含完整文章列表的构建路径。但[布局](../src/layouts/MainGridLayout.astro#L115)、[首页](../src/pages/%5B...page%5D.astro#L39)和[外壳数据接口](../src/pages/api/theme-shell.json.ts#L12)都直接调用手账构建器。所有非豁免页面都请求活动图、右栏和项目切片，工作区也在其中。[家族切换](../src/components/home-themes/state.ts#L244)还把取得共用外壳数据当作多种跨族切换的前提。
- [首页路由](../src/pages/%5B...page%5D.astro#L15)使用站点分页参数，手账的[筛选](../src/components/home-themes/macaron/MacaronJournalHome.svelte#L18)和[页码、每页 6 条、排序](../src/components/home-themes/macaron/MacaronCenterFeed.svelte#L32)由家族视图持有。切到流萤时 [HomeThemeHost](../src/components/home-themes/HomeThemeHost.svelte#L54)卸载该视图，缺少独立的页面状态交接。两套分页差异已见[旧基线](site-refactor-status.md#L71)，不归为本轮新增回归。

**整改**　从现有构建器提取中立数据源，让家族把数据映射成自己的视图。区分当前页必需、下页可复用和可延后数据。常驻槽位跨 Swup 访问仍要能补齐数据，不直接删除首帧注入。页面负责筛选、排序、可见文章锚点与必要的每家族视图记忆。跨家族用稳定文章 ID 交接位置，不直接将两个不同容量的页码视为同一段内容。不擅自统一每页条数、URL 和历史行为。

## 四、重新标记完成范围

[实施记录第 25–37 行](site-refactor-status.md#L25)把 0–8 全部标为通过。内部操作记录可以保留，建议单列“架构完成度”，按下表重开尚未交付的职责。

| 原阶段 | 本次架构判断 | 重新关闭的依据 |
| --- | --- | --- |
| 0 基线 | 沿用 | 保留原始差异，不以统一为由删除特性 |
| 1 定义、首帧与兼容 | 部分完成 | A1、A2、B1、B5 中的声明、有效布局和数据实际同源 |
| 2 页面和工作区 | 宿主已接，协调未完 | B1、B3 中导航、换肤、工作区各有明确的控制权 |
| 3 公共服务与壁纸 | 部分完成 | A4、B2、B4 的入口从调用方到状态写入真正汇合 |
| 4 流萤家族 | 原版复用成立，家族定义未接通 | A1、A2 解决，流萤分支不再要求修改公共宿主 |
| 5 手账四款 | 主体共用，局部扩展未完 | A3 支持只替换一个部件，其余逐项回退 |
| 6 聊天及其他页面 | 业务接入成立，外壳边界未完 | B3、B5 解决，页面不再认识其他家族外壳 |
| 7 扩展样例 | 样例存在，通用接入尚未证明 | 正式接入路径可接收未知家族及局部定制皮肤 |
| 8 清理与交接 | 部分完成 | 对照真实调用链修订记录，兼容入口与未接线接口分开处置 |

**为什么原检查没能拦住这些问题**

- [样例接入清单](site-refactor-status.md#L135)漏列了三个样例都涉及的 `components/home-themes/registry.ts`。电影样例还依赖首帧、公共槽位及核心的具名分支。选择器隐藏开发项和生产代码不依赖样例是两件事。当前有直接静态导入，未据此推断最终产物大小。
- [架构守卫](../tests/refactor/architecture-guard.test.ts#L61)只在 `src/core/` 下的 `.ts` 文件里检查一份固定 ID 名单，没有约束核心导入组件、宿主白名单和重复的部件选择器。[扩展用例](../tests/refactor/extension-samples.test.ts#L103)直接调用家族声明，[动作测试](../tests/refactor/site-actions.test.ts#L3)直接调用锁和暂停函数。这些检查可保留，不能单独证明生产宿主使用了相应接口。
- [兼容清单](site-refactor-status.md#L146)里的 `data-home-theme-active` 仍在控制搜索、滚动和外壳，`data-macaron-variant` 仍被 [flagship.css](../src/styles/home-themes/flagship.css#L8)读取。先迁移内部消费者，再按原约定评估移除。不要为了让搜索结果归零直接删旧值。
- 将[手册](site-refactor.md#L66)的“唯一反查”写清为仅唯一归属时自动切换，共享图按当前主题或显式目标处理。同步[配图说明](site-refactor-status.md#L20)和[手账扩展约定](design-macaron-zakka-journal.md#L140)的暂定状态与多图语义。保留历史流水并追加本次结论。

## 五、交回总负责人的处理顺序

| 次序 | 写入负责人 | 这批只解决什么 | 交付时给出的架构证据 |
| --- | --- | --- | --- |
| 1 | 总负责人 | A1、A2。接通家族声明、有效布局、静态组装，并明确页面数据和站点动作的接口 | 从声明追到首帧和生产槽位。列出改动一个区域后哪些消费者自动跟随。保留现有 Swup 容器 |
| 2 | A 与 B 分区并行 | A 承接 A3 和家族呈现，B 承接 B3 的聊天偏好、局部样式与语义色映射。跨文件宿主接线由总负责人持有 | A 给出只换唱机的接入差异。B 指明外壳、边缘色、偏好和引擎各自的唯一负责人 |
| 3 | 总负责人分小批集成 | 分别完成 B1、B2，再收口 A4、B4 和 B5。A、B 只迁移各自已分配的调用方 | 每个正式入口列出“触发 → 选择或动作 → 唯一写入 → 订阅 → 取消与释放”。写出仍保留的差异及原因 |
| 4 | 总负责人和每轮全新独立审查者 | 复核扩展成本、依赖方向、兼容项和文档 | 对比新增流萤分支、仅换唱机的手账皮肤、未知家族的文件清单。核查项目中实际被调用的路径，不能只列新增目录 |

按[现有分工和审查规则](site-refactor.md#L31)执行。每份交付、每次修复复验、阶段集成和最终集成都单独新开独立只读审查者，禁止复用。原流水中 [R07、R09–R12](site-refactor-status.md#L119)存在多方交付或复验与集成合并登记的情况，单凭现有记录无法确认每份交付均单独审查。后续将作者、受审范围、版本和独立审查身份逐笔对应，不要求重写旧记录。

**最终判断只看三件事。** 家族声明变动能驱动真实布局。公共行为只有一个负责模块，原有操作得到保留。新增主题主要增加自己的声明、素材与可选部件，现有核心、聊天和其他家族无需为它增加名字。任何未达到的项都列为未完成，不靠修改文档降低标准。
