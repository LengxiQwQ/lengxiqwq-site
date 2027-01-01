# 多主题架构复审 · main@dbcc421f

**结论　保留本轮重构，九项整体仍需收尾。可以启动三端基础工作，先解决区域与布局的衔接，再迁移全站样式。** 上一轮最严重的问题已经解决，家族声明确实参与生产渲染，新增家族也不再需要在核心里点名。仍有三条直接影响未来扩展的路径没有走通，分别是区域与网格、主壁纸选择、从手账切回流萤时的首页定位。

本次核对主仓 `dbcc421ff9d6e4227d1c6aaea7a71cb54fddc6d0`。本地 `HEAD` 与 `main` 一致。对照[上轮九项意见](site-refactor-independent-review.md)、[第二轮整改台账](site-refactor-status.md#L244)和[三端体检](site-style-responsive-audit.md)。合并提交 `9f022863` 后，锚点调整 `a3f6a550`、快滚与图片调整 `3786b2f0`、手机五枚贴纸 `dbcc421f` 都已在当前源码中。旧台账的工作区指纹和体检报告的“待推送”属于历史记录。

只审生产调用路径、依赖、声明与状态所有权。未重跑功能测试、构建或设备验收，不推断线上状态。以下“通过”只针对上轮对应架构要求。“部分完成”表示已有生产接入，仍有可指出的绕行或缺失。优先级按影响范围排列，不能据此推断五套现有主题全部出现了用户可见故障。

## 1　九项复审

**整体判断为需修复。** 按上轮任务范围，A3、B3 两项通过，其余七项部分完成。建议继续在现有分支上收尾。流萤分支和手账新皮肤可以复用现有行为，正式资源登记仍需核对两处。完全不同的家族可以接入，关掉部分区域后能否自动收回空间仍缺保障。

| 项目 | 判断 | 已从源码核实 | 剩余边界 |
| --- | --- | --- | --- |
| A1 家族定义 | 部分完成 | [解析器](../src/core/themeResolver.ts#L154)调用家族，首帧查表，[常驻槽位](../src/components/home-themes/ThemeChromeSlot.svelte#L135)按区域挂载，电影专名分支已撤 | 静态外壳、悬浮控件及网格占位尚未统一接受最终区域结果，见 2.1 |
| A2 静态组装 | 部分完成 | [公共组装](../src/themes/assembly.ts#L34)派生家族和预载元数据，[开发样例](../astro.config.mjs#L982)从虚拟入口接入，旧的事后注册接口已撤 | 正式样式仍手列，预载记录不证明 CSS 存在，见 3.1 |
| A3 独立部件 | 通过，限已声明且有实现的部件 | [部件规则](../src/core/themeResolver.ts#L402)按槽独立回退。[播放器](../src/components/home-themes/macaron/MacaronMusicPlayer.svelte#L293)能只换唱机，不再连带替换头像和铃铛 | 保留父组件静态导入。错误变体与同皮肤多声明仍缺约束，见 3.1 |
| A4 公共动作 | 部分完成 | [核心动作](../src/core/siteActions.ts#L77)通过[宿主适配器](../src/layouts/siteHostAdapter.ts#L115)工作，已去掉核心到组件的反向依赖。[设置与浮层](../src/layouts/MainGridLayout.astro#L294)有宿主 | 手账抽屉、风格弹层和流萤搜索仍各管部分开关与归位，见 3.2 |
| B1 选择与切页 | 部分完成 | [选择协调](../src/core/selectionStore.ts#L41)、[换页代次](../src/utils/swup-transitions.ts#L537)和[滚动提交检查](../src/components/home-themes/state.ts#L600)已接通 | 外部选择未统一使旧意图失效，准备阶段与提交时可能对应不同页，见 3.3 |
| B2 主壁纸 | 部分完成 | 多对多关系、允许集合、预览隔离、同主题选图取消旧请求均已实现，五套配图仍为暂定 | 手动换图与正式提交、配置来源、失败责任仍未统一，见 2.2 |
| B3 聊天工作区 | 通过，限本期站点接入和内部跟色 | [外壳](../src/styles/host-workspace.css#L9)归宿主，[跟色](../src/styles/pages/chat/theme-skins.css#L397)改用 `--site-*`，[偏好写入](../src/components/pages/chat/chatPreferences.ts#L203)被设置和聊天共同使用 | 仍以 `data-chat-page` 标记部分外壳规则，后续工作区通用几何与聊天专属规则分开维护 |
| B4 公共服务 | 部分完成 | [音频服务](../src/services/audioService.ts#L180)有[真实桥接调用](../src/components/home-themes/macaron/musicStore.svelte.ts#L132)，[宿主](../src/layouts/siteHostAdapter.ts#L287)接管快捷键与文档级资源 | 流萤视图仍直听底层事件，见 3.2。保留全文与元数据检索差异 |
| B5 数据与首页 | 部分完成 | [数据源](../src/services/siteData.ts#L609)、[子页切片](../src/layouts/MainGridLayout.astro#L116)、[独立状态](../src/core/homeFeedState.ts#L53)及手账目标页恢复已落地 | 切回流萤时缺少跨路由页的目标解析，见 2.3 |

## 2　优先处理的三个问题

### 2.1　家族能关掉侧栏内容，未必能收回那一列

[首帧属性](../src/components/home-themes/HomeThemeInit.astro#L258)和[运行时属性](../src/core/themeResolver.ts#L326)输出 Hero、顶栏、左右栏和页脚标记。[首帧显隐](../src/styles/home-themes/shell-critical.css#L8)主要作用于常驻槽。[公共网格](../src/styles/host-persistent-grid.css#L39)却按 `data-theme-layout` 排三列，[手账样式](../src/styles/home-themes/isolation.css#L211)又排了一次。流萤则使用[站点配置和小组件可见性](../src/utils/responsive-utils.ts#L140)另算列数。

**可由源码推出的反例**　家族沿用 `three-col` 并把 `regions.rightRail` 改为 `false`，常驻右槽会停挂，但宽屏模板仍有右轨。`floatingControls` 在家族中有声明，[宿主](../src/layouts/MainGridLayout.astro#L288)仍直接输出控件，显隐另靠 [CSS](../src/styles/home-themes/isolation.css#L18) 和页脚分支。静态顶栏也不会仅因 `regions.topbar=false` 就跟常驻顶栏一样关闭。

**接管前要先修正的输入**　对于已声明支持的 `two-col-right`，[页面描述](../src/core/pageDescriptor.ts#L193)返回左关右开，[流萤家族](../src/themes/families/firefly/family.ts#L63)却按“非单栏开左栏、只有三栏开右栏”返回左开右关。当前路由表没有直接指定这种布局，现有流萤列计算也有独立输入。这是可定位的契约冲突，不能据此声称当前页面已经错位。

**处理**　总负责人按[三端标准第 2 节](site-responsive-architecture.md#grid)先统一左右栏语义，再把页面限制、家族区域、站点配置和可用内容归并为实际区域。轨道、槽位、浮层和控制器使用同一结果。允许调整任意一侧而不产生空列、隐式行或残留的吸顶监听。把流萤配置作为输入保留。

### 2.2　同一张主壁纸还有两种选择语义

- 手账 [Hero](../src/components/home-themes/macaron/ZakkaGrandHero.svelte#L611)按 ID 调用站点动作。流萤[手势和键盘](../src/components/layout/WallpaperSection.astro#L620)走 [cycleAllowedThemeWallpaper](../src/components/layout/WallpaperSection.astro#L503)，按去重后的地址切幻灯片并广播 `wallpaperChange`，没有调用同一个按 ID 提交的动作。[旧 src 事件](../src/components/layout/WallpaperSection.astro#L710)也能直接选中匹配的幻灯片。允许列表已收紧，但切到另一设备或刷新时，显示中的图片与最后正式选择仍可能不同。多个 ID 共用移动裁切时，地址本身也不能代表选择。
- [同主题保存](../src/core/siteActions.ts#L172)和[跨主题保存](../src/components/home-themes/state.ts#L350)各写一遍会话、浏览器镜像和存储。[首帧及流萤端](../src/layouts/Layout.astro#L489)另算允许集合，[Hero](../src/core/wallpaperSelector.ts#L56)使用类型化解析函数。组件与外壳加载失败已有处理，但[同主题提交](../src/core/siteActions.ts#L346)发生在实际图片加载结果之前，[Hero 图片失败](../src/components/home-themes/macaron/ZakkaGrandHero.svelte#L600)仅更新局部失败集合。
- [配置适配](../src/services/siteWallpaperCatalog.ts#L11)只传入色相预设。[目录](../src/themes/wallpaperCatalog.ts#L129)虽然支持素材覆盖和追加，当前实际图源仍来自主仓暂定清单。不能认定内容仓替换真实图源的链路已经打通。

这条风险在目前每个主题只配一张图时不容易暴露。暂定目录中的[夕阳信笺](../src/themes/wallpaperCatalog.ts#L84)和[林间茶歇](../src/themes/wallpaperCatalog.ts#L108)已经共用同一移动图。日后把它们都配给同一个主题，按地址去重就会丢掉一个选择。

**处理**　总负责人保留多对多和当前五张暂定图。一个解析器给出带 ID 的允许项和目标资源，一个提交函数写会话及可用存储。显式手动选图走正式选择，自动轮播和开发预览只改变展示帧，保留暂停及恢复能力。当前页需要显示主图时先准备并复核最新意图，主动选择失败保留旧选择，冷启动缺图回退同主题底色。无展示位不预载大图。内容仓未配置时允许模板回退，正式图片映射从适配层注入。不得改同步影子。

### 2.3　首页交接当前只完成一个方向的页码换算

[手账列表](../src/components/home-themes/macaron/MacaronCenterFeed.svelte#L81)按稳定文章 ID 找到对应本地页。流萤仍按 [Astro 路由分页](../src/pages/%5B...page%5D.astro#L18)输出[当前页卡片](../src/components/layout/PostPage.astro#L42)。[切换逻辑](../src/components/home-themes/state.ts#L609)在当前 DOM 里对齐，找不到时改为恢复位置。生产代码中 `findPageIndexForPostId` 的消费方只有手账列表。电影样例也只取[前八条](../src/themes/families/cinema/CinemaHomeFeed.svelte#L23)。

以原基线每页 6 和 10 条为例，手账在首页切到本地第 2 页，视口第一篇是第 11 条时，流萤首页的静态十条中找不到目标。反方向即使已经找到，捕获和恢复还有 [92 与 96 两个偏移量](../src/core/homeFeedState.ts#L204)。

**处理**　页面层给出排序后的 ID、目标家族分页容量和当前片段范围，目标页解析先于位置恢复。当前片段已有目标时原地切换。跨片段需保持原有 URL 和历史约定，优先用现有数据提供目标片段并保持流萤分页和链接一致。若必须改变历史、引入额外导航或丢失筛选，先列为产品取舍。保留独立页容量，统一从宿主读取实际吸顶几何。禁止将未命中时的 Y 值恢复登记为命中锚点。

## 3　随对应模块一起收尾

### 3.1　静态样式、声明与部件登记

[公共声明](../src/themes/registry.ts#L35)与[样式清单](../src/themes/styles/public-skins.css#L2)仍分别维护。[公共组装](../src/themes/assembly.ts#L52)给每个有皮肤的声明合成预载记录，[加载器](../src/components/home-themes/registry.ts#L309)命中缓存即返回。新增一项声明但漏掉样式导入时，元数据可以显示已就绪。开发用动态加载器不能证明正式发布路径完整。

建议用同一静态清单派生样式导入和元数据，或在构建前验证正式声明与静态导入一一可达，明确无样式覆盖的继承项。保留父组件静态导入。对 `visualParts` 中未提供的槽使用默认实现，对声明了却找不到的变体报告具体包和槽。当前 [CSS 映射](../src/core/themeResolver.ts#L409)和[部件读取](../src/components/home-themes/skins/macaronSkinRegistry.svelte.ts#L155)都取相同 skin 的第一项，若允许同皮肤多主题，约束它们的部件配置一致，或改按主题 ID 派生。

### 3.2　公共服务还有入口绕行

[手账抽屉](../src/components/home-themes/macaron/MacaronNavbar.svelte#L625)在导航里维护开关和 DOM，[风格菜单](../src/components/home-themes/SiteStyleSwitcher.svelte#L40)按打开时宽度移到 body，[流萤搜索](../src/components/controls/Search.svelte#L42)还直接改面板类名。统一面板开关、互斥、焦点和退出交接，保留不同外观和检索能力。随[三端标准第 5 节](site-responsive-architecture.md#overlay)迁移，不再为顶栏加更大的层级数字。

[流萤音乐视图](../src/components/features/MusicPlayerView.astro#L60)仍可回退至旧全局对象，并在[第 583 行起](../src/components/features/MusicPlayerView.astro#L583)直接监听 `fm:*`。让唯一服务承担命令、订阅和旧引擎适配，保留现有单引擎与聊天互斥。不要重做播放器。

### 3.3　选择意图与首帧输入仍有边界条件

[跨标签存储更新](../src/components/home-themes/state.ts#L247)直接提交主题，未使此前手动切换的意图失效。事件监听只读主题键，壁纸映射没有相同的刷新入口。[切换准备](../src/components/home-themes/state.ts#L549)按起始页决定是否需要首页组件和外壳，而[提交](../src/components/home-themes/state.ts#L645)只重算呈现。若准备期间页面已换，提交前应补齐新目标必需的数据，或明确采用已就绪的回退。对跨标签输入规定统一优先级与失效策略，避免回写循环。

[首帧矩阵](../src/core/themeResolver.ts#L198)用合成页面预计算，运行时用真实页面。若将来让家族按页码或具体路径分支，矩阵键不会体现这一差异。将家族可依赖的输入限定为页面类型、布局与由它们推导的区域，或为实际页面提供相应首帧数据。保留真实 404 声明、聊天滚动权和原有 Swup 生命周期。

## 4　交付顺序与判断依据

1. 先做 2.1 和 3.3 的布局输入部分，与三端标准共用一个宿主改动。2.2、2.3 和选择意图由总负责人分别排批，避免多人同时写 `state.ts`。
2. 样式入口迁移时完成 3.1。控件与浮层迁移时完成 3.2 的面板部分。音频订阅单列小批，避免与布局联改。B3 不重开聊天业务。
3. 将反例写进现有[架构守卫与相关用例](../tests/refactor/architecture-guard.test.ts#L150)。重点检查关闭右栏是否撤轨、漏掉静态样式能否被发现、只换唱机是否影响头像、两个 ID 同图能否保留选择、不同页容量能否双向定位、旧意图是否会覆盖新输入。现有关键词与导入检查可继续使用。
4. 内部 R16–R39 记录保留。后续每份代码交付、修复复验和集成按[独立审查规则](site-refactor.md#L31)另开新人。新记录绑定实际提交或受审工作区，区分架构证据和操作证据。本报告不替代后续代码验收。
