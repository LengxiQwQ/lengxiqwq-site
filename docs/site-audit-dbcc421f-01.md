# LengxiQwQ Site 全站架构审计报告（冻结基线 `dbcc421f` · 编号 `01`）

## 交付状态与发包门控摘要（供 Codex / 外部复审首屏核验）

| 核验维度 | 冻结事实与明确裁定 |
| :--- | :--- |
| **交付性质（仅方案 vs 已实现）** | **100% 仅架构审计与整改方案（规划/设计态，未实施）**。运行代码 0 修改、既有文档 0 修改、同步影子 0 触碰；未启停 `pnpm dev`，未跑构建/同步/功能测试，本轮不暂存、不提交、不推送、不部署。仓库内唯一新增文件为本报告 `docs/site-audit-dbcc421f-01.md`。 |
| **受审主仓 HEAD** | `d:\Projects\lengxiqwq-site` · 分支 `main` · 完整 SHA `dbcc421ff9d6e4227d1c6aaea7a71cb54fddc6d0`（短提交号 `dbcc421f`）；运行源码 0 未提交改动。 |
| **受审内容仓 HEAD** | `d:\Projects\lengxiqwq-site-content` · 分支 `main` · 完整 SHA `39a8fdd1462516b2fb34f0340c6e722addf4a8a9`（短提交号 `39a8fdd`）；工作区 100% 干净。 |
| **总判定（现状 / 方案）** | ① **现状代码基线 `dbcc421f`**：**【需修复】**（A1–A4 / B1–B5 无一闭环，正式推翻历史 A3/B3 及 `status.md` 9/9 通过结论）；<br>② **现行规范文档**：**【标准本身有误，禁照搬开工】**；<br>③ **本整站审计终稿与整改蓝图（`v2.1` + `R-FINAL` 修订合入）**：经 `R-CA-V2`、`R-STAGE-INT`、`R-FINAL` 三轮全新最高阶独立复审均判【有条件通过】且全部条件已 100% 落盘合入，**具备进入下一阶段 Batch 0 前置审批的质量条件**。 |
| **当前可否发包实施** | **【否 · 暂不可直接发包实施（Blocked）】** |
| **明确阻塞清单（4 项硬阻塞）** | 1. **产品拍板未定**：第六章 **7 项最小产品与路线图决策** 尚未由用户拍板；<br>2. **现行规范与守卫未按 Batch 0 更新**：`docs/site-responsive-architecture.md` 等仍保留已证伪条款（11 层 `@layer`、外框 `container-type`、`height < 500px` 等），且反例守卫（Node `vm` 首帧/禁存储对拍、CSS 级联守卫、双仓纯净度守卫、CI 接入 `pnpm test:refactor`）尚未落盘；<br>3. **未获代码实现授权**：本轮仅限只读审计，严禁未经新授权直接改写代码或既有文档；<br>4. **运行态核心门控未验**：生产 `pnpm build` `dist/` 产物核验、物理真机（iPhone Safari/PWA、iPad Split View、Android）及隔离后台 Chrome 三端实测均为**【未验】**，静态审计不可替代运行验收。 |
| **证据口径声明** | 严格区分 **【源码推演】**（基于 `dbcc421f` 源码与 `node_modules` 实装包）、**【历史观察】**（引用历史实测并核对适用性）与 **【未验】**（受只读边界未做运行态/真机/构建实测项）。 |

### 受审工作树文档版本清单（区分已提交与本地现场版本）

| 受审文档路径 | 工作树 Git 状态 | 内容 SHA256（前 12 位） | 备注 |
| :--- | :---: | :---: | :--- |
| [AGENTS.md](file:///d:/Projects/lengxiqwq-site/AGENTS.md) | `M`（本地已改未提交） | `BBD37CDFB6F8` | 现场根协作入口 |
| [docs/site-architecture.md](file:///d:/Projects/lengxiqwq-site/docs/site-architecture.md) | `??`（本地新增未跟踪） | `A386CC3313AF` | 现场架构规范 |
| [docs/site-responsive-architecture.md](file:///d:/Projects/lengxiqwq-site/docs/site-responsive-architecture.md) | `??`（本地新增未跟踪） | `64985603338B` | 现场三端规范（待 Batch 0 修订） |
| [docs/site-audit-prompt.md](file:///d:/Projects/lengxiqwq-site/docs/site-audit-prompt.md) | `??`（本地新增未跟踪） | `0F80E3A12C1F` | 本轮审计总纲与派单标准 |
| [docs/design-macaron-zakka-journal.md](file:///d:/Projects/lengxiqwq-site/docs/design-macaron-zakka-journal.md) | `M`（本地已改未提交） | `E2568271C16D` | 手账家族视觉与控件规范 |
| [docs/chat-page-implementation-plan.md](file:///d:/Projects/lengxiqwq-site/docs/chat-page-implementation-plan.md) | `M`（本地已改未提交） | `C0C5FD511B7B` | 聊天工作区规范 |
| [docs/site-refactor.md](file:///d:/Projects/lengxiqwq-site/docs/site-refactor.md) | `??`（本地新增未跟踪） | `32C2EEF18654` | 实施手册（仅参考第 1–3 节纪律） |
| [docs/site-refactor-independent-review.md](file:///d:/Projects/lengxiqwq-site/docs/site-refactor-independent-review.md) | `??`（本地新增未跟踪） | `8BEC9CC7EE30` | 历史首轮外审（旧基线 `aff714f1`） |
| [docs/site-refactor-main-review.md](file:///d:/Projects/lengxiqwq-site/docs/site-refactor-main-review.md) | `??`（本地新增未跟踪） | `AC45662CCA62` | 历史主审复核（本轮推翻其 A3/B3 通过） |
| [docs/site-refactor-status.md](file:///d:/Projects/lengxiqwq-site/docs/site-refactor-status.md) | `??`（本地新增未跟踪） | `85E110A856F7` | 历史台账（旧基线 `aff714f1`，已过期） |
| [docs/site-style-responsive-audit.md](file:///d:/Projects/lengxiqwq-site/docs/site-style-responsive-audit.md) | `??`（本地新增未跟踪） | `9058DE3C756E` | 历史样式体检（推翻其 9 层/平板强合并等） |
| [docs/repository-workflow.md](file:///d:/Projects/lengxiqwq-site/docs/repository-workflow.md) | `??`（本地新增未跟踪） | `4FE36B6C9C3C` | 双仓边界与验证流程 |
| [docs/README.md](file:///d:/Projects/lengxiqwq-site/docs/README.md) | `??`（本地新增未跟踪） | `32545937770E` | 文档索引 |
| `../lengxiqwq-site-content/AGENTS.md` | `committed-clean` | `C5CE4F36E4CC` | 相邻内容仓协作边界 |

*(说明：主仓工作区其余未提交变更均为审计前已存在的非代码 README/模板微调及 `src/content/*`、`src/config/*`、`public/*` 本地同步影子，本轮审计零改动。)*

---

## 零、执行摘要：总体结论、保留资产、重大风险与必改标准

### 0.1 总体结论与准入裁断

1. **当前源码现状（`main @ dbcc421f`）总评**：**【需修复】**。
   - **A1–A4 与 B1–B5 九大核心契约在 `dbcc421f` 上无一完全闭环**。本轮 12 位专项主查 + 16 位全新最高阶（`Gemini Neon (XHigh)`）独立盲审代理以硬源码反例，**正式推翻** [site-refactor-status.md](file:///d:/Projects/lengxiqwq-site/docs/site-refactor-status.md)（旧基线 `aff714f1`）“9/9 通过”的历史记录，并**正式推翻** [site-refactor-main-review.md](file:///d:/Projects/lengxiqwq-site/docs/site-refactor-main-review.md) 对 **A3（手账控件/皮肤边界）** 与 **B3（工作区隔离）** 给出的“通过”判定，全部降级为【需修复】。
   - **两类生产未验黑洞**：全站迄今缺少对应冻结版本的 **`pnpm build` `dist/` 产物核验**（dev 样例零残留与 CSS chunk 顺序）以及 **真实物理设备（iPhone Safari/PWA、iPad Split View、Android `resizes-content`/`resizes-visual`）实测**——这是导致默认手账安全区归零与 iPad 软键盘失效连续 39 轮逃逸审查的制度性根因。
2. **现行架构标准总评**：**【标准本身有误，禁止直接照搬开工】**。
   - [site-responsive-architecture.md](file:///d:/Projects/lengxiqwq-site/docs/site-responsive-architecture.md) 存在 **7 处可静态证伪的规范级漏洞与依赖倒置**（11 层 `@layer` 级联悖论、宿主外框 `container-type: inline-size` 破坏 `position: fixed`、1280px `xl:w-[92vw]` 跌破 35rem 底线、768px 强行合并手账 ~3400px 双侧栏制造两屏空白洞、35 键首帧矩阵冗余漂移、14 参数子页别名冗余且合并移动端噪声层、§5 `height < 500px` 与自身禁软键盘切列铁律自相矛盾、§6 第 0–6 批顺序存在 3 处依赖倒置）。
   - **总架构师阶段准入裁断**：**不可直接按原文档进入代码实现；必须先完成「7 项最小用户产品拍板 + Batch 0 修订现行标准与补强反例守卫」，随后即可按本报告第五节重排后的 Batch 1 → Batch 5 串行路线安全推进实施**。本轮审计保留用户另行委托外部终审的权利。

### 0.2 最值得保留的既有设计（明确无需重做）

为避免“为了重构而重构”，以下 10 项核心机制经源码与独立复审证实健康、有效，下阶段只做边界收口或复用，**严禁推倒重写**：

1. **唯一宿主入口骨架**：[Layout.astro](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro) → [MainGridLayout.astro](file:///d:/Projects/lengxiqwq-site/src/layouts/MainGridLayout.astro) 共享文档寿命，切页仅换内容区、常驻外壳不卸载。
2. **非首页零 Hero 纯 CSS 首帧门控**：[HomeThemeInit.astro](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/HomeThemeInit.astro) 同步写 `data-mj-is-home` / `data-region-hero` + [shell-critical.css](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/shell-critical.css) 从第 0 字节隐藏 Hero，天然零 JS 跳滚。
3. **Swup `visit.animation.wait = true` 与防整页刷新冒泡保护**：保留慢网防提前白屏思路与菜单链接 `setTimeout(..., 0)` 冒泡收起机制（只修其提前 `pushState` 裂脑与 `visit:abort` 清理）。
4. **公开手账皮肤构建期静态合入**：[public-skins.css](file:///d:/Projects/lengxiqwq-site/src/themes/styles/public-skins.css) 随首屏静态加载，4 套公开皮肤零异步 FOUC（只补齐与 `assembly.ts` 的静态可达性校验）。
5. **移动端单点清零 SVG `<feTurbulence>` 程序噪声**：[flagship.css:284-291](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/flagship.css#L284-L291) 保留轻量圆点/网格底纸同时清零实时噪声，守住快滑防白屏（只将 5 个碎片噪声变量合一为 `--mj-paper-grain`）。
6. **离屏代码块 `content-visibility: auto` 与零子串选择器纪律**：[main.css:187-206](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L187-L206) 与 `@custom-variant dark (&:where(.dark, .dark *))`、`navbar.css:25-70` 独立毛玻璃层、`oklch` 单色相派生均成熟可靠。
7. **`stickyBottomRail.ts` 合成线程锁底公式**：滚完长侧栏自动锁底、随页脚升起上推体验优秀（仅抽离中立化至宿主并补 `position === "sticky"` 门控与 `navH === 0` 防护）。
8. **`resolvePageDescriptor` 显式声明优先原则**：[pageDescriptor.ts](file:///d:/Projects/lengxiqwq-site/src/core/pageDescriptor.ts) 方向正确（只修流萤未接入与 `/2/` 双概念拆分）。
9. **`devThemesVirtualPlugin()` 编译期隔离思路**：开发样例与生产剥离方向正确（只修 4 处 dev 裂缝并补一次授权 `pnpm build` 实证）。
10. **聊天室 `/chat/` 克制的语义跟色边界**：[theme-skins.css](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/theme-skins.css) 仅消费 `--site-*` 中立色、保留局部背景/布局/WS 状态独立方向完全正确。

### 0.3 优先解决的十一大 P0 生产与架构风险

| 序号 | 风险摘要 | 影响范围 | 来源 |
| :-: | :--- | :--- | :--- |
| **1** | **默认手账 `/chat/` 安全区归零 + 底纸漏底 + iPad 软键盘失效**：`isolation.css:42` `(1,2,1)` 压死 `responsive.css:355` `(1,1,2)`；`body` 点阵纸盖死 `--chat-edge-bg`；`host-workspace.css:191` `(1,3,2)` 压死 `responsive.css:2027` `(1,2,2)` 且后者错加流萤 `+4.5rem` | 默认主题真机 iPhone / PWA / iPad 聊天室 | `07`/`10` + `R-07`/`R-10`/`R-CA-V2` |
| **2** | **4 处已在线上生效的 CSS Cascade L5 低层 `!important` 反转击穿**：`main.css:343,435`（`@layer components !important`）压穿手账子页 `.card-base` 实底与 `.btn-card:hover`；`main.css:348-377,418` 压穿流萤 `/chat/` 顶栏；`main.css:34-58`（`@layer base !important`）压死 `data-chat-font-size="sm"`；`chat/responsive.css:324-336`（`@layer utilities !important`）误把宽屏触控平板桌面聊天转 `position: absolute` | 全站默认主题、流萤 `/chat/` 与宽屏触控平板 | `R-07` 独有实锤 + `R-CA-V2` 复核 |
| **3** | **禁 `localStorage` / 严格隐私模式全线崩溃链**：`Layout.astro` 9 处（`L430,726,736,758,786,794,801,885,890`，首行 `L430` 即炸腰斩首帧脚本；注：`R-FINAL` 勘正 `L490` 本在 `try` 内）、`setting-utils.ts:64-98` 在 `try` 外访问 `localStorage` getter 必抛 `SecurityError`、`swup-transitions.ts:103,109,136,818` 软导航裸读打断 `firefly:page:loaded` | 隐私模式/受限 WebView 全站首帧、设置与评论区 | `R-05` + `R-FINAL` 勘正扩补 |
| **4** | **双仓 `postbuild → reset-content.ts` 反向污染内容仓 + `git clean` 漏清 `src/config` + CI 零跑守卫**：本地 `pnpm build` 生成 `public/_thumbs/` 与 `public/vndb-covers/` 后，`reset-content.ts:103-161` 无黑名单直接拷进无 ignore 的私有内容仓；`L192-198` `git clean -fd` 漏清 `src/config` 面临开源主仓泄密；`deploy.yml` 重复跑 3 次同步却从未跑 `pnpm test:refactor` | 双仓运维安全、私有配置隔离与 CI 门禁 | `R-FINAL` 独有整站实锤 |
| **5** | **`main.css:449-451` 全正文标签 `transition-colors` 风暴**：`span/p/code/td` 全部挂载 150ms 颜色过渡，而 `setting-utils.ts:328` 注释掉 `is-theme-transitioning` 使 `main.css:208-290` 沦为死代码，`isolation.css:395-417` 又未涵盖正文标签 | 长文章换肤与明暗切换主线程卡顿 | `07` + `R-07` 实锤 |
| **6** | **Swup 4 提前 `pushState` 裂脑 + 导航中断死锁**：`visit.animation.wait = true` 在 `fetchPage` 前改写 `window.location` 导致 URL⇄DOM 裂脑及同路径 `?theme=` 双顶栏消失；`visit:abort` 漏取消 WAAPI `fill: "forwards"` 离场动画冻死 `opacity: 0.15`；`SwupA11yPlugin` `aria-busy` + `CursorEffect` 锁死全站沙漏光标；`Waline`/`Fancybox` 在 `visit:start` 提前销毁且 `Waline` 第 2 篇起闭包泄漏；跨 Tab `storage` 绕过 `intentSeq`/资源准备与 `html.dark` 同步 | 慢网切页、连点、后退、跨 Tab 并发 | `02` + `R-02` + `R-STAGE-INT` |
| **7** | **进出 `/chat/` 音频三联故障 + 播放器监听器泄漏**：进聊前 `musicBridge` 提前卸载冻死顶栏播放态；桌面 `.mj-music-btn` 绕过互斥致双音轨混响；离聊清空 `navigator.mediaSession` 致全站硬件媒体键永久死亡；`MusicPlayerView.astro` 绕过 `audioService`、浅层 Observer 与音量拖拽泄漏监听 | 博客音乐连续播放与聊天室点歌互斥 | `11` + `R-11` + `R-STAGE-INT` |
| **8** | **浮层锁 5 轨分裂、双重堆叠囚笼、`Ctrl+K` 穿透与 `Esc` 连环引爆**：`FloatingControls (z-1000)` 刺穿全部站点弹窗；手账抽屉困于 `#content-panel (z-30)` → `#theme-chrome-top (z-80)`；`visit:abort` 与 `swup-transitions.ts:893` 裸清锁致 `ChatModal` `modalChromeInertAcquired` 永久失步；`Ctrl+K` 穿透最高层 `ChatModal`；10+ 独立 `Esc` 监听一次全灭且强退沉浸阅读；`chatViewport` 不检焦点归属致搜歌/搜索误压底层聊天 | 全站弹窗、抽屉、键盘无障碍与跨断点缩放 | `09`/`10` + `R-09`/`R-10`/`R-STAGE-INT` |
| **9** | **壁纸全局按键/滑动劫持 + 离聊回博客时序反转 + 死守卫**：`WallpaperSection.astro:634-662` 全局截获 `Space`/方向键/滑动（含 `/chat/` 与输入框）；4 处检查不存在的 `data-route-mode`；离聊时 `hooks.on('content:replace')` 早于 `WallpaperSection` 实例化致色相闪错与取色空跑；`color-extract` 离屏 `Image()` 无法中止 | 全站键盘输入、聊天室与壁纸带宽 | `05` + `R-05` + `R-STAGE-INT` |
| **10** | **流萤布局脱轨 + 首页双向分页断裂 + 1280px 宽度悬崖**：流萤 `/404/` 忽略 `pageLayout="single"` 渲染双侧栏；`firefly/family.ts:62-63` `two-col-right` 写反；`xl:w-[92vw]` 使流萤 1280px 正文跌至 `553.6px`（`<35rem`）；手账第 3+ 页切流萤文章消失，流萤 `/3/` 顶部 `scrollY===0` 切手账触发页码强行等价 | 原版流萤与跨家族分页定位 | `01`/`03`/`06` + `R-01`/`R-03`/`R-06`/`R-STAGE-INT` |
| **11** | **常驻特效软进 `/chat/` 泄漏 + 35 键首帧与 8,500 行单槽打包税**：`Sakura` 软进 `/chat/` 不停不藏、`Live2D` `tipObserver` 在高频消息流跑 `querySelectorAll('*')` 篡改 `nowrap`、`Spine` 异步重载后漏复查且匿 `setInterval` 泄漏；`ThemeChromeSlot.svelte:19-28` 静态合并 8,500+ 行手账组件使 `/chat/` 打包全套 Hero 与双侧栏 | 聊天室性能、DOM 完整与首屏体积 | `11`/`04` + `R-11`/`R-CA-V2`/`R-STAGE-INT` |

### 0.4 必须先修订的 9 项规范与规则条款

1. **`docs/site-responsive-architecture.md` §3.1（11 层 `@layer`）**：存在 `skins < utilities`、Svelte/Astro 未分层压穿 `@layer states`、3 份 vendor CSS 含 `!important` 入低层反转三重悖论 → 改为 **Tailwind 原生 5 层 + 零层内 `!important` + `<meta name="site-vendor-anchor">` 双轨 + 末尾极窄未分层 `host-states.css`**。
2. **`docs/site-responsive-architecture.md` §1 & §2.2（外框 `container-type`、`xl:w-[92vw]`、手账 768px 强合并）**：违反自身 §2.4 并在 Safari <18.4 / Chrome <129 破坏 `position: fixed` 与社交气泡；`92vw` 令 1280px 跌破 35rem；手账 768px 合并造两屏空洞 → 写入 **5 节点 `container-type` 黑名单**、推荐移除 `xl:w-[92vw]`、宿主新增中立 **`tabletDualRailMode`**。
3. **`docs/site-responsive-architecture.md` §2.1（全矩阵首帧查表键）**：SSG 构建期单页 `PageDescriptor` 已 100% 确定，35 键矩阵已在 `home:single`/`chat` 漂移 → 改为 **单页精确 `Record<ThemeFamilyId, HostLayoutPlan>`（仅 2–3 项）**，删 ~140 行 ES5 路由正则。
4. **`docs/site-responsive-architecture.md` §3.3（14 个子页参数）**：含 8 个冗余 `--subpage-*` 别名且合并 `<feTurbulence>` 程序噪声层威胁移动端防白屏 → 改为 **5 项画布变量（独立 `--mj-paper-grain`）+ `:root` 流萤 `--site-*` + `:where()` 零复制强调色 + 7 项工艺 Token + 2 处纯装饰伪元素槽 + HTML 语义前置清理**。
5. **`docs/site-responsive-architecture.md` §4.1（320px 5×44px 预算）**：与手账品牌锁和流萤按钮组物理碰撞 → 禁止 sticky 顶栏折两行、全主题窄屏风格钮收纯图标、`--nav-btn-size` 独立 px、补手机 `/chat/` 全站搜索入口。
6. **`docs/site-responsive-architecture.md` §5（`height < 500px` 规则 & 浮层分层）**：平板 `resizes-content` 软键盘压缩高度 `<500px` 直接触发自身禁止的跨断点卸载 IME → 改为 **键盘期锁存 `html[data-chat-compact="true"]`**、`host-workspace.css` 绑定 **`html[data-scroll-owner="workspace"]`** 唯一几何所有权、双根 `z-index: auto` + 栈式 `overlayCoordinator` + `<dialog>:modal` 纳管 + **写死真机验收门控**。
7. **`docs/site-responsive-architecture.md` §6（Batch 0–6 顺序）**：存在 3 处依赖倒置与核心逻辑延后 → 重排为 **Batch 0 → 1 → 2A → 2B → 3A-1 → 3A-2 → 3B → 4 → 5**。
8. **`docs/site-architecture.md` §2/§4/§5**：补全 `committedRoute`/`NavTransaction`/`before("content:replace")` 销毁红线、`?theme=` 一次性消费禁 `popstate` 重放、跨 Tab/BFCache 同管线、`audioService.ts` 真下沉 + `audioCoordinator.claimFocus()`、Swup 6→2 容器收敛、`page.isHomeFeed` + `paginationHeroPolicy` 双概念模型。
9. **`docs/chat-page-implementation-plan.md`、`docs/design-macaron-zakka-journal.md:81` 与本机全局规则 `lengxiqwq-site-rules.md` §6**：聊天文档补禁 `:global(`、禁裸 `.hljs*`、实底强制 `--skin-on-accent`、登出/离页清 `threadComposerDrafts`；手账 L81 随切根删 `scale(0.875)`；提醒同步清理本机全局规则 `lengxiqwq-site-rules.md` §6 中过时的“唯一 `#swup-container`”与“保留 `macaronSkinRegistry.svelte.ts`”表述（注：仓库根 `AGENTS.md` 无此过时条款）。

---

## 一、全站现状对照总表（实现符合度 vs 设计合理性 vs 证据可信度）

### 1.1 前序重构九项契约（A1–A4、B1–B5）复核矩阵

| 项 | 历史 `status.md` (`aff714f1`) | 历史 `main-review.md` (`dbcc421f`) | 本轮实现符合度 | 本轮设计合理性 | 证据可信度 | 状态分类 | 最终判定与核心差缺 |
| :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **A1** 唯一宿主与有效区域呈现 | 通过 | 部分完成 | 需修复 | 需修复（异构家族不应绑 `sidebarLayoutConfig`） | 高（源码推演） | `原有缺陷` + `标准本身有误` | **需修复**：流萤 `/404/` 渲染双侧栏、`firefly/family.ts:62-63` `two-col-right` 写反、`/console/` 落回流萤双侧栏、`floatingControls` 悬空、`three-col` 关右栏留 280px 空轨、35 键合成表已在 `home:single`/`chat` 漂移 |
| **A2** 注册表、静态资源与开发隔离 | 通过 | 部分完成 | 需修复 | 合理（局部需补强） | 中高（**`dist/` 构建未验**） | `原有缺陷` + `证据不足` | **需修复 / 构建未验**：`assembly.ts:52` 盲合 `preloadedSkin` 致漏 CSS 假就绪；`surfaceRules` `(0,3,1)!important` 压死皮肤画布；`--card-bg-transparent !important` 擦除流萤分支底色；`isolation.css:19,162` 令 `cinema` 无回顶且顶栏高错；`CinemaHomeFeed:11` 水合炸弹；DEV 4 处裂缝；`pnpm build` 零验证 |
| **A3** 手账控件、四皮肤与 `visualParts` | 通过 | **通过（本轮推翻）** | 需修复 | 需修复（14 参数标准有误；`visualParts` 需防 4×DOM/空洞） | 高（源码推演） | `原有缺陷` + `标准本身有误` | **需修复（推翻历史通过）**：双注册表 `macaronSkinRegistry.svelte.ts` 含 5 死字段；`visualParts` 硬导 4 皮肤致 4×DOM/`aria-live` 且未实现变体静默变白板；`matcha-cream` 压死 5 色强调色；`.ui-btn` 仅 3.7% 覆盖；`.timeline-card` 外壳回归；`data-mj-mini-scale="off"` 抹掉 `.mj-scroll-cue` 居中 `translateX(-50%)`；`mjEqBar` 局部重排 |
| **A4** 浮层协调器、滚动锁与 `inert` | 通过 | 部分完成 | 需修复 | 合理（需升格具名 `ownerId` 栈 + 双根 `z-index: auto`） | 高（源码推演） | `原有缺陷` | **需修复**：5 套浮层/滚锁系统分裂；`FloatingControls (z-1000)` 刺穿弹窗；手账抽屉困于 `#content-panel (z-30)` → `#theme-chrome-top (z-80)`；`visit:abort` 与 `swup-transitions.ts:893` 裸清锁致 `ChatModal` 失步；`Ctrl+K` 穿透 `ChatModal`；10+ 独立 `Esc` 连环引爆；`<dialog>:modal` 未纳管；手机 `/chat/` 丢全站搜索入口 |
| **B1** 主题选择、Swup 4 与并发寿命 | 通过 | 部分完成 | 需修复 | 需修复（`?theme=` 后退重放与 6 容器死配置需修标） | 高（源码 + `node_modules`） | `原有缺陷` + `标准本身有误` | **需修复**：Swup 4 `visit.animation.wait` 提前 `pushState` 裂脑 + 同路径 `?theme=` 双顶栏消失；慢换肤跨页半准备提交；跨 Tab 绕 `intentSeq`/预加载/`html.dark`；缺 `bfcache`；3 项 `@swup/astro` 死配置 + 空壳拖慢 242ms；`visit:abort` 冻死 `opacity: 0.15` + 沙漏光标；`Waline`/`Fancybox` `visit:start` 过早销毁与闭包泄漏；`Search`/`AdvancedSearch` 3 项竞态 |
| **B2** 主壁纸 M:N、预览与内容仓边界 | 通过 | 部分完成 | 需修复 | 需修订（Hero 圆点二义性需拍板） | 高（源码推演） | `原有缺陷` | **需修复**：`Layout.astro` 9 处 + `setting-utils` + `swup-transitions` 禁存储全线崩溃；`WallpaperSection:634` 全局 `Space`/滑动劫持 + 4 处不存在 `data-route-mode` + 空闲预取漏查手账；URL 去重吞同图不同 ID；`DisplaySettingsIntegrated` 预览污染色相/blob 泄漏；`color-extract` 离屏 `Image()` 无法中止；主仓硬编码个人壁纸且 `siteWallpaperCatalog` 未开放内容仓覆盖口 |
| **B3** 聊天工作区与站点隔离 | 通过 | **通过（本轮推翻）** | 需修复 | 需修复（§5 `height < 500px` 自相矛盾；流萤缺 `data-theme-layout`） | 高（源码推演；**真机未验**） | `原有缺陷` + `标准本身有误` + `证据不足` | **需修复（推翻历史通过）**：默认手账安全区归零 + `body` 漏底纸；iPad 软键盘压死；`responsive.css:324` 误杀宽屏触控平板；`chatViewport` 不检焦点归属；软进漏 `data-chat-theme/layout`；离聊回博客色相闪错与取色空跑；6 处暗色对比度 `<1.8:1`；`message.css:395` `:global(.dark)` 与 `661-754` 裸 `.hljs*`；`threadComposerDrafts` 跨账号泄漏；`chat.astro:142` 误报看门狗 |
| **B4** 音频与常驻公共服务 | 通过 | 部分完成 | 需修复 | 需升级（推翻薄壳折中，引擎下沉 ES Module + `claimFocus`） | 高（源码推演） | `原有缺陷` | **需修复**：进 `/chat/` `musicBridge` 提前退订冻死播放态；桌面 `.mj-music-btn` 双音轨混响；离聊永久抹杀 `mediaSession`；`MusicPlayerView` 绕行 9×`fm:*`、内联早于 module、浅层 Observer 与音量拖拽泄漏；`Sakura`/`Live2D`/`Spine` 软进 `/chat/` 全线泄漏；`CursorEffect` 切页 5 连重写；`fcircle` 60s 定时器泄漏 |
| **B5** 首页数据、双容量分页与锚点 | 通过 | 部分完成 | 需修复 | 需拍板（6/页↔10/页反向交接三难） | 高（源码推演） | `原有缺陷` + `目标未实施` | **需修复**：手账第 3+ 页切流萤文章消失；流萤 `/3/` `scrollY===0` 切手账触发页码强行等价；旧筛选劫持回归；手账后退闪第 1 页；`bottomSlotData.projects` 全站死序列化；`allPostMeta.json` 漏 `tags/pinned/words` 致子页标签搜 0 条；`isHome` 四重分裂；`MacaronNavbar:112` 误认 `/0/`；`toc-utils` 监听泄漏 |

### 1.2 三端响应式六项决策（`docs/site-responsive-architecture.md`）现状与合理性矩阵

| 决策项 | 迁移进度（相对 `dbcc421f`） | 设计合理性判定 | 核心源码/数学反例与建议 |
| :--- | :---: | :---: | :--- |
| **1. 手机根字号 `14px → 16px` (`100%`)** | `目标未实施`（`Layout.astro:196` 仍 `text-[14px] md:text-[16px]`） | **转用户产品拍板（3A vs 3B）** | 绝对 `14px` 确剥夺用户字号缩放；但 `87.5%` 同样 100% 尊重系统字号且免流萤/聊天室全量放大 +14.3% 返工，须由用户拍板 |
| **2. 48/80rem 三端统一 + 保留 `xl:w-[92vw]`** | `目标未实施`（三套网格与 26 处断点并存） | **标准本身有误（需修复）** | `xl:w-[92vw]` 令流萤 1280px 正文跌至 `553.6px`（`<35rem`）且 1920@150% 缩放更差；推荐全站移除 `xl:w-[92vw]`（拍板题 ②） |
| **3. 宿主外框挂 `container-type: inline-size`** | `目标未实施` | **标准本身有误（必须撤回）** | 与自身 §2.4 矛盾，在 Safari <18.4 / Chrome <129 劫持 `.mj-persistent-bookmark`、`Spine`、`Live2D`、`chat` `fixed` 及 `#theme-rail-left` 社交气泡；立 5 节点黑名单，改用内在网格 + 叶子容器 |
| **4. 11 层 CSS `@layer` 体系** | `目标未实施`（现状 5 层 + ~90% 无层 + 767 `!important`） | **标准本身有误（必须撤回）** | `skins < utilities` 被子页 Tailwind 压死、Svelte 未分层 `<style>` 压穿 `@layer states`、3 份 vendor CSS 含 `!important` 入低层反转；改 Tailwind 原生 5 层 + 零层内 `!important` + 锚点双轨 + 未分层 `host-states.css` |
| **5. 手账子页 14 个参数收口** | `目标未实施`（4 皮肤 3435 行复写） | **标准本身有误（需修订）** | 8 个 `--subpage-*` 与 `--site-*`/`--mj-*` 冗余，合并噪声层危及移动端防白屏；改 5 画布变量（独立 `--mj-paper-grain`）+ `:where()` 强调色 + 7 工艺 Token + 2 装饰槽 + HTML 语义前置 |
| **6. 平板 768–1279px 强制双侧栏同侧合并** | `目标未实施`（手账仍 960/1200 左吸右底） | **标准本身有误（需修复）** | 手账双栏合高 ~3150–3500px，强合并在短页与 6 篇首页造两屏空白洞，且 768px 压剩 167px 卡片文字；改为宿主中立双策略 `tabletDualRailMode`（拍板题 ①） |

### 1.3 本轮新发现专项（此前文档未覆盖或严重低估）

| 新发现专项 | 实现符合度 | 设计/工程判定 | 证据可信度 | 摘要 |
| :--- | :---: | :---: | :---: | :--- |
| **N1. 线上 4 处 CSS Cascade L5 低层 `!important` 反转** | 需修复 | 立即拆除 | 高（规范+源码） | `main.css:34-58,343-446` 与 `chat/responsive.css:324-336` 正在现网击穿手账子页、流萤 `/chat/` 与宽屏触控平板 |
| **N2. `main.css:449-451` 长文正文全标签过渡风暴** | 需修复 | 立即删除 | 高（源码；耗时未验） | 暗色 `is-theme-transitioning` 已注释成死代码，`isolation.css:395-417` 漏正文标签 |
| **N3. 直达 vs Swup 软导航 CSS/状态双漂移** | 需修复 | 源头收口 | 高（源码；像素未验） | `persistAssets: true` + 12 处漏入 `pages-bundle` + `/dynamic/` 双 Fancybox + 软进 `/chat/` 漏 `data-chat-theme/layout` |
| **N4. `ThemeChromeSlot.svelte` 8,500+ 行单岛合并打包** | 需修复 | 低风险按槽拆包 | 高（源码；chunk 未验） | `/chat/` 仅要顶栏却打包全套 Hero（2,894 行）与双侧栏（3,513 行） |
| **N5. 40/40 架构守卫系统性盲区** | 需修复 | 升级 AST/VM 守卫 | 高（源码推演） | 内联脚本 0% 执行、只查 `chat/layout.css` 漏 `chat/responsive.css`、未拦截低层 `!important`/`:global(`/裸 `.hljs*`/全标签 `transition` |
| **N6. 历史 39 轮零真机 / 零 `pnpm build` 验收黑洞** | 未验 | 写入硬性门控 | 高（文档核验） | 真机非零 `safe-area-inset`、真软键盘与 `dist/` 静态剥离全未验证 |
| **N7. 双仓 `reset-content` 反向污染 + CI 3×同步漏守卫 + 开源纯净度** | 需修复 | 立即止血 | 高（双仓实核） | `postbuild` 将 `_thumbs/`/`vndb-covers/` 拷入私有内容仓；`git clean` 漏 `src/config`；CI 未跑 `test:refactor`；双发 CF+GH Pages 缓存与快照写回主仓 |
| **N8. 特殊路由/iframe 统计污染/软导航模块失灵与全局无障碍** | 需修复 | 纳入分批闭环 | 高（源码推演） | `/dynamic/comments/` 复用完整 `Layout` 重复上报统计与加载音乐/特效；`#outdated-card` 软导航失灵；`/console/` 进 Sitemap 与 Swup 缺 `ignoreVisit`；每页 ~30KB 壳数据重复内联；零 `@media print` 与 `i18n` 撕裂 |

---

## 二、逐项架构发现全集（附源码铁证、反证条件与最小闭环方案）

> 下文所有发现均标明 **【源码推演】** 或 **【历史观察】**；运行态像素/耗时/真机行为统一标记 **【未验】**。

### 2.1 P0 阻断级发现（必须最先止血或先修标准再动工）

#### [P0-01] 默认手账 `/chat/` 安全区归零、底纸漏底与 iPad 软键盘失效（推翻 B3 通过）
- **分类**：`原有缺陷`（`源码推演`；真机非零 `safe-area-inset` 与 iPad 实测 `未验`）
- **源码位置**：
  - [isolation.css:42-51](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L42-L51)（`(1,2,1)` `padding: 0 !important`）vs [chat/responsive.css:355-362](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/responsive.css#L355-L362)（`(1,1,2)` `env(safe-area-inset-*) !important`）；
  - [isolation.css:370-386](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L370-L386)、[flagship.css:213](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/flagship.css#L213)、[strawberry-lace/skin.css:222](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/skins/strawberry-lace/skin.css#L222)（`body` 点阵背景 `!important` 压死 [host-workspace.css:9-12](file:///d:/Projects/lengxiqwq-site/src/styles/host-workspace.css#L9-L12) `--chat-edge-bg`）；
  - [host-workspace.css:191-202](file:///d:/Projects/lengxiqwq-site/src/styles/host-workspace.css#L191-L202)（`(1,3,2)`）vs [chat/responsive.css:2027-2031](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/responsive.css#L2027-L2031)（`(1,2,2)` 且错加流萤 `+4.5rem`）与 [L1922-1927](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/responsive.css#L1922-L1927)（`(1,3,2)` 赌导入序）。
- **调用链与触发条件**：默认手账（及全部 4 套皮肤）在 iPhone/PWA 打开 `/chat/`，或在 iPad 触发 `resizes-visual` 软键盘（`visualViewport.offsetTop > 0`）。
- **可推翻证据**：真机 iPhone Safari/PWA 与 iPad Safari 手账 `/chat/` 实测 `getComputedStyle(#content-panel).paddingTop` 等于非零 `safe-area-inset-top`、顶栏不撞状态栏且弹键盘 `top` 精准随 `visualViewport` 位移。
- **用户影响 & 根因**：默认主题 iOS 聊天顶栏撞入状态栏/灵动岛、露手账点阵纸条；iPad 弹软键盘顶栏偏移错乱。根因是 `isolation.css`/皮肤未排除工作区，且 `host-workspace.css` 与 `chat/responsive.css` 双写 `#content-panel`。
- **归属与最小修复**：总负责人 + B。`isolation.css`/`flagship.css`/皮肤全量加上 `:not([data-scroll-owner="workspace"])`；`HomeThemeInit`/`themeResolver` 对**全部家族（含流萤）**输出 `data-theme-layout`，并由 `host-workspace.css` 统一绑定 `html[data-scroll-owner="workspace"]` 独占安全区、`--chat-edge-bg` 与双外壳（`astro-static` / `persistent-slots`）单一净偏移 `--ws-kb-inset`，删除 `chat/responsive.css:1922,2027` 重复写主。
- **验收与回退**：iPhone/iPad 真机与模拟 `safe-area`/`offsetTop` 复验；样式批独立回退。

#### [P0-02] 4 处已生效的 CSS Cascade L5 低层 `!important` 反转击穿 + 11 层标准悖论
- **分类**：`原有缺陷` + `标准本身有误`（`源码推演`）
- **源码位置**：
  - [Layout.astro:851-862](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L851-L862) + [main.css:132,343-345,435-446](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L343-L345)（`@layer components !important` 压穿未分层 [subpage-skin.css:49-53,499-504](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/subpage-skin.css#L49-L53) 与 `zakka-paper/skin.css:35-38`）；
  - [main.css:348-377,418-423](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L348-L377)（`@layer components !important` 无 `:not([data-chat-page])` 守卫，压穿 [host-workspace.css:154-164](file:///d:/Projects/lengxiqwq-site/src/styles/host-workspace.css#L154-L164) 流萤 `/chat/` 顶栏实底/底线/禁过渡）；
  - [chat/responsive.css:324-336](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/responsive.css#L324-L336)（`@layer utilities !important` 无宽度上限 `(pointer: coarse)` 压穿 [host-workspace.css:38,191](file:///d:/Projects/lengxiqwq-site/src/styles/host-workspace.css#L38) 令宽屏触控平板转 `position: absolute`）；
  - [main.css:34-58](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L34-L58)（`@layer base !important` 压死全站移动端用户输入字号 `chat/layout.css:417` `data-chat-font-size="sm"`）；
  - 三份第三方 CSS 实含 `!important`：[waline.css:1](file:///d:/Projects/lengxiqwq-site/public/assets/vendor/waline/waline.css#L1)、[spine-player.min.css:1](file:///d:/Projects/lengxiqwq-site/public/pio/static/spine-player.min.css#L1)、[fancybox.css:1](file:///d:/Projects/lengxiqwq-site/node_modules/@fancyapps/ui/dist/fancybox/fancybox.css#L1)。
- **可推翻证据**：Chrome DevTools Computed 面板检查默认 hero 壁纸下手账子页 `.card-base` 与流萤 `/chat/` `#navbar > div` 实际命中规则。
- **用户影响 & 根因**：手账子页纸面变半透明且按钮 hover 失效、流萤聊天顶栏透底闪烁、用户聊天小字号失效、宽屏触控定位错乱；且若按原 §3.1 实施 11 层（或将 3 份含 `!important` 的 vendor CSS 放入 `@layer vendor`）会触发全站级联倒置。
- **归属与最小修复**：总负责人 + A/B。`Layout.astro` 最顶端（早于 `<HomeThemeInit />`）保留 Tailwind 原生 5 层；`main.css` 壁纸透明规则限定 `html:not([data-home-theme-active="true"]):not([data-scroll-owner="workspace"])` 并清空 `@layer base/components/utilities` 内全部 `!important`；拆掉 `layout-base.css:222-254` 与 `chat/responsive.css:324-336` 塞入 `@layer utilities` 的反制代码；动态 vendor `<link>` 走 `<meta name="site-vendor-anchor">` + 变量覆写优先 + 极少量选择器覆写留在锚点后未分层区；末尾引入极窄未分层 `src/styles/host-states.css`。
- **验收与回退**：新增静态守卫严禁 `@layer base/components/utilities` 含 `!important`；按样式批独立回退。

#### [P0-03] 禁 `localStorage` / 严格隐私模式全线崩溃链（3 文件共 16 处裸访问）
- **分类**：`原有缺陷`（`源码推演`；注：`R-FINAL` 核校勘正 `Layout.astro:490` 实位于 `try` 内，真崩点为以下 3 文件）
- **源码位置**：
  - [Layout.astro:430,726,736,758,786,794,801,885,890](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L430)（首行 `L430` 无 `try/catch` 直接读 `localStorage.getItem("theme")`，腰斩整块 `<head>` 关键初始化脚本）；
  - [setting-utils.ts:64-98](file:///d:/Projects/lengxiqwq-site/src/utils/setting-utils.ts#L64-L98)（`safeGet/Set/RemoveStorageItem` 在 `try` **外部**先求值 `typeof localStorage === "undefined" || typeof localStorage.getItem !== "function"`——禁存储环境下仅访问 `localStorage` getter 本身即抛 `SecurityError`！）；
  - [swup-transitions.ts:103,109,136,818](file:///d:/Projects/lengxiqwq-site/src/utils/swup-transitions.ts#L818)（裸读 `window.localStorage` / `localStorage.getItem("theme")`，Swup `page:view` 抛异常直接中断 `L839` `firefly:page:loaded` 致全站评论区失联）。
- **触发条件**：Firefox 禁 Cookie、Safari 严格存储限制或 sandboxed iframe 冷启动或软导航任意页面。
- **可推翻证据**：在 `Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } })` 环境下执行首帧与 Swup `page:view` 测试。
- **用户影响 & 根因**：首帧壁纸/明暗/色相/聊天预设整块崩溃、设置工具失效、切页后评论区永久失联。
- **归属与最小修复**：总负责人（Batch 1）。所有对 `window.localStorage` 属性本身的读取全部包入 `try/catch`（单一 `safeStorageGet/Set/Remove` 封装），并新增 Node `vm` 禁存储（getter 抛异常）自动化守卫。独立零风险回退。

#### [P0-04] `main.css:449-451` 全正文标签 `transition-colors` 风暴（长文换肤卡顿源）
- **分类**：`原有缺陷`（`源码推演`；主线程毫秒耗时 `未验`）
- **源码位置**：[main.css:449-451](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L449-L451)、[main.css:208-290](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L208-L290)、[setting-utils.ts:326-331](file:///d:/Projects/lengxiqwq-site/src/utils/setting-utils.ts#L326-L331)、[isolation.css:395-417](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L395-L417)。
- **触发条件**：万字含 Expressive Code 代码块文章页切换暗色模式或切换手账皮肤。
- **可推翻证据**：Chrome Performance 录制万字长文切暗色/换肤，对比删除 `main.css:449-451` 前后的 Style/Paint 耗时。
- **用户影响 & 根因**：数千个 `span`/`p`/`td`/`code` 并发启动 150ms 颜色插值动画，产生重绘掉帧；原 `.is-theme-transitioning` 已注释成死代码，`isolation.css` 亦漏正文标签。
- **归属与最小修复**：A（Batch 1）。直接删除 `main.css:449-451` 与 `208-290` 死代码，新增静态守卫拦截宽泛正文标签挂 `transition`。单 hunk 回退。

#### [P0-05] Swup 4 提前 `pushState` 裂脑、异步换肤半准备提交、中断冻死与 `Waline` 销毁/泄漏链
- **分类**：`原有缺陷` + `标准本身有误`（`源码推演` + `node_modules` 实读）
- **源码位置**：
  - `node_modules/.../swup/src/modules/navigate.ts:154-173`（`visit.animation.wait` 提前 `pushState`）& `L221-243`（非 500 错误不复位 `this.navigating`）& `fetchPage.ts:78-92`；
  - `node_modules/@swup/astro/dist/script.js:4,113-124`（静默忽略 [astro.config.mjs:1094-1100](file:///d:/Projects/lengxiqwq-site/astro.config.mjs#L1094-L1100) 3 项死配置）；`awaitAnimations.ts:86-110`（隐藏空壳 `#left/right-sidebar-dynamic` 拖慢手账切页 242ms）；
  - [state.ts:235-278,421-429,506-510,539-541,557-593,644-647,696-708](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/state.ts#L235-L278)、[themeRuntime.svelte.ts:327-331,436-439](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/services/themeRuntime.svelte.ts#L436-L439)；
  - [swup-transitions.ts:382-390,403-420,659,817-839,840-869,893-894](file:///d:/Projects/lengxiqwq-site/src/utils/swup-transitions.ts#L659)、[swup-scroll-transition.ts:103-115,302-312](file:///d:/Projects/lengxiqwq-site/src/utils/swup-scroll-transition.ts#L103-L115)；
  - [Waline.astro:53,1451-1467,1505-1531](file:///d:/Projects/lengxiqwq-site/src/components/comment/Waline.astro#L1451-L1467)、[FancyboxManager.astro:264-266](file:///d:/Projects/lengxiqwq-site/src/components/features/FancyboxManager.astro#L264-L266)、[CategoryBar.astro:469-476](file:///d:/Projects/lengxiqwq-site/src/components/layout/CategoryBar.astro#L469-L476)、[CursorEffect.astro:480-486,535-545](file:///d:/Projects/lengxiqwq-site/src/components/features/CursorEffect.astro#L480-L486)、[SiteStyleSwitcher.svelte:89-105,187](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/SiteStyleSwitcher.svelte#L89-L105)。
- **触发条件**：慢网点链接中途换肤或后退、同路径 `?theme=` 后退、连点中断导航、断网/502 失败、跨 Tab 切主题或明暗、从 BFCache 返回、慢网切页取消后留在原文章页。
- **可推翻证据**：Chrome Slow 3G 下验证慢网点链接中断后正文是否仍可正常显示（无 `opacity: 0.15`）、光标是否恢复、评论/灯箱是否可用；跨 Tab 切明暗后软导航是否无亮页暗代码块撕裂。
- **用户影响 & 根因**：URL⇄DOM 裂脑、同路径 `?theme=` 双顶栏同时消失、正文冻死在 `opacity: 0.15`、全站锁死沙漏光标、旧页评论/灯箱永久死亡与第 2 篇起闭包泄漏、跨 Tab 亮暗撕裂、慢切途中无法取消。
- **归属与最小修复**：总负责人独占串行（Batch 1 止血 + Batch 2A 原子编排批）。建立 `committedRoute` + `NavTransaction`（`navSeq` + `AbortController`）；删 `onPopState` 抢跑与 3 死配置；跨页换肤提交前复核目标页切片并禁 `cancelSwupNavScroll()`；跨 Tab & BFCache 走同一准备管线（`skipPersist: true`）并同步 `html.dark`；`?theme=` 一次性消费禁 `popstate` 重放；`visit:abort` 取消 WAAPI 并清 `aria-busy`/`navigating`；`Waline`（单实例重写）/`Fancybox`/`CategoryBar` 清理全迁 `before("content:replace")`；`link:click` 比对 `pathname+search` 且延后加类；放开 `SiteStyleSwitcher` 经 `SelectionCoordinator` 取消/抢占。
- **验收与回退**：Slow 3G 并发对抗清单全通；Batch 2A 独立 commit 点回退。

#### [P0-06] 进出 `/chat/` 音频 P0 三联（播放态冻结、双音轨混响、Media Session 永久死亡）+ `MusicPlayerView` 绕行泄漏
- **分类**：`原有缺陷`（`源码推演`）
- **源码位置**：[ThemeChromeSlot.svelte:300-339](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/ThemeChromeSlot.svelte#L300-L339)、[host-workspace.css:100-125](file:///d:/Projects/lengxiqwq-site/src/styles/host-workspace.css#L100-L125)、[chatEngine.svelte.ts:3923,3972](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/chatEngine.svelte.ts#L3923)、[musicPanelState.svelte.ts:3802,3873-3889](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/music/musicPanelState.svelte.ts#L3873-L3889)、[chatPrivateMusic.svelte.ts:1318-1326](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/music/chatPrivateMusic.svelte.ts#L1318-L1326)、[MusicManager.astro:258,725-737](file:///d:/Projects/lengxiqwq-site/src/components/features/MusicManager.astro#L725-L737)、[MusicPlayerView.astro:55-73,535-650,733-813,998-1014](file:///d:/Projects/lengxiqwq-site/src/components/features/MusicPlayerView.astro#L535-L650)、[Layout.astro:904,934-937](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L904)。
- **触发条件**：博客播歌期间进入 `/chat/`；在桌面手账 `/chat/` 点顶栏 `.mj-music-btn`；离开 `/chat/` 返回博客后按键盘/耳机媒体键；流萤音量滑块点击/拖拽或跨页替换父容器。
- **用户影响 & 根因**：顶栏播歌态卡死、博客与聊天双音轨混播、全站系统媒体键永久死亡、`MusicPlayerView` 内联脚本早于 `layout-init.ts` module 执行而回退裸 `window.__fireflyMusic` 并在音量拖拽/切页时永久泄漏监听。
- **归属与最小修复**：B（Batch 1 止血 + Batch 2B 根治）。隐藏工作区 `.mj-music-btn`；将无头音频引擎从 `MusicManager.astro` 下沉为唯一 ES Module [audioService.ts](file:///d:/Projects/lengxiqwq-site/src/services/audioService.ts)（推翻 `main-review.md` §3.2 折中），与 [audioCoordinator.ts](file:///d:/Projects/lengxiqwq-site/src/core/audioCoordinator.ts) 的 `claimFocus(sourceId, { pause, syncMediaSession })` / `releaseFocus(sourceId)` 合一，彻底消除内联抢跑、9× `fm:*` 绕行、双状态镜像与监听泄漏。
- **验收与回退**：三源互切 + 离聊媒体键验证 + Chrome Memory 监听计数无增长；Batch 2B 独立回退。

#### [P0-07] 浮层 5 轨分裂、双重堆叠囚笼、`Ctrl+K` 穿透、`Esc` 连环引爆与 `chatViewport` 跨浮层误触
- **分类**：`原有缺陷` + `标准本身有误`（`源码推演`）
- **源码位置**：
  - [MainGridLayout.astro:190,197](file:///d:/Projects/lengxiqwq-site/src/layouts/MainGridLayout.astro#L190) + [isolation.css:154-162](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L154-L162)（`#content-panel z-30` → `#theme-chrome-top z-80` 双重囚笼）；
  - [FloatingControls.astro](file:///d:/Projects/lengxiqwq-site/src/components/controls/FloatingControls.astro)（`z-1000` 刺穿 `MacaronSearchModal z-150` 等全部弹窗）；
  - [chat/modals.css:325,353-364](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/modals.css#L325)（`#chat-modal-layer z-1200` + 容器 `backdrop-filter`）；
  - [ChatModal.svelte:6,33-36](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/ChatModal.svelte#L6) + [swup-transitions.ts:389,457,893](file:///d:/Projects/lengxiqwq-site/src/utils/swup-transitions.ts#L457)（`modalChromeInertAcquired` 永久失步 & 裸清 `overflow`）；
  - [siteHostAdapter.ts:34-42,217-219,289-301](file:///d:/Projects/lengxiqwq-site/src/layouts/siteHostAdapter.ts#L289-L301)（`CHROME_INERT_TARGETS` 漏主栏与 `#site-overlay-layer`、`Ctrl+K` 穿透 `ChatModal`、`openNavigationDrawer` 硬绑流萤 `#nav-menu-panel`）；
  - [immersive-reading-utils.ts:22-27,144,238-240](file:///d:/Projects/lengxiqwq-site/src/utils/immersive-reading-utils.ts#L238-L240) & [ChatWindow.svelte:454-461,523](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/ChatWindow.svelte#L454-L461) & [ChatWindowOverlays.svelte:107-119](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/ChatWindowOverlays.svelte#L107-L119)（10+ 独立 `Esc` + `<dialog>:modal` 游离）；
  - [chatViewport.ts:6-7,154-166,223](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/chatViewport.ts#L154-L166)（`height < 500px` 冲突 §5 + 不校验焦点在 `#chat-page, #chat-modal-layer` 内）。
- **归属与最小修复**：总负责人 + A/B（Batch 0 契约 → Batch 2B 协调器 → Batch 3A-2 解除堆叠囚笼 → Batch 3B 消费端并轨）。升级 `overlayCoordinator.ts` 为具名 `ownerId` 栈（统一 `Set` 滚锁/`inert`/LIFO Esc/`dialog:modal` 检测/`Ctrl+K` 保护/按宽度断点自动收口）；`#content-panel` 与 `#chat-modal-layer`（桌面遮罩下沉子元素）均设 `z-index: auto`，`FloatingControls` 降 `z-60`；`MacaronNavbar` 抽屉通过 `use:portalToOverlay` 投射 `#site-overlay-layer` 并向 `siteHostAdapter.openNavigationDrawer` 注册活跃家族处理器；`chatViewport` 改键盘锁存 `data-chat-compact` 并校验焦点容器。

#### [P0-08] 壁纸全局按键/滑动劫持、离聊回博客色相时序反转、`data-route-mode` 死守卫与离屏 `Image()` 无法中止
- **分类**：`原有缺陷`（`源码推演`）
- **源码位置**：[WallpaperSection.astro:634-662,731,827-839,858,927](file:///d:/Projects/lengxiqwq-site/src/components/layout/WallpaperSection.astro#L634-L662)、[swup-transitions.ts:144-169,276-369,441,461](file:///d:/Projects/lengxiqwq-site/src/utils/swup-transitions.ts#L144-L169)、[color-extract-utils.ts:68-120](file:///d:/Projects/lengxiqwq-site/src/utils/color-extract-utils.ts#L68-L120)。
- **触发条件**：开启壁纸轮播时在手账/聊天室/输入框按 `Space` 或方向键或左右滑；冷启 `/chat/` 离聊切回博客；壁纸未载完软切 `/chat/`。
- **用户影响 & 根因**：聊天打字按空格被吞并切后台壁纸；切手账后空闲回调偷跑流萤壁纸；离聊回博客因 `hooks.on('content:replace')` 早于 `document` `swup:content:replace` 致色相闪错与取色空跑；离屏 `new Image()` 持续在聊天室抢带宽解码。
- **归属与最小修复**：A + 总负责人（Batch 1 止血 + Batch 2A 顺序对齐）。门控全局事件仅在流萤非工作区非输入焦点生效；将 4 处 `data-route-mode` 改 `data-scroll-owner="workspace"` 并给空闲预取补 `data-home-theme-active` 守卫；离屏 `Image()` 在 `invalidateWallpaperColorExtraction()` 时置空 `src = ""` 中止；离聊先同步实例化壁纸再读色相/取色；进聊幕布校验 `img.complete && img.naturalWidth > 0`。

#### [P0-09] 流萤 `/404/` 错挂双侧栏、`two-col-right` 写反、`xl:w-[92vw]` 1280px 悬崖与外框 `container-type` 标准冲突
- **分类**：`原有缺陷` + `标准本身有误`（`源码推演` + 数学宽度证明）
- **源码位置**：[404.astro:9](file:///d:/Projects/lengxiqwq-site/src/pages/404.astro#L9)、[MainGridLayout.astro:89-91,205,276-285](file:///d:/Projects/lengxiqwq-site/src/layouts/MainGridLayout.astro#L205)、[firefly/family.ts:20-35,62-63](file:///d:/Projects/lengxiqwq-site/src/themes/families/firefly/family.ts#L62-L63)、[themeResolver.ts:204-225,331-355](file:///d:/Projects/lengxiqwq-site/src/core/themeResolver.ts#L331-L355)、[isolation.css:323-329](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L323-L329)、[site-responsive-architecture.md §2.2](file:///d:/Projects/lengxiqwq-site/docs/site-responsive-architecture.md)。
- **用户影响 & 根因**：流萤 `/404/` 渲染出左右双侧栏；`1280 × 0.92 - 32 - 560 - 32 = 553.6px < 560px (35rem)` 致三列正文跌破下限；外框 `container-type` 在 Safari <18.4 / Chrome <129 劫持 `.mj-persistent-bookmark`/`Spine`/`Live2D` 及 `#theme-rail-left` 社交气泡。
- **归属与最小修复**：总负责人（Batch 0 修标 + Batch 2A/3A-2 落地）。流萤纳入统一 `EffectiveLayoutPlan`（对全部家族输出 `data-theme-layout`）并修 `two-col-right`；全站移 `xl:w-[92vw]`（拍板题 ②）；写入 5 节点 `container-type` 黑名单；撤除 `isolation.css:323-329` 对 `single` 页强塞 3 行空轨。

#### [P0-10] 首页双向分页断裂与流萤 `/3/` `scrollY===0` 切手账触发“页码强行等价”
- **分类**：`原有缺陷` + `目标未实施`（`源码推演`）
- **源码位置**：[state.ts:518-524,539-541,624-631](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/state.ts#L518-L524)、[MacaronCenterFeed.svelte:41-90,163-181](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/MacaronCenterFeed.svelte#L71-L90)、[homeFeedState.ts:154,204,241-273](file:///d:/Projects/lengxiqwq-site/src/core/homeFeedState.ts#L241-L273)、[pages/[...page].astro:14-18](file:///d:/Projects/lengxiqwq-site/src/pages/%5B...page%5D.astro#L14-L18)。
- **触发条件**：在流萤 `/3/` 顶部 `scrollY === 0` 切手账；或在手账第 3+ 页切回流萤。
- **用户影响 & 根因**：流萤 `/3/`（第 21–30 篇）因 `savedScrollY > 40` 跳过抓锚点，被硬折成手账第 3 页（第 13–18 篇）；手账第 3+ 页切流萤时静态 `/` 不含目标文章直接丢定位。
- **归属与最小修复**：总负责人 + A（Batch 2A/3B）。技术必改：`pageNumber > 1` 即使 `scrollY <= 40` 也强制捕获首篇 `data-post-id`，删 `initRoutePage` 裸兜底改按容量换算，锚点捕获移至提交瞬间并读 `--site-sticky-offset`；反向交接按用户拍板题 ⑤（推荐 5A：先完成主题提交与释锁，再调标准 `swup.navigate("/N/", { history: "replace", animate: false })`）。

#### [P0-11] 双仓 `postbuild → reset-content.ts` 反向污染内容仓 + `git clean` 漏清 `src/config` + CI 零跑守卫
- **分类**：`原有缺陷`（`源码推演` + 相邻内容仓只读核实）
- **源码位置**：[.gitignore:4-8](file:///d:/Projects/lengxiqwq-site/.gitignore#L4-L8)、[package.json:16-17](file:///d:/Projects/lengxiqwq-site/package.json#L16-L17)、[scripts/generate-home-thumbs.ts:2](file:///d:/Projects/lengxiqwq-site/scripts/generate-home-thumbs.ts#L2)、[scripts/generate-vndb-covers.ts:8](file:///d:/Projects/lengxiqwq-site/scripts/generate-vndb-covers.ts#L8)、[scripts/reset-content.ts:103-161,192-198](file:///d:/Projects/lengxiqwq-site/scripts/reset-content.ts#L103-L161)、`../lengxiqwq-site-content/.gitignore:1-12`、[scripts/sync-content.ts:131-148](file:///d:/Projects/lengxiqwq-site/scripts/sync-content.ts#L131-L148)、[scripts/generate-lqips.ts:12-18](file:///d:/Projects/lengxiqwq-site/scripts/generate-lqips.ts#L12-L18)、[.github/workflows/deploy.yml:100-110](file:///d:/Projects/lengxiqwq-site/.github/workflows/deploy.yml#L100-L110)。
- **触发条件**：本地（非 CI）运行一次 `pnpm build`，触发 `postbuild -> reset-content.ts`；或内容仓新增主仓未追踪的私有配置文件后执行同步与重置；或 1 秒内等长修改内容仓配置（如改色相值/布尔值）。
- **可推翻证据**：核查 `reset-content.ts:103-161` 是否排除 `public/_thumbs/` 与 `public/vndb-covers/` 及 `L198` `git clean -fd` 是否包含 `src/config`。
- **用户影响 & 根因**：构建期生成的海量 `_thumbs/` 与 `vndb-covers/` 被误判为“主仓误建新资源”反向拷入无 ignore 规则的私有内容仓；新增私有配置残留开源主仓 `src/config/` 存在泄密隐患；`sync-content` 缺 `preserveTimestamps` 且按 `size+1000ms` 跳过等长改动；`generate-lqips.ts` 漏忽略 `public/_thumbs/**`；`deploy.yml` 单次构建跑 3 遍同步却从未执行 `pnpm test:refactor`。
- **归属与最小修复**：总负责人（Batch 0 补门禁 + Batch 1 立即修复脚本）。`reset-content.ts` 加 `_thumbs/` 与 `vndb-covers/` 排除黑名单且 `git clean -fd` 补上 `src/config`；同步在内容仓 `.gitignore` 与 `generate-lqips.ts` 补忽略 `public/_thumbs/**`；`sync-content.ts` 开 `preserveTimestamps: true` 并改内容字节/哈希比对；`deploy.yml` 用 `pnpm check:only` 消除 3 次重复同步并接入 `pnpm test:refactor`。独立小步回退。

---

### 2.2 P1 高危架构与体验缺陷（归类汇总，零遗漏）

| 编号 | 缺陷摘要与分类 | 精确源码位置 | 影响与最小修复（归属/批次） |
| :--- | :--- | :--- | :--- |
| **P1-01** | **直达 vs 软导航样式分叉 + `/dynamic/` 双 Fancybox + `chat/message.css` 裸 `.hljs*` 滞留**（`原有缺陷`） | [astro.config.mjs:1085-1089,1395](file:///d:/Projects/lengxiqwq-site/astro.config.mjs#L1085-L1089)、[pages-bundle.css](file:///d:/Projects/lengxiqwq-site/src/styles/pages-bundle.css)、[Waline.astro:155-161,1653-2167](file:///d:/Projects/lengxiqwq-site/src/components/comment/Waline.astro#L155-L161)、[dynamic/index.astro:9-10](file:///d:/Projects/lengxiqwq-site/src/pages/dynamic/index.astro#L9-L10)、[chat/message.css:661-754](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/message.css#L661-L754) | 高频正文/横幅/Waline 站内覆写收入 `pages-bundle`；删 `dynamic` 静态双 Fancybox；`chat/*.css` 100% 加 `#chat-page` 根作用域；动态 `<link>` 走 `<meta>` 锚点（总负责人+B / Batch 1 & 3A-2） |
| **P1-02** | **聊天室软导航不对称、暗色低对比度、`:global(.dark)` 语法失效、草稿跨账号泄漏、看门狗误报与冷启 `/chat/` 返子页空白**（`原有缺陷`） | [swup-transitions.ts:156-163,183,688-702](file:///d:/Projects/lengxiqwq-site/src/utils/swup-transitions.ts#L183)、[Layout.astro:530-628](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L530-L628)、[chat/message.css:234-243,395-403](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/message.css#L395-L403)、[chat/modals.css:4-11,138-142](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/modals.css#L4-L11)、[chat/layout.css:915-918](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/layout.css#L915-L918)、[chat/window.css:969-982](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/window.css#L969-L982)、[ChatComposer.svelte:11,297-313,804](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/composer/ChatComposer.svelte#L11)、[chat.astro:142](file:///d:/Projects/lengxiqwq-site/src/pages/chat.astro#L142)、[chat/tokens.css:48-50,169-183](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/tokens.css#L169-L183) | 软进同步调用 `applyChatPageAttributes()` 补 `data-chat-theme/layout`；撤 `animation:out:start` 提前 `scrollTo(0)` 与 `<head>` 过早 `getComputedStyle`；6 处暗色白字改 `var(--skin-on-accent)`；修 `:global(.dark)` 与 `#nav-menu-panel` 令牌；删 `tokens.css:169-183` 消闭态阴影泄漏与 `contain` 脆性并修 `focus` 骨架屏；登出/离页清 `threadComposerDrafts`；收窄 `chat.astro:142` 看门狗；冷启 `/chat/` 切子页补侧栏轻量占位（B / Batch 1, 2A, 3B, 5） |
| **P1-03** | **常驻特效（`Sakura`/`Live2D`/`Spine`）软进 `/chat/` 全线泄漏 + `CursorEffect` 5 连重写 + `fcircle` 定时泄漏**（`原有缺陷`） | [SakuraEffect.astro:555-604](file:///d:/Projects/lengxiqwq-site/src/components/features/SakuraEffect.astro#L555-L604)、[Live2DWidget.astro:111-132,165-171](file:///d:/Projects/lengxiqwq-site/src/components/features/Live2DWidget.astro#L111-L132)、[SpineModel.astro:226-240,375-380](file:///d:/Projects/lengxiqwq-site/src/components/features/SpineModel.astro#L226-L240)、[CursorEffect.astro:535-545](file:///d:/Projects/lengxiqwq-site/src/components/features/CursorEffect.astro#L535-L545)、[fcircle-manager.ts](file:///d:/Projects/lengxiqwq-site/src/utils/fcircle-manager.ts) | 全量订阅 `scrollOwner === "workspace"` 与 `prefers-reduced-motion` 暂停并隐藏 `#canvas_sakura`；`Live2D` 停用全 `body` `querySelectorAll('*')` 改局部容器、修 `window.location.href="/"`；`Spine` `await` 后复查 `workspace` 并存 `setInterval` 句柄；`CursorEffect` 去 5 连重写与修 `watchDprChanges` 引用（B / Batch 1 & 2B） |
| **P1-04** | **首帧 3 缺口 + `ThemeChromeSlot` 8,500 行单岛合并 + 35 键合成表漂移**（`原有缺陷` + `标准本身有误`） | [Layout.astro:198-203,719-721](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L198-L203)、[themeResolver.ts:204-279,432-442](file:///d:/Projects/lengxiqwq-site/src/core/themeResolver.ts#L432-L442)、[HomeThemeInit.astro:84-280](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/HomeThemeInit.astro#L84-L280)、[ZakkaGrandHero.svelte:425-430](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/ZakkaGrandHero.svelte#L425-L430)、[ThemeChromeSlot.svelte:19-28](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/ThemeChromeSlot.svelte#L19-L28) | `@layer` 移至 `<HomeThemeInit />` 前；默认 `macaron-journal` 纳入首帧 `--site-canvas`（去 `!important`）；首帧 `theme-color` 走活跃家族；`<head>` 仅在 `data-region-hero="on"` 动态插单条精确 `<link rel="preload" fetchpriority="high">`；单页 2–3 项精确表取代 35 键矩阵；`ThemeChromeSlot` 拆 5 独立薄入口（总负责人+A / Batch 2A, 3A-2, 4） |
| **P1-05** | **异构家族（`Cinema`）与扩展性 6 项硬阻塞 + `assembly.ts` 假就绪 + 双注册表**（`原有缺陷`） | [assembly.ts:51-60](file:///d:/Projects/lengxiqwq-site/src/themes/assembly.ts#L51-L60)、[public-skins.css:1-5](file:///d:/Projects/lengxiqwq-site/src/themes/styles/public-skins.css#L1-L5)、[macaronSkinRegistry.svelte.ts](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/skins/macaronSkinRegistry.svelte.ts)、[isolation.css:19,162,462](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L19)、[CinemaHomeFeed.svelte:11](file:///d:/Projects/lengxiqwq-site/src/themes/families/cinema/CinemaHomeFeed.svelte#L11)、[runtimeRegistry.ts:1-7,55-64](file:///d:/Projects/lengxiqwq-site/src/themes/dev/runtimeRegistry.ts#L1-L7)、[main.css:343](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L343)（`--card-bg-transparent !important` 压流萤分支） | 删双注册表与 5 死字段；`assembly.ts` 静态 CSS 可达性真实校验；若按拍板 ⑦ 短期无第 3 生产家族，则将 `GenericPersistentChrome.svelte`（298 行）与 `chromeSlotLoader` 动态分支移出生产包；若保留则补 `data-ssr-builtin-family="macaron"`、限定 `isolation.css:19,162,462`、修 `CinemaHomeFeed:11` 与 `runtimeRegistry`（A / Batch 4） |
| **P1-06** | **手账控件与子页语义失真全集 + `visualParts` 4×DOM/白板 + `matcha-cream` 强调色瘫痪**（`原有缺陷`） | [about.astro:42](file:///d:/Projects/lengxiqwq-site/src/pages/about.astro#L42)、[friends.astro:329](file:///d:/Projects/lengxiqwq-site/src/pages/friends.astro#L329)、[guestbook.astro:47](file:///d:/Projects/lengxiqwq-site/src/pages/guestbook.astro#L47)、[markdown.css:109-115](file:///d:/Projects/lengxiqwq-site/src/styles/markdown.css#L109-L115)、[subpage-skin.css:261-269,357-363,587-606](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/subpage-skin.css#L261-L269)、[isolation.css:194](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L194)、[zakka-paper/skin.css:122](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/skins/zakka-paper/skin.css#L122)、[ocean-soda/skin.css:642](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/skins/ocean-soda/skin.css#L642)、[cyber-vapor/skin.css:735](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/skins/cyber-vapor/skin.css#L735)、[strawberry-lace/skin.css:830-874](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/skins/strawberry-lace/skin.css#L830-L874)、[tokens.css](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/tokens.css) | 3 页补 `.markdown-content` 并放宽草莓 `#post-container`；清 `blockquote::before` 双左竖条；`.timeline-card` 只涂内部 `.card-base`；修 `#timeline-list` 与 `zakka-paper h2` 块级安全；`:where()` 皮肤强调色修 `matcha-cream` 与 400 行复制；`visualParts` 加未实现变体回退与去隐藏 `aria-live`；修 `data-mj-mini-scale="off"` 抹 `.mj-scroll-cue` `translateX(-50%)`（C / Batch 3A-1 & Batch 4） |
| **P1-07** | **壁纸 M:N 语义分裂、预览污染与主/内容仓边界违约**（`原有缺陷`） | [WallpaperSection.astro:503](file:///d:/Projects/lengxiqwq-site/src/components/layout/WallpaperSection.astro#L503)、[DisplaySettingsIntegrated.svelte:472-580](file:///d:/Projects/lengxiqwq-site/src/components/controls/DisplaySettingsIntegrated.svelte#L472-L580)、[wallpaperCatalog.ts:13-114](file:///d:/Projects/lengxiqwq-site/src/themes/wallpaperCatalog.ts#L13-L114)、[siteWallpaperCatalog.ts:10-14](file:///d:/Projects/lengxiqwq-site/src/services/siteWallpaperCatalog.ts#L10-L14)、[ZakkaGrandHero.svelte:113,441](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/ZakkaGrandHero.svelte#L113) | 按 `wallpaperId` 提交防同图不同 ID 丢项；`DisplaySettingsIntegrated` 接 M:N 隔离预览（禁直写 `setHue`、释放 blob URL、禁 mount 写盘）；修 `hasMultipleImages` 磁盘计数分裂、资产 `position` 忽略与 `DevWallpaperPreview` 全站泄漏；`siteWallpaperCatalog` 开放内容仓资产覆盖口（A / Batch 2B） |
| **P1-08** | **搜索 3 项竞态 + `allPostMeta.json` 漏字段 + `isHome` 四重分裂 + 死数据 `bottomSlotData.projects`**（`原有缺陷`） | [Search.svelte:86-90,169-174](file:///d:/Projects/lengxiqwq-site/src/components/controls/Search.svelte#L86-L90)、[search.astro:29](file:///d:/Projects/lengxiqwq-site/src/pages/search.astro#L29)、[AdvancedSearch.svelte:98](file:///d:/Projects/lengxiqwq-site/src/components/pages/AdvancedSearch.svelte#L98)、[allPostMeta.json.ts:10-24](file:///d:/Projects/lengxiqwq-site/src/pages/api/allPostMeta.json.ts#L10-L24)、[CategoryBar.astro:202](file:///d:/Projects/lengxiqwq-site/src/components/layout/CategoryBar.astro#L202)、[MacaronNavbar.svelte:111-112](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/MacaronNavbar.svelte#L111-L112)、[siteData.ts](file:///d:/Projects/lengxiqwq-site/src/services/siteData.ts)、[toc-utils.ts:339-355](file:///d:/Projects/lengxiqwq-site/src/utils/toc-utils.ts#L339-L355) | 修 `Search` 修饰键吞事件、双 `$:` 自杀竞态、Swup 关闭清理与跨 1024px 单 `keyword`；修 `search.astro`(`window`) vs `AdvancedSearch`(`document`) 事件错配与缺序号；`allPostMeta.json` 补 `tags/pinned/words/minutes`；删死 `bottomSlotData.projects` 与双 SSG 缓存；`pageDescriptor` 拆 `isHomeFeed` + `paginationHeroPolicy`；修 `toc-utils` `bindClickEvents` 泄漏（总负责人+C / Batch 2B & 3B） |
| **P1-09** | **侧栏双份 DOM 错序、反向依赖手账吸附、6 处 `scroll-margin-top` 双扣、320px 溢出与手账下沉浸阅读残留**（`原有缺陷`） | [SideBar.astro:170-267](file:///d:/Projects/lengxiqwq-site/src/components/layout/SideBar.astro#L170-L267)、[swup-scroll-transition.ts:1-4,146-168](file:///d:/Projects/lengxiqwq-site/src/utils/swup-scroll-transition.ts#L1-L4)、[stickyBottomRail.ts:17,50](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/stickyBottomRail.ts#L17)、[card-grid.css:4-5](file:///d:/Projects/lengxiqwq-site/src/styles/pages/card-grid.css#L4-L5)、[media-grid.css:4-29](file:///d:/Projects/lengxiqwq-site/src/styles/pages/media-grid.css#L4-L29)、[immersive-reading.css:67-75](file:///d:/Projects/lengxiqwq-site/src/styles/immersive-reading.css#L67-L75)、[PostPage.astro:349-363](file:///d:/Projects/lengxiqwq-site/src/components/layout/PostPage.astro#L349-L363) | 消 `SideBar` `tabletSidebar:"right"` 中段插分类标签错序；抽中立 `stickyRailController`（门控 `position==="sticky"`、`navH===0` 防误回 66px）；定义唯一 `--site-topbar-h`/`--site-sticky-offset`（`dynamic` 顶栏取展开高），随 `scroll-padding-top` 清全部 6 处 `scroll-margin-top`；所有卡片网格补 `min(100%, ...)`、`media-grid` 迁叶子 `@container`、删 `PostPage` `scale(0.72)`；跨族/入聊自动退沉浸阅读；320px 顶栏单行 + 手机 `/chat/` 补全站搜索入口（总负责人+A+C / Batch 2A, 3A-1, 3A-2, 3B） |
| **P1-10** | **`/dynamic/comments/` iframe 复用完整 `Layout.astro` 致统计/录屏污染与音乐/特效/Swup 重载**（`原有缺陷`） | [dynamic/comments.astro:15-21,44](file:///d:/Projects/lengxiqwq-site/src/pages/dynamic/comments.astro#L15-L21)、[Layout.astro:204-229,893-927](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L204-L229) | 动态页每次展开评论 iframe 重复上报四大统计与录屏、多建 `<audio>`/樱花/水波纹/光标/Fancybox/`initLayout()`，且 L44 写 `dataset.theme` 冲突 Expressive Code；拆轻量嵌入布局 `EmbedLayout.astro`（C / Batch 2B-3B） |
| **P1-11** | **`/console/` 半豁免裂谷 + Sitemap/`robots.txt`/`404` SEO 暴露 + Swup 缺 `ignoreVisit` + `sitemapHelper` 误抓**（`原有缺陷`） | [console.astro:1-13](file:///d:/Projects/lengxiqwq-site/src/pages/console.astro#L1-L13)、[404.astro](file:///d:/Projects/lengxiqwq-site/src/pages/404.astro)、[pageDescriptor.ts:24,160-169](file:///d:/Projects/lengxiqwq-site/src/core/pageDescriptor.ts#L160-L169)、[firefly/family.ts:22-35](file:///d:/Projects/lengxiqwq-site/src/themes/families/firefly/family.ts#L22-L35)、[astro.config.mjs:1035,1039,1076-1108,1179-1249](file:///d:/Projects/lengxiqwq-site/astro.config.mjs#L1179-L1249)、[robots.txt.ts:4-26](file:///d:/Projects/lengxiqwq-site/src/pages/robots.txt.ts#L4-L26)、[sitemapHelper.ts:33-35](file:///d:/Projects/lengxiqwq-site/src/utils/sitemapHelper.ts#L33-L35) | 排除 `/console/`、`/404/`、`/analytics/` 出 Sitemap 并补 `robots.txt` `Disallow` 与 `noindex`；`/moments -> /dynamic/` 补尾斜杠；Swup 配 `ignoreVisit` 放行 `/analytics`、`/moments`、`/dynamic/comments`、`*.xml`；统一 `exempt` 契约；`sitemapHelper` 限定 frontmatter 解析（总负责人 / Batch 1 & 2A） |
| **P1-12** | **`posts/[...slug].astro` 过时提醒 `#outdated-card` 软导航永久失灵 + `[...page].astro` 死脚本与 `resize` 泄漏**（`原有缺陷`） | [posts/[...slug].astro:666-693](file:///d:/Projects/lengxiqwq-site/src/pages/posts/%5B...slug%5D.astro#L666-L693)、[pages/[...page].astro:66-108](file:///d:/Projects/lengxiqwq-site/src/pages/%5B...page%5D.astro#L66-L108) | `#outdated-card` 写在 ES module `<script>` 只跑一次，Swup 软导航进旧文章永不显示；改绑 `swup:content:replace` / `astro:page-load` 幂等刷新，删 `[...page].astro` 过期 `DOMContentLoaded` + `768/1024` 永久 `resize` 监听（A / Batch 1 & 3B） |
| **P1-13** | **开源纯净度个人硬编码 + 构建快照回写 `src/constants/` + 双平台托管（CF+GH Pages）缓存/安全头分叉**（`原有缺陷`） | [Layout.astro:237](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L237)、[siteData.ts:351,425-460,509-511](file:///d:/Projects/lengxiqwq-site/src/services/siteData.ts#L425-L460)、[chat.astro:85](file:///d:/Projects/lengxiqwq-site/src/pages/chat.astro#L85)、[site.webmanifest:3-4](file:///d:/Projects/lengxiqwq-site/public/site.webmanifest#L3-L4)、[generate-steam-data.ts:9-10,64-68,421](file:///d:/Projects/lengxiqwq-site/scripts/generate-steam-data.ts#L9-L10)、[generate-lqips.ts:10](file:///d:/Projects/lengxiqwq-site/scripts/generate-lqips.ts#L10)、[deploy.yml:112-127](file:///d:/Projects/lengxiqwq-site/.github/workflows/deploy.yml#L112-L127)、[public/_headers:1-23](file:///d:/Projects/lengxiqwq-site/public/_headers#L1-L23) | 个人 GitHub/简介/域名改读配置；`src/constants/` 私有构建快照（Steam 隐藏游戏/私人图库清单）与开源模板解耦并纳入重置；文档对齐 CF+GH Pages 双发现实，下调无 hash `/wallpapers/*` 30 天强缓存并补基础安全响应头（总负责人+A / Batch 2B & 5） |
| **P1-14** | **每页静态 HTML 重复内联 ~30KB 外壳数据（`projects` 序列化 2 次，违背 `theme-shell.json` 立意）**（`原有缺陷`） | [theme-shell.json.ts:6-10](file:///d:/Projects/lengxiqwq-site/src/pages/api/theme-shell.json.ts#L6-L10)、[MainGridLayout.astro:127-176,191-295](file:///d:/Projects/lengxiqwq-site/src/layouts/MainGridLayout.astro#L127-L176) | 每篇静态文章/子页 HTML 仍全量内联 `activityMap`/`playlist`/`friends`/`dynamics`/`albums` 与双份 `projects`，Swup 切页每次下载丢弃；随 Batch 4/5 槽位拆包与条件水合收敛子页壳数据，复用 `/api/theme-shell.json`（总负责人+A / Batch 4 & 5） |
| **P1-15** | **三重全文档 `MutationObserver` + `browserChrome.ts` 关键帧强制 GPU-CPU `getImageData` 同步回读**（`原有缺陷`） | [Layout.astro:361-384](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L361-L384)、[icon-loader.ts:99-123](file:///d:/Projects/lengxiqwq-site/src/utils/icon-loader.ts#L99-L123)、[browserChrome.ts:65-83,88-141](file:///d:/Projects/lengxiqwq-site/src/core/browserChrome.ts#L65-L83) | `browserChrome` 监听 13 属性在换肤/切页帧触发强制 `getComputedStyle` + `canvas.getImageData` 同步回读；改 rAF 合批并避开切页冻结帧；`icon-loader` 与图片 referrer 观察范围收窄至 `#swup-container` 并排除 `/chat/` 高频消息树（总负责人 / Batch 2A & 2B） |

### 2.3 P2 演进质量与治理债务

1. **未定义 CSS 变量（死视觉）**：[404.astro:63](file:///d:/Projects/lengxiqwq-site/src/pages/404.astro#L63) 与 [sponsor.astro:204](file:///d:/Projects/lengxiqwq-site/src/pages/sponsor.astro#L204) 引用零定义 `--primary-rgb`；[main.css:758,773,839](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L758-L839) 引用零定义 `--bg-secondary`/`--bg-hover`/`--text-secondary`；[variables.styl:157-175,224-226,331-345](file:///d:/Projects/lengxiqwq-site/src/styles/variables.styl#L157-L175) 残留冲突死断点（改 `color-mix()` 与清理死变量，Batch 3A-1）。
2. **滚动空转、1 帧闪烁与 `TypewriterText` / `FloatingTOC` 缺陷**：[scroll-utils.ts:33-41,141-150](file:///d:/Projects/lengxiqwq-site/src/utils/scroll-utils.ts#L33-L41) 在非流萤页持续 rAF 空转；[swup-transitions.ts:898-921](file:///d:/Projects/lengxiqwq-site/src/utils/swup-transitions.ts#L898-L921) 切回流萤 rAF 延后 1 帧闪烁；[TypewriterText.astro:157-177](file:///d:/Projects/lengxiqwq-site/src/components/features/TypewriterText.astro#L157-L177) 切页 8× 重建且旧 detached 实例 `setTimeout` 泄漏；[FloatingTOC.astro:248-259,327](file:///d:/Projects/lengxiqwq-site/src/components/controls/FloatingTOC.astro#L248-L259) 猴子补丁全局 `history` 且 `tocInternalNavigation` 永锁；[Navbar.astro:131](file:///d:/Projects/lengxiqwq-site/src/components/layout/Navbar.astro#L131) 缺 `data-swup-ignore-script` 先于新页属性重跑（Batch 2A/3B）。
3. **跨断点微交互与阅读锚点**：`SiteOverlayHost.svelte:76-85` 明暗浮层固定 px 坐标随横向 resize 重算；`SiteStyleSwitcher.svelte:163-167` 忽略纯纵向高度变化防软键盘误关；`MacaronNavbar` `<=680px` 归零 `paletteOpen`；`FloatingButton` 320px 24.5px 热区补足；`ChatMessageTimeline.svelte:1852-1902` 缩放/旋转/弹键盘恢复阅读锚点；`[...page].astro:37` 分页全量内联 `buildSiteHomeData()` `O(N^2)` 体积优化评估；`mjEqBar` 局部动画改 `scaleY()`（Batch 3B/4）。
4. **Swup 6→2 容器收敛与 `reloadScripts` 治理**：先将动画等待迁至可见 `#swup-container`/WAAPI（消手账 242ms 死等），再删除永久空壳 `#left/right-sidebar-dynamic`（[SidebarColumn.astro:59-64](file:///d:/Projects/lengxiqwq-site/src/components/layout/SidebarColumn.astro#L59-L64)），逐步收敛至 2→1 容器并严格收敛 `reloadScripts`（Batch 3B）。
5. **打印样式、减动效、无 JS 与多语言整站断层**：全站零 `@media print`（打印长文顶栏/壁纸/双侧栏遮字）；[transition.css:1-111](file:///d:/Projects/lengxiqwq-site/src/styles/transition.css#L1-L111)、[main.css:130-176](file:///d:/Projects/lengxiqwq-site/src/styles/main.css#L130-L176)、[layout-base.css:180-195](file:///d:/Projects/lengxiqwq-site/src/styles/layout-base.css#L180-L195) 漏 `prefers-reduced-motion`；`/chat/` 与加密文章缺 `<noscript>` 提示；全站 6 语言 `i18n` 与默认硬编码简体中文手账/聊天/浮层撕裂（打印/减动效/`<noscript>` 进 Batch 3A-2/3B，`i18n` 归拍板题 ⑥）。

### 2.4 没有问题的关键路径（明确不重做）与本轮独立审查证伪的误报记录

- **已核实健康的 6 条路径（附依据）**：
  1. 公开 4 套手账皮肤首帧无异步 FOUC（[Layout.astro:63](file:///d:/Projects/lengxiqwq-site/src/layouts/Layout.astro#L63) 同步打入 `public-skins.css`）；
  2. 非首页第 0 字节隐藏 Hero（`HomeThemeInit` + `shell-critical.css`，零 JS 跳滚）；
  3. 移动端 `<feTurbulence>` 单点清零（`flagship.css:284-291`，保留轻底纸）；
  4. 流萤暗色 `@custom-variant dark` 零特异性、毛玻璃 `::before` 分层、`content-visibility: auto` 代码块优化；
  5. `selection-store.test.ts`（`lockEpoch`/SSR 垫片/`QuotaExceededError` 实测真实 `setting-utils.ts`）与 `src/core/` 零组件逆导守卫确有真实保护力；
  6. `markdown-extend.styl:405-445` 已改用 `--btn-regular-bg-hover`，不存在 `--primary-hover` 未定义缺陷。
- **本轮独立盲审成功拦截并纠正的 9 处误报/夸大（不纳入错误修复）**：
  1. 证伪主查 05“ImageWrapper 为 `public/wallpapers/*` 生成 `srcset`”（`R-05` 核实 [ImageWrapper.astro:62-68,172](file:///d:/Projects/lengxiqwq-site/src/components/misc/ImageWrapper.astro#L62-L68) 不生成）；
  2. 证伪主查 06“`--mj-nav-h` 在 `<=680px` 未更新”与“`PostPage.astro` 漏 Swup 触发”（`R-06` 核实 [tokens.css:126-130](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/tokens.css#L126-L130) 已设 `58px`、`@swup/astro` 派发 `astro:page-load`）；
  3. 修正主查 10“桌面 `focus` 左栏目前被顶栏遮挡 66–72px”（`R-10` 证实 [chat/layout.css:54-67](file:///d:/Projects/lengxiqwq-site/src/styles/pages/chat/layout.css#L54-L67) `contain: strict` 建立了 `fixed` 包含块，故未主动遮挡，但仍须删 `tokens.css:169-183` 消脆性与闭态阴影）；
  4. 修正主查 03 误将 `BilibiliDetailModal` 列为外框 `container-type` 受害者（`R-03` 证实其已 `use:portal` 到 `body`，真实受害者是 `.mj-persistent-bookmark`/`Spine`/`Live2D`/`chat`/`#theme-rail-left`）；
  5. 撤回主查 07“Hero 用 SSR 静态 `<picture>` 提速 LCP”（`R-07` 证实静态 `<picture>` 会触发 HTML preload scanner 在流萤/M:N 自定义图下偷跑双倍带宽与闪图，改用 `<head>` 同步动态单条 `<link rel="preload">`）；
  6. 撤回主查 12 自提“8 层 `@layer`（`skins < utilities`）”与 `R-CA-V2` 盲审“7 层 `@layer vendor`”（`R-12` 与 `R-CA-V2` 实读 `waline.css`/`fancybox.css`/`spine-player.min.css` 均含 `!important`，证伪低层 `vendor`）；
  7. 修正主查 08“`mjEqBar` 全局覆盖”（`R-08` 证实 Svelte 5 局部作用域，属局部重排非全局覆盖）；
  8. 修正主查 12 将“唯一 `#swup-container` / `macaronSkinRegistry`”误归为仓库根 `AGENTS.md`（实际位于本机全局规则 `lengxiqwq-site-rules.md` §6）；
  9. 修正 `v2` 两处源码假设：`#site-overlay-layer` 自身当前已无 `z-210`（在 `.site-global-toast` 上），且 `host-workspace.css` 若盲绑 `[data-theme-layout="workspace"]` 会因 `HomeThemeInit` 对流萤删除该属性而打爆流萤 `/chat/`（`R-STAGE-INT` & `R-CA-V2` 实锤拦截）。


---

## 三、总架构师终局设计裁决（`v2.1`）与判断演进

### 3.1 目标 4 域最小职责架构（单向依赖，零重造框架）

```mermaid
flowchart TD
    D1["域 1: 纯核心状态与策略 (src/core/)"]
    D2["域 2: 唯一文档宿主与常驻服务 (src/layouts/, src/services/)"]
    D3["域 3: 平级界面家族 (firefly / macaron / cinema)"]
    D4A["域 4A: 皮肤层 (skins/*/skin.css + visualParts)"]
    D4B["域 4B: 功能页面与聊天工作区 (pages/, chat/)"]

    D1 --> D2
    D1 --> D3
    D2 --> D3
    D2 --> D4B
    D3 --> D4A
```

| 架构域 | 唯一状态真源与核心职责 | 明确禁区（反例守卫校验） |
| :--- | :--- | :--- |
| **域 1：纯核心 (`src/core/`)** | `pageDescriptor`（双概念 `isHomeFeed` + `pageNumber`）、`selectionCoordinator`（`committedRoute` / `intentSeq` / `pendingThemeId` / `cancelPendingSelection`）、`layoutPlan`（可选预设 `article-rails` \| `single-stage` \| `workspace`）、`overlayCoordinator`（具名 `ownerId` 栈 / `Set` 滚锁 / `inert` / LIFO Esc / `dialog:modal` 检测）、`audioCoordinator`（`claimFocus` / `releaseFocus`）、`wallpaperResolver`（M:N `wallpaperId` 与 `previewOnly` 隔离）、`homeFeedState`、`breakpoints.ts` | 零 `components/` 或 CSS 反向导入；零具体皮肤/主题硬编码；可在纯 `node:test` 与 Node `vm` 中无 Astro 运行时直测 |
| **域 2：唯一宿主与服务 (`src/layouts/`, `src/services/`)** | `Layout.astro` → `MainGridLayout.astro`；`NavTransaction`（`navSeq` + `AbortController`）；单页精确首帧表 `Record<ThemeFamilyId, HostLayoutPlan>`（仅 2–3 项）+ `<head>` 仅在 `data-region-hero="on"` 动态插单条 `<link rel="preload">`；无条件对全家族输出 `data-theme-layout`，外层工作区唯一绑定 `html[data-scroll-owner="workspace"]`；双 `z-index: auto` 浮层根（`#site-overlay-layer`、`#chat-modal-layer`）；无头 ES Module 音频单引擎 `audioService.ts`；中立 `stickyRailController.ts`；唯一 `meta[name="theme-color"]` 写主 `browserChrome.ts`；内容仓壁纸覆写口 `siteWallpaperCatalog.ts` | 宿主严禁反向 import `MacaronSearchModal` / `stickyBottomRail` / `.mj-*` / `sidebarLayoutConfig`；严禁对 `#content-panel` / `#content-panel-inner` / `#main-grid` / `#content-column` / `#theme-rail-left` 设 `container-type: inline-size` |
| **域 3：平级家族 (`src/themes/families/`)** | `firefly`、`macaron`、`cinema` 平级接入唯一 `src/themes/registry.ts`（删除 `macaronSkinRegistry.svelte.ts`）；声明 `chromeMode`、`layoutPreset`、`supportsRails`、`tabletDualRailMode`、`paginationHeroPolicy`、`homeFeedMode`；`resolvePresentation(page, siteSidebarPolicy)` 仅 `supportsRails: true` 读取侧栏配置；`:root` 补流萤 `--site-*` 基线，各家族单点映射 `--site-*` | 异构家族走 `single-stage` 无需伪造文章双侧栏；5 槽按 `ThemeHeroSlot` / `ThemeTopSlot` / `ThemeLeftRailSlot` / `ThemeRightRailSlot` / `ThemeBottomSlot` 拆薄入口防 `/chat/` 打包 8,500 行组件 |
| **域 4：皮肤、页面与 `/chat/`** | **皮肤**：5 画布变量（独立 `--mj-paper-grain`）+ `:where()` 强调色 + 7 工艺 Token + 2 纯装饰伪元素槽 + 守卫 `visualParts`；**页面**：显式 `pageKind`/`pageLayout`、语义 DOM、内在网格、`before("content:replace")` 清理；**聊天**：内部滚动、键盘锁存 `data-chat-compact`（焦点限 `#chat-page, #chat-modal-layer`）、WS/Matrix、局部背景与业务模态 | 皮肤禁碰 `.timeline-card` 外壳、几何/定位/overflow/transform；`chat/*.css` 100% 根作用域且禁碰宿主 ID、禁纯 CSS `:global(`；页面清理禁放 `visit:start` |

### 3.2 总架构师判断演进表（`v1 → v2 → v2.1`）

| 演进维度 | `v1` 冻结初判 | `v2` / `v2.1` 终局裁定 | 推动演进的独立审查证据 |
| :--- | :--- | :--- | :--- |
| **宏观分层与异构家族** | 5 层模型；将电影等家族一并纳入 `sidebarLayoutConfig` 计算 | 4 域 + 可选布局预设（`article-rails` 仅限 `supportsRails: true`），电影走 `single-stage` 零侧栏耦合 | `R-CA`、`R-01`、`R-04` |
| **CSS 层序与 Vendor/终态** | 笼统建议对齐 Tailwind 5 层或在 `components` 内子层 | **Tailwind 原生 5 层 + 零层内 `!important` + `<meta name="site-vendor-anchor">` 双轨（变量优先，直接选择器覆写留未分层锚点后）+ 末尾极窄未分层 `host-states.css`**；连 6–8 层及 `@layer vendor` 一并否决 | `R-07`（Cascade L5 与 Svelte 未分层压穿 `@layer states`）+ `R-12` + `R-CA-V2`（实读 3 份 vendor CSS 均含 `!important` 且指出锚点源序仅对未分层生效） |
| **工作区选择器锚点** | v1 未深入；v2 拟全量改绑 `[data-theme-layout="workspace"]` | **`v2.1` 修正**：先解除 `data-theme-layout` 与 `persistent` 绑定（全家族输出），并由 `host-workspace.css` 唯一绑定全家族均稳态输出的 **`html[data-scroll-owner="workspace"]`** | `R-CA-V2` 拦截到 `HomeThemeInit:284`/`themeResolver:351` 对流萤删除 `data-theme-layout` 会直接打爆流萤 `/chat/` |
| **手账抽屉与手机 `/chat/` 导航** | v1 仅点出 4 套割据；v2 误以为单靠 `use:portalToOverlay` 即可服务手机 `/chat/` | **`v2.1` 修正**：解开 `#content-panel z-30` → `#theme-chrome-top z-80` 双重囚笼 + `use:portalToOverlay` 至本就 `z-index: auto` 的 `#site-overlay-layer` + **`MacaronNavbar` 注册 `navigation-drawer` 处理器接管 `siteHostAdapter.openNavigationDrawer()`** + 统一 `1120px`/`64rem` 断点并由触发方传 `returnFocusTo` | `R-09`、`R-STAGE-INT`、`R-CA-V2`（源码实证手机 `/chat/` 当前硬绑流萤 `#nav-menu-panel`） |
| **5 槽 `ThemeChromeSlot`** | v1 笼统批评全量挂 5 岛 | `/chat/`/`404`/`single` 按 `needs*Slice` 裁剪空岛 + **先做 5 槽独立薄入口拆包（立省 8,500 行无效打包）** + 普通博客页保留默认手账 SSR + 按活跃家族条件水合单列 Batch 5 | `R-CA`、`R-12`、`R-CA-V2`（实证单文件静态合并 8,500+ 行组件） |
| **Hero LCP 提速** | v1 未评估；07 号提议 SSR 静态 `<picture>` | 否决静态 `<picture>`（防 preload scanner 在流萤/M:N 自定义图下偷跑双倍带宽），改由 `<head>` 同步 `__lengxiResolveEffectiveWallpaper()` 仅在 `data-region-hero="on"` 动态插单条 `<link rel="preload" fetchpriority="high">` | `R-07`、`R-CA-V2` |
| **流萤 `/2/` 语义模型** | v1 误将 `swup-transitions` 仅认 `/` 当成漏判 Bug | 拆为双概念：`page.isHomeFeed`（`/` 与 `/[1-9]\d*/`，管 `CategoryBar` 高亮与分页交接）+ 家族 `paginationHeroPolicy`（流萤仅 `/` 大横幅、`/2/` 短横幅直达列表） | `R-CA`、`R-STAGE-INT` |
| **音频服务深度** | v1 仅指薄壳与双镜像 | 推翻 `main-review.md` §3.2 折中，下沉无头引擎至单一 ES Module `audioService.ts`，并与 `audioCoordinator.claimFocus()`/`releaseFocus()` 合一 | `R-11`、`R-CA-V2` |
| **跨模块 13 项细缝与批次顺序** | v2 Batch 1 混改样式且 3A 先于 3B | **`v2.1` 合并修正**：吸收 `R-STAGE-INT` 13 项跨模块实锤；Batch 1 严控纯运行时零样式返工；`state.ts`+`swup-transitions.ts` 锁死 Batch 2A 原子单人独占；样式骨架（3A-2）置于消费组件并轨（3B）之前，纯叶子防溢出（3A-1）置于切根前 | `R-03`、`R-STAGE-INT`、`R-CA-V2` |

### 3.3 六项关键架构争议三方案同尺度对比

#### 争议 1：CSS `@layer` 层序、第三方样式与终态隔离
| 比较维度 | A. 维持现状（5 层 + 90% 无层 + 767 `!important`） | B. 按原 §3.1 实施（11 层，含 `vendor`/`host`/`skins`/`states`） | C. **推荐 `v2.1`（Tailwind 原生 5 层 + 零层内 `!important` + 锚点双轨 + 未分层 `host-states.css`）** |
| :--- | :--- | :--- | :--- |
| **操作与视觉体验** | 已存在 4 处低层 `!important` 反转 P0 与直达/软导航漂移 | 触发 `skins < utilities` 子页崩坏、3 份 vendor `!important` 反超全站、Svelte 未分层压死 `@layer states` | 100% 符合 W3C Cascade L5，彻底消除 4 处 P0 反转与直达/软导航漂移 |
| **改动范围与迁移成本** | 0（债持续恶化） | 极高（70+ CSS 全重写 + 100+ Svelte 组件套层 + 28+ 子页去 Tailwind utility） | 中等可控：先互斥域去低层 `!important`，高频内容进 `pages-bundle`，仅留 1 份极窄 `host-states.css` |
| **隔离性与首帧/性能** | 差（`.hljs*` 跨页污染，长文过渡卡顿） | 伪隔离（无层漂浮物穿透全层） | 高（根作用域 + 静态定序 + 删 `main.css:449`） |
| **可回退性与翻案证据** | 放弃 | 放弃并修标。*翻案条件*：仅当引入全站 Vite 插件将全部 Svelte/Astro `<style>` 自动包层且 3 份 vendor 均零 `!important` 时重评 | **强烈推荐**，每组文件按“唯一写主→双边去 `!important`→入层”可独立回退 |

#### 争议 2：宿主网格、`container-type`、1280px `xl:w-[92vw]` 与平板双侧栏
| 比较维度 | A. 维持现状（三套网格 + 26 断点 + `92vw`） | B. 按原 §2.2 实施（外框 `container-type` + 保留 `92vw` + 手账 768px 强合并） | C. **推荐 `v2.1`（5 节点 `container-type` 黑名单 + 内在网格/叶子容器 + 去 `92vw` + `tabletDualRailMode`）** |
| :--- | :--- | :--- | :--- |
| **操作与视觉体验** | 流萤 404 错双栏、1280px 正文跌至 553.6px、`767.5/1279.5px` 掉空 | Safari <18.4 劫持 `.mj-persistent-bookmark`/`Spine`/`Live2D`/社交气泡；手账短页现两屏空洞与 167px 卡片挤字 | 流萤 1280px 正文稳超 38rem、零 `fixed` 劫持、流萤保合并/手账无空洞 |
| **改动范围与隔离性** | 差（`media-grid` 读流萤属性，`isolation` 改 `.mj-right-rail` 列数） | 高（外框 containment 牵连所有后代浮层与吸顶） | 中等清晰：宿主零干涉组件内部，常规网格纯 CSS 内在自适应 |
| **可回退性与翻案证据** | 放弃 | 放弃并修标。*翻案条件*：放弃 Safari <18.4 兼容且所有 `fixed`/跨列气泡全量 portal 后才可放宽黑名单 | **强烈推荐**（其中 `92vw` 与 768–959px 1A/1B 交用户拍板 ①②） |

#### 争议 3：手账四皮肤子页共享与参数契约
| 比较维度 | A. 维持现状（3,435 行复制粘贴） | B. 按原 §3.3 实施（14 个扁平参数） | C. **推荐 `v2.1`（5 画布变量独立 `--mj-paper-grain` + `:where()` 强调色 + 7 工艺 Token + 2 纯装饰槽 + HTML 语义前置）** |
| :--- | :--- | :--- | :--- |
| **视觉保真与性能** | 已出现 `.timeline-card` 汽水/霓虹回归与 3 页丢 Markdown 皮肤 | 8 项 `--subpage-*` 冗余成第 9 套命名空间；合并噪声危及移动端防白屏；单 `--subpage-decoration` 阉割胶带/蕾丝/VHS 工艺 | 100% 保住 4 皮肤手工艺与移动端单点清零噪声，4 皮肤立删 ~400 行强调色复制与全部 `.timeline-card` 回归 |
| **扩展成本与可回退性** | 修 1 处改 5 文件 | 新皮肤仍需破规手写 `#swup-container` | 新增第 5 皮肤只填色板 + 7 工艺值 + 可选 2 伪元素；时间轴样板先行验证，单文件可回退 |

#### 争议 4：首帧呈现表与 Hero LCP 提速
| 比较维度 | A. 维持现状（35 键矩阵 + 140 行 ES5 路由 + 水合后画图） | B. 按原 §2.1 扩充全矩阵 + SSR 静态 `<picture>` | C. **推荐 `v2.1`（单页精确 `Record<FamilyId, Pres>` 2–3 项 + `<head>` 同步精确单条 `<link rel="preload">`）** |
| :--- | :--- | :--- | :--- |
| **首帧与带宽** | `home:single`/`chat` 已漂移；手账 LCP 干等 8,500 行 JS 水合 | 矩阵组合爆炸；静态 `<picture>` 触发 HTML preload scanner 在流萤与自定义壁纸下偷跑双倍带宽 + 闪图 | 首帧 ~300B O(1) 零漂移；流萤 0 偷跑带宽，手账第 0ms 高优拉图且零闪图 |
| **维护与可回退性** | 高漂移债 | 维护更重且违背零偷跑红线 | **强烈推荐**，净删 ~140 行 ES5 路由正则，配合 Node `vm` 对拍守卫 |

#### 争议 5：博客音频引擎与三源互斥
| 比较维度 | A. 维持现状（`MusicManager.astro` 内联 + `audioService` 薄壳） | B. 按 `main-review.md` §3.2 保留内联引擎仅包适配器 | C. **推荐 `v2.1`（无头 ES Module `audioService.ts` 单引擎 + `audioCoordinator.claimFocus()`/`releaseFocus()`）** |
| :--- | :--- | :--- | :--- |
| **可靠性与体验** | `MusicPlayerView` 内联早于 module 绕行 9×`fm:*`、浅层 Observer & 音量拖拽泄漏、离聊媒体键永久死 | 无法根除 `<script is:inline>` 与 ES Module 的启动时序倒挂及双状态镜像 | 彻底消灭启动竞态、监听泄漏、双音轨混响与离聊媒体键瘫痪，三源零事件名耦合 |
| **改动范围与可回退性** | 放弃 | 放弃（已证伪无法闭环） | **强烈推荐**，独立收口在 Batch 2B，不触碰业务页面 |

#### 争议 6：Swup 4 容器与全站浮层架构
| 比较维度 | A. 维持现状（6 容器 + 3 死配置 + 5 套浮层锁） | B. 保留 6 容器（首轮外审旧议）+ 各浮层分散打补丁 | C. **推荐 `v2.1`（`committedRoute`/`NavTransaction` + 迁可见动画后 6→2 容器 + `ownerId` 单栈 + `z-index: auto` 双根 + `use:portalToOverlay`）** |
| :--- | :--- | :--- | :--- |
| **体验与性能** | 手账每次切页白等隐藏空壳 242ms；`visit:abort` 冻死正文与 `ChatModal` 锁 | 保留 242ms 死等与空壳风险，分散补丁无法解决 10+ `Esc` 与 `Ctrl+K` 穿透 | 消除 242ms 切页延迟、URL⇄DOM 裂脑、双重堆叠囚笼与 `Esc`/`Ctrl+K` 冲突，手机 `/chat/` 零重复代码接入活跃家族抽屉 |

### 3.4 四大必验跨模块组合场景终局闭环（融合 `R-STAGE-INT` 13 项补条款）

1. **场景 1（换肤遇换页）**：`committedRoute`（仅首帧与 `content:replace` 更新）+ `NavTransaction`（`navSeq` + `AbortController`）；删 3 个 `@swup/astro` 死配置；`link:click` 比对 `pathname + search` 且延后加类；慢换肤跨页后按新 `committedRoute` 重检并补载缺失切片，且跨页提交**严禁触发 `cancelSwupNavScroll()`**；`visit:abort` 取消 WAAPI 动画并清 `aria-busy`/`navigating`；`Waline`（单实例重写）/`Fancybox`/`CategoryBar` 清理全迁 `before("content:replace")`；跨 Tab `storage` 与 `pageshow.persisted` 走同一准备管线（`skipPersist: true`）并同步 `html.dark`；`?theme=` 一次性消费禁 `popstate` 重放；解除 `SiteStyleSwitcher` `disabled` 改经 `SelectionCoordinator` 取消/抢占。
2. **场景 2（壁纸未加载进聊天）**：`safeStorage` 防护；`<head>` 去过早 `getComputedStyle`；软进 `/chat/` 同步 `applyChatPageAttributes()` 恢复 `data-chat-theme`/`data-chat-layout`；离聊回博客**先同步实例化 `WallpaperSection` `<template>` 再调 `resolveStoredBlogHue()` 与取色**（破除 `hooks.on` 早于 DOM 事件反转）；`color-extract` 置空 `src = ""` 真正中止在途离屏 `Image()`；`WallpaperSection` 删 4 处无效 `data-route-mode` 改 `data-scroll-owner="workspace"`、给 `schedulePrefetch` 补 `data-home-theme-active`、门控全局 `Space`/滑动；进聊幕布校验 `complete && naturalWidth > 0` 并与 `syncHomeThemeForRoute` 原子落位；`host-workspace.css` 绑 `html[data-scroll-owner="workspace"]` 独占安全区/底色/软键盘；进聊经 `audioCoordinator.claimFocus` 同步停播、藏 `.mj-music-btn`、离聊归还 `mediaSession`；`Sakura`/`Live2D`/`Spine` 挂起并清 `Spine` 匿名 `setInterval` 及异步后复查；收窄 `chat.astro:142` 看门狗；冷启 `/chat/` 软切子页补侧栏轻量占位。
3. **场景 3（抽屉打开跨断点）**：`overlayCoordinator` `ownerId` 栈（统一 `Set` 滚锁/`inert`/LIFO Esc/`dialog:modal` 检测）；解 `#content-panel z-30` → `#theme-chrome-top z-80` 双重囚笼与 `#chat-modal-layer` 容器 `backdrop-filter`；`FloatingControls` 降 `z-60`；`MacaronNavbar` 抽屉 `use:portalToOverlay` 至 `#site-overlay-layer` 并向 `siteHostAdapter.openNavigationDrawer()` 注册处理器，消费与 CSS 同源的断点常量并由调用方传 `returnFocusTo`；`Ctrl+K` 遇 `ChatModal` 表单绝不误关下层模态；`chatViewport.ts` 改键盘锁存 `data-chat-compact` 且强制 `closest("#chat-page, #chat-modal-layer")`；跨族/入聊自动 `exitImmersiveReading({ restoreScroll: false })`；`SiteOverlayHost` 坐标随横向 resize 重算、`SiteStyleSwitcher` 忽略纯纵向键盘 resize、`Search.svelte` 跨 1024px 单 `keyword`、`MacaronNavbar` `<=680px` 归零 `paletteOpen`；手机 `/chat/` 补全站搜索入口。
4. **场景 4（不同页容量切回原家族）**：`pageDescriptor` 拆 `isHomeFeed` + `paginationHeroPolicy`；`state.ts` 只要 `pageNumber > 1` 即使 `scrollY <= 40` 也强制捕获首篇 `data-post-id`，删 `MacaronCenterFeed` `initRoutePage` 裸兜底；锚点捕获移至提交瞬间并读 `--site-sticky-offset`；流萤翻页后标记外部进度防旧筛选劫持回归；手账翻页轻同步 `history.replaceState` 防后退闪第 1 页；`allPostMeta.json` 补齐 `tags/pinned/words/minutes` 并按置顶排序、删死 `bottomSlotData.projects`；反向交接按拍板题 ⑤（若选 5A，先完成主题提交与释锁，再调标准 `swup.navigate("/N/", { history: "replace", animate: false })` 携一次性 `pendingPostAnchorId` 对齐，严禁私造绕开 Swup 状态的半截 fetch）。

### 3.5 `R-CA-V2` 独立复验 P0/P1/P2 逐条闭环落位表（供 Codex 直接对账）

针对总架构师 `v2` 修订复验代理 `R-CA-V2`（`6af44395-75df-4211-981b-f7e24f20bc39`，判【有条件通过】）提出的全部 **2 项 P0 阻断、2 项 P1 架构缺口与 3 项 P2 发包补齐项**，下表逐一列出源码铁证、最终闭环设计及唯一实施批次：

| 编号与级别 | `R-CA-V2` 拦截的具体问题 | 源码铁证 | 已落盘的闭环方案（`v2.1`） | 落地批次与写锁 |
| :---: | :--- | :--- | :--- | :---: |
| **P0-A** | `host-workspace.css` 若盲改绑定 `[data-theme-layout="workspace"]` 将直接打爆原版流萤 `/chat/` | [HomeThemeInit.astro:273-287](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/HomeThemeInit.astro#L273-L287)、[themeResolver.ts:312-313,339-355](file:///d:/Projects/lengxiqwq-site/src/core/themeResolver.ts#L339-L355) 对 `astro-static`（流萤）执行 `root.removeAttribute("data-theme-layout")` | ① 解除 `data-theme-layout` 与 `persistentChromeActive` 的绑定，对**全部家族（含流萤）**无条件输出 `data-theme-layout`；② `host-workspace.css` 统一绑定全家族均稳态输出的 **`html[data-scroll-owner="workspace"]`**（区分 `[data-theme-chrome="persistent"]` 与 `:not(...)`）。 | Batch 2A（属性输出）+ Batch 3A-2（样式锚点） |
| **P0-B** | `<meta name="site-vendor-anchor">` 的 Cascade Level 5 源序盲点（且 3 份 vendor 均含 `!important` 证伪低层 `@layer vendor`） | [waline.css:1](file:///d:/Projects/lengxiqwq-site/public/assets/vendor/waline/waline.css#L1)、[spine-player.min.css:1](file:///d:/Projects/lengxiqwq-site/public/pio/static/spine-player.min.css#L1)、[fancybox.css:1](file:///d:/Projects/lengxiqwq-site/node_modules/@fancyapps/ui/dist/fancybox/fancybox.css#L1) 均含 `!important`；未分层 `<link>` 源序只在同为未分层样式间生效 | 确立第三方双轨定制红线（写入 §4.1 (3)）：① 首选覆写 `--waline-*`/`--fancybox-*`/`--f-*` CSS 变量；② 极少量直接选择器覆写（如 `fancybox-custom.css`）**必须保留在锚点之后的未分层区，严禁迁入 `@layer components`**；加静态守卫防误迁。 | Batch 0（规范+守卫）+ Batch 3A-2（样式落地） |
| **P1-A** | 手机 `/chat/` 汉堡钮实际弹出流萤 `#nav-menu-panel`，未接通 `MacaronNavbar` 抽屉 | [ChatWindowHeader.svelte:2337-2353](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/window/ChatWindowHeader.svelte#L2337-L2353) 调 `siteActions.openNavigationDrawer()` → [siteHostAdapter.ts:217-219](file:///d:/Projects/lengxiqwq-site/src/layouts/siteHostAdapter.ts#L217-L219) 硬绑 `nav-menu-panel` + [isolation.css:21](file:///d:/Projects/lengxiqwq-site/src/styles/home-themes/isolation.css#L21) 豁免 | `MacaronNavbar` 挂载时向 `siteHostAdapter`/`overlayCoordinator` 注册活跃家族 `navigation-drawer` 处理器（抽屉 `use:portalToOverlay` 至 `#site-overlay-layer` 并接收调用方 `returnFocusTo`）；`openNavigationDrawer()` 优先派发已注册处理器、仅静态壳回退 `#nav-menu-panel`；同步校准 `ChatWindowHeader.svelte:2341` `lg:hidden!` 与平板顶栏断点一致。 | Batch 2B（调度注册口）+ Batch 3B（抽屉接入） |
| **P1-B** | `ThemeChromeSlot.svelte` 单文件静态合并导入 8,500+ 行手账组件，`/chat/` 留 1 个顶栏岛仍打包全套 Hero 与双侧栏 | [ThemeChromeSlot.svelte:19-28](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/ThemeChromeSlot.svelte#L19-L28) 静态顶层导入 `ZakkaGrandHero`（2,894 行）+ `MacaronNavbar`（1,792 行）+ `MacaronLeftRail`（1,718 行）+ `MacaronRightRail`（1,795 行）+ `MacaronFooter` + `CinemaNavbar` | 拆为 5 个独立薄入口组件（`ThemeHeroSlot` / `ThemeTopSlot` / `ThemeLeftRailSlot` / `ThemeRightRailSlot` / `ThemeBottomSlot`），零水合机制变动，立即可让 `/chat/` 零 Hero/双侧栏字节、文章页零 Hero 字节；博客页按活跃家族条件水合单列高风险 Batch 5。 | Batch 4（5 槽拆包）+ Batch 5（条件水合） |
| **P2-A** | 音频焦点仲裁与无头引擎合一 | [audioCoordinator.ts](file:///d:/Projects/lengxiqwq-site/src/core/audioCoordinator.ts)、[MusicManager.astro:737](file:///d:/Projects/lengxiqwq-site/src/components/features/MusicManager.astro#L737)、[musicPanelState.svelte.ts:3873-3889](file:///d:/Projects/lengxiqwq-site/src/components/pages/chat/music/musicPanelState.svelte.ts#L3873-L3889) | 无头 ES Module `audioService.ts` 与 `audioCoordinator.claimFocus(sourceId: "blog" \| "chat-room" \| "chat-private", { pause, syncMediaSession })` / `releaseFocus(sourceId)` 直接合一，三源对称互斥、离聊自动夺回 `mediaSession`。 | Batch 0（契约）+ Batch 2B（下沉实现） |
| **P2-B** | 320px 手账顶栏数学溢出预警（5 键升 40px + 品牌锁 132px = 348px > 320px） | [MacaronNavbar.svelte:1764-1790](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/MacaronNavbar.svelte#L1764-L1790) 剩余 5 键当前 `2.02rem (28.3px)`，品牌锁 `max-width: 132px` | 在 §4.1 明确规定 `<=360px` 品牌锁设收缩上限（`<=100px`）或将移动端音乐钮并入抽屉，保证 320px 零折行且热区达标。 | Batch 3B（320px 顶栏收口） |
| **P2-C** | 补落 `R-CA` 残留细项与完整 Batch 0–5 依赖/写锁矩阵 | [assembly.ts:52](file:///d:/Projects/lengxiqwq-site/src/themes/assembly.ts#L52) vs [public-skins.css:2-5](file:///d:/Projects/lengxiqwq-site/src/themes/styles/public-skins.css#L2-L5)、[wallpaperCatalog.ts:13-114](file:///d:/Projects/lengxiqwq-site/src/themes/wallpaperCatalog.ts#L13-L114)、[siteWallpaperCatalog.ts:10-14](file:///d:/Projects/lengxiqwq-site/src/services/siteWallpaperCatalog.ts#L10-L14)、[ZakkaGrandHero.svelte:113,441](file:///d:/Projects/lengxiqwq-site/src/components/home-themes/macaron/ZakkaGrandHero.svelte#L113)、[SidebarColumn.astro:59-64](file:///d:/Projects/lengxiqwq-site/src/components/layout/SidebarColumn.astro#L59-L64) | 全部细项写入 §5.1 / §5.1.2 / §5.2：静态 CSS 可达性守卫、`visualParts` 未实现变体校验与同皮肤多主题 `themeId` 派生、内容仓壁纸资产覆写通道、`ZakkaGrandHero` 去静态固化目录、清 `#*-sidebar-dynamic` 空壳与 Swup 6→2 收敛，以及下节 §5.1.2 22 个高冲突共享文件完整写锁矩阵。 | Batch 0 / 2B / 3B / 4 |

---

## 四、可直接替换的标准修订文案

### 4.1 替换 `docs/site-responsive-architecture.md` 核心条款

> **修订适用边界**：适用于 Astro SSG + Tailwind v4 + Svelte 5 + Swup 4（`persistAssets: true`）全站构建与运行管线。
> **潜在副作用**：高频正文/横幅/Waline 覆写并入首屏 `pages-bundle` 增加约 10–15KB 可缓存静态 CSS；动态第三方选择器覆写留在未分层区需靠静态守卫防止误迁入 `@layer`；部分视觉体验取舍依赖用户完成第六节 7 项拍板后填入最终参数。

#### (1) 替换 §2.1 首帧呈现与布局裁决
```markdown
### 2.1　单页精确首帧呈现与统一布局真源

Astro SSG 构建期已 100% 确定当前页面的 `PageDescriptor`（含显式 `pageKind` / `pageLayout` / `isHomeFeed` / `pageNumber`）与站点 `SiteSidebarPolicy`。废弃 35 键全量笛卡尔合成矩阵与首帧手写 ES5 路由正则：

1. **构建期单页精确表**：SSR 仅按当前页面为每个公开/激活家族预计算 1 份精确 `HostLayoutPlan`，序列化为 `Record<ThemeFamilyId, HostLayoutPlan>`（生产仅 2 项，约 300B）供首帧内联脚本 O(1) 写入；
2. **全家族统一输出属性**：首帧与运行时对**所有家族（含原版流萤 `astro-static`）**无条件输出 `data-theme-layout` 与 `data-scroll-owner`，禁止按外壳模式删去 `data-theme-layout`；
3. **可选布局预设**：宿主提供 `article-rails`、`single-stage`、`workspace` 三种中立布局预设。仅 `supportsRails: true` 的文章型家族读取 `SiteSidebarPolicy`；电影等异构家族走 `single-stage`，无需接入或伪造文章侧栏配置；
4. **Hero LCP 零偷跑**：严禁在 SSR 输出静态 `<picture>` 触发预加载扫描器偷跑流萤/自定义壁纸带宽；仅在首帧解析结果满足 `data-region-hero="on"` 且非 `workspace` 时，由 `<head>` 同步内联脚本按实际解析出的 M:N 壁纸 URL 插入单条 `<link rel="preload" as="image" fetchpriority="high">`；
5. **首帧等价性守卫**：通过 Node `vm` 自动化测试校验 `<head>` 内联脚本与 TypeScript 核心纯函数在全站路由样本上的输出 100% 等价。
```

#### (2) 替换 §2.2 宿主几何、容器查询禁区与平板侧栏策略
```markdown
### 2.2　宿主几何、容器查询黑名单与平板双侧栏策略

1. **移除 1280px `xl:w-[92vw]` 挤压**（待用户拍板题 ② 最终确认）：`#content-panel-inner` 统一采用 `max-width` + 固定水平内边距 `1rem`，撤除元素上的 Tailwind 几何工具类与 `92vw`，确保 `80rem (1280px)` 三栏正文稳超 `35rem` 下限；
2. **容器查询严格黑名单（W3C CSSWG #10544 兼容保护）**：**严禁**在 `#content-panel`、`#content-panel-inner`、`#main-grid`、`#content-column`、`#theme-rail-left` 上设置 `container-type: inline-size`（防止 Safari <18.4 / Chrome <129 劫持 `.mj-persistent-bookmark`、`SpineModel`、`Live2DWidget`、聊天/Waline `fixed` 节点及左栏跨列社交气泡）。
   - 宿主 1/2/3 列档位单一由纯 `@media` Range Syntax（`width < 48rem` / `48rem <= width < 80rem` / `width >= 80rem`）决定；
   - 通用卡片网格（`card-grid`、`friends`、`booknav`、`sponsor`）优先采用 CSS 内在网格 `repeat(auto-fill, minmax(min(100%, ...), 1fr))`；
   - 仅确认无未 portal `fixed` 且无跨列浮层的最内层叶子容器（`.media-list`、`.media-section`、`.mj-center-feed`、`.mj-badges-ribbon`）允许使用 `@container`；
3. **平板双侧栏中立双策略**：宿主通过 `tabletDualRailMode: "merge-side" | "wrap-bottom"` 支持不同侧栏体量家族：流萤采用 `merge-side`（并修 `SideBar.astro` 消除 `tabletSidebar:"right"` 错序）；手账采用 `wrap-bottom`（右栏沉底自排 1/2 列，删除 `isolation.css` 越权 `column-count`；768–959px 细则按用户拍板题 ① 落地）；
4. **唯一顶栏高度与滚动偏移**：定义全站唯一 `--site-topbar-h` 与 `--site-sticky-offset`（`navbarMode: "dynamic"` 下锚点偏移以展开态高度定义，无顶栏/沉浸态归 `1rem`）；启用 `scroll-padding-top` 必须同批清零全站 6 处 `scroll-margin-top`；长侧栏吸附统一由中立 `stickyRailController` 托管（仅在 `position === "sticky"` 时启用 RO/MO，且 `navH === 0` 禁止回退 `66px`）。
```

#### (3) 替换 §3.1 CSS 层序、直达/软导航等价与防 `!important` 反转
````markdown
### 3.1　Tailwind 原生 5 层脊柱、零层内 `!important` 与终态未分层表

在 `Layout.astro` `<head>` **绝对第一位置（早于 `<HomeThemeInit />` 与一切 `<link>` / `<style>`）**声明：

```css
@layer properties, theme, base, components, utilities;
```

1. **五层唯一职责与零 `!important` 铁律**：
   - `@layer theme`：全站 `--site-*` 流萤默认基线、家族/皮肤 Token 覆写、首帧 `--site-canvas`（无 `!important`）、`:where(html[data-theme-skin="..."])` 皮肤默认强调色；
   - `@layer base`：重置与 `:where()` 焦点基线；**严禁出现任何 `!important`**；
   - `@layer components`：全部自有布局、外壳、家族、子页共享骨架（`pages-bundle.css`）与带 100% 根作用域的 `chat/*.css`；各模式通过**互斥正向属性域**（如 `:not([data-home-theme-active="true"]):not([data-scroll-owner="workspace"])`）隔离，**严禁出现任何 `!important`**；
   - `@layer utilities`：纯 Tailwind v4 工具类；**严禁手写业务/布局规则塞入 `@layer utilities`**；
2. **动态第三方 CSS 双轨规范（防 Cascade Level 5 反转与源序失效）**：
   - 在 `Layout.astro` `<head>` 放置固定 `<meta name="site-vendor-anchor">`，运行时动态 `<link>`（`waline.css`、`fancybox.css`、`spine-player.min.css`）一律 `insertBefore(link, anchor)` 且禁止投入低层 `@layer`（实证三者均含 `!important`）；
   - 定制第三方库首选覆写其 CSS 变量（`--waline-*` / `--fancybox-*`）；极少量直接选择器覆写（如 `fancybox-custom.css`）**必须保留在锚点之后的未分层区，严禁迁入 `@layer components`**；
3. **极窄终态未分层表 `src/styles/host-states.css`**：作为 `Layout.astro` 最后一份静态导入，仅收容 `[hidden]` / `[data-region-*="off"]` / `[data-part-slot]` 显隐互斥、`prefers-reduced-motion`（覆盖 `transition.css`、`::view-transition` 与 FLIP）、`@media print` 基础净版打印、`data-layout-init`、`data-reading-mode="immersive"`、`[data-chat-keyboard-overlay]`，以及**移动端输入框 `16px` 防 iOS 聚焦缩放兜底**（仅限 `html[data-is-iphone="true"]` 或未声明 `[data-chat-page][data-chat-font-size]` 的输入场景，确保删除 `main.css:34-58` `@layer base !important` 后不回归 iOS 缩放）。因处于未分层末尾且层内零 `!important`，可确定性压过 Tailwind `utilities` 与 Svelte 未分层 `<style>` 且永不反转；
4. **首帧内联显隐明文豁免**：`HomeThemeInit.astro:67` 仅剥离 `surfaceRules`（画布底色）的 `!important` 迁入 `@layer theme` 变量；**明文豁免首帧内联无层 `[data-skin-only]` / `[data-theme-id-only]` / `[data-part-slot]` 的 `display: none !important`**，防止后续无层 Svelte `<style>` 覆盖首帧隐藏引发 4 皮肤叠显（且因层内零 `!important`，绝不触发 Cascade L5 反转）；
5. **直达与 Swup 软导航等价**：将高频 `markdown.css`、`markdown-extend.styl`、`banner-home/post.css` 与 `Waline` 站内覆写收口进 `pages-bundle.css`；删除 `dynamic/index.astro` 重复静态 Fancybox 导入；`chat/*.css` 100% 锁定 `#chat-page` / `html[data-scroll-owner="workspace"]` 根作用域（禁裸 `.hljs*` 与纯 CSS `:global(`）；删除 `main.css:449-451` 全正文标签 `transition-colors`；
6. **防反转三步拆弹顺序**：迁移 `host-workspace.css` 前，必须同步将 `#content-panel`/`#top-row` 定位与软键盘偏移收归唯一写主并成对撤除 `layout-base.css`、`host-workspace.css`、`chat/responsive.css` 三方的 `position !important`。
````

#### (4) 替换 §3.3 手账子页画布、工艺 Token 与装饰槽契约
```markdown
### 3.3　手账子页画布材质、工艺 Token 与受限装饰槽

手账子页唯一骨架 `subpage-skin.css` 直接消费 `--site-*` 与 `--mj-*`，**不再新增冗余的 `--subpage-*` 色彩别名**。落地前须先完成 HTML 语义补齐（`about`/`friends`/`guestbook` 补 `.markdown-content`、`blockquote::before` 清双竖条、`.timeline-card` 只涂内部 `.card-base`、`#timeline-list`、修正 `zakka-paper h2` 块级安全、替换未定义 `--primary-rgb`）：

1. **画布双层材质（5 项，严禁合并程序噪声与图案瓦片）**：`--mj-body-bg-color`、`--mj-body-bg-pattern`（轻量圆点/格纹/气泡/网格）、`--mj-body-bg-size`、`--mj-body-bg-position`，以及独立 **`--mj-paper-grain`**（唯一 `<feTurbulence>` 程序噪声层，移动端单条规则 `--mj-paper-grain: none;` 清零噪声同时保留轻量底纸纹理）；
2. **零复制强调色**：皮肤默认 `--mj-accent` 声明于 `:where(html[data-theme-skin="..."])` 下，由 `tokens.css` 的 `[data-macaron-accent]` 自动覆写全部皮肤；
3. **子页工艺 Token（7 项）**：`--mj-card-accent-top`、`--mj-card-hover-ring`、`--mj-pill-radius`、`--mj-pill-active-border`、`--mj-pill-active-shadow`、`--mj-tag-bg`、`--mj-prose-accent-line`；
4. **受限纯装饰槽（2 处）**：`.page-header::before / ::after` 与 `.mj-subpage-card::before`，仅允许 `pointer-events: none` 纯装饰工艺，严禁几何/定位/交互 `transform` 或命中布局外壳类名。
```

#### (5) 替换 §4.1（320px 顶栏）、§5（聊天工作区与浮层）与 §6（重排实施顺序）
```markdown
### 4.1　320px 单行顶栏与直接入口底线
- 严禁 sticky 顶栏在 320px 折成两行；全主题风格切换器在窄屏收缩为纯图标，`--nav-btn-size` 与正文 `rem` 解耦，品牌锁设 `<=360px` 收缩上限防溢出，修补 `FloatingButton` 320px 热区；
- 手机进入 `/chat/` 隐藏站点顶栏后，聊天顶栏或抽屉菜单必须保留全站搜索直接入口。

### 5　聊天工作区视口、键盘锁存、统一浮层栈与真机红线
1. **唯一工作区几何写主**：`host-workspace.css` 唯一绑定 `html[data-scroll-owner="workspace"]`（按 `[data-theme-chrome="persistent"]` 与否区分内外顶栏），独占安全区、`--chat-edge-bg` 与单一软键盘净偏移 `--ws-kb-inset`；`isolation.css`、`flagship.css`、`main.css` 透明壁纸与全部皮肤均排除 `[data-scroll-owner="workspace"]`；
2. **撤回动态 `(height < 500px)`，改键盘期锁存**：用单一视口状态机 `chatViewport.ts`（合并 `lockChatRootScroll`）维护 `html[data-chat-compact="true"]`，软键盘激活期间锁存不翻布局、键盘完全关闭或稳定 `orientationchange` 后重算；`isEditingChatInput` 必须校验 `el.closest("#chat-page, #chat-modal-layer")`；
3. **单一 `ownerId` 浮层栈与双 `z-index: auto` 浮层根**：`#site-overlay-layer`、`#chat-modal-layer`（桌面遮罩下沉 `.chat-modal-unified-backdrop`）均 `z-index: auto`；**`#content-panel` 仅在常驻外壳 `html[data-theme-chrome="persistent"]` 下设 `z-index: auto`**（原版流萤保持 `#content-panel` 高于 `#wallpaper-wrapper (z-10)` 与 `.top-gradient-highlight (z-20)` 的堆叠关系，避免壁纸/高光遮盖正文）；`FloatingControls` 降 `z-60`；`overlayCoordinator` 以具名 `ownerId` 管理 `Set` 滚锁、完整 `CHROME_INERT_TARGETS`、LIFO `Escape`（优先尊重 `dialog:modal` 与 Fancybox）、`Ctrl+K` 模态保护（不误关存活 `ChatModal`）及跨宽度断点自动收口；`MacaronNavbar` 抽屉通过 `use:portalToOverlay` 投射 `#site-overlay-layer` 并向 `siteHostAdapter.openNavigationDrawer()` 注册处理器；
4. **真机验收红线**：工作区与浮层修改完成后，必须经真机 iPhone（Safari + PWA standalone）、iPad（横竖屏 + Split View）与 Android（`resizes-content` + `resizes-visual`）实测；未完成真机实测前一律记【未验】，严禁报【通过】。
```

### 4.2 同步修订 `docs/site-architecture.md`、`docs/chat-page-implementation-plan.md` 与辅助文档/规则

- **`docs/site-architecture.md` §2/§4/§5 必补条款**：
  - §2：将 `pageDescriptor` 拆为 `isHomeFeed` + 家族 `paginationHeroPolicy`；明确 `audioService.ts` 为无头 ES Module 单引擎 + `audioCoordinator.claimFocus()`/`releaseFocus()`；接入内容仓壁纸资产覆写口 `siteWallpaperCatalog.ts`。
  - §4：明文 `?theme=` 仅在冷启动/显式链接消费一次，**`popstate` 历史后退严禁重放覆写新偏好**；跨 Tab `storage`（覆盖主题/壁纸/明暗/强调色）与 `pageshow.persisted`（BFCache）必须推进 `intentSeq` 走同一异步准备管线且 `skipPersist: true`；慢切途中允许点击抢占或显式 `cancelPendingSelection()`；按拍板题 ④⑤ 定稿 Hero 圆点与首页双向分页契约。
  - §5：建立 `committedRoute`（仅首帧与 `content:replace` 推进）+ `NavTransaction`（`navSeq` + `AbortController`）；**页面级业务组件（Waline/Fancybox/CategoryBar/TOC 等）清理严禁放在 `visit:start`，必须落在 `before("content:replace")`**；删除 `@swup/astro` 3 项死配置，先迁动画等待至可见节点/WAAPI 再收敛 Swup 6→2→1 容器并严控 `reloadScripts`。
- **`docs/chat-page-implementation-plan.md` §1/§3/§4 必补条款**：禁止纯 `.css` 写 Svelte `:global(...)` 与无作用域 `.hljs*`；强调色实底强制消费 `var(--skin-on-accent)`；登出/离页清空 `threadComposerDrafts` 内存与 `File` 引用；`chat.astro` 看门狗仅捕聊天自身初始化 Promise。
- **`docs/design-macaron-zakka-journal.md:81` 与本机全局规则 `lengxiqwq-site-rules.md` §6**：随根字号迁移删除手账 L81 `scale(0.875)` 补丁；提醒用户同步更新本机全局规则 `lengxiqwq-site-rules.md` §6 中与现状/新标准冲突的“Swup 仅替换唯一 `#swup-container`（现为 6 容器渐进收敛）”与“保留 `macaronSkinRegistry.svelte.ts`”条款。

---

## 五、下一轮整改实施顺序、共享文件串行矩阵与代理分工

> **绝对前提**：每批代码落地必须另获实现授权，且每批交付均须按 `AGENTS.md` / `site-refactor.md` 由全新最高阶独立只读代理复审；**严格遵守零复用纪律与本地 `pnpm dev` 保护**。

### 5.1 依赖重排后的实施批次（Batch 0 → Batch 5，零返工零倒置）

| 批次 | 唯一目标与核心改动（先决条件 → 可并行组） | 独占写锁的共享高冲突文件（严禁跨批并发） | 完成条件与必补守卫 | 独立回退点 |
| :--- | :--- | :--- | :--- | :--- |
| **Batch 0** 拍板、修标、守卫与 Tier 0 纯契约 | **先决**：用户完成 7 项拍板。<br>**任务**：按第四节修订架构文档；升级 `tests/refactor/`（新增 Node `vm` 首帧+禁存储对拍 + CSS 静态守卫 8 项 + 双仓纯净度守卫）并在 `.github/workflows/deploy.yml` 接入 `pnpm test:refactor` 与去重 3 次同步；锁定纯契约 `pageDescriptor`（`isHomeFeed`）、`selectionStore`（`navSeq`）、`overlayCoordinator`、`audioCoordinator`（`claimFocus`）、`homeFeedState`、`breakpoints.ts`。 | `docs/site-responsive-architecture.md`、`docs/site-architecture.md`、`docs/chat-page-implementation-plan.md`、`.github/workflows/deploy.yml`、`src/core/*`、`tests/refactor/*` | 纯契约单测、CI 守卫门禁与新规则就位（现网违例可先标 todo 随各批逐一转绿） | 纯文档+纯核心分支点 |
| **Batch 1** 纯运行时 & 双仓 P0 止血（零样式返工） | **先决**：Batch 0。<br>**可并行 4 组**：① `Layout.astro` 9 处 + `setting-utils.ts:64-98` + `swup-transitions.ts:103,109,136,818` 禁存储全线修复 + `scripts/reset-content.ts` 排除 `_thumbs/`/`vndb-covers/` 与 `git clean` 补 `src/config` + `sync-content.ts` 时戳/哈希比对 + `generate-lqips.ts` 与内容仓 `.gitignore` 补忽略 `_thumbs/`；② 删 `astro.config.mjs` 3 死配置 + 配 Swup `ignoreVisit` + 修复 Sitemap/`robots.txt`/`404`/`console` SEO 与 `/moments` 尾斜杠 + `main.css:449` 删正文过渡与死代码 + `chat/message.css:395,661-754` 修 `:global` 与 `.hljs*`；③ `Waline`（单实例重写）/`Fancybox`/`CategoryBar` 迁 `before("content:replace")` + `posts/[...slug].astro` `#outdated-card` 软导航刷新 + 收窄 `chat.astro:142` 看门狗；④ `WallpaperSection` 按键门控/清 `data-route-mode`/预取加手账守卫 + `color-extract` 离屏中止 + `Sakura`/`Live2D`/`Spine` 进聊挂起与定时句柄清理 + `CursorEffect` 5 连重写止血 + `chatViewport` 焦点收紧与 `data-chat-compact` 锁存 + 隐藏工作区 `.mj-music-btn`。 | `Layout.astro`、`setting-utils.ts`、`swup-transitions.ts`（局部 storage 段）、`scripts/reset-content.ts`、`scripts/sync-content.ts`、`scripts/generate-lqips.ts`、`astro.config.mjs`、`robots.txt.ts`、`main.css`、`host-workspace.css`、`Waline.astro`、`FancyboxManager.astro`、`CategoryBar.astro`、`posts/[...slug].astro`、`chat.astro`、`WallpaperSection.astro`、`color-extract-utils.ts`、`SakuraEffect.astro`、`Live2DWidget.astro`、`SpineModel.astro`、`CursorEffect.astro`、`chatViewport.ts`、`chat/message.css` | 11 项 P0 运行/双仓/SEO/内存/键盘 Bug 立即止血，零触及网格/断点返工 | 4 组独立 commit 回退 |
| **Batch 2A** 原子编排中枢（单人串行独占） | **先决**：Batch 1。<br>**严禁拆批**：原子落地 `committedRoute` + `NavTransaction` + `SelectionCoordinator` 跨页复核（禁 `cancelSwupNavScroll`）+ 跨 Tab/BFCache 同管线（含 `html.dark`）+ `?theme=` 一次性消费 + `visit:abort` 取消 WAAPI/清 `aria-busy` + `link:click` `pathname+search` + 离聊壁纸先实例化再取色 + 进聊幕布 `naturalWidth>0` + 单页精确首帧表（全家族输出 `data-theme-layout` + 默认手账 `--site-canvas` + 首帧 `theme-color` + `<head>` Hero `preload`）+ 流萤 `/404/` 接管 & `two-col-right` & `exempt` 统一 + `pageNumber>1` 顶锚点 + 跨族退沉浸阅读 + 5A 标准 `swup.navigate` 反向交接 + `browserChrome.ts` rAF 合批防 GPU 同步回读。 | **总负责人独占**：`state.ts`、`themeRuntime.svelte.ts`、`swup-transitions.ts`、`swup-scroll-transition.ts`、`setting-utils.ts`、`browserChrome.ts`、`HomeThemeInit.astro`、`Layout.astro`、`MainGridLayout.astro`、`themeResolver.ts`、`pageDescriptor.ts`、`homeFeedState.ts`、`firefly/family.ts`、`immersive-reading-utils.ts`、`MacaronCenterFeed.svelte` | Slow 3G 换肤遇换页、跨 Tab 暗黑、同路径 `?theme=` 后退、冷启/软进离聊、Node `vm` 首帧与禁存储对拍全绿 | Batch 2A 独立 tag |
| **Batch 2B** 浮层中枢、无头音频、搜索索引、壁纸 M:N 与轻量嵌入 | **先决**：Batch 2A（零碰 `state.ts`）。<br>**可并行 5 组**：① `overlayCoordinator` 具名 `ownerId` 栈 + `siteOverlayState` + `siteHostAdapter`（`Ctrl+K` 保护 + `openNavigationDrawer` 家族注册口）+ `floating-panel-utils` + `icon-loader`/`Layout` MO 作用域收窄；② 无头 ES Module `audioService.ts` 下沉替换 `MusicManager.astro` + `MusicPlayerView` + `ThemeChromeSlot` + `musicPanelState`（`claimFocus` 恢复 MediaSession）；③ `allPostMeta.json` 补全字段 + `searchService` + `siteData` 删死 `bottomSlotData.projects` 与脱敏个人硬编码 + `toc-utils` 清理；④ `DisplaySettingsIntegrated` M:N 预览隔离 + `siteWallpaperCatalog` 开放内容仓覆写口 + `ZakkaGrandHero` 动态目录；⑤ `/dynamic/comments/` 拆轻量 `EmbedLayout.astro` 剥离统计/音乐/特效/Swup。 | `overlayCoordinator.ts`、`siteHostAdapter.ts`、`icon-loader.ts`、`audioService.ts`、`MusicManager.astro`、`MusicPlayerView.astro`、`allPostMeta.json.ts`、`siteData.ts`、`siteWallpaperCatalog.ts`、`dynamic/comments.astro`、`EmbedLayout.astro` | 三源音频与媒体键全通、搜索标签有结果、壁纸同图不同 ID 不丢项、评论 iframe 零统计污染 | 5 组各自独立回退 |
| **Batch 3A-1** 纯叶子防溢出与 HTML 语义前置 | **先决**：Batch 2B。<br>**任务**：全站卡片网格补 `min(100%, ...)`、`media-grid` 迁叶子 `@container`、删 `subpage-skin:587` 补丁与 `PostPage` `scale(0.72)`、`about`/`friends`/`guestbook` 补 `.markdown-content`、清 `blockquote::before` 双竖条、修 `.timeline-card` 外壳、`#timeline-list`、`zakka-paper h2` 块级安全、替换 `--primary-rgb` 等 4 处未定义变量与 `variables.styl` 死断点。 | `src/styles/pages/*.css`、`about.astro`、`friends.astro`、`guestbook.astro`、`404.astro`、`sponsor.astro` | 320/360px 零横向溢出、3 页 Markdown 皮肤生效、时间轴零双框 | 纯叶子小改动独立回退 |
| **Batch 3A-2** 样式 5 层脊柱、根字号、唯一网格与工作区原子迁 | **先决**：Batch 3A-1（**必须早于 3B 组件接浮层/断点**）。<br>**原子同批**：`Layout.astro` `@layer` 置最顶 + `<meta name="site-vendor-anchor">` + 根字号（按拍板题 ③）+ 迁高频正文/横幅/Waline 覆写入 `pages-bundle`（删 `/dynamic/` 双 Fancybox）+ 拆 `@layer base/components/utilities` 内全部 `!important`（修 P0-02 四处反转，保留 `HomeThemeInit` 首帧内联显隐豁免）+ 引入末尾 `host-states.css`（含移动输入 `16px` 防缩放、完整 `prefers-reduced-motion`、`@media print`）+ 合并三套 `#main-grid`（撤 HTML 几何工具类、去 `xl:w-[92vw]` 按拍板②、落 `tabletDualRailMode` 按拍板①、中立 `stickyRailController`、统一 `--site-topbar-h`/`scroll-padding-top` 清 6 处 `scroll-margin-top`）+ `host-workspace.css` 绑 `html[data-scroll-owner="workspace"]` 统一安全区/底色/平板软键盘 + 仅在常驻外壳设 `#content-panel z-auto`（保流萤高于壁纸/高光）+ `#chat-modal-layer` 遮罩下沉 + `FloatingControls` 降 `z-60`。 | **单人串行独占**：`Layout.astro`（head 样式段）、`MainGridLayout.astro`、`main.css`、`layout-base.css`、`host-persistent-grid.css`、`host-workspace.css`、`host-states.css`、`isolation.css`、`shell-critical.css`、`chat/responsive.css`、`chat/modals.css` | CSS 静态守卫全绿（零低层 `!important`、零 `chat/responsive` 碰宿主、零 `container-type` 违例）、流萤/手账 `/chat/` 安全区与软键盘几何闭环 | Batch 3A-2 独立 tag |
| **Batch 3B** 消费端组件并轨与 Swup 容器收敛 | **先决**：Batch 3A-2。<br>**可并行 4 组**：① `MacaronNavbar` 抽屉 `use:portalToOverlay` + 统一断点 + 归零 `paletteOpen`、`SiteStyleSwitcher` 全断点 portal + 宽变 resize、`SiteOverlayHost` 坐标重算、`Search.svelte`（修饰键/双 `$:`/Swup 清理/单 `keyword`）+ `AdvancedSearch` 事件修复；② `ChatModal` 去静态 `modalChromeInertAcquired`、`ChatWindowOverlays` `<dialog>` 纳管、6 处暗色对比度改 `--skin-on-accent`、删 `tokens.css:169-183` & 修 `focus` 骨架屏、登出清 `threadComposerDrafts`、手机 `/chat/` 补全站搜索入口、`ChatMessageTimeline` 阅读锚点、`/chat/` 与加密文章补 `<noscript>`；③ `SideBar.astro` 消双 DOM 错序、`MacaronCenterFeed` + `CategoryBar`（`isHomeFeed`）+ `[...page].astro` 删死脚本 + `immersive-reading-utils` + `TypewriterText` + `FloatingTOC` + `Navbar:131` `data-swup-ignore-script` + `scroll-utils` 停非流萤 rAF + 320px 单行顶栏与 `FloatingButton` 热区；④ Swup 迁可见动画承接（消 242ms 死等）→ 删空 `#*-sidebar-dynamic` 收敛 6→2 容器。 | `MacaronNavbar.svelte`、`SiteStyleSwitcher.svelte`、`SiteOverlayHost.svelte`、`Search.svelte`、`ChatModal.svelte`、`SideBar.astro`、`MacaronCenterFeed.svelte`、`pages/[...page].astro`、`astro.config.mjs`（容器段） | 隔离 Chrome 三端点击验收 4 大组合场景全通、切页无 242ms 死等 | 4 组各自独立回退 |
| **Batch 4** 扩展性、皮肤瘦身与 5 槽按槽拆包 | **先决**：Batch 3B。<br>**可并行 3 组**：① 5 槽独立薄入口拆包（`ThemeHeroSlot` 等 5 入口，零水合机制变化，立省 `/chat/` 8,500 行无效打包）+ 收敛每页静态 HTML ~30KB 重复内联壳数据（复用 `/api/theme-shell.json`）；② 删 `macaronSkinRegistry.svelte.ts` 双源、`assembly.ts` 真实 CSS 可达性守卫、按拍板 ⑦ 决策清理 `GenericPersistentChrome.svelte`（298 行）/`chromeSlotLoader` 生产抽象税或修 `Cinema` 6 项阻塞；③ 落地双层画布 5 变量（独立 `--mj-paper-grain`）+ `:where()` 强调色（修 `matcha-cream` 删 400 行复制）+ 7 工艺 Token + 2 装饰槽 + `visualParts` 变体守卫与 `mjEqBar`/`mj-scroll-cue` 修复。 | `ThemeChromeSlot.svelte`（拆 5 文件）、`GenericPersistentChrome.svelte`、`assembly.ts`、`subpage-skin.css`、`skins/*/skin.css`、`tokens.css` | 皮肤 CSS 净减 >50%、子页 HTML 瘦身、新增皮肤反例守卫全绿 | 3 组独立回退 |
| **Batch 5** 高风险独立批：条件水合、双平台缓存与授权构建/真机终验 | **先决**：Batch 4 全绿且获用户构建授权。<br>**任务**：按活跃家族条件水合博客页槽位岛 + 冷启 `/chat/` 软切子页侧栏轻量占位；下调 `public/_headers` 无 hash `/wallpapers/*` 30 天强缓存并补基础安全头、清理 `src/constants/` 私有构建快照；获授权运行完整 `pnpm build` 审计 `dist/`（零 dev 字节 + CSS chunk 顺序 + 首屏体积）；全新最高阶独立代理执行隔离 Chrome（1440/1280/1263/1024/768/390/360/320）+ 真机 iPhone/iPad/Android 全套终验。 | `MainGridLayout.astro`（hydration 指令）、`public/_headers`、`src/constants/*` | `dist/` 零残留 + 模拟与真机分列实测全通过 | 独立分支可无损回退至 Batch 4 |

### 5.1.2 Batch 0–5 依赖 DAG 与 22 个高冲突共享文件串行写锁矩阵

```mermaid
flowchart LR
    G["用户 7 项拍板 + 实现授权"] --> B0["Batch 0: 修标 + 守卫 + Tier0 纯契约 + CI"]
    B0 --> B1["Batch 1: 纯运行时 & 双仓 P0 止血 (4并行组)"]
    B1 --> B2A["Batch 2A: 原子编排中枢 (总负责人串行独占)"]
    B2A --> B2B["Batch 2B: 浮层/无头音频/搜索/壁纸/轻嵌入 (5并行组)"]
    B2B --> B3A1["Batch 3A-1: 叶子防溢出 & HTML语义前置"]
    B3A1 --> B3A2["Batch 3A-2: 5层CSS/根字号/唯一网格/工作区 (串行独占)"]
    B3A2 --> B3B["Batch 3B: 消费组件并轨 & Swup 6->2 (4并行组)"]
    B3B --> B4["Batch 4: 5槽拆包 + 皮肤瘦身 + 扩展性 (3并行组)"]
    B4 --> B5["Batch 5: 条件水合 + 授权pnpm build + 真机终验"]
```

下表以**文件为中心**锁死 22 个跨模块高冲突文件的唯一写主批次与严格串行边界（凡同一文件跨两批改动，后批必须严格等待前批合并并通过独立复审，且编辑区块互不重叠）：

| 高冲突共享文件 | 串行写锁批次与唯一负责人（按先后顺序） | 严格禁止的并行/倒置红线 | 回退锚点 |
| :--- | :--- | :--- | :---: |
| `src/core/pageDescriptor.ts`、`selectionStore.ts`、`overlayCoordinator.ts`、`audioCoordinator.ts`、`homeFeedState.ts` | **Batch 0**（总负责人定纯契约）→ **Batch 2A/2B**（总负责人/A/B 仅在各自分属单文件落地，零跨人重叠） | 严禁未锁定 Tier 0 契约前直接改消费端组件 | Batch 0 tag |
| `scripts/reset-content.ts`、`scripts/sync-content.ts`、`scripts/generate-lqips.ts`、`.github/workflows/deploy.yml` | **Batch 0**（`deploy.yml` 接 `test:refactor`）→ **Batch 1**（总负责人独修同步/重置脚本） | 必须先于任何本地授权 `pnpm build` 落地，防反向污染内容仓 | Batch 1 tag |
| `src/layouts/Layout.astro` | **Batch 1**（总负责人：9 处 `localStorage` 封装）→ **Batch 2A**（总负责人：首帧单页表、`theme-color`、Hero `preload`）→ **Batch 3A-2**（总负责人：`@layer` 置顶、`<meta>` 锚点、根字号） | 全程由总负责人串行独占，严禁 2B/3B 并行触碰 | 每批独立 tag |
| `src/layouts/MainGridLayout.astro` | **Batch 2A**（总负责人：流萤 `/404/` 接管、去 `bottomSlotData.projects`）→ **Batch 3A-2**（总负责人：撤 HTML 几何工具类与 `92vw`）→ **Batch 4**（A：切 5 槽薄入口）→ **Batch 5**（总负责人：条件水合指令） | 严禁把 Batch 5 条件水合提前混入 Batch 4 槽位拆包 | 每批独立 tag |
| `astro.config.mjs` | **Batch 1**（总负责人：删 3 死配置 + 补 `ignoreVisit` + Sitemap 排除）→ **Batch 3B**（A：迁可见动画后收敛 Swup 6→2 容器） | 严禁先删空壳容器后迁动画等待（防斩断离场过渡） | Batch 1 / 3B tag |
| `src/components/home-themes/state.ts` + `themeRuntime.svelte.ts` + `src/utils/swup-transitions.ts` + `swup-scroll-transition.ts` | **Batch 1**（仅 `swup-transitions.ts` 4 处裸 `localStorage` 止血）→ **Batch 2A**（**总负责人四文件原子同批独占**） | **红线**：`state.ts` 与 `swup-transitions.ts` 严禁拆给多人或跨批并发修改 | Batch 2A tag |
| `src/utils/setting-utils.ts` + `src/core/browserChrome.ts` + `src/components/home-themes/HomeThemeInit.astro` + `src/core/themeResolver.ts` | **Batch 1**（仅 `setting-utils.ts:64-98` `try` 修复）→ **Batch 2A**（总负责人原子收口首帧表、全家族 `data-theme-layout` 与 `browserChrome` rAF 合批） | 严禁在 `HomeThemeInit` 仍对流萤删除 `data-theme-layout` 时切 `host-workspace.css` | Batch 2A tag |
| `src/layouts/siteHostAdapter.ts` + `src/core/siteOverlayState.svelte.ts` + `src/utils/floating-panel-utils.ts` | **Batch 2B**（A 独占：接 `ownerId` 浮层栈、`Ctrl+K` 保护、`openNavigationDrawer` 家族注册口） | 严禁在 `overlayCoordinator` 与 `#content-panel` 堆叠囚笼未解前改 `MacaronNavbar` 抽屉 | Batch 2B tag |
| `src/services/audioService.ts` + `MusicManager.astro` + `MusicPlayerView.astro` | **Batch 2B**（B 独占：无头 ES Module 下沉 + `audioCoordinator.claimFocus` 合一） | 严禁保留薄壳继续绕行 `fm:*` 事件 | Batch 2B tag |
| `src/styles/main.css` | **Batch 1**（A：删 `L449-451` 正文过渡与 `L208-290` 死代码）→ **Batch 3A-2**（总负责人：清 `@layer base/components` 内全部 `!important`） | Batch 3A-2 拆 `main.css:34-58` 必须同批在 `host-states.css` 补 iOS `16px` 兜底 | Batch 1 / 3A-2 tag |
| `src/styles/layout-base.css` + `host-persistent-grid.css` + `host-workspace.css` + `host-states.css` + `isolation.css` + `shell-critical.css` + `chat/responsive.css` + `chat/modals.css` | **Batch 1**（仅 `host-workspace.css` 藏 `.mj-music-btn` 一行止血）→ **Batch 3A-2**（**总负责人八文件原子同批独占**：5 层脊柱、唯一网格、工作区安全区/软键盘、解除常驻 `#content-panel` 与 `#chat-modal-layer` 堆叠囚笼） | **红线**：严禁单边删除 `host-workspace.css` / `isolation.css` / `chat/responsive.css` 的 `!important`；必须早于 Batch 3B 组件接断点与浮层 | Batch 3A-2 tag |
| `src/styles/pages/chat/message.css` | **Batch 1**（B：修 `L395-403` `:global(.dark)` 与 `L661-754` `.hljs*` 根作用域）→ **Batch 3B**（B：暗色 `--skin-on-accent` 对比度） | 必须在 Batch 3A-2 启用静态作用域守卫前清完裸 `.hljs*` | Batch 1 / 3B tag |
| `src/components/home-themes/macaron/MacaronNavbar.svelte` + `SiteStyleSwitcher.svelte` + `SiteOverlayHost.svelte` | **Batch 3B**（A 独占：抽屉 `use:portalToOverlay` + 注册句柄 + 统一断点 + 320px 单行 + 宽变 resize） | 严禁早于 Batch 2B 注册口与 Batch 3A-2 断点/堆叠解除开工 | Batch 3B tag |
| `src/components/home-themes/ThemeChromeSlot.svelte` + `GenericPersistentChrome.svelte` + `src/themes/assembly.ts` + `subpage-skin.css` + `skins/*/skin.css` + `tokens.css` | **Batch 2B**（仅 `ThemeChromeSlot` 音频桥接入 `audioService`）→ **Batch 4**（A 负责 5 槽拆包与扩展；C 负责皮肤画布/工艺参数化，文件无交集） | 严禁将 Batch 5 条件水合与 Batch 4 皮肤去重混批 | Batch 4 tag |

### 5.2 必补静态架构守卫清单（写入 `tests/refactor/`，Batch 0 先立）

1. **Node `vm` 首帧内联与禁存储对拍守卫**：真实提取并执行 `HomeThemeInit.astro` 与 `Layout.astro` 内联脚本（含 `localStorage` getter 抛 `SecurityError` 用例），与 `pageDescriptor` / `themeResolver` / `wallpaperResolver` TS 纯函数对拍（打破内联脚本 0% 执行盲区）。
2. **CSS 级联与作用域 AST/文本守卫（8 条）**：① 禁 `@layer base/components/utilities` 内出现 `!important`；② 强制 `Layout.astro` `@layer` 早于 `<HomeThemeInit />`；③ 禁纯 `.css` 含 `:global(`；④ `chat/*.css` 全目录（含 `responsive.css`）禁碰宿主 ID 且禁裸全局 `.hljs*`；⑤ 禁 `main.css` 顶层正文标签挂 `transition`；⑥ 禁皮肤/子页命中 `.timeline-card` 外壳；⑦ 禁 5 节点黑名单出现 `container-type`；⑧ 禁未分层 vendor 覆写迁入 `@layer components` 及引用未定义关键变量（`--primary-rgb` 等）。
3. **注册、双仓纯净度与 CI 闭环守卫**：`assembly.ts` `preloadedSkin` 必须与 `public-skins.css` 实际导入 1:1 匹配；`visualParts` 声明变体必须在组件实现白名单内；关右栏后必撤轨；同图不同 ID 不被 URL 去重吞并；`CinemaHomeFeed` 纳入水合安全扫描；校验 `reset-content.ts` 排除 `_thumbs/`/`vndb-covers/` 且 `git clean` 含 `src/config`；将 `pnpm test:refactor` 正式接入 `.github/workflows/deploy.yml` CI 门禁。

### 5.3 建议代理分工（实施阶段参考）

- **总负责人**：独占 Batch 0 契约、Batch 2A 原子编排批（`state.ts` + `swup-transitions.ts` + `Layout.astro`）、Batch 3A-2 样式骨架原子批，并统筹各批合并与派审。
- **实现代理 A（主题、壁纸、外壳与扩展）**：负责 Batch 1 壁纸/特效止血、Batch 2B 浮层中枢与壁纸 M:N、Batch 3B 导航/切换器/搜索/分页组、Batch 4 5 槽拆包与扩展阻塞。
- **实现代理 B（聊天工作区、音频与常驻服务）**：负责 Batch 1 聊天/音频止血、Batch 2B 无头 ES Module `audioService.ts`、Batch 3B 聊天模态/对比度/视口/搜索入口组。
- **实现代理 C（子页语义、皮肤瘦身与组件防溢出）**：负责 Batch 3A-1 纯叶子防溢出与 HTML 语义补齐、Batch 4 四皮肤画布/工艺参数化。
- **全新独立最高阶审查代理（每批每次均换新人）**：执行代码核验、隔离后台 Chrome 三端点击实测，并在 Batch 5 把关 `dist/` 构建产物与真机实测记录。

---

## 六、最小需用户拍板清单（仅 7 项产品与路线图决策）

技术问题已全部在报告中定案，以下仅保留 7 项真正影响用户视觉密度、操作习惯、URL/历史语义或产品范围的最小拍板题，请您在启动 Batch 0 前确认：

1. **【拍板 1】手账平板（`768–1279px`）布局策略**：
   - 宿主提供中立双策略（流萤保持同侧合并，手账右栏沉底 `wrap-bottom` 避免 3,400px 空白洞），请就 **`768–959px` 竖屏平板**二选一：
     - **1A（推荐）**：768px 即进两列（左栏+正文，右栏沉底），`MacaronCenterFeed` 在容器 `<560px` 时自动切“顶置封面单列”防 167px 挤字；
     - **1B**：768–959px 手账维持单列全宽阅读，960–1279px 进两列（左栏+正文，右栏沉底）。
2. **【拍板 2】1280px 桌面是否全站移除 `xl:w-[92vw]`**：
   - **2A（推荐）**：全站移除 `xl:w-[92vw]`，改统一 `max-width` + `1rem` 边距，彻底根治流萤 1280px 正文跌至 `553.6px` 悬崖；
   - **2B**：若坚持 1280px 两侧留出大面积壁纸，则须同步把三列门槛升至 `85rem (1360px)` 或把侧栏收窄至 `<=15rem`。
3. **【拍板 3】移动端根字号策略（`14px` 绝对值必须废除）**：
   - **3A（推荐稳健）**：手机端改为相对 **`html { font-size: 87.5% }`**（桌面 `100%`）+ 正文与输入框语义字阶 `>=16px` —— 100% 尊重系统/浏览器字号缩放、消除 `scale(0.875)` 补丁，且零改动流萤与聊天室既有手机视觉密度；
   - **3B**：全站切为恒定 **`html { font-size: 100% }` (16px)** —— 接受手机端流萤与聊天室所有 `rem` 间距与组件整体放大 +14.3%，并按视觉改版逐页校准。
4. **【拍板 4】Hero 壁纸圆点与 M:N 切主题语义**：
   - **4A（推荐解耦）**：壁纸选择器仅切当前主题允许壁纸池（单图时隐藏），另用明确“主题快捷入口”切整站主题；
   - **4B（保留现有手感）**：明文定义 Hero 5 圆点恒为“快捷切 5 套主题+配图”，不再因某主题壁纸增至 `>=2` 张而静默变身。
5. **【拍板 5】手账（6 篇/页客户端）→ 流萤（10 篇/页静态）反向跨页交接**：
   - **5A（推荐）**：无筛选/默认排序下切回流萤且目标文章在静态第 `N` 页时，先完成主题提交再以标准 `swup.navigate("/N/", { history: "replace", animate: false })` 直达并滚至锚点；存在手账筛选/非常规排序时留 `/` 并轻量提示；
   - **5C（零路由跳转）**：不改地址栏 URL，未在当前静态页命中时停在页顶并在轻量 Toast 提供“跳转到所在第 N 页”一键入口。
6. **【拍板 6】开源主仓多语言（`i18n`）边界定位**：
   - **6A（推荐务实）**：明文界定手账家族、主题目录文案、聊天室与后台为简体中文个人站体验，仅完成个人身份/域名/壁纸脱敏，不强行重写数百条 `i18n` 字典；
   - **6B**：维持全站 6 语言开源定位，将公共浮层（`SiteOverlayHost` / `SiteStyleSwitcher`）与手账基础控件纳入分批 `i18n` 抽取。
7. **【拍板 7】近期是否计划上线第 3 个真实生产家族（如电影模式）**：
   - **7A（推荐反过度工程）**：近期专注打磨 `firefly` + `macaron` 两套生产家族，保留精简契约但将 `GenericPersistentChrome.svelte`（298 行）与 `chromeSlotLoader` 动态分支移出生产运行时包，零抽象税；
   - **7B**：近期有明确上线第 3 生产家族排期，按 Batch 4 保留并补全生产动态槽位与 `Cinema` 6 项适配。

---

## 七、诚实未验项与下阶段硬性验收门控

因本轮严格遵守 100% 只读审计边界，以下 4 类事项明确记为 **【未验】**，严禁假定通过，必须在后续获授实现权限后逐项实测闭环：

1. **生产构建产物 `dist/`（`未验`）**：未执行 `pnpm build`，dev 样例在生产 bundle 中的物理零残留字节、真实 CSS chunk 拆分数量与 `<head>` `<link>` 顺序尚未实证。
2. **真实物理移动与平板设备（`未验`）**：真机 iPhone（Safari + PWA standalone 真实非零 `safe-area-inset`）、iPad（横竖屏 + Split View + `resizes-visual` 软键盘）、Android（Chrome `resizes-content` + `resizes-visual`）全部未验。
3. **隔离后台 Chrome 实时交互与性能采样（`未验`）**：1440 / 1280 / 1263（1080p@150%）/ 1024 / 768 / 390 / 360 / 320px 三端点击实测、万字长文删除 `main.css:449` 前后 Performance 主线程耗时、Slow 3G 冷启动 Filmstrip 与直达/软导航 `getComputedStyle` 对比均未执行。
4. **线上聊天网关 WebSocket 真实写入/多端并发联调（`未验`）**：未连接测试流或真实写消息。

---

## 八、完整审计派单与 28 位子代理终局回执核验台账（100% 全新代理、零复用实录）

> 总负责人已逐份回查磁盘归档（`scratch/auditor-01..12.md`、`scratch/reviewer-R-*.md` 共 28 份完整回执）核对编号、范围、交付状态、最终裁定、核心源码证据与未验项，无缺失、无未回收代理、无审查代理复用。

### 8.1 十二项专项主查终局回执核验表（12/12 已闭环交付）

| 编号 | 独立主查代理 ID | 受审专项范围（基线 `dbcc421f`） | 交付状态 | 主查裁定 | 核心源码证据（已复核） | 未验项（只读边界） |
| :-: | :--- | :--- | :---: | :---: | :--- | :--- |
| **01** | `3fa03b2b-2029-4e77-ac27-3c4e04d58a7e` | 家族契约、页面描述、区域与网格 | 已完成 | **需修复**（实现与标准均有缺口） | 流萤 `/404/` 忽略 `pageLayout="single"` 渲染双侧栏；`firefly/family.ts:62-63` `two-col-right` 写反；35 键表 `home:single` 漂移；`isolation.css:336-346` `<960px` 空轨 `row-gap` | 未启动浏览器实测像素与跨页渲染 |
| **02** | `3dfda4e9-6a5e-47f2-8720-7912aa54d9f6` | 主题选择、Swup、异步生命周期 | 已完成 | **需修复**（旧意图可污染新页） | `swup@4.9.2` `navigate.ts:154-173` 提前 `pushState` 裂脑；跨 Tab `storage` 绕 `intentSeq` 与 `swup-transitions:817` 漏同步 `html.dark`；`@swup/astro` 3 死配置与空壳 242ms 死等；`swup-transitions:893` 裸清 `overflow` | 未做 Slow 3G 实机并发点击与 BFCache 实测 |
| **03** | `beff61e0-7af0-4dd0-8010-e19eab0ad823` | 三端结构、吸附、容器与滚动 | 已完成 | **需修复**（标准 4 处误设/倒置） | `MainGridLayout:205` `xl:w-[92vw]` 令流萤 1280px 跌至 `553.6px < 35rem`；外框 `container-type` 劫持 `fixed`；手账 768px 合并造两屏空洞；`SideBar:173` `tabletSidebar:"right"` 错序；`--site-topbar-h` 全仓零定义 | 未做 1440/1280/1263/768/320px 隔离 Chrome 与物理平板实测 |
| **04** | `8a6b5361-733c-4db7-9059-1aa909504e13` | 主题注册、静态资源、开发样例 | 已完成 | **需修复**（A2 半成品 + 构建未验） | 扩展需改 3–8+ 文件；`assembly.ts:51-60` 盲合 `preloadedSkin`；`ThemeChromeSlot`/`HomeThemeHost` 令异构家族冷启闪手账；DEV 虚拟模块 4 处裂缝（阻塞 `node:test`/HMR） | **生产 `pnpm build` `dist/` 零 dev 字节剥离未验** |
| **05** | `7d75bf6d-c05e-4bad-89cf-91a40e7f058b` | 主壁纸、配置与偏好 | 已完成 | **需修复**（推翻 R30 通过） | `WallpaperSection:634-662` 全局截获 `Space`/滑动；URL 去重吞同图不同 ID；`DisplaySettingsIntegrated` 预览污染 `setHue`；主仓硬编码个人壁纸且 `siteWallpaperCatalog` 未开放内容仓覆写口 | 未实测真实大图切换帧率与慢网裁切加载 |
| **06** | `7fe39334-7166-449d-86ef-f21481c9107c` | 首页数据、分页和锚点 | 已完成 | **需修复**（B5 仅单向闭环） | 手账 6/页客户端切回流萤 10/页静态 `/` 丢定位；`bottomSlotData.projects` 100% 死序列化；`/api/allPostMeta.json` 缺 `tags` 致子页标签搜 0 条 | 未实测 `popstate` 真实滚动位与生产 HTML 序列化字节 |
| **07** | `9f8affb5-ca69-43ce-9169-e58f04f95dff` | CSS 层序、变量、首帧和子页 | 已完成 | **需修复**（11 层/14 参数有误） | 推翻 §3.1 11 层与 §3.3 14 参数；`main.css:449-451` 全正文标签 `transition-colors` 风暴 + `is-theme-transitioning` 成死代码；`host-workspace:191` 压死平板软键盘；`chat/message.css:395` `:global(.dark)` 与 `blockquote::before` 双竖条 | 未验 `dist/` CSS chunk 顺序、Slow 3G Filmstrip 与长文 Performance 耗时 |
| **08** | `09a5dc92-e407-404b-a83f-342eff14ab82` | 手账共用控件、四款皮肤、视觉部件 | 已完成 | **需修复**（公共控件与皮肤未闭环） | `.ui-btn` 仅 3.7% 覆盖；`macaronSkinRegistry.svelte.ts` 双源 5 死字段；`visualParts` 4×DOM + 未实现变体静默白板；`.timeline-card` 外壳跨皮肤回归 | 未实测浏览器动画帧率与触控反馈 |
| **09** | `fc7557cd-1ff2-42b4-9c5c-8c3e638cc738` | 字号、触摸、顶栏、搜索、抽屉与浮层 | 已完成 | **需修复**（入口/焦点/层级/锁均未闭环） | `FloatingControls (z-1000)` 刺穿弹窗；手账抽屉受困低层叠上下文；5 套滚锁/`inert` 分裂与 `visit:abort` 失步；320px 顶栏物理溢出；5 处并行 iOS 防缩放补丁 | 未实测真机触控热区、屏幕阅读器焦点陷阱与 iOS 聚焦缩放 |
| **10** | `a4744e41-7411-49a1-a457-6013f7f4b76c` | 聊天工作区、视口与偏好 | 已完成 | **需修复**（推翻 B3 通过） | `isolation.css:42` 清零手账 `/chat/` 安全区；`host-workspace:191` 压死平板软键盘；§5 `height < 500px` 规则自相矛盾；暗色白字对比度 `<1.8:1`；`threadComposerDrafts` 滞留 `File` | 未做真机 iPhone Safari/PWA、iPad Split View、Android 软键盘实测 |
| **11** | `86918c21-ebc8-4df8-96c6-3c46b03308a8` | 音频、公共服务和常驻资源 | 已完成 | **需修复**（推翻 B4 通过） | 进 `/chat/` `musicBridge` 提前退订冻死状态；`.mj-music-btn` 双音轨混响；离聊永久清空 `mediaSession`；`MusicPlayerView` 绕行 `fm:*`；`Fancybox` `visit:start` 误毁；`Sakura`/`Live2D`/`Spine`/`CursorEffect` 泄漏 | 未实测 OS 硬件媒体键与 Chrome Memory 监听器曲线 |
| **12** | `4debb0c3-7162-4d10-a08a-1882e1df099d` | 全站架构反向推演与验收可信度 | 已完成 | **需修复**（契约与守卫均未闭环） | 1,800+ 行主题引擎倒挂 `components/home-themes/`；40/40 守卫内联脚本 0% 执行与字面量盲区；`swup-transitions:883` 裸清 `overflow`；零 `pnpm build` 验证黑洞 | `pnpm build` `dist/` 产物与物理真机均为未验 |

### 8.2 十六位全新最高阶（`Gemini Neon (XHigh)`）独立只读审查终局回执核验表（16/16 已闭环 · 100% 零复用）

| 审查编号 | 独立审查代理 ID（100% 零复用） | 受审范围与冻结对象 | 交付状态 | 最终独立裁定 | 核心独立核验、补漏与证伪证据 | 未验项与验收门控 |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| **R-CA** | `86bfaf0d-a145-47ad-9ad3-45383b871c1b` | 总架构师独立设计 `v1` | 两步闭环 | **需修复** | 补出 v1 的 6 大漏报（B2/B5/B4/A4/A2/根字号与 14 参数）与 3 项修正（5 槽 SSR 权衡、流萤 `/2/` 差异、`article-rails` 可选预设） | 静态架构只读核验；运行态/真机/构建未验 |
| **R-01** | `43d092a2-3643-41b5-a84a-86e560ec4dc5` | 01 家族契约、页面描述与网格 | 两步闭环 | **需修复** | 坐实流萤 `/404/` 双侧栏与 `two-col-right` 写反，升 `floatingControls` 至 P1，裁定 `SiteSidebarPolicy` 仅限 `supportsRails: true`，补 `SideBar:162-177` 双 DOM | 未执行浏览器三端网格实测 |
| **R-02** | `e5162404-5317-4327-9cef-bf03da8846fa` | 02 主题选择、Swup 与异步寿命 | 两步闭环 | **需修复** | 补同路径 `?theme=` 双顶栏消失、WAAPI 冻死 `opacity: 0.15`、沙漏光标死锁、`Waline` 第 2 篇闭包泄漏、`Search`/`AdvancedSearch` 3 项竞态 | 未实测 Slow 3G 网络中断与真实 BFCache 往返 |
| **R-03** | `3ac11d12-5c6c-454d-bd3c-de999c866b8b` | 03 三端结构、吸附、容器与滚动 | 两步闭环 | **需修复** | 扩 `container-type` 禁区至 `#theme-rail-left`、纠偏 `BilibiliDetailModal` 已 `use:portal`、补 6 处 `scroll-margin-top` 与 `SideBar` 错序 | 未执行 1440/1280/1263/1024/768/390/360/320px Chrome 实测 |
| **R-04** | `f8696f53-17fc-4e8f-869a-6b6e475a7f78` | 04 主题注册、静态资源与开发样例 | 两步闭环 | **需修复** | 补 `surfaceRules` `(0,3,1)!important` 压画布、`--card-bg-transparent` 擦流萤分支、`cinema` 丢回顶、`CinemaHomeFeed:11` 水合炸弹 | **生产 `pnpm build` DEV 零字节剥离明确标【未验】** |
| **R-05** | `aa617d0d-9b5a-4357-b1a0-930e74736d7b` | 05 主壁纸、配置与偏好 | 两步闭环 | **需修复** | 捕禁存储崩溃（后经 `R-FINAL` 勘正扩至 `Layout.astro` 9 处 + `setting-utils` + `swup-transitions`）、blob 泄漏、`DevWallpaperPreview` 泄漏；**证伪 `ImageWrapper` `srcset` 误报** | 未实测真实大图加载与多设备裁切表现 |
| **R-06** | `100489c3-3a34-4e08-a4cc-bcb378e0853a` | 06 首页数据、分页与锚点 | 两步闭环 | **需修复** | **证伪 `--mj-nav-h` 与 `PostPage` 两项误报**；核验 `@swup/astro@1.8.0` 降级 `skipPopStateHandling`；补 `toc-utils` 泄漏、`MacaronNavbar:112` `/0/` 与双 SSG 缓存 | 未实测生产 HTML 体积与浏览器后退滚位 |
| **R-07** | `b00e8420-96b0-4cd2-a37a-fc3a6730f3c2` | 07 CSS 层序、变量、首帧与子页 | 两步闭环 | **需修复** | 独有捕 4 处线上低层 `!important` 反转 P0、3 页漏 `.markdown-content`；**推翻静态 `<picture>`**；定案原生 5 层 + 末尾 `host-states.css` + 独立 `--mj-paper-grain` | 未验 `dist/` chunk 顺序、Chrome `getComputedStyle`/Filmstrip/Performance、真机 iPad |
| **R-08** | `cadf9959-fa88-4c0d-a8a3-76dc3b7bd9b2` | 08 手账共用控件、四皮肤与部件 | 两步闭环 | **需修复** | **正式推翻历史 A3 通过**；补 `matcha-cream` 瘫痪 5 色强调色、`data-mj-mini-scale="off"` 抹 `.mj-scroll-cue` 居中；校准 `mjEqBar` 局部重排 | 未实测浏览器皮肤切换视觉与动画帧率 |
| **R-09** | `519d4ab5-0061-487d-99e3-71ba92361743` | 09 字号、触摸、顶栏、搜索与浮层 | 两步闭环 | **需修复** | 定案双根 `z-index: auto` + 桌面聊天遮罩下沉、`use:portalToOverlay` 留抽屉内聚；补 `immersive-reading` Esc 漏、手机 `/chat/` 丢搜索、`FloatingButton` 24.5px | 未实测真机触控热区、键盘焦点循环与屏幕阅读器 |
| **R-10** | `b7821aa5-63a8-4e55-9327-52d869882b78` | 10 聊天工作区、视口与偏好 | 两步闭环 | **需修复** | **正式推翻历史 B3 通过**；坐实安全区归零/`body` 漏底纸/iPad 软键盘/`height<500px` 矛盾；**纠偏桌面 `focus` 抽屉因 `contain: strict` 未主动遮挡** | **硬门控**：iPhone Safari/PWA、iPad Split View、Android 真机未测禁报通过 |
| **R-11** | `90f72b8d-2aad-41db-811d-6aaf8557f8f7` | 11 音频、公共服务与常驻资源 | 两步闭环 | **需修复** | 将 `/chat/` 音频三联提级为 P0；**推翻 `main-review` 薄壳折中主张下沉 `audioService.ts`**；补 `MusicPlayerView` 拖拽泄漏与 `chatLightbox`；撤回自身 `astro:before-swap` 误判 | 未实测系统硬件媒体键与长会话内存监听曲线 |
| **R-12** | `b7985740-afe4-4abb-8529-c1c4d23e33df` | 12 反向推演与验收可信度 | 两步闭环 | **需修复** | **拦截主查 12 自提 8 层 `skins < utilities` 死结**；要求拆离 Batch 5 条件水合；核实守卫盲区与本机全局规则归属（`lengxiqwq-site-rules.md` §6） | **`pnpm build` `dist/` 与物理真机验证均标【未验】** |
| **R-CA-V2** | `6af44395-75df-4211-981b-f7e24f20bc39` | 总架构师修订设计 `v2` 复验 | 两步闭环 | **有条件通过（已全数合入）** | 拦截 2 项 P0（流萤 `/chat/` `data-theme-layout` 缺失改绑 `data-scroll-owner="workspace"`；实证 3 份 vendor 均含 `!important` 且锚点须配未分层覆写）+ 2 项 P1（`ThemeChromeSlot` 8,500 行拆 5 槽、`openNavigationDrawer` 桥接）+ `claimFocus`（详见 §3.5） | 只读静态与规范复验；未执行构建与浏览器点击 |
| **R-STAGE-INT** | `0e498d12-c0aa-4bd5-b11c-89dc12767ba0` | 四大跨模块组合阶段集成审查 | 两步闭环 | **有条件通过（已全数合入）** | 独有挖出 13 项跨模块实锤（`data-route-mode` 死守卫、离聊 `hooks.on` 抢跑 `WallpaperSection`、`color-extract` 离屏 `Image()`、`Spine` 匿定时、`chatViewport` 焦点越界、`scrollY===0` 页码强等价等），校准双重堆叠囚笼、双概念 `isHome` 与零返工串行批次 | 只读跨模块时序推演；4 组合场景运行态交互未实测 |
| **R-FINAL** | `6c0fcdda-17d4-4d97-9c65-1f689588349f` | 整站综合审计终稿独立终审 | 两步闭环 | **有条件通过（4 类修订已合入放行）** | 独有挖出 10 项全部分项共同漏掉的整站盲区（P0 双仓 `reset-content.ts` 反向污染 & 漏清 `src/config`、禁存储 3 文件崩溃链、`/dynamic/comments/` iframe 统计污染、`#outdated-card` 软导航失灵、`/console/` 进 Sitemap 与 Swup `ignoreVisit`、每页 30KB 重复内联、3 重全树 MO/GPU 回读、打印/减动效/i18n），修正 4 处路径/行号误差与 3 处 §4.1 防护边界，增补拍板 6、7 | 只读全站双仓边界核验；生产 `dist/`、真实设备与运行态点击均诚实保留【未验】门控 |
