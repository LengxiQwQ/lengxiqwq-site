# 全站重构实施记录

总负责人维护本页，只记事实、分工与证据。规则见[实施手册](site-refactor.md)。先独立判断的审查者由总负责人提供基线和范围，形成初步意见后再看旧记录。进度登记本身不触发下一轮审查。

## 当前交接

- **当前阶段与下一步（BLOG-ARCH-C-C06 已闭合 Codex R06 全部 A–D 四项离线整改并通过 `R-C06-FINAL` 终审；工程发布线维持 `BLOCKED`）**：
  - **历史声明更正**：原 C05 总报（`site-audit-antigravity-187db9d1-c05.md` 23–28、109–110 行）、R06 交接（`site-audit-codex-187db9d1-r06-handoff.md` 47–52 行）及本页下方 C05 小结中关于「0 未决 P0/P1」的闭合主张已由 [Codex R06 独立终审报告](site-audit-codex-187db9d1-r06.md)（裁决代码与集成 `CHANGES_REQUIRED`、离线套件 `PASS`、工程发布 `BLOCKED`）证伪存在 A–D 共 1×P0 + 3×P1 残余/相邻遗漏（同时纠正同步单测模型不等同真实 DOM 冒泡时序）；历史原件全部原样保留，最新权威裁决以 [site-audit-antigravity-e574e365-c06.md](site-audit-antigravity-e574e365-c06.md) 及本段为准。
  - **C06 进展与双轨状态**：整改起点已按当轮授权先行将 C05 冻结 46 份代码测试（`1594d67e`）与 8 份审计文档（`e574e365`）不含同步影子提交推送至 `origin/main` 作为干净基线。本轮在 `main@e574e365` 之上分三组零重叠写锁完成 A（P0 字段级+槽位级编辑账本与全路径三路对账）、B（P1 IndexedDB v2 `previewId` 稳定身份、同事务 CAS 清理与单槽增量同步）、C（P1 同账号房间键兼容 `preservedDraft` 双份持久化与多条目恢复槽）及 D（P1 宏任务释放临时 `data-no-swup` 与卸载清理），经 `R-C06-D`（通过）、`R-C06-C`→`R-C06-C-R2`（通过）、`R-C06-AB`→`R-C06-AB-R2`（通过）与整轮集成终审 `R-C06-FINAL`（代码与集成 **通过**，0 P0 / 0 P1 / 0 新增代码 P2；F15 脱敏 **通过**）全链独立审查闭环（均由全新 `Gemini Neon (XHigh)` 只读代理在离线单测、真实源码抽取探针及隔离 Chrome 159 真编译组件/双标签真实 IDB/三视口真 CDP 点击验证），并移除了 `DisplaySettingsIntegrated.svelte` 对无 CAS `clearDevPanelWallpaperPreview()` 的导入与调用（`P2-R2-1`）。全量只读离线门禁全绿（`test:refactor` **259/259** / 43 suites、`tsc --noEmit --isolatedDeclarations` **0 错**、`astro check --noSync` **469 文件 0 错 0 警告**、`biome check` **12/12 改动文件 0 错**、`git diff --check` **0 告警**），12 份冻结改动聚合 SHA-256 为 `48960c92c2230510bbd64ec92cb65a009529041a10188d2b84b62fdfd7618da1`。**Batch 3（F13 / C3 三端布局）、实站 `4321` 30 格实测（`0/30`）、物理真机及生产构建/联调仍明确维持 `BLOCKED / 未验`，工程发布放行线维持 `BLOCKED`（非 `RELEASE_PASS`）**，离线整改与工程发布严格分开裁决。相邻私有内容仓保持干净（`CONTENT_DIRTY_COUNT=0`），零触碰 543 份本地同步影子。
- **基线版本、工作区既有变更、环境、允许验证范围**：
  - 源码历史基线 `main@187db9d15d60ce7df45abbb866d7541a5ec3c726`，本轮 C06 起点 `HEAD`：`main@e574e365129f412dac66fca8bb6e6a417d650231`（源自 `1594d67e` C05 46 份候选 + `e574e365` 8 份审计文档，零同步影子）；
  - 历史原件完整保留零改动：R04 报告（`docs/site-audit-codex-187db9d1-r04.md`）、C04 总报（`docs/site-audit-antigravity-187db9d1-c04.md`）、R05 报告（`docs/site-audit-codex-187db9d1-r05.md`，SHA-256 `57dbc79078ed392791d87509b2fbda95c758a4d8b1f3ef80ba4cf61fe78c1d45`）、R05 整改单（`docs/site-audit-codex-187db9d1-r05-remediation.md`，SHA-256 `d55a2908d441ac781e84d1d0277572a6532d4f3407c27a3182378d0aae297de3`）、C05 总报（`docs/site-audit-antigravity-187db9d1-c05.md`）、R06 交接（`docs/site-audit-codex-187db9d1-r06-handoff.md`）、R06 报告（`docs/site-audit-codex-187db9d1-r06.md`，SHA-256 `5b2e4d658d3a5e3f04a8e15463090f254c64b8cc6315d218983caca20dad8c40`）及 543 个本地同步影子文件，C06 全程零触碰、零清理；
  - 相邻私有内容仓：工作区干净（`CONTENT_DIRTY_COUNT=0`），C06 仅只读核对，零改动；
  - 当前运行环境与门禁边界：本地 `4321` 端口未监听（`Port4321Listening=False`），严格遵守不启停 `pnpm dev`、不执行本地 `pnpm build` / `pnpm check` / `pnpm lint` / `pnpm format` / 实仓同步脚本，仅执行纯只读静态、离线自动化及隔离组件级 Chrome 159 验证；按用户当轮明确授权仅提交推送主仓非影子代码与审计文档，不含任何同步影子。
  - 历史第二轮（R01–R39）、第三轮（C03）、第四轮（C04）与第五轮（C05）架构整改完整记录保留于下方不删改。
- **当前分工与独占文件**（第二轮分工基线；C03 按 R03 执行单第 3 节、C04 按 R04 报告第 6 节、C05 按 R05 整改单第 3 节、C06 按 R06 报告第 5 节逐批串行移交写锁，详见下方第三轮至第六轮表）：
  - 总负责人（核心与集成）：`astro.config.mjs`、`package.json`（仅测试脚本）、`src/layouts/`、`src/core/`、`src/services/`、`src/themes/{contracts,registry.ts,wallpaperBinding.ts,families/}`、`src/utils/swup-*`、`src/utils/setting-utils.ts`、`src/utils/color-extract-utils.ts`、`src/components/layout/{BrowserChrome.astro,WallpaperSection.astro,SiteOverlayHost.svelte}`、`src/components/controls/DisplaySettingsIntegrated.svelte`、`src/components/home-themes/{HomeThemeInit.astro,ThemeChromeSlot.svelte,SiteStyleSwitcher.svelte,HomeThemeHost.svelte,registry.ts,state.ts,routes.ts,contract.ts,services/*}`、`src/components/home-themes/macaron/buildShellData.ts`、`src/styles/pages-bundle.css`、`tests/refactor/`、`docs/site-refactor-status.md`、`docs/site-architecture.md`。
  - 实现子代理 A（界面家族与皮肤）：`src/components/layout/`（除 `BrowserChrome.astro`、`WallpaperSection.astro`、`SiteOverlayHost.svelte`）、`src/components/widget/`、`src/components/controls/`（除 `DisplaySettingsIntegrated.svelte`）、`src/components/home-themes/{macaron,skins}/`（除 `buildShellData.ts`）、`src/styles/home-themes/`（含 `kit.css` 与 `isolation.css`）。
  - 实现子代理 B（聊天工作区）：`src/pages/chat.astro`、`src/components/pages/chat/`、`src/styles/pages/chat.css`、`src/styles/pages/chat/` 及聊天专属测试。
  - 独立只读审查者（每轮轮换新实例，全部使用高阶推理模型 `Gemini Neon (XHigh)`）：严格只读，不写文件、不派发任务、每轮结束后销毁实例。
- **站点壁纸策略（已由用户于 2026-12-31 拍板更新）**：
  - 主题与站点主壁纸采用**灵活多对多（M:N）配置**：单个主题可配置 1 张（固定单图）或多张（主题内自由切换）壁纸，同一张壁纸也可被多个主题共同引用；桌面与手机裁切同源绑定，不随机乱换图。
  - 当前按用户指示为 5 套公开主题按配色先各分配 1 张 `public/wallpapers/` 中真实存在的默认壁纸（`macaron-journal -> sakura-slope`、`macaron-v01 -> macaron-room`、`theme-ocean-soda -> ocean-sky`、`theme-cyber-vapor -> cyber-encore`、`classic-firefly -> firefly-breeze`），另将全部备用壁纸登记在 `SITE_WALLPAPER_ASSETS`，后续在任意主题的 `wallpapers.wallpaperIds` 增删即可灵活切换单图/多图或跨主题共用。已同步更新 `docs/site-architecture.md`。
- **外部最终判断审查**：已归档第一轮外部独立架构终审（[site-refactor-independent-review.md](site-refactor-independent-review.md)）、Codex R01（[site-audit-codex-dbcc421f-r01.md](site-audit-codex-dbcc421f-r01.md)）、Codex R02（[site-audit-codex-dbcc421f-r02.md](site-audit-codex-dbcc421f-r02.md)）、Codex R03（[site-audit-codex-5cfcd6fb-r03.md](site-audit-codex-5cfcd6fb-r03.md)）、Codex R04（[site-audit-codex-187db9d1-r04.md](site-audit-codex-187db9d1-r04.md)）、Codex R05（[site-audit-codex-187db9d1-r05.md](site-audit-codex-187db9d1-r05.md)）与 Codex R06（[site-audit-codex-187db9d1-r06.md](site-audit-codex-187db9d1-r06.md)，裁决代码与集成 `CHANGES_REQUIRED`、离线套件 `PASS`、发布 `BLOCKED`）；本轮 C06 总报见 [site-audit-antigravity-e574e365-c06.md](site-audit-antigravity-e574e365-c06.md)，经 6 轮全新独立审查（含 `R-C06-FINAL` 终审通过）已完成全部 A–D 离线整改收口，工程发布线仍维持 `BLOCKED`。

## 架构完成度重开与整改台账（对应外部独立架构终审 A1–A4 / B1–B5）

> 原阶段 0–8 操作验收历史记录保留于下方不删改；以下按 [site-refactor-independent-review.md](site-refactor-independent-review.md) 第 4、5 节单列架构完成度与整改跟踪（壁纸支持多对多，当前 5 张配图均为暂定，不据此锁死配对）。

| 整改项 | 对应原阶段 | 负责人 | 状态 | 核心目标与验收依据 | 独立审查记录 |
| --- | --- | --- | --- | --- | --- |
| **A1** 家族定义接通生产宿主 | 阶段 1 / 4 / 7 | 总负责人 | **通过（批次 1）** | `ThemeFamilyDefinition`/`FamilyPresentation` 已迁入中立契约；宿主/35 键全矩阵首帧表/槽位/首页宿主与 `host-persistent-grid.css` 直接消费 `resolvePresentation`，核心/首帧/槽位零硬编码 `"cinema"` 或 dev 样例 | R16（中止）；R16b/R18：修；R17（A 独占）：**通过**；**R19：通过** |
| **A2** 单一静态组装源 | 阶段 1 / 4 / 7 | 总负责人 | **通过（批次 1）** | 生产 `assembly.ts`/`registry.ts` 零 `dev/` 边，DEV 经 `astro.config.mjs` 虚拟模块编译期 0 字节剥离，干净 `/` & `/archive/` 实测 0 条 `Cinema*.svelte` 与 dev CSS 泄漏；已清除死注册接口与空壳 `registerAllRetainedSkins.ts` / `skins/*/index.ts` | R16b/R18：修；R17（A）：**通过**；**R19：通过** |
| **A3** 手账部件逐项独立覆盖与回退 | 阶段 5 / 7 | A（家族与皮肤） | **通过（批次 2）** | 唱机/头像框/铃铛/店员/文案改为 `data-part-slot`/`data-part-variant` 单源 `visualParts` 派生，清除 `isolation.css` 皮肤枚举与 `flagship.css` 旧 `data-macaron-variant`，补全 `--site-accent-solid`（5 强调色 WCAG AA ≥ 4.56:1），新增仅换唱机单测与守卫 | R20：修；**R22（A 复验）：通过**；**R25（集成）：通过** |
| **B3** 聊天工作区外壳/语义色/偏好边界收紧 | 阶段 2 / 6 | B（聊天）+ 总负责人接线 | **通过（批次 2）** | 外壳重置收口至 `host-workspace.css`，聊天与 `cinema` 彻底清零 `--mj-*` 消费中立 `--site-*`，`chatPreferences.ts` 成为 `chatTheme`/`DisplaySettingsIntegrated`/`Layout` 单一偏好源，`src/core/browserChrome.ts` 异步皮肤边缘色同步闭环 | **R21（B 独立）：通过**；R23（中止）；R23b/R24：修；**R25（集成）：通过** |
| **B1** 单一已提交选择真源与切页提交检查 | 阶段 1 / 2 | 总负责人 | **通过（批次 3A）** | 纯核心 `selectionStore.ts` 管理已提交真源、`intentSeq`、`pageInstanceId` 与带 `lockEpoch` 的成对视觉锁；`getStoredHomeTheme` 100% 纯读零写盘；隐私模式往返、跨页在途提交、同帧早退与跨页 `storage` 同步全通过 | R26/R27：修；**R28：通过** |
| **B2** 站点主壁纸单一决定路径与原子提交 | 阶段 1 / 3 | 总负责人 | **通过（批次 3B）** | 内容仓/模板默认值边界分离（`siteWallpaperCatalog.ts` → `Layout`/`HomeThemeInit` → `getRuntimeSiteWallpaperAssets()`）、多图/单图/Layout 统一走同一决策器、明确区分 `previewOnly` 预览与正式选图、流萤多图轮播限定在允许集合且零死锁、单图零冗余广播、跨主题选图原子单次提交 | R29：修；**R30：通过** |
| **A4** 消除核心反向依赖与统一浮层动作 | 阶段 2 / 3 | 总负责人 + A 迁入口 | **通过（批次 3C + 阶段 3 集成）** | `src/core/siteActions.ts` 零导入 `components/`/`utils/`/`dev/` 与 DOM 面板 ID；`siteHostAdapter.ts` 收口全部浮层、触发元素与 `scope: "site"|"chat"`；`Navbar.astro` 4 按钮与 `SiteStyleSwitcher` 统一走 `siteActions`；`#display-setting` 由 `MainGridLayout.astro` 在 `#site-overlay-layer` 唯一挂载一次，共享 trigger `aria-expanded` 微任务零覆写 | R31/R32/R34/R36：修；**R33（Core）/ R35（A）/ R37（集成）：通过** |
| **B4** 真实公共服务与宿主生命周期 | 阶段 3 / 4 | 总负责人 + A 迁音乐桥 | **通过（批次 3C + 阶段 3 集成）** | `src/services/audioService.ts` 被 `macaron/musicStore.svelte.ts`（0 `__fireflyMusic`/裸 `fm:*`）与 `MusicPlayerView.astro`（经 `window.__lengxiAudioService`，且常驻页/聊天页零偷跑）真实共同消费；`Ctrl+K`/搜索/滚动锁/Toast 按文档寿命归宿主；全部跨岛句柄入 `globalThis[Symbol.for(...)]` | R31/R32/R34/R36：修；**R33（Core）/ R35（A）/ R37（集成）：通过** |
| **B5** 中立数据源与跨家族首页状态交接 | 阶段 1 / 5 / 6 | 总负责人 + A 迁首页视图 | **通过（批次 3C + 阶段 3 集成）** | `MainGridLayout`/`[...page]`/`api/theme-shell.json` 100% 消费中立 `src/services/siteData.ts` 并按路由切片，冷启动 `/chat/?mock=1`、`/404/`、`/archive/` 严格 0 冗余 `/api/theme-shell.json` 且 Swup 软切单次补齐；`homeFeedState.ts` 独立保留筛选/排序/视图/每家族页码与跨不同页容量稳定 `data-post-id` 锚点及同行防跳列 | R31/R32/R34/R36：修；**R33（Core）/ R35（A）/ R37（集成）：通过** |
| **批次 4** 架构守卫升级、文档同步与最终集成 | 阶段 7 / 8 | 总负责人 + A（P2/P3 收口）+ 全新终审代理 | **通过（最终集成）** | `tests/refactor/architecture-guard.test.ts` 与 `selection-store.test.ts` 全面锁定 A1–A4 / B1–B5 真实调用链、依赖方向、隐私存储全降级与首页水合一致性（40/40 全绿）；同步 4 份工程文档（完整保留 `site-refactor-independent-review.md` 原文）；R38 捕获的 5 项（P1-1 隐私写盘、P2-1 水合错图、P3-1/2/3 收口）全部定向修复并经 R39 全量复验闭环 | R38：修；**R39（最终整轮终核）：通过** |

## 阶段进度

| 阶段 | 状态 | 成果或阻塞 | 审查记录 |
| --- | --- | --- | --- |
| 0 操作与代码基线 | 通过（纯只读冻结） | 总负责人 + A + B 完成全量源码耦合审计、Swup/路由/存储清单与三端隔离 Chrome 真实点击基线；壁纸配对缺口已登记 | 纯只读基线冻结（0 代码修改，不触发代码审查） |
| 1 定义、首帧与兼容 | 通过 | Batch 1.4（`aff714f1+a674b07d8f8c`）完成中立契约、灵活 M:N 壁纸引擎、5 主题默认配对、同源首帧/运行时解析、真实 404 恢复与子页轻量化构建 | R01：需修复；R02：中止；R02b：需修复；**R03：通过** |
| 2 首页、文章、聊天室往返 | 通过 | 核心底座 Batch 2.2（R06 通过）+ A2（R09 通过）+ B2 与阶段 2 组合往返（R10 通过）：零误重载、单顶栏、无进度残留、无滚动争夺与换肤零断连 | R04–R05：修；**R06/R09/R10：通过** |
| 3 公共服务与站点壁纸 | 通过 | Batch A2 + P3.1（`aff714f1+e4d6119829cf`）经 R09 三端隔离实测全部闭环：公共搜索/音频服务、异步取色防过期、流萤确定性多对多壁纸与 Hero 双向联动、跨断点零偷跑 | R07：需修复；**R09：通过** |
| 4 流萤家族 | 通过 | Batch P4/P6/P7-Fix（`aff714f1+18b33e2f0609`）：彻底移除 `native-ssr`/`custom-svelte` 渲染模式分支，建立 `firefly` 家族声明与 `dev-firefly-dusk` 开发分支，同家族零重建切换与独立壁纸绑定通过 | R11：需修复；**R12：通过** |
| 5 手账四皮肤 | 通过 | Batch A2（`aff714f1+e4d6119829cf`）经 R09 实测通过：四皮肤专属部件与未来皮肤默认回退、非首页 0 Hero 图片偷跑、无缝断点、清除重复枚举与 ~500 行皮肤聊天 CSS | R07：需修复；**R09：通过** |
| 6 聊天与剩余页面 | 通过 | 聊天室 B2（R10 通过）+ B3 `:not([data-theme-family="firefly"])` 跨家族自动跟色 + A3 28+ 全站剩余页面巡检、`/chat/`&`/404/` 0 右栏图偷跑与 Waline WCAG AA 均通过 | R10：通过；**R12：通过** |
| 7 三种扩展样例 | 通过 | `dev-firefly-dusk`、`dev-macaron-matcha`、`dev-cinema-noir` 三端、暗色、`?devThemes=1/0` 隔离、零碰撞壁纸与手账三端零回归全部实测通过 | R11：需修复；**R12：通过** |
| 8 清理与整轮集成 | 通过 | 已清理 10 个确认零引用历史文件与死导出/死 CSS，更新架构定位表与手账规范，修净流萤非预设壁纸跨断点/Swup 振荡与单图对称性；全量校验全绿（20/20 单测、TS 0 错、Biome 0 错、`check:only` 452 文件 0 错 0 警告），最终冻结版本 `aff714f1+1ff1803942c7` | R13/R14：修；**R15：通过** |

## 阶段 0：冻结操作与代码基线（2026-12-31）

### 1. 总负责人核心系统清单（创建者 / 写入者 / 读者 / 清理点）

#### A. Swup 与替换容器（`@swup/astro@1.8.0` / `swup@4.9.2`）
- **配置入口**：`astro.config.mjs:962-991`（`theme: false`, `animationClass: "transition-swup-"`, `cache: true`, `preload: { hover: true, visible: false }`, `accessibility: true`, `updateHead: { awaitAssets: true, persistAssets: true, persistTags: false }`, `updateBodyClass: false`, `globalInstance: true`, `animateHistoryBrowsing: false`, `skipPopStateHandling: event.state?.url?.includes("#")`）。
- **6 个现有替换容器**：
  1. `#swup-container`（`MainGridLayout.astro:234`）：主内容区，唯一核心内容载体。
  2. `#banner-overlay-container`（`WallpaperSection.astro:690`）：流萤横幅文字/文章元信息/页面标题覆盖层，随目标页更新。
  3. `#banner-dim-container`（`WallpaperSection.astro:686`）：流萤横幅暗化层，随目标页更新。
  4. `#left-sidebar-dynamic`、`#right-sidebar-dynamic`（`SidebarColumn.astro:63`）：`data-sidebar-placeholder="true"` 永远为空的占位节点（防止 Swup 缺少容器退化整页重载）。
  5. `#floating-toc-wrapper`（`FloatingTOC.astro:27`）：文章页悬浮 TOC 服务端锚点（客户端 `TOCManager.attach()` 另在 `swup:content:replace` 100ms 后重挂）。
- **常驻实例（Swup 外）**：`#top-row`（流萤顶栏 + `#display-setting` + `#theme-mode-panel`）、`#wallpaper-wrapper`、`#left-sidebar-wrapper` / `#right-sidebar-static`、`Footer.astro`、`#nav-menu-panel`、`#chat-modal-layer`、`MusicManager.astro`（单 `<audio>` + `window.__fireflyMusic`）、`BrowserChrome.astro`、`MacaronSvgDefs.astro`，以及 5 大 `ThemeChromeSlot.svelte`（`#theme-hero-top`、`#theme-chrome-top`、`#theme-rail-left`、`#theme-rail-right`、`#theme-chrome-bottom`——其中 `MacaronSearchModal` 和 `Toast` 当前错挂在 `bottom` 槽位，进 `/chat/` 时随 `bottom` 被隐藏）。
- **Swup 钩子写入/清理**：`src/utils/swup-transitions.ts`（`visit:start` 设 `visit.animation.wait = true`、WAAPI 进度条；`animation:out:start` 离场/FLIP；`before content:replace` 采滚动快照；`content:replace` 同步聊天状态/主题路由/滚顶/入场；`visit:abort` 取消滚顶；`page:view` 同步流萤网格与评论事件；`visit:end` 结束进度条）。

#### B. 首帧脚本、存储键与全局事件
- **首帧内联脚本**：
  1. `HomeThemeInit.astro`：解析 `?theme=` → `lengxi-home-theme` → 默认 `macaron-journal`（尚不支持旧 `native` 别名），同步 `data-home-theme`/`data-site-theme`/`data-theme-family`/`data-theme-skin`/`data-home-theme-active`/`data-theme-layout`/`data-theme-chrome`/`data-macaron-variant`/`data-mj-is-home`/`data-macaron-accent`/`data-hero-wp`/`data-mj-sfx`。
  2. `Layout.astro:391-716`：解析 `theme`（明暗）→ `html.dark` + `data-theme`（Expressive Code）；若 `/chat/` 则解析 `fireflyChatThemePreset` / `fireflyChatAppearance` 写 15+ 个 `data-chat-*` / `--chat-*` 并越权写 `--hue`；否则解析 `themeHueMode`/`customHue`/`hue`/随机壁纸预设色相；随后写 `overlayCardOpacity`/`fullscreenLayout`/`wallpaperMode`/`wavesEnabled`/`gradientEnabled`/`bannerTitleEnabled`；body 内联脚本写 `wallpaper-transparent`/`enable-card-border`/`card-follow-theme-hue`。
- **核心存储键**：`lengxi-home-theme`、`theme`、`lengxi-macaron-accent`、`lengxi-zakka-sfx`、`lengxi-hero-wallpaper-v2`、`lengxi-hero-stickers-curated-v6`、`lengxi-macaron-motion-prefs-v2`、`hue`/`customHue`/`themeHueMode`/`wallpaperHuePresets`/`extractedWallpaperHues`、`wallpaperMode`/`fullscreenLayout`/`bannerCarouselEnabled`/`overlayOpacity`/`overlayBlur`/`overlayCardOpacity`、`music-player-volume`、`fireflyChatThemePreset`/`fireflyChatLayoutPreset`/`fireflyChatAppearance`/`chat_input_draft:${roomId}`。
- **跨岛单例符号**：`Symbol.for("lengxi.themeRuntime.v2")`、`Symbol.for("lengxi.shellDataStore.v2")`、`Symbol.for("lengxi.musicBridge.v2")`、`window.__fireflyMusic`。
- **页面与豁免路由（全量盘点）**：
  - 首页与分页：`/[...page].astro`（`/`、`/2/` 等，排除 `/404`）→ `three-col` + Hero
  - 工作区：`/chat/` → `workspace`（桌面仅留唯一顶栏，手机收起外层顶栏）
  - 单栏页：`/404/` → `single`
  - 豁免路由（不套自定义壳层）：`/console/`、`/admin/*`（`friends-audit` 301 `/console/`、`wallpaper-theme` 仅开发可用）、`/dynamic/comments/`（iframe 嵌入页，独立 `Layout.astro`）、`/analytics/`（301 `/stats/`）
  - 其余全站普通博客页（均走 `MainGridLayout` + `pages-bundle.css` 首屏预收口）：`/posts/[...slug]/`、`/archive/`、`/about/`、`/friends/`、`/guestbook/`、`/fcircle/`、`/dynamic/`、`/dynamic/[slug]/`、`/gallery/`、`/gallery/[album]/`、`/projects/`、`/projects/[slug]/`、`/categories/`、`/tags/`、`/series/`、`/timeline/`、`/changelog/`、`/devices/`、`/booknav/`、`/sponsor/`、`/stats/`、`/search/`、`/bangumi/`、`/bilibili/`、`/myanimelist/`、`/vndb/`、`/steam/`、`/rss/`、`/atom/`。

### 2. 实现代理 A（家族与控件）阶段 0 基线要点
- **隔离实测环境**：`isolatedContext="phase0-agent-a"`，`1440×900` / `1024×800` / `390×844 (dpr=2, mobile, touch)`，已关闭测试标签页。
- **已核实差异与保护项**：
  - 搜索：流萤为 Pagefind 全文正文（Dev Mock，无 `Ctrl+K`），手账为内存元数据/项目/快捷页模态搜索（含 `Ctrl+K`、焦点陷阱、子页懒拉 `/api/allPostMeta.json`），且手账弹窗错挂在 `bottom` 槽位。
  - 分页：流萤为 Astro 路由分页（`postsPerPage=10`，`/2/`，后退精准恢复 `scrollY=2765`）；手账为前端本地 `$state` 分页（`PAGE_SIZE=6`，点 `"2"` 不改 URL，后退重置回第 1 页，直达 `/2/` 落第 2 页）。
  - 音乐与换肤：全文档唯一 `<audio>`，手账四皮肤同族热换肤与跨族切流萤音频 100% 连续无中断。
  - 侧栏与三端：手账桌面双侧栏锁底 `bottom=880px`（`vh-20`）且随页脚上推，平板左栏锁底+右栏双列下折，手机正文置顶；流萤平板双侧栏合左单列，手机正文置顶+底部独立侧栏。
  - 四套手账皮肤各自专属视觉部件与全部杂货铺交互（56 贴纸、5 邮戳、拍立得/格纹/舷窗/VHS 头像板、黑胶/八音盒/磁带随身听/HI-FI 磁带机、经典/草莓/波子瓶/星芒铃、草莓专属店员池、小票红章、御神签、手写签名、轻音效）已完整登记为必保项。
  - 无引用历史文件登记（留待阶段 8 清理）：`kit/*.svelte`（7 个）、`MacaronPageShell.svelte`、`ThemePageHost.svelte`、`pickRandomFooterMascots()`。
  - 基线已知告警：流萤手机抽屉点击链接关闭时出现 WAI-ARIA `aria-hidden` 焦点告警。

### 3. 实现代理 B（聊天工作区）阶段 0 基线要点
- **隔离实测环境**：`isolatedContext="phase0-agent-b"`，`/chat/?mock=1` 及站内只读进出真实 `/chat/`，`1440×900` / `1024×800` / `390×844`，已关闭测试标签页，未向真实聊天室发消息/点歌/上传。
- **已核实越权耦合点**：
  - `ChatApp.svelte:269` 挂载时越权调 `applyHomeThemeToDocument`；
  - `chatAppearance.ts:436-441` 与 `Layout.astro:535-540` 越权写站点根 `--hue`；`swup-transitions.ts` 反向导入 `chatAppearance.ts`；
  - `ChatWindowHeader.svelte` / `windowHelpers.ts` 模拟点击被隐藏的流萤顶栏按钮 `#display-settings-switch`/`#scheme-switch`/`#nav-menu-switch` 并篡改旧面板 `dataset`；
  - `ChatModal.svelte:28-31` 仅设 `top-row`/`chat-page` 为 `inert`，遗漏手账 `#theme-chrome-top`；
  - `chatEngine.svelte.ts:3935` 直调 `window.__fireflyMusic?.stop?.()`；
  - 聊天配色在 `theme-skins.css`（160 行 `zakka-paper`）与 3 套皮肤 `skin.css`（约 490 行）中重复硬编码，且 `ocean-soda` 漏了 `#chat-modal-layer`；
  - 桌面手账家族当前无聊天局部外观设置入口。
- **已核实基线状态**：五主题 + 亮暗切换期间 `ChatApp` 与引擎零重建（`stageSameRef === true`），双房间草稿与内存线程草稿互不覆盖，IME 组合态 Enter 不误发，历史滚动位保留，站内往返 100% Swup 无整页刷新、进度条不等待 WebSocket、退出清理无残留。
- **阶段 0 挂起未验项**：真机 iOS Safari 软键盘 / PWA standalone / 真实安全区、Android 真机键盘、生产构建 Pagefind 全文索引、隔离真实 WebSocket 握手与断连指标、慢网/离线组件失败重试。

## 阶段 1：统一主题和页面定义（Batch 1.1 → R01 → Batch 1.2 / 1.3）

### Batch 1.3 最终修复与灵活 M:N 壁纸模型升级（冻结版本 `aff714f1+6f3e2273490f`）
- **作者与文件范围（22 个代码/测试文件 + `docs/site-architecture.md` 同步）**：
  - 新增中立契约与核心：`src/themes/contracts/{page,theme,index}.ts`、`src/themes/wallpaperBinding.ts`、`src/themes/registry.ts`、`src/core/{pageDescriptor,themeResolver}.ts`、`tests/refactor/{theme-resolution,architecture-guard}.test.ts`。
  - 更新核心接入：`package.json`（只读 `test:refactor` 脚本）、`src/components/home-themes/{contract,routes,registry,state}.ts`、`HomeThemeInit.astro`、`SiteStyleSwitcher.svelte`、`HomeThemeHost.svelte`、`services/themeRuntime.svelte.ts`、`macaron/buildShellData.ts`、`src/layouts/{Layout,MainGridLayout}.astro`、`src/pages/404.astro`。
- **R01 问题修复与用户新需求落地**：
  1. **灵活 M:N 主题↔壁纸模型与校验**：按用户拍板支持单主题单图、单主题多图与多主题共享同图（`ThemeWallpaperConfig`）；`wallpaperBinding.ts` 阻断非法 `desktopSrc`、重复 `asset.id` 与缺失资产进入有效映射，提供 `resolveWallpaperSelectionAction`（同主题内切图 vs 跨主题切图 vs 多主题共享歧义提示）、`buildWallpaperReverseLookupRecord`（正式 ID 优先于 legacyId）与共享常量 `LEGACY_HERO_WALLPAPER_DEFAULT_IDS`；为 5 套公开主题按配色各分配 1 张 `public/wallpapers/` 真实存在的桌面/手机裁切壁纸。
  2. **真实 404 与 `/0/` 首帧一致**：`pageDescriptor.ts` 与 `HomeThemeInit.astro` 统一分页正则为 `^/(?!404$)[1-9]\d*$`（排除 `/0/`）并支持 `/404.html`；`404.astro` → `MainGridLayout.astro` → `Layout.astro` 显式声明 `pageKind="not-found"`、`pageLayout="single"` 并同步至 `#swup-container`，首帧与运行时优先尊重显式声明，确保任意不存在 URL（如 `/non-existent-route/`、`/99999/`）均正确走 `not-found` + `single` 且不误显首页 Hero。
  3. **异步换肤原子提交与回滚**：`state.ts` 的 `switchHomeThemeSmoothly` 先递增 `themeTransitionSeq` 取消在途旧切换再判幂等，并严格校验所有必需皮肤/主体/壳数据返回值，任一失败即中止返回 `false`、保留旧界面与旧 `localStorage`；`SiteStyleSwitcher.svelte` 失败时弹出提示并同步回真实 `activeTheme`。
  4. **同源细节修整**：`PageDescriptor` 增加 `isAdapted` 字段；`buildThemeCatalogCss` 的 `surfaceRules` 追加 `:not([data-chat-page])` 保护聊天边缘色；`buildShellData.ts` 并行拉取项目列表消除串行查询；`themeResolver.ts` 移除兜底硬编码皮肤字符串并补全 `architecture-guard.test.ts` 守卫列表。
- **自动检查与只读校验结果（全部通过）**：
  - `pnpm test:refactor`：13/13 通过（0 fail，纯只读）
  - `pnpm type-check`：0 errors（`--isolatedDeclarations`）
  - `pnpm exec biome check ./src/themes ./src/core ./src/components/home-themes ./src/layouts ./src/pages/404.astro ./tests/refactor`：86 files, 0 errors, 0 warnings
  - `pnpm check:only`：444 files, 0 errors, 0 warnings, 19 hints（与基线持平）
- **待 R02 独立复验**：本地 `http://localhost:4321` 已在线，已派发全新独立审查者 R02 执行代码复验与隔离后台 Chrome 三端真实点击验收。

## 独立审查流水

| 批次及版本 | 作者 | 审查实例与模型 | 初审 / 修复复验 / 集成 | 证据、问题与结论 | 后续批次 |
| --- | --- | --- | --- | --- | --- |
| 阶段 1 · Batch 1.3 (`aff714f1+6f3e2273490f`) | 总负责人 | R02 (`rev-c6e0abd0`) · Gemini Neon (XHigh) | 修复复验（中止） | **结论：未验（启动中止）**。远端 API 偶发 `TLS handshake timeout` 未能开始执行，已销毁实例并另开 R02b 替代。 | R02b |
| 阶段 1 · Batch 1.3 (`aff714f1+6f3e2273490f`) | 总负责人 | R02b (`rev-a5c12dd2`) · Gemini Neon (XHigh) | 修复复验 | **结论：需修复**。完成三端（`1440×900`、`1024/970/950×800`、`390×844` 模拟）真实点击实测（15/15 壁纸 HTTP 200，T1–T4/T7/T9–T13 通过）；捕获：① P0：`readDeclaredPageHintFromDom` 在 `#swup-container` 无属性时回落读 `<html>` 残留，导致从 404 经 Swup 返回首页/子页锁死 `not-found`/`single`；② P1：`registry.ts` 将旧 Hero 键错误映射至其他主题新图且提前启用旧壁纸迁移，导致干净手账点圆点刷新突变主题；③ P2：`loadThemeComponent` 忽略 `skinPromise` 的 `null` 返回；④ P3：流萤侧失败 Toast 不可见且未区分取消与失败。 | Batch 1.4 修复 + R03 复验 |
| 阶段 1 · Batch 1.4 (`aff714f1+a674b07d8f8c`) | 总负责人 | R03 (`rev-1f8fbdb3`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。在 `isolatedContext="review-R03-phase1"` 复验原 P0（`/non-existent-route-r03/` 与 `/99999/` 经 Swup 点「返回首页」/「项目」恢复 `home`/`three-col`/Hero/双侧栏，popstate 回退正确）、原 P1（干净手账点 4 个 Hero 圆点逐一 F5 刷新保持 `macaron-journal`，15/15 壁纸 HTTP 200）、原 P2/P3（流萤冷启动模拟 `/api/theme-shell.json` 500 零污染且亮/暗 `.switcher-error-toast` 可见，恢复后正常切入）及三端相邻路径全部通过；无新增回归。 | 阶段 2（Batch 2.0） |
| 阶段 2 · Batch 2.0 (`aff714f1+eca8a1148146`) | 总负责人 | R04 (`rev-6c977098`) · Gemini Neon (XHigh) | 初审 | **结论：需修复**。完成三端真实点击验收：`/chat/?mock=1` 顶栏搜索与 `Ctrl+K` 独立弹出、流萤手机抽屉 `aria-hidden` 告警清零、首页↔分页↔长文↔聊天室三端往返与锁底全部通过；捕获：① P1：手账弹 Toast 后 2.9s 内切回流萤因 `themeRuntime` 清理定时器未清 `toastMessage` 导致永久滞留；② P1：`Navbar.astro` 重复 click-outside 不感知 `panelDynamicTriggers` 会与 `siteActions.openSettings` 冲突；③ P2：手机聊天打开 `#display-setting` 焦点落回 `BODY` 时按 `Esc` 不关闭；④ P2：`BrowserChrome` 探针博客页未采手账皮肤底色、`#display-setting` Portal 后聊天室背景与桌面右缘偏离及 `SiteOverlayHost` 定位防御缺口。 | Batch 2.1 修复 + R05 复验 |
| 阶段 2 · Batch 2.1 (`aff714f1+16d554bf0cb6`) | 总负责人 | R05 (`rev-84c9a402`) · Gemini Neon (XHigh) | 修复复验 | **结论：需修复**。R04 #1（Toast 2.9s 正常消退）、#3（手机聊天未点面板内按 `Esc` 关闭并归还焦点）、#4a/4b（5 主题亮暗 `theme-color`、手机聊天实底、流萤桌面右缘对齐）及三端抽检全部通过；捕获：① P1（R04 #2 未闭环）：Svelte 5 `onclick` 采用 `document` 级委托，在 `document` 分发期间追加 `document` 监听不触发，导致菜单项直调 `siteActions.openSettings({ triggerEl })` 仍被同 tick 秒关；② P3：桌面流萤 `/chat/?mock=1` 下 `#display-setting` 的 `top: 3.75rem` 轻压 72px 顶栏 12px。 | Batch 2.2 修复 + R06 复验 |
| 阶段 2 · Batch 2.2 (`aff714f1+a814fed301d0`) | 总负责人 | R06 (`rev-bc66ccba`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。真实 Svelte 5 委托销毁菜单项同步直调 `siteActions.openSettings({ triggerEl })` 在手账/流萤/手机 `/chat/?mock=1` 及竞态压测中 100% 保持打开且点外/`Esc` 正常关闭归还焦点；桌面流萤 `/chat/?mock=1` `#display-setting` `top: 72px >= navBottom: 72px` 不压顶栏且聊天室实底正确；Toast 自动消退、`/chat/?mock=1` 顶栏搜索/`Ctrl+K`、流萤抽屉 0 告警、三端 Swup 往返与锁底全部通过。 | 并行启动 A（Batch A1）与 B（Batch B1） |
| 阶段 3/5 · Batch A1 + P3 (`aff714f1+069928bf6711`) | A + 总负责人 | R07 (`rev-369a062a`) · Gemini Neon (XHigh) | 初审 | **结论：需修复**。Hero 5 圆点切换、移动裁切、失败底色回退、未来皮肤默认回退、无缝断点与流萤顶栏点外关闭均通过；捕获：① P1：`WallpaperSection.astro` `onBreakpointChange` 缺 `data-home-theme-active` 门控导致手账缩窄跨 1024px 偷跑流萤壁纸，且 dev SSR 缓存未重载导致热切流萤未命中绑定图；② P1：`ZakkaGrandHero.svelte` 在非首页子页与 `/chat/` 偷跑 `fetchpriority="high"` 大壁纸；③ P1：`Navbar.astro` 存在既有乱码注释；④ P2：`MacaronSearchModal.svelte` 尚未迁入 `src/services/searchService.ts`。 | Batch A2 + P3.1 修复 + R09 复验 |
| 阶段 2/6 · Batch B1 (`aff714f1+49b615ec8afd`) | B | R08 (`rev-4a229303`) · Gemini Neon (XHigh) | 初审 | **结论：需修复**。5 主题 × 亮暗 10 组配色、`ChatApp`/引擎零重建、草稿/IME/滚动连续性、`ChatModal` 7 处 `inert` 同步、手机/平板 `siteActions` 入口与站内只读进出真实 `/chat/` 全部通过；捕获：① P1：`BrowserChrome.astro` 仅比对 `--hue` 未监听 `--chat-hue`，导致流萤调聊天色相滑块时 `meta[name="theme-color"]` 滞留旧值；② P1：切 `default ↔ focus` 替换 Shell 组件触发卸载重建，丢失历史滚动位与 `#chat-desktop-appearance-trigger` 焦点归还；③ P2/P3：`layout.css` 仍用 `data-home-theme-active`、`chat.astro` 看门狗补听 `unhandledrejection`、手账下设置面板色相滑块提示。 | Batch B2 + BrowserChrome 修复 + R10 复验 |
| 阶段 3/5 · Batch A2 + P3.1 (`aff714f1+e4d6119829cf`) | A + 总负责人 | R09 (`rev-0017e5a9`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。在 3 个独立隔离上下文完成三端实测：跨 1024px 断点流萤图严格为 `0`、桌面与手机不刷新原地热切流萤立即命中绑定图（`wallhaven-7jx92e.webp` / `miku-heart.webp`）、干净直达 `/archive/` 与 `/chat/?mock=1` 均 0 条 Hero 壁纸与贴纸请求、Swup 回 `/` 即时挂载无水合告警、`MacaronSearchModal` 正式走 `searchService.ts`、`Navbar.astro` 0 乱码注释、四皮肤与未来皮肤回退及 959/960px 断点均通过。 | 派 R10 复验 Batch B2 |
| 阶段 2/6 · Batch B2 + 集成 (`aff714f1+6a3480bf96c0`) | B + 总负责人 | R10 (`rev-3bcb34c8`) · Gemini Neon (XHigh) | 修复复验 / 阶段集成 | **结论：通过**。R08 全部问题闭环：切 `default ↔ focus` 三处 DOM 引用全等、`scrollTop=120` 零跳底、`Esc` 焦点精确归还 `#chat-desktop-appearance-trigger`；流萤暗色调 `#colorSlider` 实时更新 `meta[name="theme-color"]`（`#131c19 → #181920`）且站点 `--hue` 零污染；非流萤隐藏无效滑块并提示跟随全站主题；`ChatModal` 7 处 `inert`、手机/平板断点与阶段 2 全路径 Swup 往返全部通过。 | 阶段 4 + 阶段 7 |
| 阶段 4/6/7 · Batch P4/P6/P7 (`aff714f1+b0fc0955edcf`) | 总负责人 + A + B | R11 (`rev-2df25bca`) · Gemini Neon (XHigh) | 初审 | **结论：需修复**。阶段 4 同流萤家族零重建切换、阶段 6 右栏在 `/chat/` 与 `/404/` 0 图偷跑、Waline 按钮 WCAG AA 对比度（≥5.76:1）、10 个冷门/特殊/豁免页三端实测、B3 聊天跨家族泛化及无 `?devThemes=1` 时默认仅 5 主题均通过；捕获：① P1：开发样例共享 `firefly-breeze`/`sakura-slope` 且 `selectSiteWallpaper` 无条件含 dev 目录，破坏正式 Hero 圆点切换；② P1：`ZakkaGrandHero.svelte` 查 `PUBLIC_THEME_DECLARATIONS` 致 `dev-macaron-matcha` Hero 无图且圆点不同步；③ P1：`dev-cinema-noir` 平板单栏被 `isolation.css` 未限定 `[data-theme-family="macaron"]` 的网格规则劫持右移 307px；④ P2：`CinemaTopbar.svelte` 在 390px 横向溢出 18px 且无移动端导航入口。 | Batch P4/P6/P7-Fix + A4 修复 + R12 复验 |
| 阶段 4/6/7 · Batch P4/P6/P7-Fix (`aff714f1+18b33e2f0609`) | 总负责人 + A | R12 (`rev-29b1ed8c`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。在 `isolatedContext="review-R12-p467-reverify"` 完成三端及 `960/959px` 断点复验：原 R11 #1（无/有 `?devThemes=1` 下 5 枚正式 Hero 圆点无歧义切换）、#2（`dev-macaron-matcha` 桌面/手机真实壁纸 + 双图圆点原地切图 + 7 处默认部件自动回退 + `/chat/?mock=1` 自动跟色）、#3（`dev-cinema-noir` 桌面/平板 1024px/960px/959px/390px 全路由居中 `diff=0` 且手账三端零回归）、#4（`CinemaTopbar` 390px 0 溢出 + 展开/收起/`Esc`/Swup 软切换/搜索）、`?devThemes=0` 立即归位默认 5 主题及同流萤家族零重建、`/chat/`&`/404/` 0 偷跑全部通过。 | 阶段 8（Batch P8 + R13 整轮集成审查） |
| 阶段 8 · 最终整轮集成 (`aff714f1+d4c3fb46c91a`) | 总负责人 + A + B | R13 (`rev-dc6d9f22`) · Gemini Neon (XHigh) | 整轮集成初审 | **结论：需修复**。5 套公开主题 × 亮暗 × 三端（含 1200/1199/1025/960/955px 断点与 390px 模拟）、Swup 软切换、长文双栏锁底/页脚上推/换肤保锚点、音频连续、`/chat/?mock=1` 全浮层与 7 处 `inert`、真实 `/chat/` 只读进出、404 恢复、豁免页、阶段 8 清理验证均 **0 P0 / 0 P1 通过**；捕获：① P2：`WallpaperSection.astro` 首次跨族切入 `dev-firefly-dusk` 及跨 1024px 断点未对非预设 `<template>` 绑定图执行 `src` 覆写；② P3：`design-macaron-zakka-journal.md` 仍残余已删 `kit/*.svelte` 文案与本页分工表残余 `ThemePageHost.svelte`。另记只读代理工具集无终端权限故未亲自复跑 `pnpm test:refactor` 与 `git status`。 | Batch P8-Fix + R14 最终集成复验 |
| 阶段 8 · Batch P8-Fix (`aff714f1+78e53a0e387c`) | 总负责人 | R14 (`rev-5229c230`) · Gemini Neon (XHigh) | 最终集成复验 | **结论：需修复**。首切 `dev-firefly-dusk` 命中 `miku-love-letter.webp`（0 浪费请求）、缩窄至 900/390px 命中 `yanno-chan.webp`、文档清理与三端相邻核心回归全通过；捕获：① P2：`findSlideIndexBySrc` 扫描被覆写的 `data-wallpaper-src` 导致二次 `syncBoundThemeWallpaper`（拉回 1440px 或 Swup 软切页）误走无 `overrideSrc` 分支还原为 `genshin-klee-nahida-dining.webp` 并振荡；② P3：单图分支 `initBannerSingle` `materialize` 对称性及本页 L17 分工目录残余 `kit`。 | Batch P8-Fix2 + R15 最终集成复验 |
| 阶段 8 · Batch P8-Fix2 (`aff714f1+1ff1803942c7`) | 总负责人 | R15 (`rev-ef21603e`) · Gemini Neon (XHigh) | 最终集成复验 | **结论：通过**。**0 新增回归、0 阻断缺陷**。在 `isolatedContext="review-R15-final-reverify"` 完成完整复验：首切 `dev-firefly-dusk` 命中 `miku-love-letter.webp`（`nw=3094`，0 条 `genshin-klee-nahida-dining.webp` 请求）；两轮无重载跨 1024px 来回（`1440→900→390→1440→900→1440`）精准互切 `yanno-chan.webp` / `miku-love-letter.webp` 零还原；连续 4 次 Swup 软切页（`/`→`/projects/`→`/`→`/archive/`→`/`）保持同一文档与目标图 0 振荡；同流萤家族 `dev-firefly-dusk ↔ classic-firefly` DOM 全等互切并精准还原 `wallhaven-7jx92e.webp`；`/?devThemes=0` 归位默认 5 套主题；单图分支 `materialize(slot, high, overrideSrc)` 对称性、状态文档清理及三端相邻回归抽检全通过。 | 外部独立架构终审（需修复，见 `site-refactor-independent-review.md`） |
| 整改批次 1 · Batch R2-1 (`aff714f1+9aae9b7dc7d5`) | 总负责人 | R16 (`rev-502624f0`) · Gemini Neon (XHigh) | 架构初审（中止） | **结论：未验（传输中止）**。运行约 5 分钟后遭遇远端 API 偶发 `HTTP 404` 传输异常中止，已销毁实例、关闭残留隔离页 `pageId=2` 并另开 R16b 独立重审。 | R16b |
| 整改批次 1 · Batch R2-1 (`aff714f1+9aae9b7dc7d5`) | 总负责人 | R16b (`rev-1e82ed6f`) · Gemini Neon (XHigh) | 架构初审 | **结论：需修复**。确认中立契约迁出、`usesPersistentChrome` 清零、`resolvePresentation` 接入首帧/运行时/槽位/首页宿主及零硬编码 `"cinema"` 方向成立；精准捕获：① P1-1：`buildFamilyPresentationTable` 仅 7 个原型键丢失 `PageKind`（`post`/`archive`/`subpage`）区分；② P1-2：常驻外壳基础网格锁死在 `[data-theme-family="macaron"]` 且 `GenericPersistentChrome` 缺侧栏回退，第 4 未知家族无法真实落地；③ P1-3：`assembly.ts`/`themes/registry.ts` 顶层静态导入 `dev/assembly.ts` 导致干净 `/archive/` 已请求 `Cinema*.svelte` 样式表且存在生产泄漏风险；④ P2-1：空壳 `registerAllRetainedSkins.ts` 与冗余 `PUBLIC_SKIN_BUNDLES`、`macaronSkinRegistry` 未处置；⑤ P2-2：非手账直达闪占位壳与 `?devThemes=0&theme=dev-*` 冲突。另记本地 4321 dev 存在 Vite 504 阻断 Swup 与 `ChatApp` 水合。 | Batch R2-1-A（A 独占）+ Batch R2-1-Fix（总负责人） |
| 整改批次 1 · Batch R2-1-A (`aff714f1+d9ec1ed4c154`) | A | R17 (`rev-f382406c`) · Gemini Neon (XHigh) | 作者独立初审 | **结论：通过**。4 个 `Macaron*.svelte` 确认清除死副作用导入 `registerAllRetainedSkins`，`isolation.css` 已将 `.classic-home-content` 独立为 `[data-theme-home-feed="custom"]` 且将 `#main-grid` 块重置收口至手账家族；三端（`1440`/`1024`/`960`/`959`/`390` 模拟）与草莓/流萤/影院实测 0 回归，仅附 1 条 P3 平板 16px 行高间隙提示交由总负责人中立宿主网格一并处理。 | Batch R2-1-Fix + R18 复验 |
| 整改批次 1 · Batch R2-1-Fix (`aff714f1+85c2ad916c4d`) | 总负责人 | R18 (`rev-39d80eb5`) · Gemini Neon (XHigh) | 修复复验 | **结论：需修复**。原 R16b P1-1（`PageKind × SiteLayoutMode` 35 键全矩阵表）与 R17 P3（`cinema` 平板 1024px `heightDiff=0` 消除 16px 空隙）均通过；捕获：① P0-1：`runtimeRegistry.ts` 写 `typeof import.meta.glob === "function"` 在浏览器恒假致开发主题全面瘫痪且 SSR/Client 脑裂；② P1-1：字面 `import("./loaders")` 被 Astro `crawlGraph` 穿透导致干净 `/` 与 `/archive/` 仍泄漏 3 条 `Cinema*.svelte` 样式表且 `import.meta.env?.DEV` 妨碍摇树；③ P1-2：`state.ts` 未拦截 `?devThemes=0&theme=dev-*`；④ P1-3：非首页直达 `shellDataStore.data === null` 致 `GenericPersistentChrome` 左右侧栏空白；⑤ P3-1：`host-persistent-grid.css` `<960px` 下 `two-col-left`/`two-col-right` 残留空轨道 `row-gap`。 | Batch R2-1-Fix2 + R19 复验 |
| 整改批次 1 · Batch R2-1-Fix2 (`aff714f1+e0bce59a06b0`) | 总负责人 | R19 (`rev-1c951064`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。`devThemesVirtualPlugin()` 编译期剥离 + 运行期动态加载使干净 `/` 与 `/archive/` 实测 **0 条** `Cinema*.svelte` 及 dev CSS 泄漏；`?devThemes=1` 8 套主题与 `dev-cinema-noir`/`dev-firefly-dusk`/`dev-macaron-matcha` 点击/F5 刷新 100% SSR ⇄ Client 一致（无 16px 空隙）；`?devThemes=0&theme=dev-cinema-noir` 首帧与客户端同源拦截归位 5 套；非首页直达侧栏透传与 `<960px` 轨道收紧通过；Swup 软切换（`/`→`/archive/`→`/chat/?mock=1`→`/`→`/non-existent-r19/`→`/`）全部恢复无重载（附 1 条 P3 瞬态 ≤0.1ms 微任务优化观察，留批次 3 顺手收口）。 | 批次 2（A 承接 A3，B 承接 B3） |
| 整改批次 2 · Batch R2-A1 (`aff714f1+6f480007ab90`) | A | R20 (`rev-938296e8`) · Gemini Neon (XHigh) | 作者独立初审 | **结论：需修复**。A3 单部件独立覆盖、6 处组件迁至 `data-part-slot`/`data-part-variant`、清除 `isolation.css` 皮肤枚举与重复 `/chat/` 外壳、清除 `flagship.css` 旧 `data-macaron-variant` 及 5 套手账皮肤三端实测均通过；捕获：① P1：`tokens.css` 遗漏 `--site-accent-solid: var(--mj-accent-solid)` 致柠檬强调色下 `/chat/?mock=1` 发送按钮对比度仅 `2.07:1`（FAIL）；② P2：`macaronSkinRegistry` 与 `registry.ts` 双写部件表，应改为从单一声明源派生；③ P3：`heroDoilies` 无实际 DOM 消费者。 | Batch R2-A2 + R22 复验 |
| 整改批次 2 · Batch R2-B1 (`aff714f1+d2720074c9e1`) | B | R21 (`rev-9cf5ffb0`) · Gemini Neon (XHigh) | 作者独立初审 | **结论：通过**。**0 阻断缺陷、0 新增回归**。全 `src/styles/pages/chat/` 确认 0 处 `--mj-*` / `--ui-panel-bg`；`layout.css` 外层宿主重置彻底清空并由 `host-workspace.css` 无缝承接；新增纯净 `chatPreferences.ts` 并由 `chatTheme.svelte.ts` 单一消费；三端及 `767/768px` 断点实测手账/汽水/流萤/影院（`dev-cinema-noir` 中立 `--site-*` 直接跟色）及 `glass`/`minimal`/`focus` 零重建、草稿/滚动/焦点连续性全部通过。 | 批次 2 集成（总负责人接线 `DisplaySettingsIntegrated` & `Layout`） |
| 整改批次 2 · Batch R2-A2 (`aff714f1+639237fec013`) | A | R22 (`rev-25c736b6`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。原 R20 全部 3 项闭环：`tokens.css` 补全 `--site-accent-solid` 后 5 色强调色 × 亮暗及衍生皮肤发送按钮对比度均达 WCAG AA（柠檬亮色 `8.75:1` / 暗色 `11.73:1`）；`macaronSkinRegistry.svelte.ts` 单源读取运行时目录 `visualParts` 且 0 循环依赖；移除无消费者 `heroDoilies`；三端及 `960/959px` 断点、按铃店员池与 Swup 软切换均零回归。 | 批次 2 集成（Batch R2-2-Int + R23b 集成审查） |
| 整改批次 2 · Batch R2-2-Int (`aff714f1+2b02375f9e7c`) | 总负责人（阶段集成） | R23 (`rev-904ffc03`) · Gemini Neon (XHigh) | 阶段集成（中止） | **结论：未验（传输中止）**。遭遇远端 API 偶发 `HTTP 404` 传输中断，已销毁实例、关闭残留隔离测试页 `pageId=21` 并另开全新独立代理 R23b 重审。 | R23b |
| 整改批次 2 · Batch R2-2-Int (`aff714f1+2b02375f9e7c`) | 总负责人（阶段集成） | R23b (`rev-011bfcf5`) · Gemini Neon (XHigh) | 阶段集成初审 | **结论：需修复**。B3 偏好唯一写入源、`Layout.astro` 首帧写入 `data-chat-layout="focus"` 防闪、`heroDoilies` 清零、`cinema` 中立 `--site-*` 对比度（`5.22:1`/`7.19:1`）及双家族三端 Swup 软切往返全部通过；捕获：① P2：冷启动/F5 刷新异步皮肤（如 `dev-cinema-noir`）时 `BrowserChrome.astro` 早于异步 `cinema.css` 注入采色导致 `meta[name="theme-color"]` 滞留手账底色（且 `attributeFilter` 建议补 `data-theme-chrome`）；② P1 核验项：`DisplaySettingsIntegrated.svelte` `ChatWallpaperItem` 导入核查；③ P3：`responsive.css` 留有移动端宿主规则。 | Batch R2-2-Int-Fix + R24 集成复验 |
| 整改批次 2 · Batch R2-2-Int-Fix (`aff714f1+a284f5e3a207`) | 总负责人（阶段集成） | R24 (`rev-4c9b1e22`) · Gemini Neon (XHigh) | 阶段集成复验 | **结论：需修复**。原 R23b P1（`ChatWallpaperItem` 导入）与 `/chat/?mock=1` 三端 `glass`/`focus` F5 首帧及 Swup 软切均通过；捕获运行态缓存问题：长驻 `pnpm dev` 对 `BrowserChrome.astro?astro&type=script` 返回旧缓存脚本，导致 `lengxi:theme-skin-loaded` 监听与 `data-theme-chrome` 未生效，4 组冷启动/F5 `theme-color` 实测滞留手账底色。 | Batch R2-2-Int-Fix2（抽离 `src/core/browserChrome.ts`）+ R25 集成复验 |
| 整改批次 2 · Batch R2-2-Int-Fix2 (`aff714f1+3b91d9019de7`) | 总负责人（阶段集成） | R25 (`rev-5b742194`) · Gemini Neon (XHigh) | 阶段集成复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。抽离纯净 `src/core/browserChrome.ts` 并经 `layout-init.ts` 幂等接入后，`probeCount === 1`，4 组冷启动/F5 `meta[name="theme-color"]` 全部精准同步（`dev-cinema-noir` 亮 `#f4f1ea`/暗 `#0f1014`、`dev-macaron-matcha` 暗 `#121b16`/亮 `#f0f5ee`、`?devThemes=0` 归位 `#f6efe4` + 5 套公开主题），三端及 `959px` 断点 `/chat/?mock=1` 与 Swup 软切回 `/` 全通过。 | 批次 3A（B1 单一选择真源与切页提交检查） |
| 整改批次 3A · Batch 3A (`aff714f1+05b7ce3fe7a4`) | 总负责人 | R26 (`rev-008874b1`) · Gemini Neon (XHigh) | 架构初审 | **结论：需修复**。常规三端长文换肤、R19 P3（`dev-cinema-noir` 热切与冷刷新 `GenericPersistentChrome` 挂载严格为 `0`）与隐私模式切肤进 `/archive/`/`/chat/?mock=1` 均通过；深度边界实测捕获：① P1-1：同帧早退递增 `intentSeq` 致 `html.is-theme-switching` 永久残留瘫痪流萤滚动；② P1-2：隐私模式离开 `/chat/` 时 `setting-utils.ts:setHue` 无 `try/catch` 抛 `QuotaExceededError` 中断 `content:replace`；③ P1-3：跨页在途换肤将 `await` 前旧页 `scrollOwner`/`preservesPageInstance` 覆写传给 `setHomeTheme` 误删流萤首页 `body.is-home`；④ P2-1：`/dynamic/comments/` iframe 监听 `storage` 事件因优先读旧文档 `data-site-theme` 未跟随同步；⑤ P3-1：`selection-store.test.ts` 扩充覆盖。 | Batch 3A-Fix + R27 复验 |
| 整改批次 3A · Batch 3A-Fix (`aff714f1+c13d0a352082`) | 总负责人 | R27 (`rev-5c3fc780`) · Gemini Neon (XHigh) | 修复复验 | **结论：需修复**。捕获 P0-1 新增回归：Astro 7 Dev SSR 存在残缺 `window` 垫片（无 `addEventListener`），致 `state.ts:276` 模块顶层 `storage` 监听引发全站主页面 SSR HTTP 500 阻断实测；同时指出 P2-1（`getSelectionCoordinator` 仅查 `typeof window` 在残缺 SSR 垫片下可能共享单例）、P3-1（视觉锁缺 `lockEpoch` 防旧句柄跨 reset 误扣新锁）与 P3-2（`comments.astro` 双 `storage` 监听）。 | Batch 3A-Fix2 + R28 完整复验 |
| 整改批次 3A · Batch 3A-Fix2 (`aff714f1+86b83a512973`) | 总负责人 | R28 (`rev-c272a9f2`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。全站 6 类路由 SSR 全部恢复 200/404 零 500；同帧 `["switched","unchanged"]` 400ms 后 `is-theme-switching===false` 且流萤滚动与返顶正常；隐私模式 `QuotaExceededError` 下 `/`→`/archive/`→`/chat/?mock=1`→`/` 完整往返 0 报错且会话保留 `theme-ocean-soda`；Slow 3G 跨页在途切 `dev-firefly-dusk` 提交事件准确报告 `scrollOwner:"document"` 且 `body.is-home===true`；`/dynamic/comments/` 跨页 `storage` 双向同步无重复监听；三端及 `960px` 断点 Swup 往返全部通过。 | 批次 3B（B2 主壁纸单一决定路径与原子提交） |
| 整改批次 3B · Batch 3B (`aff714f1+cb198d57893d`) | 总负责人 | R29 (`rev-e020eed7`) · Gemini Neon (XHigh) | 架构初审 | **结论：需修复**。确认内容仓壁纸目录解耦、单图/多图统一走 `window.__lengxiResolveEffectiveWallpaper`、`/chat/` 预挂载与原子跨主题选图均成立；捕获：① P1：`WallpaperSection.astro:changeToSlide` 早退早于 `origPresetSrc` 还原，致桌面多图流萤 `dev-firefly-dusk`（非预设图 + 预设图）第 1 个轮播周期后永久死锁；② P2-1：单图流萤开启轮播时每 5000ms 仍持续触发冗余 `wallpaperChange` 并会在 5s 后打断 `#display-setting` `previewOnly` 调色预览；③ P2-2：运行时壁纸资产覆写尚未贯穿 `HomeThemeInit`/`siteActions`/`state`（`ZakkaGrandHero` 留待 A 批次统一迁移）；④ P3：跨主题原子提交双事件多广播 1 次 `wallpaperChange`。 | Batch 3B-Fix + R30 复验 |
| 整改批次 3B · Batch 3B-Fix (`aff714f1+96015a0e0d1c`) | 总负责人 | R30 (`rev-c0e40091`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。原 R29 全部 4 项闭环：`dev-firefly-dusk` 桌面自动轮播 2 周期 + 键盘/事件 ≥ 4 轮往复零死锁且不越界，开发者预览还原含被覆写原图及 `restoreBlogDefault`/切回 `classic-firefly` 全正常；单图 `classic-firefly` 开启轮播后按方向键并静候 5.8s 冗余 `wallpaperChange=0` 且 `previewOnly` 预览不被打断、存储零污染；`siteWallpaperCatalog.ts` → `Layout`/`HomeThemeInit` → `getRuntimeSiteWallpaperAssets()` → `siteActions`/`state` 单一目录传播链成立；跨主题原子选图严格 1 次 `wallpaperChange`；三端及 `1024/959px` 断点、`/chat/?mock=1` 冷启动软切回 `/`、隐私模式降级与 `?devThemes=0` 全部通过（另记 2 条低风险 P3 观察：`initBannerSingle` 补 `wallpaperModeChange` 及 `extraAssets` `legacyIds` 序列化）。 | 批次 3C（A4 + B4 + B5） |
| 整改批次 3C-Core · Batch 3C-Core (`aff714f1+5caeb6ff1ce9`) | 总负责人 | R31 (`rev-27109e69`) · Gemini Neon (XHigh) | 架构初审 | **结论：需修复**。确认 A4 纯核心依赖倒置（`src/core/` 零组件/DOM 逆依赖、`scope` 生效、`SiteStyleSwitcher` 500 失败 Toast 2.9s 消退）、B4 `Ctrl+K` 宿主门控与 `window.__lengxiAudioService` 音频连续、B5 SSR 路由切片与三端响应均通过；捕获：① P1：`ThemeChromeSlot.svelte:318` 缺 `!isSlotEnabledByFamily` 门控，导致 `/chat/?mock=1`、`/404/`、`/archive/` 冷启动水合瞬间提前偷跑 `/api/theme-shell.json`；② P2：手账冷启动 `/chat/?mock=1` 与 `/404/` 时 `retainThemeRuntime()` 立即挂载音乐桥接抢跑 `oh-my-girl.lrc`；③ P3：部分跨岛句柄（`toastTimer`/`docScrollLockCount`/`hostLifecycleRefCount`/`inflightFetch`）未收进 `globalThis[Symbol.for(...)]` 及 `audioService.subscribe` 载荷补齐建议。 | Batch 3C-Core-Fix + R32 复验 |
| 整改批次 3C-Core · Batch 3C-Core-Fix (`aff714f1+326ebb447aa9`) | 总负责人 | R32 (`rev-35e04952`) · Gemini Neon (XHigh) | 修复复验 | **结论：需修复**。原 R31 P1 100% 闭环（`/chat/?mock=1`、`/404/`、`/archive/` 冷启动 `/api/theme-shell.json` 严格为 0，Swup 软切至 `/archive/` 或 `/` 精准 1 次补齐且左右栏完整）、`/chat/?mock=1` 冷启动 0 音乐请求、`/404/` 懒挂载播放与暗色图标同步、P3 4 处目标改动及三端抽检均通过；捕获：① P2（原 R31 P2 在 `/404/` 未闭环）：隐藏流萤 `MusicPlayerView.astro:1007` `initAll()` 未跳过常驻主题页，致手账 `/404/` 冷启动 2s 内仍抢跑 `oh-my-girl.lrc` 与封面图；② P3：`themeRuntime.svelte.ts` 7 个模块级跨岛句柄待同类收入 `globalThis[Symbol.for(...)]`。 | Batch 3C-Core-Fix2 + R33 复验 |
| 整改批次 3C-Core · Batch 3C-Core-Fix2 (`aff714f1+efa8b3911410`) | 总负责人 | R33 (`rev-d8cc5a51`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。原 R32 P2 彻底闭环：手账冷启动 `/404/` 与 `/chat/?mock=1` 静候 2.9s 均严格 0 条 `/assets/music/*`、0 条 `/api/theme-shell.json`、`initialized===false`、隐藏流萤 widget 无 `data-music-init="1"`；手账 `/404/` 切流萤经 `lengxi:home-theme-change` 自动唤醒双端播放，手账 `/404/` 顶栏懒挂载播放与软切 `/archive/` 单次补齐连续同步，流萤冷启动 `/` 及 `/chat/?mock=1` → `/` 唤醒全正常；原 R32 P3 `themeRuntime.svelte.ts` 7 项句柄已全入 `globalThis[Symbol.for("lengxi.themeRuntimeHandles.v1")]` 并幂等释放；三端及 `1024/959px` 断点全通过。 | 派发子代理 A 执行 Batch 3C-A |
| 整改批次 3C-A · Batch 3C-A (`aff714f1+5a986f278655`) | A（家族与皮肤） | R34 (`rev-d0fd06e9`) · Gemini Neon (XHigh) | 作者独立初审 | **结论：需修复**。确认 A4 `Navbar.astro` 4 按钮迁入 `siteActions`（三端与 `/chat/?mock=1` `scope` 切换、点外/`Esc` 焦点归还、0 `aria-hidden` 告警）、B4 `musicStore.svelte.ts` 0 `window.__fireflyMusic`/裸 `fm:*` 监听与跨族音频连续、滚动锁直引 `siteOverlayState`、B2 公开 5 圆点、B5 无筛选流萤第 7 篇切手账自动落位第 2 页与影院筛选联动均通过；捕获 2 项 P1：① `ZakkaGrandHero.svelte` 水合早于宿主适配器注册调用 `getPreferredWallpaperIdForTheme` 退回 5 公开主题目录，致 `dev-macaron-matcha` 选第 2 张壁纸刷新后退回默认首图；② `MacaronCenterFeed.svelte` 在筛选/字数排序第 2 页往返流萤后，被未筛选流萤捕获的 `anchorPostId` 覆盖回第 1 页且未回写 `familyPages` 致 UI 与状态分裂（另附 2 条低风险 P3 留 `3C-Int` 核查）。 | Batch 3C-A-Fix + R35 复验 |
| 整改批次 3C-A · Batch 3C-A-Fix (`aff714f1+e7f1099840f9`) | A（家族与皮肤） | R35 (`rev-7399716a`) · Gemini Neon (XHigh) | 修复复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。原 R34 两项 P1 彻底闭环：`dev-macaron-matcha` 选第 2 枚圆点 `bocchi-cream-studio` 后桌面亮色/暗色与模拟手机 `390×844` 整页刷新均稳保目标图与圆点高亮且 0 偷跑默认首图；`/?devThemes=0` 归位 5 套与公开 5 圆点正常；手账「开发 7」+ 字数/最新排序 + 双列 + 第 2 页往返 `classic-firefly` 桌面与模拟手机均保第 2 页且 `familyPages.macaron===2` 零状态分裂；无筛选流萤第 7 篇切手账仍精准落位第 2 页（`top=95px`）；三端及 `1024/960/959px` 断点全通过。 | 阶段 3 集成（Batch 3C-Int）+ 批次 4 最终整轮集成审查（R36） |
| 整改批次 3C-Int · Batch 3C-Int (`aff714f1+94c2837d79ab`) | 总负责人（阶段集成） | R36 (`rev-f82e532c`) · Gemini Neon (XHigh) | 阶段集成初审 | **结论：需修复**。确认 `#display-setting` 在 4 条路由原生唯一挂载于 `#site-overlay-layer`（`Navbar.astro` 0 导入、0 运行时搬移）、三端流萤/手账/聊天 `scope` 与点外/`Esc` 归还焦点、B5 筛选第 2 页往返与双列右列同行等距防跳列（`preferredPostId`）、冷启动 `/chat/?mock=1` & `/404/` 严格 0 冗余请求、三端 Swup 软切与 39/39 单测均通过；捕获 1 项 P1：流萤 `/chat/?mock=1` 点 `#scheme-switch` 打开 `#site-color-mode-overlay` 时，`closeAllHostOverlays` 对已关闭 `#theme-mode-panel` 重复 `classList.add("float-panel-closed")` 触发 `MutationObserver` 微任务覆写 `aria-expanded` 回 `"false"`（另附 2 条守卫短别名与注释 P3 建议）。 | Batch 3C-Int-Fix + R37 复验 |
| 整改批次 3C-Int · Batch 3C-Int-Fix (`aff714f1+3aaf41905c81`) | 总负责人（阶段集成） | R37 (`rev-d008f881`) · Gemini Neon (XHigh) | 阶段集成复验 | **结论：通过**。**0 阻断缺陷、0 新增回归**。原 R36 P1 双重闭环：桌面 `1440×900` 与平板 `959/961×800` 流萤 `/chat/?mock=1` 点击 `#scheme-switch` 打开 `#site-color-mode-overlay` 后跨微任务 + 2×rAF + 120ms 稳定保持 `aria-expanded="true"`（`#theme-mode-panel` 0 次 class 变更），`Esc`/点外/选明暗/与 `#display-settings-switch`/`#nav-menu-switch` 双向互斥均精准归位 `"false"` 并归还焦点；Swup 软切回流萤 `/` 及模拟手机 `390×844` 全三控件与手账 `/chat/?mock=1` 0 回归；原 R36 P3 守卫短别名/动态导入、`portalToSiteOverlay` 禁回归、`WallpaperSection` 对称守卫与注释更新全部到位；`test:refactor` 39/39、`biome` 0 错、`type-check` 0 错。 | 批次 4 最终整轮集成与架构终核（R38） |

## 阶段 7：三种扩展样例改动生产文件记录

按 `docs/site-refactor.md` 第 4 节要求，逐一记录各开发/测试扩展样例（均带 `devOnly: true`，生产选择器严格隐藏且绝不改变默认 `macaron-journal`）所触及的生产接入点与原因：

| 扩展样例 | 新增样例文件 | 必须触及的生产接入文件与原因 | 无需修改的生产模块 |
| --- | --- | --- | --- |
| 1. `dev-firefly-dusk`（流萤家族分支） | `src/themes/families/firefly/skins/firefly-dusk.css`、`src/themes/dev/{declarations,loaders,runtimeRegistry}.ts` | `astro.config.mjs`（仅 DEV 虚拟模块桥梁，生产编译期 0 字节剥离） | 零改 Swup、零改流萤布局/导航/侧栏、零改聊天室、零改 `isolation.css`、零改生产 `registry.ts`/`assembly.ts`/`Layout.astro` |
| 2. `dev-macaron-matcha`（新手账皮肤） | `src/themes/families/macaron/skins/matcha-cream.css`、`src/themes/dev/{declarations,loaders,runtimeRegistry}.ts` | 同上单一 DEV 虚拟模块桥梁 | 零改 Swup、零改手账组件、零改聊天皮肤、零改其他皮肤、零改生产 `registry.ts`/`assembly.ts`/`Layout.astro` |
| 3. `dev-cinema-noir`（无侧栏异构家族） | `src/themes/families/cinema/{family.ts,cinema.css,CinemaChromeSlot.svelte,CinemaTopbar.svelte,CinemaHomeFeed.svelte,CinemaFooter.svelte}`、`src/themes/dev/{declarations,loaders,runtimeRegistry}.ts` | 同上单一 DEV 虚拟模块桥梁（`ThemeChromeSlot` / `HomeThemeHost` / `HomeThemeInit` / `themeResolver` 均零 `"cinema"` 硬编码） | 零改核心 `themeResolver`、零改首帧 `HomeThemeInit`、零改通用槽位 `ThemeChromeSlot`、零改流萤与手账内部布局、零改 Swup、零改聊天工作区组件与皮肤 |

## 阶段 8：安全清理与兼容入口台账

### 1. 已清理的确认零引用历史代码（均经全仓 `src/`、`tests/`、`scripts/` 检索确认 0 外部调用）
- 总负责人范围：删除 `src/components/home-themes/ThemePageHost.svelte`、`src/components/home-themes/macaron-variants/catalog.ts` 及空目录 `macaron-variants/`。
- 实现子代理 A（Batch A5）：删除 `src/components/home-themes/macaron/MacaronPageShell.svelte`、`src/components/home-themes/kit/*.svelte`（7 个未引用组件，**完整保留活跃的 `src/styles/home-themes/kit.css`**）、`variantAssets.ts` 废弃函数 `pickRandomFooterMascots` 及其仅内部私有辅助函数、`isolation.css` 指向 `ThemePageHost` 的死规则 `[data-subpage-override="active"]`。
- 实现子代理 B（Batch B4）：删除 `src/components/pages/chat/shells/FocusChatShell.svelte`（已于 Batch B2 合并至 `DefaultChatShell.svelte` 单实例 `forceSplitLayout` 保证 `default ↔ focus` 零重建）。

### 2. 保留的兼容入口及移除条件（单一事实源位于 `src/themes/registry.ts` `THEME_COMPATIBILITY_ENTRIES`）
- `?theme=native` / `localStorage["lengxi-home-theme"]="native"` → 规范解析至 `classic-firefly`（移除条件：确认外部历史链接与访客旧存储不再携带 `native` 后经用户批准移除）。
- `html[data-macaron-variant]` → 过渡镜像 `data-theme-skin`（移除条件：确认所有外部脚本与历史自定义 CSS 均已迁移至 `data-theme-skin` 后移除）。
- `html[data-home-theme-active="true"]` → 过渡镜像 `data-theme-family` + `data-theme-chrome`（移除条件：全站外部插件与旧样式彻底迁出后移除）。
- `localStorage["lengxi-hero-wallpaper-v2"]` / `html[data-hero-wp]` → 兼容旧 Hero 偏好平滑迁移至 `lengxi-theme-wallpapers-v1`（移除条件：稳定运行一个发布周期并确认无旧端依赖后评估移除）。

## 最终交付

### 1. 基线与最终冻结版本
- **主仓基线**：`aff714f131c7fe01dd03e9ad9d33430a81e7ba3e`（`main`）
- **最终冻结指纹**：`aff714f1+1ff1803942c7`（不含 `src/content/`、`src/config/`、`public/` 同步影子与本流水记录）
- **双仓隔离确认**：私有内容仓 `../lengxiqwq-site-content` 保持干净零修改；主仓既有工作区文档与 `src/content/`、`src/config/`、`public/` 影子完整保留未手改；未执行生产构建、未暂存、未提交、未推送、未部署。

### 2. 改动文件分组总览
- **新增核心契约、服务、家族样例与测试**：
  - 契约与目录：`src/themes/contracts/{page,theme,index}.ts`、`src/themes/registry.ts`、`src/themes/wallpaperBinding.ts`
  - 核心协调：`src/core/{pageDescriptor,themeResolver,siteActions,audioCoordinator,overlayCoordinator}.ts`
  - 公共服务：`src/services/{searchService,audioService}.ts`
  - 全站独立浮层宿主：`src/components/layout/SiteOverlayHost.svelte`
  - 家族声明与 3 套 DEV 扩展样例：`src/themes/families/{dev-examples.ts,firefly/*,macaron/*,cinema/*}`
  - 自动化单测与架构守卫：`tests/refactor/{theme-resolution,site-actions,search-service,extension-samples,architecture-guard}.test.ts`、`package.json`（只读 `test:refactor` 脚本）
- **核心与宿主改造**：`src/layouts/{Layout,MainGridLayout}.astro`、`src/pages/{404,chat}.astro`、`src/components/layout/{BrowserChrome,Navbar,WallpaperSection}.astro`、`src/components/controls/DisplaySettingsIntegrated.svelte`、`src/components/home-themes/{HomeThemeInit.astro,HomeThemeHost.svelte,SiteStyleSwitcher.svelte,ThemeChromeSlot.svelte,contract.ts,registry.ts,routes.ts,state.ts,services/themeRuntime.svelte.ts,macaron/buildShellData.ts}`、`src/utils/{color-extract-utils,floating-panel-utils,layout-init,swup-transitions}.ts`
- **家族皮肤与剩余页面（实现代理 A）**：`src/components/home-themes/macaron/{MacaronFooter,MacaronLeftRail,MacaronMusicPlayer,MacaronNavbar,MacaronRightRail,MacaronSearchModal,ZakkaGrandHero}.svelte`、`src/components/home-themes/macaron/{types,variantAssets}.ts`、`src/components/home-themes/skins/{macaronSkinRegistry.svelte.ts,strawberry-lace/skin.css,ocean-soda/skin.css,cyber-vapor/skin.css}`、`src/styles/home-themes/{isolation,subpage-skin}.css`
- **聊天工作区（实现代理 B）**：`src/components/pages/chat/{ChatApp.svelte,ChatModal.svelte,chatAppearance.ts,shells/registry.ts,stores/chatEngine.svelte.ts,window/ChatWindowHeader.svelte,window/windowHelpers.ts}`、`src/styles/pages/chat/{layout,music,theme-skins,tokens,window}.css`
- **安全清理（确认 0 引用删除）**：删除 10 个历史死文件（见上方阶段 8 台账）及死导出/死规则，完整保留 `src/styles/home-themes/kit.css` 与 4 项登记兼容入口。
- **架构与实施文档**：`docs/site-architecture.md`、`docs/design-macaron-zakka-journal.md`、`src/components/README.md`、`docs/site-refactor-status.md`。

### 3. 保留与有意变化的行为
- **完整保留**：5 套公开主题 ID（默认手账 `macaron-journal`）、`?theme=native` 等旧兼容入口、流萤与手账所有固有交互与专属视觉部件、Swup 软切换与历史恢复、单 `<audio>` 换肤不断音、桌面双侧栏锁底与页脚上推、聊天室局部背景与双房间草稿/IME/滚动连续性、后台与嵌入评论豁免页。
- **有意且经确认的产品/架构升级**：
  1. **灵活多对多（M:N）主题↔站点主壁纸**：由用户拍板支持单图/多图/跨主题共用，5 套公开主题按配色各配 1 张 `public/wallpapers/` 真实存在壁纸，所有备用图同源登记于 `SITE_WALLPAPER_ASSETS`；
  2. **聊天室全站接入与自动跟色**：聊天室作为 `workspace` 纳入统一宿主，移除越权写根 `--hue` 与模拟点击隐藏按钮，以 `:not([data-theme-family="firefly"])` 自动继承任意非流萤主题语义色，并合并 `default`/`focus` 至单实例 `DefaultChatShell.svelte`；
  3. **独立全站浮层与零偷跑门控**：搜索、全局 Toast、`#display-setting`、明暗面板统一收口至 `#site-overlay-layer`，消除非首页/聊天/404 与跨断点场景下的 Hero/流萤/右栏图片偷跑。

### 4. 自动校验与三端独立审查证据汇总
- **只读静态检查（最终冻结版本 `aff714f1+1ff1803942c7`）**：
  - `pnpm test:refactor`：20/20 通过（6 套件，0 失败）
  - `pnpm type-check`：`tsc --noEmit --isolatedDeclarations` 0 错误
  - `pnpm exec biome check`：全量受改 108 文件 0 错误、0 警告
  - `pnpm check:only`：`astro check` 452 文件 0 错误、0 警告、19 hints（与基线持平）
- **独立只读审查全程留痕**：累计派发 15 轮次全新最高阶独立只读审查实例（R01–R15，含 R02 网络中止由 R02b 补位），均使用 `Gemini Neon (XHigh)` 与隔离后台 Chrome 上下文（`1440×900`、`1024×800`、`1200/1199/960/955px` 断点、`390×844` 模拟），每批修复均由全新代理复验通过（R03 / R06 / R09 / R10 / R12 / R15）。

### 5. 未验项、剩余风险与回退路径
- **未验项**：
  1. **物理真机硬件**：平板与 `390×844` 手机实测均为 Chrome DevTools 设备模拟，未在真实 iOS Safari / Android Chrome 真机上验证系统软键盘弹起、PWA standalone 模式与真实 `env(safe-area-inset-*)` 安全区；
  2. **生产静态构建**：遵守保护本地 `dev` 与不擅自构建规则，未执行 `pnpm build` / `pnpm check`（生产环境 `DEV=false` 剥离逻辑已由源码与单测覆盖，Pagefind 真实生产索引与打包产物待用户授权构建时验证）；
  3. **真实聊天室写操作与长连接指标**：严格遵守不在真实 `/chat/` 发消息、点歌、上传或改状态的红线，聊天交互均在 `/chat/?mock=1` 实测，真实 `/chat/` 仅完成站内只读进出观测；
  4. **单图横幅运行态**：当前站点配置为多图模式（`hasMultipleImages=true`），`WallpaperSection.astro` 单图分支仅完成源码对称性审查；
  5. **无 Shell 只读审查代理边界**：R13–R15 为严格只读工具集未在代理内复跑终端命令，静态检查结果以总负责人全量实跑输出为准。
- **剩余低风险观察**：
  1. 既有 `src/utils/fetch-dedup.ts` 在外部评论接口 HTTP 500 时会产生 1 条未捕获的 `.finally()` 衍生 Promise 控制台日志（既有代码，非本次重构引入，页面降级正常）；
  2. `WallpaperSection.astro` 手动轮播 `changeToSlide` 若在同一会话中某索引曾被 DEV 非预设图覆写后又开启流萤轮播切到该索引，不主动还原该索引原图（5 套公开主题壁纸均为预设图且默认不轮播，无实际影响）。
- **回退路径**：所有改动仅存在于本地未提交工作区，且按核心 / 家族 A / 聊天 B / 文档分层解耦；可按单文件或分组安全回退，无需整仓重置或清空用户浏览器存储。
- **外部最终判断审查状态**：第一轮外部独立终审已归档（[site-refactor-independent-review.md](site-refactor-independent-review.md)，原文完整保留）；下方补充第二轮架构整改收口证据与最终交付记录。

---

## 第二轮架构整改收口（对应外部独立终审 A1–A4 / B1–B5）

### 1. 重开阶段架构完成度判定（对照外部终审第 4 节）

| 原阶段 | 第一轮外部判断 | 第二轮整改闭环依据 | 当前状态 |
| --- | --- | --- | --- |
| 0 基线 | 沿用 | 完整保留原始五主题与各入口交互差异 | **沿用（通过）** |
| 1 定义、首帧与兼容 | 部分完成 | A1（家族定义接入 35 键首帧矩阵与生产槽位）、A2（纯生产 `assembly.ts` + DEV 虚拟模块编译期剥离）、B1（`selectionStore.ts` 单一已提交真源 + 纯读 `getStoredHomeTheme`）、B5（中立 `src/services/siteData.ts` 按路由切片）全部通过 R19 / R28 / R33 / R37 | **通过** |
| 2 页面和工作区 | 宿主已接，协调未完 | B1（`pageInstanceId` / `intentSeq` / `lockEpoch` 跨页防污染与隐私模式安全）、B3（`host-workspace.css` 外壳收回、聊天 0 `--mj-*` 消费 `--site-*`、`chatPreferences.ts` 单源、`browserChrome.ts` 异步边缘色同步）全部通过 R21 / R25 / R28 | **通过** |
| 3 公共服务与壁纸 | 部分完成 | A4（`src/core/siteActions.ts` 零组件/DOM 逆依赖 + `siteHostAdapter.ts` + `#display-setting` 宿主唯一挂载 + `scope` 生效）、B2（`siteWallpaperCatalog.ts` → `Layout`/`HomeThemeInit` → `getRuntimeSiteWallpaperAssets()` + 多图/单图同源决策 + `previewOnly` 隔离 + 原子单次提交）、B4（`audioService.ts` 真实由手账与流萤共同消费 + `siteOverlayState` 宿主文档寿命）全部通过 R30 / R33 / R35 / R37 | **通过** |
| 4 流萤家族 | 家族定义未接通 | A1/A2 解决；`dev-firefly-dusk` 经 DEV 虚拟模块隔离零改生产宿主；`Navbar.astro` 4 按钮迁入 `siteActions` 且零导入 `DisplaySettingsIntegrated` | **通过** |
| 5 手账四款 | 局部扩展未完 | A3 完成 `visualParts` 与 `data-part-slot`/`data-part-variant` 单部件独立覆盖与默认回退，`isolation.css` 0 皮肤枚举，5 强调色 `--site-accent-solid` 均达 WCAG AA（≥ 4.56:1），通过 R22 / R25 | **通过** |
| 6 聊天及其他页面 | 外壳边界未完 | B3（外层重置归 `host-workspace.css`，聊天与影院 0 `--mj-*`）、B5（`/chat/` 与 `/404/` 按路由切片冷启动严格 0 条 `/api/theme-shell.json` 与 0 条站内音乐请求）全部通过 R21 / R25 / R33 | **通过** |
| 7 扩展样例 | 通用接入未证明 | 第 4 未知家族单测 + `dev-cinema-noir`（核心/首帧/槽位 0 `"cinema"` 硬编码）+ 仅换唱机手账皮肤单测与守卫全部验证通过 | **通过** |
| 8 清理与交接 | 部分完成 | 删除死注册接口、`registerAllRetainedSkins.ts`、4 份冗余 `skins/*/index.ts` 与 `portalToSiteOverlay`；升级 `architecture-guard.test.ts` 与 `selection-store.test.ts` 拦截全部 A1–A4 / B1–B5 真实调用链、依赖方向、隐私存储安全与水合一致性；同步 4 份文档并通过 R39 最终整轮复验 | **通过（R39 终核）** |

### 2. 核心生产调用链核对表（触发 → 动作 → 唯一写入 → 订阅 → 取消与释放）

| 能力域 | 触发入口 | 站点动作 / 纯核心 | 唯一状态写入方 | 生产订阅与消费方 | 取消、互斥与释放机制 |
| --- | --- | --- | --- | --- | --- |
| **主题切换** | `SiteStyleSwitcher`（流萤/手账/聊天）、Hero 壁纸圆点、`?theme=` | `siteActions.selectTheme` / `selectSiteWallpaper` → `siteHostAdapter.switchTheme` | `selectionStore.ts`（会话真源）+ `state.ts:setHomeTheme`（单次原子落盘与属性提交） | `themeRuntime.svelte.ts`、`ThemeChromeSlot`、`HomeThemeHost`、`WallpaperSection`、`browserChrome.ts`、`chatTheme` | 共享单调 `intentSeq` 取消过期切换、`pageInstanceId` 阻断跨页旧滚动、`lockEpoch` 引用计数释放 `is-theme-switching`、资源失败零污染回滚并弹 Toast |
| **站点主壁纸（M:N，5 图暂定）** | Hero 圆点、流萤多图轮播/键盘/触屏、`#display-setting` 开发者预览 | `resolveWallpaperSelectionAction` + `resolveEffectiveSiteWallpaper`（预览走 `previewOnly: true` 不写偏好） | 同主题由 `siteActions.selectSiteWallpaper` 写入；跨主题由 `state.ts:setHomeTheme` 与主题同提交落位 | `Layout.astro`、`HomeThemeInit.astro`、`WallpaperSection.astro`（多图/单图同源）、`ZakkaGrandHero.svelte` | 共享 `intentSeq`（同主题选图作废较慢跨主题切换）；多图轮播严格限定 `allowedSrcs` 且零死锁；单图 0 冗余广播；`previewOnly` 暂停轮播防覆写 |
| **全站浮层与设置** | `Navbar.astro` 4 按钮、手账顶栏/搜索、聊天顶栏/手机菜单、`Ctrl+K` | `siteActions.{openSettings,openSearch,openColorModePanel,openNavigationDrawer,closeAllOverlays}` | `siteHostAdapter.ts` + `siteOverlayState.svelte.ts` + `floating-panel-utils.ts` | `#site-overlay-layer` 原生挂载的 `SiteOverlayHost.svelte` 与 `DisplaySettingsIntegrated.svelte`（消费 `scope: "site"|"chat"`） | `closeAllHostOverlays` 互斥关闭、仅状态变更时同步 `aria-expanded`、`guardFloatingPanelOpenThisTick` 免疫同 tick 冒泡关闭、`Esc`/点外归还触发器焦点、引用计数滚动锁随 Swup 释放 |
| **公共音频服务** | 流萤导航/侧栏 `MusicPlayerView`、手账顶栏/左栏 `MacaronMusicPlayer`、聊天点歌互斥 | `siteAudioService`（`src/services/audioService.ts`）+ `pauseSiteMusic` | 全文档唯一 `<audio>` 引擎 `MusicManager.astro` | `macaron/musicStore.svelte.ts`（0 `__fireflyMusic`/裸 `fm:*`）、`MusicPlayerView.astro`（经 `window.__lengxiAudioService`）、`chatEngine.svelte.ts` | `ThemeChromeSlot` 独立 `retainThemeMusicBridge` 与 `MusicPlayerView` 家族门控保证 `/chat/` 与 `/404/` 冷启动 0 抢跑；卸载全量解绑订阅 |
| **首页数据与状态交接** | `/`、`/2/`、手账筛选/排序/视图/翻页、跨家族切肤 | `src/services/siteData.ts`（按路由切片）+ `src/core/homeFeedState.ts` | `shellDataStore.svelte.ts`（跨岛单次缓存）+ `homeFeedState.ts`（独立于家族视图） | `MainGridLayout`、`[...page].astro`、`api/theme-shell.json`、`PostCard.astro`、`MacaronJournalHome`/`MacaronCenterFeed`、`CinemaHomeFeed` | 跨家族无筛选以稳定 `data-post-id` + `findPageIndexForPostId` 按各自页容量换算（不强行等价 6/页与 10/页）；带局部筛选/排序回切保住手账页码；双列同行用 `preferredPostId` 防跳列 |

### 3. 三类扩展成本对照表（真实生产调用链口径）

| 扩展目标 | 新增/修改文件清单 | 严禁改动（已由架构守卫静态锁死为 0 改动） |
| --- | --- | --- |
| **1. 新增流萤分支**（如 `dev-firefly-dusk`） | ① 分支 CSS（如 `firefly-dusk.css`）；② 在主题声明目录登记 1 条声明（含 `family: "firefly"` 与壁纸 ID 列表）；③ 组装表加 1 条皮肤加载器（DEV 样例仅挂 DEV 虚拟模块，生产编译期 0 字节剥离） | 零改 `MainGridLayout`/`Layout`/`HomeThemeInit`、零改 `src/core/*`、零改 Swup、零改流萤导航/侧栏、零改聊天工作区与样式、零改手账家族 |
| **2. 新增仅换唱机的手账皮肤** | ① 皮肤 CSS 与唱机视觉部件；② 在 `MacaronMusicPlayer.svelte` 注册该 `playerStage` 具名部件分支；③ 在主题声明仅声明 `visualParts: { playerStage: "<skin>" }`（头像/铃铛/店员/文案全部自动回退默认） | 零改 `MacaronLeftRail` / `MacaronFooter` / `ZakkaGrandHero`、零改播放器音频控制逻辑、零改 `isolation.css` 部件白名单、零改聊天室与核心 |
| **3. 新增第 4 未知异构家族**（如 `cinema` 或新布局） | ① 新家族 `family.ts`（实现 `ThemeFamilyDefinition.resolvePresentation`）；② 家族 CSS（提供中立 `--site-*` 与 `--host-grid-*`）与可选槽位/首页组件；③ 在主题声明与组装表登记该家族（缺省槽位自动回退 `GenericPersistentChrome`） | 零改 `src/core/themeResolver.ts`、零改 `HomeThemeInit.astro`、零改 `ThemeChromeSlot.svelte`、零改 `HomeThemeHost.svelte`、零改流萤与手账内部布局、零改聊天组件与皮肤（聊天自动跟 `--site-*` 语义色） |

### 4. 第二轮整轮冻结版本、校验结果与未验项
- **主仓基线与第二轮最终冻结指纹**：`HEAD aff714f1` · 最终冻结指纹 **`aff714f1+482856b8fc3d`**（排除 `src/content/`、`src/config/`、`public/` 同步影子与本状态文档）
- **双仓与原文核验**：私有内容仓 `../lengxiqwq-site-content` 100% 干净零改动；[site-refactor-independent-review.md](site-refactor-independent-review.md) 原文 100% 保留未改（SHA-256 前 16 位 `8BEC9CC7EE3053A2`）；未执行生产构建、未暂存、未提交、未推送、未部署。
- **全量只读静态与自动化校验（`aff714f1+482856b8fc3d`）**：
  - `pnpm test:refactor`：**40/40 通过**（9 个测试文件 / 10 个 `describe` 套件，0 失败，全面覆盖 A1–A4 / B1–B5 真实架构守卫与运行态 `QuotaExceededError` 验证）
  - `pnpm type-check`：`tsc --noEmit --isolatedDeclarations` **0 错误**
  - `pnpm exec biome check`（全量受改与核心文件）：**0 错误、0 警告**
  - `pnpm check:only`：`astro check` **461 文件 0 错误、0 警告、19 hints**（既有无关文件提示，与基线持平）
- **本轮新增独立审查全程留痕（R16–R39，全部使用全新 `Gemini Neon (XHigh)` 只读实例，绝不复用）**：
  - 批次 1（A1 + A2）：R16（网络 404 中止）→ R16b / R18（修）→ **R17（A 独占）通过**、**R19（总负责人）通过**；
  - 批次 2（A3 + B3 + 阶段 2 集成）：**R21（B 独立）通过**、R20（修）→ **R22（A 复验）通过**、R23（网络 404 中止）→ R23b / R24（修）→ **R25（集成）通过**；
  - 批次 3A（B1）：R26 / R27（修）→ **R28 通过**；
  - 批次 3B（B2）：R29（修）→ **R30 通过**；
  - 批次 3C + 阶段 3 集成（A4 + B4 + B5）：R31 / R32（修）→ **R33（Core）通过**；R34（修）→ **R35（A）通过**；R36（修）→ **R37（集成）通过**；
  - 批次 4（最终整轮集成与架构终核）：**R38（需修复）**捕获 5 项边界细节（P1-1 `setting-utils.ts` 与 `DisplaySettingsIntegrated.svelte` 隐私模式 `QuotaExceededError` 写盘降级补全、P2-1 `MacaronJournalHome`/`MacaronCenterFeed` Swup 回 `/` 的 Svelte 5 水合一致性与第 2 页封面匹配修复、P3-1 `ThemeChromeSlot.svelte` 改走 `siteAudioService.getState().initialized`、P3-2 `Navbar.astro` `#music-player-switch` 互斥收口、P3-3 `MacaronNavbar.svelte` 手机抽屉主动关闭焦点归还）→ 定向修复并补强守卫后由全新 **R39 全量复验【通过】**（30 次 `QuotaExceededError` 注入 0 未捕获异常、0 条水合警告、第 2 页 6 卡与筛选页封面 100% 匹配、三端隔离 Chrome 实测全绿、测试标签页 100% 清理还原）。
- **未验项（诚实明示）**：
  1. **物理真机硬件**：平板（`1024×800` 及 `1200/1199/960/955px` 断点）与手机（`390×844, dpr=2, mobile, touch`）均属 Chrome DevTools 视口与触控模拟，未在真实 iOS Safari / Android Chrome 真机验证系统软键盘弹起、PWA standalone 与物理安全区 `env(safe-area-inset-*)`；
  2. **生产静态构建（`pnpm build`）**：遵守保护本地运行中 `pnpm dev` 与禁止擅自构建规则未执行打包（DEV 虚拟模块生产 0 字节剥离与 `import.meta.env.DEV` 守卫已由源码与单测覆盖，实际打包产物与 Pagefind 生产索引留待用户授权构建后验证）；
  3. **真实聊天室写入操作与长连接指标**：遵守隔离红线未向真实 `/chat/` 发消息、点歌、上传或改状态，聊天室交互实测全部基于 `/chat/?mock=1` 模拟模式完成；
  4. **流萤单图横幅运行态（`!state.hasMultipleImages`）**：当前内容仓壁纸配置为多图模式，单图分支已完成源码对称性及架构守卫核查，未在单图配置下运行态实测；
  5. **无 Shell 只读审查代理边界**：R38/R39 严格只读未在代理内重复执行终端命令，静态检查通过结果由总负责人于同冻结快照 `aff714f1+482856b8fc3d` 全量实跑归档，审查代理独立核查了全部测试源码与守卫严密性。
- **剩余低风险观察（非阻塞）**：
  1. 流萤原版 `#display-setting` 点击「Reset to Default」重置色相后，按钮在仍持焦点时切换为 `aria-hidden="true"` 隐藏态会触发 1 条浏览器 WAI-ARIA 瞬态焦点告警（既有流萤原版行为，非本次重构回归）；
  2. 本地长驻 `pnpm dev` 偶发 Astro Dev Toolbar `504 (Outdated Optimize Dep)` 预构建缓存噪声及外链头像/GitHub 限流告警，不影响站点业务与架构。
- **第二轮外部最终判断审查状态**：**内部整轮整改与最终独立复验（R39）已全部【通过】**，改动安全停靠在本地工作区（0 构建、0 暂存、0 提交、0 推送），等待用户另行发起第二轮外部独立架构终审。

---

## 第三轮架构整改与收口（BLOG-ARCH-C-C03，对应 Codex R03）

> 完整逐项证据、64 位逐文件 SHA-256 清单、反例与回退方案见 [site-audit-antigravity-5cfcd6fb-c03.md](site-audit-antigravity-5cfcd6fb-c03.md)。本节严格遵守 F15 脱敏规范，仅使用仓库相对路径与匿名审查代号。

### 1. C03 批次进度与独立审查汇总（全部采用全新 `Gemini Neon (XHigh)` 只读代理，零复用）

| 批次 | 覆盖范围（R03 编号与设计条件） | 实施者 | 独立审查链（均全新代理） | 静态与离线结论 | 运行态 / 浏览器 |
| --- | --- | --- | --- | :---: | :---: |
| **Batch 0** | 修订设计 `c03.1` 与排他写锁（含 C-1～C-8） | 总负责人 | `R-C03-DES`（需修复）→ `R-C03-DES-V2` | **`有条件通过`** | `未验` |
| **Batch 1a** | **F01 / F03 / F04 / C-3**（`content-materialization.ts`、`sync-content.ts`、`reset-content.ts`、`content-sync-boundary.test.ts`） | `Impl-A` | `R-C03-B1A`（需修复）→ `R-C03-B1A-R2`（需修复）→ `R-C03-B1A-R3` | **`通过`**（0 P0 / 0 P1 / 3 P2） | `未验`（真实双仓未跑） |
| **Batch 1b** | **F02 / C-4**（新增 `scripts/dev-content-bridge.ts`、`astro.config.mjs`、`content-sync-boundary.test.ts`） | 总负责人 | `R-C03-B1B`（需修复）→ `R-C03-B1B-R2` | **`通过`**（0 P0 / 0 P1 / 4 P2） | `未验`（真实 dev 未跑） |
| **Batch 2a** | **F05 / F06 / C-5**（`chatDraftScope.ts`、`ChatComposer.svelte`、`ChatWindow.svelte`、`ChatThreadView.svelte`、`chat-draft-scope.test.ts`） | `Impl-B` | `R-C03-B2A` | **`通过`**（0 P0 / 0 P1） | `未验` |
| **Batch 2b** | **F07 / C-6**（`chatPrivateMusic.svelte.ts`、`c2b2-chat-consumers.test.ts`） | 总负责人 | `R-C03-B2B`（需修复）→ `R-C03-B2B-R2` | **`通过`**（0 P0 / 0 P1） | `未验` |
| **Batch 3a** | **F08 / C-7**（`selectionStore.ts`、`state.ts`、`themeRuntime.svelte.ts`、`swup-visit-ownership.test.ts`） | 总负责人 | `R-C03-B3A`（需修复）→ `R-C03-B3A-R2` | **`通过`**（0 P0 / 0 P1 / 2 P2） | `未验` |
| **Batch 3b-Core** | **F09 / F10 / C-1 / C-2 / C-8a**（`homeFeedState.ts`、`state.ts`、`swup-transitions.ts`、`home-feed-state.test.ts`、`old-page-and-rail.test.ts`、`swup-visit-ownership.test.ts`）及后续核心门控微调（含 `selectionStore.ts`） | 总负责人 | `R-C03-B3B-CORE`（需修复）→ `R-C03-B3B-CORE-R2`（需修复）→ `R-C03-B3B-CORE-R3`（并入 `R-C03-INT` 核验） | **`有条件通过`**（0 P0 / 0 P1 / 2 P2，P2-1 已合入） | `未验` |
| **Batch 3b-UI** | **F09 / F10 / C-8a**（`feedPagination.ts`、`MacaronJournalHome.svelte`、`MacaronCenterFeed.svelte`、`old-page-and-rail.test.ts`） | `Impl-A` | `R-C03-B3B-UI`（需修复）→ `R-C03-B3B-UI-R2` | **`通过`**（0 P0 / 0 P1 / 2 P2） | `未验` |
| **Batch 4a** | **F11 / F14 / C-8b**（`NavMenuPanel.astro`、`floating-panel-utils.ts`、`siteHostAdapter.ts`、`SiteOverlayHost.svelte`、`SiteStyleSwitcher.svelte`、`wallpaperCatalog.ts`、`backgroundWallpaper.ts`、`wallpaper-selector.test.ts`、`c2b2-site-consumers.test.ts`） | 总负责人 | `R-C03-B4A`（需修复）→ `R-C03-B4A-R2`（需修复）→ `R-C03-B4A-R3` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | `未验` |
| **Batch 4b** | **F12**（新增 `src/utils/pagefind-client.ts`、`Search.svelte`、`AdvancedSearch.svelte`、新增 `tests/refactor/pagefind-client.test.ts`） | `Impl-B` | `R-C03-B4B`（需修复）→ `R-C03-B4B-R2`（需修复）→ `R-C03-B4B-R3` | **`通过`**（0 P0 / 0 P1 / 3 P2） | `未验`（生产索引未验） |
| **Batch 5** | **F13 / C3** 三端布局、聊天视口与 30+ 组合实测 | — | 未启动（环境阻塞） | **`BLOCKED`**（0 改动） | **`BLOCKED`**（`4321` 未监听） |
| **Batch 6** | **F15** 脱敏总报、状态台账、跨模块集成与终稿交付审查 | 总负责人 | `R-C03-INT`（**`有条件通过`**，0 P0 / 0 P1 / 5 P2）→ `R-C03-FINAL`（**`有条件通过`**，0 P0 / 0 P1 / 5 文档 P2 + 1 独立代码 P2） | **`有条件通过`**（终稿与脱敏合规通过） | **`BLOCKED / 未验`** |

### 2. C03 冻结候选指纹与分轨结论
- **受审基线 / 当前 HEAD**：R03 基线 `main@5cfcd6fb6b3ec8683ad7313654cb0070db27ee68`；当前主仓 `HEAD e7edfd4ba06af15fb000d9b71443adb74f745c5a`（漂移 3 笔友链/巡检提交与 C03 零交集）；内容仓 `b407f0841068fe4ab7355cf9653e60590c719e2c` 干净零触碰。
- **冻结候选规模与聚合指纹**：共 **37 份** 代码与测试候选文件（34 修改 + 3 新增），按相对 POSIX 路径 ASCII `Ordinal` 排序、`<sha256>  <path>\n`（LF）口径聚合 SHA-256 为 `1a740e70d8797a69f94332741534bc7e012fe005d0939ae4955eb7550abd1969`。
- **只读离线工具链校验（全绿）**：`pnpm test:refactor` **194/194 通过**（37 套件，0 失败）；`pnpm type-check` **0 错误**；`astro check` **468 文件 0 错误 0 警告**（30 hints）；`biome check`（36 份非 `.astro` 候选文件）**0 错误 0 警告**；`git diff --check`（34 份已跟踪修改文件）**0 告警**（3 份新增候选与 2 份文档另经只读正则复核 0 行尾空白）。
- **分轨结论与不可放行声明**：静态架构设计、代码实现与离线自动化校验均达 **`通过`/`有条件通过`**（F01–F12、F14、F15 离线闭环，0 未决 P0/P1）；但 **Batch 5（F13 / C3）、隔离 Chrome 30+ 组合、物理真机与本地生产构建均为 `BLOCKED / 未验`**，因此工程发布结论仍为 **`BLOCKED`（非 `RELEASE_PASS`）**。按用户本次单次推送部署授权，已将 37 份冻结候选分批提交为 `a4b25e55` 与 `2027b72a` 并随本组审计文档推送至主仓 `main`（零夹带影子、零触碰内容仓），以供 Codex R04 独立复审。

---

## 第四轮架构整改与收口（BLOG-ARCH-C-C04，对应 Codex R04）

> 完整逐项证据、40 份 64 位逐文件 SHA-256 清单、反例与回退方案见 [site-audit-antigravity-187db9d1-c04.md](site-audit-antigravity-187db9d1-c04.md)。本节严格遵守 F15 脱敏规范，仅使用仓库相对路径与匿名审查代号。

### 1. C04 批次进度与独立审查汇总（全部采用全新 `Gemini Neon (XHigh)` 只读代理，零复用）

| 批次 | 覆盖范围（R04 编号与设计条件） | 实施者 | 独立审查链（均全新代理） | 静态与离线结论 | 运行态 / 浏览器 |
| --- | --- | --- | --- | :---: | :---: |
| **Batch 0** | 修订设计 `c04.1` 与排他写锁（含 D-1～D-7） | 总负责人 | `R-C04-DES`（需修复）→ `R-C04-DES-V2` | **`有条件通过`**（0 P0） | `未验` |
| **Batch 1A** | **K02 / K01 / K04 / P2-C / D-4**（`content-materialization.ts`、`sync-content.ts`、`reset-content.ts`、`content-sync-boundary.test.ts`） | `Impl-A` | `R-C04-B1A` | **`有条件通过`**（0 P0 / 0 P1 / 4 P2） | `未验`（真实双仓未跑） |
| **Batch 1B** | **K03 / K05 / P0-2 / D-6**（`dev-content-bridge.ts`、`content-sync-boundary.test.ts`） | 总负责人 | `R-C04-B1B` → `R2` → `R3` → `R4`（需修复）→ `R-C04-B1B-R5` | **`通过`**（0 P0 / 0 P1 / 3 P2） | `未验`（真实 dev 未跑） |
| **Batch 2A-Core** | **K07 核心 / K10 宿主 / P2-A / P2-B / D-1～D-3**（`selectionStore.ts`、`siteActions.ts`、`overlayCoordinator.ts`、`siteOverlayState.svelte.ts`、`wallpaperSelector.ts`、`wallpaperCatalog.ts`、`state.ts`、`themeRuntime.svelte.ts`、`swup-transitions.ts`、`floating-panel-utils.ts`、`siteHostAdapter.ts`、`SiteStyleSwitcher.svelte`、`Waline.astro` 及核心测试） | 总负责人 | `R-C04-B2A-CORE` → `R2` → `R3`（需修复）→ `R-C04-B2A-CORE-R4` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | `未验` |
| **Batch 2B-A** | **K07 站点侧 / K08 / K09 / K10 手账侧 / D-2/D-3/D-7 / R4 P2-2**（`TabNav.svelte`、`Search.svelte`、`MacaronNavbar.svelte`、`MacaronSearchModal.svelte`、`DynamicFeed.svelte`、`CommentsSidebar.svelte`、`dynamic/[slug].astro`、`searchService.ts`、`pagefind-client.ts` 及站点/搜索单测） | `Impl-A` | `R-C04-B2B-A`（需修复）→ `R-C04-B2B-A-R2` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | `未验` |
| **Batch 2B-B** | **K06 / D-5 / K07 聊天侧 / K10 `ChatModal`**（`chatDraftScope.ts`、`ChatComposer.svelte`、`chatRoomStore.svelte.ts`、`chatSession.svelte.ts`、`services/auth.ts`、`ChatModal.svelte` 及聊天单测） | `Impl-B` | `R-C04-B2B-B`（需修复）→ `R-C04-B2B-B-R2` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | `未验` |
| **Batch 3** | **F13 / C3** 三端布局、聊天视口与 30+ 组合实测 | — | 未启动（环境阻塞） | **`BLOCKED`**（0 改动） | **`BLOCKED`**（`4321` 未监听） |
| **跨模块集成与交付** | 全量 40 份冻结候选跨批集成（含 `INT-P1-01` / `INT-P2-01`～`03` 修复并纳入 `SiteOverlayHost.svelte`）与 F15 脱敏文档交付 | 总负责人 | `R-C04-INT`（需修复，1 P1 / 3 P2）→ `R-C04-INT-R2`（**`有条件通过`**，0 P0 / 0 P1 / 3 P2）→ `R-C04-FINAL`（**`有条件通过`**，0 P0 / 0 P1 / 2 纯文档 P2 已吸收 + 1 代码 P2 留档） | **`有条件通过`**（离线集成与脱敏交付闭环） | **`BLOCKED / 未验`** |

### 2. C04 冻结候选指纹与分轨结论
- **受审基线 / 当前 HEAD**：`main@187db9d15d60ce7df45abbb866d7541a5ec3c726`（0 漂移，`STAGED_COUNT=0`）；相邻内容仓 `b407f0841068fe4ab7355cf9653e60590c719e2c` 干净零触碰；`docs/site-audit-codex-187db9d1-r04.md` 原件零改动（`1e34fd87224e5a1c83ec1db513777044ab8cb11c848cdfe6815898b6d58a0fe3`）。
- **冻结候选规模与聚合指纹**：共 **40 份** 已跟踪代码与测试候选文件（0 新增、0 删除），按相对 POSIX 路径 ASCII `Ordinal` 排序、`<sha256>  <path>\n`（LF）口径聚合 SHA-256 为 `4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b`。
- **只读离线工具链校验（全绿）**：`pnpm test:refactor` **214/214 通过**（38 套件，0 失败）；`pnpm type-check` **0 错误**；`astro check` **468 文件 0 错误 0 警告**（30 hints）；`biome check`（38 份非 `.astro` 候选文件）**0 错误 0 警告**；`git diff --check`（40 份已跟踪修改文件）**0 告警**。
- **分轨结论与本地停靠声明**：架构设计、代码实现与离线自动化/集成校验均达 **`通过`/`有条件通过`**（K01–K10 + P2-A/B/C + D-1～D-7 离线闭环，0 未决 P0/P1，经 19 轮全新只读独立审查含 `R-C04-FINAL` 终审确认）；但 **Batch 3（F13 / C3）、隔离 Chrome 30+ 组合、物理真机与本地生产构建均为 `BLOCKED / 未验`**，工程发布结论严格维持 **`BLOCKED`（非 `RELEASE_PASS`）**。当前全部改动留守本地工作区，未暂存、未提交、未推送、未部署，等待用户决策与 Codex R05 独立终审。

---

## 第五轮架构整改与收口（BLOG-ARCH-C-C05，对应 Codex R05）

> 完整逐项证据、46 份 64 位逐文件 SHA-256 清单、反例与回退方案见 [site-audit-antigravity-187db9d1-c05.md](site-audit-antigravity-187db9d1-c05.md) 与 [site-audit-codex-187db9d1-r06-handoff.md](site-audit-codex-187db9d1-r06-handoff.md)。本节严格遵守 F15 脱敏规范，仅使用仓库相对路径与匿名审查代号。

### 1. C05 批次进度与独立审查汇总（全部采用全新 `Gemini Neon (XHigh)` 只读代理，零复用）

| 批次 | 覆盖范围（R05 编号与随批项） | 实施者 | 独立审查链（均全新代理） | 静态与离线结论 | 运行态 / 浏览器 |
| --- | --- | --- | --- | :---: | :---: |
| **Batch 0** | 修订设计 `c05.1` 与排他写锁（含 `E-1`～`E-8`、`P1-1`～`P1-5`） | 总负责人 | `R-C05-DES`（需修复）→ `R-C05-DES-V2` | **`有条件通过`**（0 P0） | `未验` |
| **Batch 1A** | **R05-02 / R05-03 / R05-04 物化底座**（`scripts/content-materialization.ts`、`tests/refactor/content-sync-boundary.test.ts`） | `Impl-A` | `R-C05-B1A`（需修复）→ `R-C05-B1A-R2` | **`通过`**（0 P0 / 0 P1 / 1 P2） | `未验`（真实双仓未跑） |
| **Batch 1B** | **R05-01（P0）+ R05-04 前后端**（`scripts/dev-content-bridge.ts`、`astro.config.mjs`、新增 `src/components/controls/displaySettingsSave.ts`、`DisplaySettingsIntegrated.svelte`、`content-sync-boundary.test.ts`、新增 `display-settings-save.test.ts`） | 总负责人 | `R-C05-B1B`（需修复，1 P0 / 2 P1）→ `R-C05-B1B-R2` | **`有条件通过`**（0 P0 / 0 P1 / 4 P2） | `未验`（真实 dev 未跑） |
| **Batch 2A-History** | **R05-06**（`selectionStore.ts`、`Waline.astro`、`CommentsSidebar.svelte`、`swup-visit-ownership.test.ts`） | 总负责人 | `R-C05-B2A-HIST` → `R2`（需修复）→ `R-C05-B2A-HIST-R3` | **`有条件通过`**（0 P0 / 0 P1 / 1 P2） | `未验` |
| **Batch 2A-Search** | **R05-07**（`pagefind-client.ts`、`Search.svelte`、`pagefind-client.test.ts`） | `Impl-Search` | `R-C05-B2A-SEARCH`（需修复）→ `R-C05-B2A-SEARCH-R2` | **`有条件通过`**（0 P0 / 0 P1 / 1 P2） | `未验`（生产索引未验） |
| **Batch 2B** | **R05-05 + 2B 测试纠偏**（`chatDraftScope.ts`、`ChatComposer.svelte`、`chatSession.svelte.ts`、`chat-draft-scope.test.ts`、`c2b2-chat-consumers.test.ts`） | `Impl-B` | `R-C05-B2B` | **`有条件通过`**（0 P0 / 0 P1 / 1 P2） | `未验` |
| **Batch 2C** | **2C 浮层 P2 解耦 + `INT-R2 P2-02`**（`overlayCoordinator.ts`、`siteHostAdapter.ts`、`siteOverlayState.svelte.ts`、`SiteOverlayHost.svelte`、`c2b2-site-consumers.test.ts`、`coordinator-handles.test.ts`、`architecture-guard.test.ts`） | 总负责人 | `R-C05-B2C`（需修复）→ `R-C05-B2C-R2` | **`有条件通过`**（0 P0 / 0 P1 / 2 P2） | `未验` |
| **Batch 3** | **F13 / C3** 三端布局、聊天视口与 30 格实测 | — | 未启动（环境阻塞） | **`BLOCKED`**（0 改动） | **`BLOCKED`**（`4321` 未监听） |
| **跨模块集成与交付** | 全量 46 份冻结候选跨批集成（五大接缝 + 4 组交叉探针）与 F15 脱敏文档交付 | 总负责人 | `R-C05-INT`（**`有条件通过`**，0 P0 / 0 P1 / 3 P2）→ `R-C05-FINAL`（**`有条件通过`**，0 P0 / 0 P1 / 3 纯文档 P2 已吸收 / 0 新增代码级发现） | **`有条件通过`**（离线集成与脱敏交付闭环） | **`BLOCKED / 未验`** |

### 2. C05 冻结候选指纹与分轨结论
- **源码基线 / 当前 HEAD**：源码基线 `main@187db9d15d60ce7df45abbb866d7541a5ec3c726`，当前主仓 `HEAD a9ade63c7bdce1a755f37f95d632a65c2132f056`（0 代码漂移，`STAGED_COUNT=0`）；相邻私有内容仓干净零触碰（`CONTENT_DIRTY_COUNT=0`）；R05 两份原件零改动。
- **冻结候选规模与聚合指纹**：共 **46 份** 代码与测试候选文件（44 份已跟踪修改 + 2 份新增，0 删除），按相对 POSIX 路径 ASCII `Ordinal` 排序、`<sha256>  <path>\n`（LF）口径聚合 SHA-256 为 `16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac`。
- **只读离线工具链校验（全绿）**：`pnpm test:refactor` **242/242 通过**（41 套件，0 失败）；`pnpm type-check` **0 错误**；只读 `astro check` **469 文件 0 错误 0 警告**（30 hints 均为未改动既有文件）；`biome check`（44 份非 `.astro` 候选文件）**0 错误 0 警告**；`git diff --check`（44 份已跟踪修改）与 2 份新增文件空白检查 **0 告警**。
- **分轨结论与本地停靠声明**：（历史记录保留）原 C05 小结曾宣称 R05-01～07 与 2B/2C 已达 0 未决 P0/P1；经 [Codex R06](site-audit-codex-187db9d1-r06.md) 独立复证存在 A–D 四项残余/相邻遗漏（1×P0、3×P1，含同步调用模型未模拟真实浏览器监听器间 microtask checkpoint），该闭合主张已更正，实际整改与闭合见下方第六轮 C06 台账。Batch 3（F13 / C3）、隔离 Chrome 30 格实测、物理真机与本地生产构建维持 **`BLOCKED / 未验`**，工程发布结论维持 **`BLOCKED`**。

---

## 第六轮架构整改与收口（BLOG-ARCH-C-C06，对应 Codex R06）

> 完整逐项前后反例证据、12 份冻结代码测试 64 位 SHA-256、更正声明、剩余观察项与回退路径见 [site-audit-antigravity-e574e365-c06.md](site-audit-antigravity-e574e365-c06.md)。本节严格遵守 F15 脱敏规范，仅使用仓库相对路径与匿名审查代号。

### 1. C06 批次进度与独立审查汇总（全部采用全新 `Gemini Neon (XHigh)` 只读代理，零复用）

| 批次 | 覆盖范围（R06 A–D） | 实施者 | 独立审查链（均全新代理） | 离线与组件实测结论 | 实站 / 发布线 |
| --- | --- | --- | --- | :---: | :---: |
| **组 0（起点归档与反例基线）** | 按授权归档推送 C05 基线（`1594d67e` + `e574e365`）并在该基线复现 A–D 全部 4 项反例 | 总负责人 | — | 4/4 反例复现坐实 | `4321` 未监听 |
| **组 1（A · P0 + B · P1）** | 字段级+槽位级编辑账本、全路径三路对账、IDB v2 `previewId`、同事务 CAS 清理、单槽增量同步与三处拖放异常捕获（7 文件） | 总负责人 | `R-C06-AB`（需修复，1×P0 + 8×P1）→ `R-C06-AB-R2`（**通过**，0 P0 / 0 P1 / 4 P2，随后拔除 `P2-R2-1`） | **`通过`**（9/9 单测 + Chrome 159 真编译组件/双标签真 IDB 15 项全通） | `BLOCKED / 未验` |
| **组 2（D · P1）** | 宏任务释放组件自有临时 `data-no-swup`、连点续期、跨页/修饰键即时撤销与 `onDestroy` 清理（2 文件） | 控件实施者 `Impl-D` | `R-C06-D`（**通过**，0 P0 / 0 P1 / 1 P2 + 1 范围外观察项） | **`通过`**（26/26 单测 + 旧逻辑变异 4 fail + Chrome 159 三视口实点与键盘 Enter 全通） | `BLOCKED / 未验` |
| **组 3（C · P1）** | 同账号房间键兼容可选 `preservedDraft` 双份持久化、多条目恢复槽与跨实例忽略/发送/编辑/刷新闭环（4 文件） | `Impl-C` → `Impl-C-R2` | `R-C06-C`（需修复，4×P1）→ `R-C06-C-R2`（**通过**，0 P0 / 0 P1 / 3 P2） | **`通过`**（36/36 单测 + 13/13 消费方 + 真实生产分支抽取 Probe A–L 全绿） | `BLOCKED / 未验` |
| **整轮集成与终稿终审** | 全量 12 份冻结改动跨批回归、离线工具链与 F15 脱敏文档更正 | 总负责人 | `R-C06-FINAL`（**通过**，0 P0 / 0 P1 / 0 新增代码 P2；2 项纯文档微调已吸收） | **`通过`（259/259 单测、TS/Astro/Biome/diff 全 0 错）** | **`BLOCKED`** |

### 2. C06 冻结指纹与离线/发布分轨裁决
- **本轮起点基线**：`main@e574e365129f412dac66fca8bb6e6a417d650231`（源自 `1594d67e` C05 46 份候选 + `e574e365` 8 份审计文档，零同步影子）；相邻私有内容仓干净（`CONTENT_DIRTY_COUNT=0`）；历史审计原件零改动。
- **12 份本轮冻结代码/测试聚合 SHA-256**：`48960c92c2230510bbd64ec92cb65a009529041a10188d2b84b62fdfd7618da1`。
- **只读离线工具链（全绿）**：`test:refactor` **259/259**（43 suites）、`tsc --noEmit --isolatedDeclarations` **0 错**、`astro check --noSync` **469 文件 0 错 0 警告**、`biome check` **12/12 改动文件 0 错**、`git diff --check` **0 告警**。
- **分轨裁决**：**离线整改（第 2、3 轨）已闭合**；**Batch 3（F13 / C3）、实站 `4321` 30 格实测（`0/30`）、物理真机、本地生产构建及工程发布放行线维持 `BLOCKED`（非 `RELEASE_PASS`）**。
