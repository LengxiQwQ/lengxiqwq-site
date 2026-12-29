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

### 4.1 主页空间节奏
1. **首屏全宽大壁纸 Hero**：整幅高清二次元壁纸铺满视口，中央放置干净实色点阵手工毛边扉页卡（顶部柠檬斜胶带 + 头像 + 站点名 + 稳固不缩窄的单行打字机 + 5 个极简荧光笔快捷入口 + 底部 5 条斜纹燕尾书签丝带），四周点缀可拖拽/对话/打乱/归位/贴新的模切白边角色贴纸。
2. **全屏通栏柜台导航栏**：有 Hero 时停靠 Hero 底边、向下滚动无缝吸顶；无 Hero 子页面默认顶部常驻。保留完整 7 组导航图标、多站点切换、**纯图标搜索键**（`Ctrl+K` 快捷键仍生效）、音乐、轻音效、亮暗、5 色调色盘与双主题切换器。
3. **手账桌面工作区（`MacaronPageShell` 支持 4 种布局）**：
   - `three-col`（首页默认）：左 280px（钉挂头像站长名片 + 常驻柠檬公告 + Sticky 音乐播放器 & 双线圈更新台历）· 中主栏（精选项目 + 文章随笔）· 右 280px（锯齿热敏统计小票 + 牛皮纸御神签袋 + 横线动态便签 + 四色评论纸条 + 软木点纹友链板 + 旅途三联拍立得）。
   - `two-col-left` / `two-col-right` / `single`：供文章详情、归档、项目、友链、相册、动态、留言板、关于等子页面按需选用。
4. **互动店员页脚**：6 只探头 Q 版店员 + 桌沿小按铃 + 左右对称完整页脚信息（`/console/` 品牌入口、版权、RSS/Atom/Sitemap、`Powered by Astro & Firefly` 与 `Customized & Maintained with ♥ by LengxiQwQ`）。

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
8. **禁止工程复制粘贴与破坏单一事实源（新子页开发铁律）**：
   - **严禁**在子页面里重新写 `<filter id="mj-paper-edge">`（全局已在 `Layout.astro` 挂载唯一一份）；
   - **严禁**在子页面私有 `<style>` 里复制粘贴毛边纸、荧光笔、虚线按钮、标题扫光、和纸胶带标签或朱红印章的 CSS（必须直接复用 `primitives.css` 共享类）；
   - **严禁**绕过 `MacaronPageShell.svelte` 自己重造一套导航栏、页脚、搜索弹窗或音乐桥接；
   - **严禁**在 `routes.ts` 之外硬编码“哪些路径启用手账主题”；
   - **严禁**让几十上百个文章详情页直接调用全量 `buildMacaronHomeData()` 把全站文章塞进每页 HTML（子页面必须使用轻量 `buildMacaronSubpageShellData()`）。

---

## 6. 工程架构地图、公共原语速查与新子页面接入 SOP

> **核心原则**：高内聚、低耦合、单一事实源。调整 Token、纸边、阴影、荧光笔、按钮、导航或页脚，**只改公共层 1 处，全站自动同步**，且始终保证与原版 `classic-firefly` 主题零冲突一键秒切。

### 6.1 模块目录地图

```text
src/styles/home-themes/
├── macaron-journal.css          # 唯一外部入口（Layout.astro 引用，按序 @import 下方三层）
├── tokens.css                   # 亮/暗 × 5 色 Design Token、手绘圆角、斜纹、荧光笔浓度、阴影
├── isolation.css                # 多主题隔离（隐藏 .classic-home-content / .classic-theme-fallback）、点阵底纸、View Transitions
└── primitives.css               # 全站共享手账 UI 原语类与通用动效关键帧

src/components/home-themes/
├── routes.ts                    # 【单一路由真源】渐进式适配路由白名单（供 Init / state / Swup / Switcher 共享）
├── registry.ts                  # 多主题注册表 + 懒加载 + preloadThemeComponent 预热
├── state.ts                     # 主题状态读写、View Transitions 秒切与路由同步
├── contract.ts                  # HomePageData / ShellPageData / SubpageShellData 契约导出
├── HomeThemeInit.astro          # 首屏防闪烁内联脚本（通过 define:vars 直接消费 routes.ts 与 registry.ts）
├── HomeThemeHost.svelte         # 首页专用主题宿主（带默认主题 SSR 预注册 + flushSync 秒切）
├── ThemePageHost.svelte         # 【通用子页宿主】任意子页面复用的双主题挂载/卸载宿主
├── SiteStyleSwitcher.svelte     # 全站双主题切换器（悬停预热分包，支持原版与手账双态）
└── macaron/
    ├── MacaronSvgDefs.astro     # 全局唯一 #mj-paper-edge 手工毛边 SVG 滤镜（挂载于 Layout.astro Swup 容器外）
    ├── MacaronPageShell.svelte  # 【全站共享手账外壳】导航/页脚/搜索/音乐/书签/Toast/4种布局 + 4个 Snippet 插槽
    ├── MacaronJournalHome.svelte# 首页极简组装器（向 MacaronPageShell 传入 Hero + CenterFeed）
    ├── buildShellData.ts        # 全站外壳数据（buildMacaronShellData 含生产构建缓存 + 轻量 buildMacaronSubpageShellData）
    ├── buildHomeData.ts         # 首页数据（复用 buildMacaronShellData）
    ├── socialContact.ts         # 统一社交图标映射、剪贴板复制、邮箱解码与 QQ 唤起工具
    ├── types.ts                 # MacaronBaseShellData / MacaronShellData / MacaronHomeData 等类型定义
    ├── musicStore.svelte.ts     # 全局音乐播放状态桥接
    ├── zakkaSfx.ts              # WebAudio 惰性初始化杂货铺轻音效
    ├── MacaronIcon.svelte       # 全站统一 1.85px 圆角线性 SVG 图标集
    ├── MacaronNavbar.svelte     # 全屏通栏柜台导航（支持 currentPath 子页高亮与 hasHero 常驻态）
    ├── MacaronFooter.svelte     # 6 只探头店员 + 小按铃页脚
    ├── MacaronLeftRail.svelte   # 左侧栏（仅头像局部钉挂名片 + 柠檬公告 + Sticky 播放器与双线圈台历）
    ├── MacaronRightRail.svelte  # 右侧栏（热敏小票 + 牛皮纸幸运签 + 横线动态 + 评论纸条 + 软木友链 + 拍立得）
    ├── MacaronMusicPlayer.svelte# 音乐播放器（含无底色滚动双语歌词与播放列表）
    ├── MacaronSearchModal.svelte# 全站搜索弹窗（子页缺省 posts 时自动懒拉取 /api/allPostMeta.json 并缓存）
    ├── MacaronCenterFeed.svelte # 首页精选项目与文章随笔流
    └── ZakkaGrandHero.svelte    # 首页全景大壁纸与手工毛边扉页
```

### 6.2 公共原子原语速查表（`primitives.css`，新页面直接挂 class）

| 原语类名 | 用途与行为 | 可用修饰符 / 自定义 CSS 变量 |
| :--- | :--- | :--- |
| `.mj-journal-sheet` | 手工毛边纸页（常态浅影，悬停深影） | `.is-static`（禁用悬停深影，如筛选条）；`--mj-sheet-bg` |
| `.mj-card` / `.mj-card-stitched` | 常规手账圆角纸卡 / 内虚线车缝纸卡 | 适用于页脚、普通工具面板 |
| `.mj-tape` | 锯齿半透明手撕和纸胶带 | `.mj-tape-{pink,mint,sky,lemon,lavender}` |
| `.mj-notebook-divider` / `.mj-rail-divider` | 彩铅荧光笔章节标头（主栏版 / 侧栏紧凑版）+ 虚线 + 更多链接 | 子元素 `.mj-divider-tag`（`.tone-{mint,sky,lemon,lavender}`）、`.mj-divider-line`、`.mj-divider-more` |
| `.mj-hl-stroke` | 居中向两侧展开的斜纹荧光笔（导航与主入口） | `.is-active` / `.is-open`；`--mj-hl-bg` / `--mj-hl-tilt` / `--mj-hl-h` / `--mj-hl-left` / `--mj-hl-right` |
| `.mj-btn-dashed` | 2px 虚线手绘微弧按钮（仅用于导航/Hero 附近） | 默认长方形 `0deg`；加 `.is-square` 支持 `--btn-tilt` 微倾且悬停回正；`--btn-fill` / `--btn-hover-ink` |
| `.mj-marker-title` | 标题淡彩荧光笔逐行扫过（卡片悬停联动） | `.is-warm`（置顶暖柠底纹）；`--mj-marker-color` / `--mj-marker-pos` / `--mj-marker-h` |
| `.mj-washi-tag` | 5 色自动轮换马卡龙斜纹和纸小胶带标签 | `.tone-{pink,mint,sky,lemon,lavender}`、`.is-selected` |
| `.mj-seal-chip` | 手账朱红印章微标 | `.is-dashed`（虚线章）、`.is-filled`（淡粉填底章） |

### 6.3 新增手账子页面标准 3 步接入 SOP

以把 `/projects/`（或 `/archive/`、`/friends/`、`/posts/[...slug]`）重构为手账风格为例，**严格按以下 3 步执行**：

1. **第 1 步：在 [routes.ts](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/routes.ts) 登记路由（1 行）**
   ```ts
   // CUSTOM_THEME_ROUTES 追加一行（首屏防闪烁 Init、state、Swup、Switcher 自动全部联动）：
   { id: "projects", prefix: "/projects" },
   ```
2. **第 2 步：在 `src/components/home-themes/macaron/pages/` 新建子页面组件**
   ```svelte
   <script lang="ts">
   import MacaronPageShell from "../MacaronPageShell.svelte";
   import type { MacaronBaseShellData, MacaronProject } from "../types";

   interface Props {
     data: MacaronBaseShellData;
     projects: MacaronProject[];
   }
   let { data, projects }: Props = $props();
   </script>

   <!-- 按页面性质选用 layout="three-col" | "two-col-left" | "two-col-right" | "single" -->
   <MacaronPageShell {data} layout="two-col-left" currentPath="/projects/">
     {#snippet children()}
       <section class="mj-projects-page">
         <div class="mj-notebook-divider">
           <h1 class="mj-divider-tag">自制项目</h1>
           <span class="mj-divider-line" aria-hidden="true"></span>
         </div>
         <!-- 直接复用 .mj-journal-sheet / .mj-marker-title / .mj-washi-tag / .mj-seal-chip -->
       </section>
     {/snippet}
   </MacaronPageShell>
   ```
3. **第 3 步：在目标 `.astro` 页面用 `ThemePageHost` 双模挂载 + 轻量外壳数据**
   ```astro
   ---
   import ThemePageHost from "@/components/home-themes/ThemePageHost.svelte";
   import MacaronProjectsPage from "@/components/home-themes/macaron/pages/MacaronProjectsPage.svelte";
   import { buildMacaronSubpageShellData } from "@/components/home-themes/macaron/buildShellData";

   // 使用轻量版 buildMacaronSubpageShellData，避免把全站 posts 重复序列化进每个子页 HTML
   const shellData = await buildMacaronSubpageShellData({ includeRightRailData: false });
   ---

   <MainGridLayout title="项目">
     <ThemePageHost
       client:load
       pageId="projects"
       component={MacaronProjectsPage}
       componentProps={{ data: shellData, projects }}
     />

     <!-- 原版流萤页面内容包进 .classic-theme-fallback，双主题一键切换零冲突 -->
     <div class="classic-theme-fallback">
       <!-- 原版页面内容保持原样 -->
     </div>
   </MainGridLayout>
   ```

> **提示**：如该页面为极低频或重交互页，也可不直接传 `component`，改传 `loader={() => import("@/components/home-themes/macaron/pages/...")}` 做按需拆包加载。
