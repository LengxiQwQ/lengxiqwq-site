# 冷汐的杂货铺 — 视觉与交互设计规范 & 工程复用手册

> **风格正式命名**：**马卡龙二次元手账 × 日系杂货铺风（Macaron Anime Zakka Journal）**
>
> 本文档是本站（`https://lengxiqwq.com`）的视觉宪法与全站手账开发 SOP。凡涉及主页维护、**任意新子页面手账化重构**、新组件开发或样式微调，任何 AI Agent 与开发者动手前均须先完整查阅本文档，严禁另起炉灶复制粘贴重复样式或破坏双主题隔离。

---

## 1. 风格定位：我们到底是什么风格？

一句话概括：**把个人独立博客做成像一本摊开在日系杂货铺木桌上的马卡龙手账本**——温柔、治愈、有真实手工纸品与小店烟火气，同时保持极高阅读舒适度与干净利落的现代博客功能体验。

它不是「现代毛玻璃模板 + 硬贴几张贴纸」的两层皮，而是从底纸、毛边、色彩、图标、排版到微交互都完全统一在**「扁平哑光日系纸品插画 + 杂货铺小物」**同一套视觉语言下：

- **马卡龙（Macaron）**：低饱和、高明度、甜而不腻的粉彩五色系，久看不累眼，绝无荧光色与刺眼纯白/死黑，也绝不用厚重暗红/深紫红纯色块充当按钮激活态。
- **二次元手账（Anime Journal）**：20×20 点阵手账底纸、手工纸微毛边（SVG `#mj-paper-edge`）、和纸胶带、白边模切 Q 版角色贴纸、拍立得相框、居中向两侧展开的斜纹荧光笔、淡彩标题荧光笔扫过、五色斜纹和纸标签与翻页书签。
- **日系杂货铺（Zakka Shop）**：热敏锯齿小发票（联动全站洞察显示今日真实访客红章）、温润牛皮纸御神签袋、奶油柠檬折角公告便利贴、顶部涂胶撕页动态便签本、双线圈更新台历、桌上呼唤小铃铛与趴桌探头的 6 只 Q 版店员。
- **高易读博客底线**：装饰服务于氛围，绝不喧宾夺主；正文阅读区留白充裕、排版端正、对比度达标，浏览文章与项目本身始终是最舒服的核心体验。

---

## 2. 色彩与光影规范（唯一真源：`src/styles/home-themes/tokens.css`）

### 2.1 亮色模式（默认：燕麦奶油手账桌）
- **画布底色**：燕麦奶油纸 `#F6EFE4`，叠加 **20×20 纯点阵圆点**（无横竖方格线，采用轻量单层 SVG 瓦片，禁止 `background-attachment: fixed`）。
- **卡片纸面**：温润象牙白 `#FFFDF8`、暖纸衬 `#FAF3E8`、牛皮纸 `#EFE3CF`。
- **墨色层级**：温暖可可墨色为主字 `#382E2B`（绝不用死黑 `#000000`），次要说明 `#62544F` / `#786963`。
- **马卡龙五色家族**（支持顶部调色盘切换主强调色）：
  - 草莓奶昔粉 `#DF7B97`（默认强调色）
  - 薄荷汽水绿 `#63B496`
  - 海盐晴空蓝 `#6EAADC`
  - 芋泥薰衣草 `#A690DC`
  - 奶油柠檬黄 `#E7C055`（便利贴与轻高亮）
  - 朱红印章色 `#D65B6C`（小票红章与店长印记）

### 2.2 暗色模式（深夜暖光台灯下的手账本）
- 不是冷冰冰的黑灰，而是深可可暮紫底 `#1A1620` + 柔暖深纸卡 `#241F2B` + 暖米白墨色 `#F4EBE4` + 低饱和柔和粉彩高亮，同样搭配 20×20 极淡点阵纸纹。

### 2.3 光影与对比度底线
- **纸卡光影节奏（常态浅影，悬停深影）**：使用 `.mj-journal-sheet` 的手工毛边纸卡，常态仅保留单层极轻暖影（`0 2px 7px rgba(84, 58, 42, 0.055)`），鼠标悬停时才优雅浮起并投下更有层次的双层深暖影；静止类辅助条加 `.is-static` 禁用悬停跳影。
- **激活与高亮去深纯色化**：分页当前页、贴纸袋展开态、音乐播放态、摇一签与公告 CTA 等交互按钮，一律使用**低饱和柔彩底（`--mj-accent-soft` / `--mj-pink-soft`）+ 清晰边框 + 高对比强调墨色文字（`--mj-accent-ink` / `--mj-seal-ink`）**，杜绝突兀沉重的深色纯色砖块。
- **无障碍对比度**：亮/暗 × 5 色全部组合均须满足 **WCAG AA ≥ 4.5:1**。

---

## 3. 材质、物理文具与排版工艺细节

1. **纯扁平哑光插画风 × 干净卡片纸面 × 按钮虚线点睛（主次分明原则）**：
   - 严禁 3D 球状高光图钉、金属/塑料拟物渐变、按钮 3D 厚底硬阴影、以及 Hero 上的脏灰毛玻璃（`backdrop-filter: blur`）。
   - **所有大卡片、浮层面板与导航栏外围一律不用虚线**：导航栏取消上下虚线改为极轻实线底边；侧栏与页脚纸卡统一使用干净温润的 `1px solid` 哑光纸边；主体手账纸页（Hero 扉页、精选项目、筛选条、文章卡片）通过全局 `<filter id="mj-paper-edge">` 呈现温润手撕毛边（文章卡保留左侧活页打孔与右上角彩色回形针），绝不在大卡片外围画虚线框。
   - **形态分工（横向去胶囊 + 1:1 保持正圆）+ 虚线精准点睛 + 零缩放防发糊**：
     - **形态纪律**：导航栏与全站横向文字按钮/切换标签一律采用 **`6px–10px` 圆角矩形纸签**（拒绝长条 `999px` 胶囊）；而原本就是 1:1 正圆的图标按钮与物件（导航栏右侧 5 枚圆工具键、Hero 5 枚悬垂圆吊牌、名片 5 枚圆形社交键、翻页圆键、歌词/刷新/清空圆键、圆形红章、头像）保持正圆。
     - **虚线保留在最出彩的手账点睛位**：Hero 5 枚悬垂圆吊牌 + 扉页 5 枚圆角矩形布签 +「翻开手账」、导航栏右侧 5 枚圆工具键 +「杂货铺」、名片 5 枚圆形社交键、公告「来茶室坐坐」、项目「GitHub / 官网」、底部「查看全部归档」、小票「换份小礼 / 今日访客章」、幸运签「摇一签」与手账红印章；全部切换键、翻页键与次级按钮保持清爽无虚线。
     - **全站统一中心微缩放（零上移防边沿抖动 + 紧凑去拖尾）**：所有卡片与按钮悬停严禁使用 `translateY` 上移（防止鼠标停在底部边沿反复脱焦抖动），统一以中心为基准做克制中心缩放（大卡片 `scale(1.01)`、小卡 `1.015–1.025`、按钮 `1.025–1.04`）；统一采用紧凑平滑的 `0.2s cubic-bezier(0.25, 0.1, 0.25, 1)` 缓动曲线（消除旧 `0.44s` 过长拖尾造成的滞后清晰突变感），并将 `.mj-journal-sheet::before` 的 `#mj-paper-edge` 设为纯静态滤镜、阴影独立走原生可连续插值的 `box-shadow`（热敏小票保持严格单层 `drop-shadow`），彻底消除生硬滤镜跳变。
2. **动静分离与手感纪律**：
   - **仅可整卡点击的内容卡**（精选项目卡、文章卡、单张留言纸条、拍立得、友链徽章）悬停柔和微浮起与暖影展开；**静态工具/容器面板**（名片、公告、音乐盒、台历、统计小票、幸运签、友链外框、页脚）悬停沉稳不乱鼓胀，把趣味微交互聚焦于内部机关（拍立得头像轻晃、小票盖章、摇木签筒、桌沿按铃与探头店员）。
   - **端正摆放、形态统一**：大卡片与功能按钮一律端正 `0deg`；导航按钮、Hero 快捷入口、筛选胶囊、分页与页脚链接统一圆润虚线胶囊形制，悬停切换柔和淡彩斜纹微洗。
3. **章节标头与标题动效分工明确**：
   - **主栏 & 侧栏章节标头**：主栏用 `.mj-notebook-divider`，侧栏无框模块（最新评论、友情链接、旅途相册）用紧凑版 `.mj-rail-divider`，统一采用彩铅底纹 + 虚线分割 + 右侧操作链。
   - **项目与文章标题书写线**：悬停项目/文章标题时，纤细轻柔的手绘波浪下划线由左至右平滑书写显现。
4. **印刷级横线对齐（Baseline Rhythm）**：
   - 凡带有横线笔记本纸纹的模块（小站公告便利贴、最新动态撕页便签本），**横线必须直接画在正文元素自身上**，且 `line-height`（`26px` / `24px`）与 `repeating-linear-gradient` 周期 **1:1 严格相等**；最新动态保留顶部撕页虚线与正文横线，**动态条目之间不加分隔虚线**。
5. **统一世界观（零串台原则）**：
   - 全站统一为「冷汐的杂货铺 · 奶油点阵桌上的二次元手账」，严禁混入无关子世界观（如黑胶唱片店英文眉标 `SIDE B / 33⅓ RPM`、孤立皮肤切换按钮或相机取景框）；站长名片仅上半部格纹小钉板里的**拍立得头像挂件**在悬停时轻晃；Hero 底部 5 枚虚线悬垂社交吊牌与扉页内框视觉咬合，首屏不重复堆叠与导航栏相同的控制按钮。
6. **统一圆角线性图标 & 内容区视觉统一**：
   - 全站统一使用 `MacaronIcon.svelte` 圆角线性 SVG（`stroke-width="1.85"`）；旋转类图标（如 `refresh`）严格居中对称不漂移。
   - 精选项目双列展柜完整展示标签与实时双段 GitHub Star；文章列表态右侧封面锁定 `216px × 142px` 防竖图撑高；暗色模式下项目/文章封面图自动微调亮度防白底刺眼；音乐播放器歌词纯净透明无底色套框。

---

## 4. 布局结构与交互原则

### 4.1 全站空间节奏（首页 / 28+ 子页面 / 聊天室三态合一）
1. **首屏全宽大壁纸 Hero（仅首页 `/` 及分页展示）**：由 SSR `<html data-mj-is-home="true">` 与 `shell-critical.css` 纯 CSS 控制。首页整幅高清二次元壁纸铺满视口，中央放置干净实色点阵手工毛边扉页卡（顶部柠檬斜胶带 + 头像 + 站点名 + 单行打字机 + 5 个荧光笔快捷入口 + 底部 5 条斜纹燕尾书签丝带），四周点缀 56 枚在盘去重模切白边角色贴纸与互动朱红邮戳。**所有非首页子页（`data-mj-is-home="false"`）从 SSR 第 0 字节起不渲染上方全屏 Hero，天然在 `scrollY = 0` 直出顶栏 + 三栏工作区，彻底杜绝刷新闪壁纸或 JS 滚屏跳转**。
2. **全屏通栏柜台导航栏（全站 & `/chat/` 唯一常驻实例）**：`top: 0` 严丝合缝实底贴顶（吸顶哨兵 `position: absolute; height: 0` 不占文档流）；左侧宽幅招牌 Logo（`--brand-y: -1.5px` 视觉居中，右侧不加赘述风格文字徽标）+ 分店菜单，中间完整分组导航，右侧纯图标搜索键（`Ctrl+K`）、音乐、轻音效、亮暗、5 色调色盘与全站 5 主题切换器。
3. **手账桌面工作区（由 `html[data-theme-layout]` 与 Named CSS Grid Areas 驱动）**：
   - `three-col`（首页与除 `/404/`、`/chat/` 外的全部 28+ 常用/冷门博客页默认）：左 280px（站长名片/各皮肤专属顶板 + 常驻柠檬公告 + 专属唱机/八音盒/汽水磁带机/合成器 + 双线圈台历）· 中主栏（唯一 `#swup-container`）· 右 280px（热敏统计小票 + 御神签袋 + 横线动态便签 + 评论纸条 + 友链板 + 拍立得相册）。**桌面端左右双侧栏内置 `stickyBottomRail` 原生合成线程底边智能吸附**：往下滚时侧栏先滚完自身卡片，到底后自动吸附在屏幕底边陪读中间长文与长评论，待中间内容滚完后随页脚升起同步平滑滚走；平板（`960px–1199px`）左+主并排且左栏锁底、右栏全宽下折；手机（`<= 959px`）严格按 `"main" / "rail-start" / "rail-end"` 将正文置顶第一屏。
   - `single`（`/404/`）：仅保留常驻顶栏与页脚，隐藏 Hero 与左右双侧栏。
   - `workspace`（`/chat/` 聊天室）：桌面端仅保留顶部唯一常驻的主题顶栏，彻底隐藏 Hero、双侧栏与底部页脚面板，下方聊天工作台弹性占满 `100dvh - 顶栏高度` 且顶栏下拉菜单零裁剪；手机端收起外层顶栏保护软键盘视口，主题切换弹窗通过 `body` Portal 居中弹出。
4. **互动店员页脚**：6 只探头 Q 版店员 + 桌沿小按铃 + 100 款一笔红心手写签名 + 左右对称完整页脚信息。

### 4.2 交互手感与细节规范
- **社交图标**：按钮纯扁平无 3D 硬影、悬停不歪头不上下乱跳；Email / QQ 悬停弹出带 `200ms` 离开宽限期与隐形防掉焦桥梁的卡片，支持划选、一键复制与直连。
- **搜索弹窗**：打开自动聚焦不显示突兀红框；移动端采用真实 `16px` + `scale(0.875)` 宽度补偿防 iOS 自动缩放；在轻量子页面中打开时自动懒拉取 `/api/allPostMeta.json`（模块级缓存，失败可重试）。
- **浮层与彩蛋纪律**：所有气泡、贴纸袋、下拉菜单、弹窗支持点击空白处与 `Esc` 关闭；相邻下拉菜单互斥；切回 `classic-firefly` 原版流萤时立即彻底卸载手账组件并清理所有全局监听、滚动锁与样式。

---

## 5. 绝对禁忌清单（红线！AI 严禁踩坑）

1. **禁止「旧模板套壳 / 脏毛玻璃」**：Hero 扉页与手账纸卡严禁使用暗灰高斯模糊玻璃盒；所有滚动条、选区、焦点均须归属手账纸品语言且仅在 `data-home-theme-active="true"` 时生效，绝对不可污染原版流萤。
2. **禁止 3D 球状图钉、拟物塑料渐变与按钮厚底硬阴影**：严禁 `radial-gradient` 球形图钉、卡片垂直金属渐变与按钮 3D 厚底硬影。
3. **禁止大卡片歪斜 & 禁止长方形按钮歪斜**：侧栏/主栏功能大卡片与所有长方形按钮一律端正 `0deg`；严禁使用五角星/八边形等怪异多边形或扭曲不规则圆角按钮。
4. **禁止厚重深纯色大按钮块**：禁止点击或激活后把按钮变成一大坨深玫红/暗红纯色块，统一用低饱和马卡龙柔彩 + 清晰边框 + 强调墨色文字。
5. **禁止「AI 味」文案与假状态灯**：严禁假实时绿点状态徽章、无意义英文眉标（`EST. 2026` 等）、标题前小圆点、以及用系统原生 Emoji 充当 UI 功能图标。
6. **禁止横线错位与多余分隔线**：公告与动态正文横线须与 `line-height` 1:1 严格对齐；最新动态条目之间禁止再加虚线分隔。
7. **禁止破坏实用功能与完整性**：公告不可关闭；导航栏完整保留图标；精选项目完整展示双段 GitHub Star；文章列表封面统一固定高度；禁止 `background-attachment: fixed` 与滚屏回调内同步读取 `scrollHeight`。
8. **禁止工程复制粘贴、私自硬编码与破坏单一事实源（全站多主题开发铁律）**：
   - **严禁**在子页面里重新写 `<filter id="mj-paper-edge">`（全局已在 `Layout.astro` 挂载唯一一份）；
   - **严禁**在子页面私有 `<style>` 里复制粘贴毛边纸、荧光笔、虚线按钮、标题扫光、和纸胶带标签或朱红印章的 CSS（必须直接复用 `primitives.css` / `kit.css` 共享类）；
   - **严禁**在具体页面内重新包裹 `MacaronPageShell.svelte` 或重写导航栏、侧栏、页脚、搜索弹窗（外层已由 `MainGridLayout.astro` 的 5 个 SSR 同构 `ThemeChromeSlot.svelte` 全局常驻托管）；
   - **严禁**在非首页强行展开全屏 Hero 再用 `opacity: 0` 遮罩、定时器或 `window.scrollTo(0, heroH)` 硬编码跳转；
   - **严禁**在 `{#if}` 条件渲染的下拉菜单、移动端抽屉、搜索弹窗内的 `<a href>` 上同步执行关闭卸载（必须 `setTimeout(..., 0)` 延后一拍，否则 `<a>` 提前脱离 DOM 会导致 Swup 4 事件委托失效退回整页重载）；
   - **严禁**在全站任何 CSS 中编写 `[class*="..."]` 子串属性选择器或 `html.is-theme-switching *` 通配符（在万字代码长文上会触发 Blink 全树样式失效造成 1.4s 卡顿），严禁开启 `html { scrollbar-gutter: stable }` 在右侧预留空白槽缝。

---

## 6. 工程架构地图、公共原语速查、扩展与排障 SOP

> **核心原则**：高内聚、低耦合、单一事实源。调整 Token、纸边、阴影、荧光笔、按钮、导航或页脚，**只改公共层 1 处，全站 28+ 博客页与聊天室自动同步**，且始终保证 5 套主题（手账 / 草莓 / 汽水 / 霓虹 / 原版流萤）零冲突一键秒切。

### 6.1 四层解耦架构地图（L0 宿主引擎 / L1 跨岛单例服务 / L2 Kit / L3 皮肤包）

```text
src/styles/
├── pages-bundle.css             # 9 个博客子页结构 CSS 首屏静态收口（@layer components，杜绝切冷门页样式延迟 FOUC）
└── home-themes/
    ├── macaron-journal.css      # 唯一主题样式总入口（Layout.astro 静态引入，按序 @import 下方七层 + 4 套保留皮肤 CSS）
    ├── shell-critical.css       # 首帧零 FOUC 关键几何契约（data-mj-is-home 控制非首页 0 字节隐藏 Hero、顶栏 0px 贴顶）
    ├── tokens.css               # 亮/暗 × 5 色 Design Token、圆角、斜纹、荧光笔浓度、暖影
    ├── isolation.css            # 主题隔离、Named Grid Areas (--mj-grid-areas) 三端响应式网格、/chat/ workspace 融合
    ├── primitives.css           # 通用纸页/胶带/标头/荧光笔/和纸标签/红印章原语与关键帧
    ├── kit.css                  # 【单一按钮与控件真源】.ui-btn / .ui-icon-btn / .ui-dropdown-surface
    ├── flagship.css             # Macaron 家族默认 --ui-* 与工艺变量基线
    └── subpage-skin.css         # 全站 28+ 子页单源通用皮肤（根级桥接流萤 variables.styl + .card-base / 正文 / 代码块 / Waline）

src/components/home-themes/
├── routes.ts                    # 【单一路由真源】ENABLE_ALL_NON_EXEMPT_SUBPAGES 全站接管 + /chat/ workspace + /404/ single
├── registry.ts                  # 5 套主题注册表（支持同族 skin 扩展与异构 family 扩展）
├── state.ts                     # 主题状态读写、data-mj-is-home 同步与 <20ms 轻量原地无卸载换肤
├── HomeThemeInit.astro          # <head> Frame-0 同步锁定 data-home-theme / skin / layout / data-mj-is-home
├── HomeThemeHost.svelte         # 首页专属主体宿主（渲染 MacaronCenterFeed，原版流萤下切换为 .classic-home-content）
├── ThemeChromeSlot.svelte       # 【Swup 外 5 大常驻槽位】MainGridLayout SSR 同步注水直出，切页 100% 常驻不卸载
├── SiteStyleSwitcher.svelte     # 全站主题切换器（移动端 <=640px 自动 Portal 至 body 防裁剪）
├── services/                    # L1 无头业务引擎（浏览器端统一挂载 globalThis[Symbol.for(...)] 防 Vite 多模块分裂）
│   ├── themeRuntime.svelte.ts   # 跨岛唯一运行时单例（暗色/音效/强调色/搜索/Toast/音乐桥接）
│   ├── shellDataStore.svelte.ts # 外壳数据跨岛唯一仓库（SSR 注水 + 豁免页按需回退）
│   ├── liveWidgetsStore.svelte.ts # Waline 最新评论 + Worker 访客统计会话缓存
│   ├── calendarModel.ts         # 更新热力图与月历纯函数计算
│   └── omikujiPool.ts           # 每日幸运签数据池
├── kit/                         # L2 共享 UI 控件库（ThemeButton / ThemeIconButton / ThemeCard / ThemeSectionHeader 等）
├── skins/                       # L3 静态确定性皮肤层（零业务逻辑复制）
│   ├── macaronSkinRegistry.svelte.ts # 4 套保留皮肤源头静态确定性表 + globalThis 单例（杜绝水合退化）
│   ├── zakka-paper/             # 默认马卡龙手账杂货铺皮肤（skin.css + index.ts）
│   ├── strawberry-lace/         # 草莓蕾丝糖纸皮肤（skin.css + GinghamAvatarBoard + MusicBoxStage + 6 探头角色）
│   ├── ocean-soda/              # 海盐汽水玻璃珠皮肤（skin.css + PortholeAvatarBoard + CassetteSodaStage）
│   └── cyber-vapor/             # 霓虹磁带音像店皮肤（skin.css + VhsCoverAvatarBoard + SynthCassetteStage）
└── macaron/                     # 共享壳层组件（MacaronNavbar / ZakkaGrandHero / MacaronLeftRail / MacaronRightRail / stickyBottomRail.ts / MacaronFooter + 100 款一笔红心签名）
```

### 6.2 公共原子原语速查表（`kit.css` + `primitives.css`，改一处全站全主题同步）

| 原语类名 / 组件 | 用途与行为 | 可用修饰符 / 自定义 CSS 变量 |
| :--- | :--- | :--- |
| `ThemeButton` / `.ui-btn` | **全站统一按钮底座**（改 `kit.css` 一处，全主题按钮同步生效） | `data-variant="stitched\|soft\|ghost\|seal"`、`data-size="xs\|sm\|md"`、`data-tone`；皮肤覆写 `--ui-btn-*` |
| `ThemeIconButton` / `.ui-icon-btn` | 全站统一正圆图标按钮（强制 `aria-label`） | `data-variant="dashed-circle\|soft-circle\|ghost"`、`data-size="sm\|md"` |
| `.mj-journal-sheet` | 手工毛边纸页（常态浅影，悬停深影） | `.is-static`（禁用悬停深影）；`--mj-sheet-bg` |
| `.mj-card` / `.mj-card-stitched` | 常规手账圆角纸卡 / 内虚线车缝纸卡 | 适用于页脚、普通工具面板 |
| `.mj-tape` | 锯齿半透明手撕和纸胶带 | `.mj-tape-{pink,mint,sky,lemon,lavender}` |
| `ThemeSectionHeader` / `.mj-notebook-divider` | 彩铅荧光笔章节标头（主栏版 / 侧栏紧凑版）+ 虚线 + 更多链接 | `.tone-{mint,sky,lemon,lavender}` |
| `.mj-hl-stroke` | 居中向两侧展开的斜纹荧光笔（导航与主入口） | `.is-active` / `.is-open`；`--mj-hl-*` |
| `.mj-marker-title` | 标题淡彩荧光笔逐行扫过（卡片悬停联动） | `.is-warm`（置顶暖柠底纹） |
| `.mj-washi-tag` | 5 色自动轮换马卡龙斜纹和纸小胶带标签 | `.tone-{pink,mint,sky,lemon,lavender}`、`.is-selected` |
| `.mj-seal-chip` | 手账朱红印章微标 | `.is-dashed`（虚线章）、`.is-filled`（淡粉填底章） |

### 6.3 维护、新增页面、扩展主题与常见问题排障 SOP

#### A. 新增一个博客子页面（开箱即用，0 行主题硬编码）
1. 直接在 `src/pages/` 编写标准 `<MainGridLayout>` 页面，正文卡片与标头使用项目标准类（`.card-base`、`.page-header`、`.page-heading`、`.page-icon`、`.markdown-content`）；
2. 若该页有专属结构 CSS，放入 `src/styles/pages/<name>.css`（加好该页根容器作用域防跨页污染，注意 `@keyframes` 必须写在顶层不可嵌套进 `:where()`），并在 `src/styles/pages-bundle.css` 中 `@import` 1 行；
3. **完成**！`routes.ts` 已全局接管所有非豁免路由，新页面自动享有常驻顶栏、双侧栏底边吸附、页脚以及全部 5 套主题的零闪烁 Swup 切页。

#### B. 新增第 N 套常规风格主题（同骨架换视觉风格）
1. 在 `src/components/home-themes/skins/<new-skin>/` 新建 `skin.css`（覆写 `--mj-*` 与 `--ui-*` 变量，严禁写 `[class*="..."]`）与可选的 0~3 个专属手工插槽（名片顶板 / 播放器舞台 / 页脚铃铛）；
2. 在 `macaronSkinRegistry.svelte.ts` 的 `STATIC_RETAINED_SKINS` 登记纯静态元数据（注意不要在 `.svelte.ts` 中导入 `.svelte` 组件，专属插槽组件直接在 `MacaronLeftRail.svelte` / `MacaronMusicPlayer.svelte` / `MacaronFooter.svelte` 静态 `import` 并按 `skin.skinId` 分发），在 `registry.ts` 的 `HOME_THEMES` 追加 1 条记录，并在 `macaron-journal.css` 静态 `@import` 该 `skin.css`（同时在 `isolation.css` 的 `[data-skin-only]` / `[data-theme-id-only]` 补 1 行显隐选择器）；
3. 如需聊天室内部定制配色，在 `src/styles/pages/chat/theme-skins.css` 增加 `:root[data-chat-page][data-theme-skin="<new-skin>"]` 变量块即可。

#### C. 新增界面顺序完全不同的「电影感 / 异构布局」主题
- **轻中度空间重排（不改组件，只改栏位顺序/比例）**：`isolation.css` 中的 `#main-grid` 已全面采用 Named CSS Grid Areas（`rail-start`、`main`、`rail-end`）。只需按 `html[data-theme-skin="<id>"]` 或新增 `data-theme-layout` 覆写 `--mj-grid-cols` 与 `--mj-grid-areas`（例如 `"main main" "rail-start rail-end"` 宽银幕主栏置顶 + 双侧栏下置），0 行 DOM 改动即可重组空间架构（注意保留 `<= 1199px` 平板与 `<= 959px` 手机断点的响应式回退）。
- **完全异构交互壳层**：在 `registry.ts` 注册独立 `family`（如 `family: "cinematic"`），在 `ThemeChromeSlot.svelte` / `HomeThemeHost.svelte` 按 `family` 分发即可，Swup `#swup-container` 与原版流萤依旧零冲突共存。

#### D. 后续遇到常见操作异常时的快速排障手册
1. **点某个新菜单/弹窗链接突然变成整页重新加载**：检查该 `<a href>` 是否在 `{#if}` 块里且 `onclick` 同步把状态设为了 `false`/`null` —— 改为 `setTimeout(..., 0)` 延后关闭即可恢复 Swup 拦截。
2. **新增的衍生皮肤在刷新后退化成默认手账或报 Svelte `hydration_attribute_changed`**：检查是否只做了动态副作用 `registerMacaronSkin` 而未写入 `macaronSkinRegistry.svelte.ts` 的 `STATIC_RETAINED_SKINS` 源头静态表，或检查新增贴纸路径在 `public/` 下是否真实存在。
3. **长文章页切主题变慢**：全局搜索新增 CSS 是否误写了 `[class*="..."]` 或 `*` 通配选择器，替换为精确类名即可恢复毫秒级响应。
4. **侧栏不吸附或平板/手机端侧栏跑到正文上面**：检查内层 `.mj-left-rail` / `.mj-right-rail` 是否被误设了 `height: 100%`（应为 `height: fit-content`），以及 `#main-grid` 子项是否被误加了 `grid-column/row: auto !important` 覆盖了 `grid-area`。
5. **改完某组件样式后 Dev 报 `Cannot read properties of null (reading 'function')` (`server/dev.js`)**：检查是否把 `.svelte` 组件构造函数放进了 `.svelte.ts` 模块或 `$state` 对象里动态传递（HMR 时会造成新旧 `svelte/internal/server` 的 `ssr_context` 实例分裂），改为在父 `.svelte` 文件顶部直接静态 `import` 子组件即可彻底杜绝。
