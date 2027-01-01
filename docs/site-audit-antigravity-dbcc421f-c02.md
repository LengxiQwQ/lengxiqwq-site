# LengxiQwQ Site 全站架构二次复审整改交付与验收总报（`BLOG-ARCH-C-R02` / `c02`）

> **任务回执编号**：`BLOG-ARCH-C-R02`（接续 `BLOG-ARCH-C-R01` / `c01`）  
> **总负责人**：Antigravity Chief Architect（本主会话 `ad859355-4e6d-46e7-9a9f-c314207c4541`）  
> **受审主仓基线**：`D:\Projects\lengxiqwq-site` · 分支 `main` · 冻结提交 `HEAD dbcc421ff9d6e4227d1c6aaea7a71cb54fddc6d0`（`dbcc421f`；本轮**零暂存 `STAGED=0`、零提交、零推送、零部署、零关机、零外传**）  
> **相邻内容仓基线**：`D:\Projects\lengxiqwq-site-content` · 分支 `main` · `HEAD 39a8fdd1462516b2fb34f0340c6e722addf4a8a9`（`39a8fdd`；**`CONTENT_DIRTY=0`，100% 干净零触碰**）  
> **保留原件的外部/历史审计依据（全量 64 位 SHA-256 核验一致，零改动）**：
> - [`docs/site-audit-codex-dbcc421f-r01.md`](site-audit-codex-dbcc421f-r01.md) — `8cc95ed4f7ca26b687cc7628c240eff16d66bb35c30629357422de9a00094e43`
> - [`docs/site-audit-codex-dbcc421f-r01-remediation.md`](site-audit-codex-dbcc421f-r01-remediation.md) — `5515f30e26d0de62df0af1e0d4adb45d6ef2e0739719d702a8725b80a2397733`
> - [`docs/site-audit-antigravity-dbcc421f-c01.md`](site-audit-antigravity-dbcc421f-c01.md) — `3875cd5ab420e691cf57b1e149a395499188d8f9d62bcc60330000902f96f2e7`（C01 83 份基线报告）
> - [`docs/site-audit-codex-dbcc421f-r02.md`](site-audit-codex-dbcc421f-r02.md) — `01c3c24c6ee289424787e88e0bab5d2d3416ab006197b8ff1ac29a04f75b5bf6`（Codex R02 独立复审证据：`CHANGES_REQUIRED`）
> - [`docs/site-audit-codex-dbcc421f-r02-remediation.md`](site-audit-codex-dbcc421f-r02-remediation.md) — `c1ff944fe846ad909c7b59c1f5ecbd69c35131eb2604e1db758dffcc17d0bfb6`

---

## 一、总体结论与五轨验证分离声明

本报告严格区分**设计审查、离线静态/类型/编译/单测验证、隔离后台 Chrome 三端点击、真机实测与发布放行**；绝不把离线通过混同为运行态通过或可发布。

| 验证轨道 | 当前状态 | 确切依据与范围 |
| :--- | :---: | :--- |
| **1. R02 修订设计（Design `c02.1` 与排他写锁）** | **有条件通过** | 经全新最高阶独立只读审查 `R-C02-DES`（`需修复`）→ 修订为 `c02.1` → 全新 `R-C02-DES-V2` 判 **`有条件通过`**，并将其提出的 5 组收口条件（C1–C5）全部落入对应批次与独审门禁。 |
| **2. R02 全部 3 批（28 份 R02 改动文件）+ 合并 89 份冻结候选集的离线静态、类型、编译与单测验证** | **通过（静态与离线单测层）** | R02 全部 3 个批次（`R2-1`、`R2-2`、`R2-3`）均由全新最高阶独立只读审查代理（`Gemini Neon (XHigh)`，零复用）逐批复验至 **`通过`**，跨模块集成审查 `R-C02-INT` 判 **`有条件通过`**（R02 28 份冻结文件跨模块 **0 P0 / 0 P1**），整轮终审 `R-C02-FINAL` 判 **`有条件通过`**（全部纯文档勘误与终审行回填已完成），并实跑全部 4 项项目允许的只读本地检查通过：<br>- `pnpm test:refactor`：**144 / 144 通过**（33 suites，0 fail；含真实临时 `git init` 仓库工作树流式还原、Windows/POSIX 跨平台原子清单 `rename` 清理、Svelte 5 编译器状态机测试、真实转译 `state.ts` 异步竞态与滚动隔离测试、真实 `node:vm` 提取执行 `Navbar.astro` 与 `search.astro` Pagefind 加载器测试）；<br>- `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`）：**0 errors**；<br>- `.\node_modules\.bin\astro.cmd check`（466 文件）：**0 errors \| 0 warnings**（29 hints）；<br>- `.\node_modules\.bin\biome.cmd check`（R02 全 25 份受改 TS/Svelte/单测文件）：**0 errors \| 0 warnings**。 |
| **3. 隔离后台 Chrome 三端（桌面 / 平板 / 手机）真实点击验证** | **未验 / 阻塞** | 只读探测确认本地 `127.0.0.1:4321` 未监听（`Port4321Listening=False`）；按 `AGENTS.md` §3 红线**严禁代启 `pnpm dev` 或任何本地服务**，因此三端隔离后台 Chrome 真实点击流（0/30）、Swup 真实网络交互、叠层 `z-index`、`getClientRects()` 实测与 BFCache 真实浏览行为均**未验**。 |
| **4. 真机运行验证 & 生产构建产物核验** | **未验** | 未在 iOS Safari / PWA / iPad 分屏 / Android Chrome 真机执行任何测试；按规则未在本地运行 `pnpm build` / `pnpm check` / 实仓 `sync-content` / `reset-content`，生产构建产物（含 `import.meta.env.PROD` 下真实 `/pagefind/pagefind.js` 集成与 CSS 产出顺序）**未验**。 |
| **5. 最终发版 / 合入发布状态** | **【不可发布】** | 仍存在四项硬性未闭合门禁：① 本地无 `4321` 服务致隔离 Chrome 三端点击与真机实测 `未验`；② `astro.config.mjs` 的 `contentRepoWatcher`（`L855-972`）及两处 dev API 影子直写入口（`L255-269`、`L739-748`）尚未获专项授权接入 `applySinglePathWatcherEvent`/WAL 清单；③ Batch C3 大规模视觉/布局 CSS 与 24 处聊天紧凑断点 `@media` 原子迁移延后至 `4321` 就绪后实施；④ 本地 89 份候选改动未暂存、未提交、未推送、未部署，待交 Codex 复审。 |

---

## 二、硬性边界与双仓完整性核验

1. **双仓隔离**：主仓 `HEAD dbcc421ff9d6e4227d1c6aaea7a71cb54fddc6d0`（`STAGED=0`）；相邻内容仓 `HEAD 39a8fdd1462516b2fb34f0340c6e722addf4a8a9`（`CONTENT_DIRTY=0`，零修改）。
2. **禁止目录与用户无关改动零触碰**：`.github/workflows/`、`astro.config.mjs`、同步影子（`src/content/`、`src/config/`、`public/`）、5 份保留外审/历史文档（上方 SHA-256 100% 一致）以及用户既有未提交改动（`scripts/chat-music-sync/README.md`、`src/components/README.md` 等）均原样保留、零触碰；经脚本交叉比对 `git status --porcelain`，在 `src/`（排除同步影子）、`scripts/`、`tests/` 下**零越界额外改动（`UNEXPECTED_EXTRA_COUNT=0`）**。
3. **开发环境与安全红线**：全程未启停/重启/杀 `pnpm dev`；全程未在实仓执行写盘/同步/清理/构建命令；全程仅执行正常功能回归与防御性边界验证，**未执行任何攻击复现、漏洞利用或削弱密码保护**；零邮件外发，零本机私密资料外传。
4. **未决产品交互零擅改**：保留 Hero 壁纸圆点既有语义、跨静态分页零自动改写浏览器 URL、保留桌面 `/chat/` 顶栏 `.mj-music-btn` 与原版流萤默认体验。

---

## 三、Codex R02 全部缺陷（D1–D6 + P1-07 + P1-08）逐项裁决与闭环矩阵

> 以下逐项对照 [`docs/site-audit-codex-dbcc421f-r02.md`](site-audit-codex-dbcc421f-r02.md) 与 [`docs/site-audit-codex-dbcc421f-r02-remediation.md`](site-audit-codex-dbcc421f-r02-remediation.md) 独立核实并实施最小精准修复。

| 编号 | 级别 | Codex R02 核心问题 | 本轮裁决、最小修复与防御性验证证据 | 当前状态 |
| :--- | :---: | :--- | :--- | :---: |
| **D1** | **P0** | 内容物化与恢复写入周期缺口：删源配置误残留、`git checkout HEAD --` 污染暂存区/大文件缓冲风险、写盘中途 `SIGKILL`/`EBUSY` 破坏清单一致性、`skipped-no-source` 生命周期与只读诊断缺口、开发监听器无清单保护 | 1. **清单 v2 + 写前 `in-progress` WAL**：`scripts/content-materialization.ts` 写盘前原子落盘 `status: "in-progress"` + `pendingOps`（含 `priorSha256`/`targetSha256`），`writeManifestAtomic` 失败自动清理 `.tmp.*` 临时文件；后续 `sync`/`reset` 经 `reconcileInProgressManifest` 逐条比对磁盘真实 SHA-256 对账，多次冲突 `reset` 保留未决 `pendingOps` 维持 `in-progress`。<br>2. **删源严格分流**：`cleanable` 删源的 `overwritten-tracked` 删盘转 `deleted-preset`（不反放回示例文）；非 `cleanable`（如 `src/config/*`）删源恢复工作树 `HEAD` 并移出清单。<br>3. **纯工作树流式恢复（不碰 Git 索引、零 `maxBuffer`、兼容 Windows CRLF/二进制）**：移除 `git checkout HEAD --`，改为同目录临时文件 + `spawnSync("git", ["cat-file", "--filters", "HEAD:<relPath>"], { stdio: ["ignore", tmpFd, "pipe"] })` + `fs.renameSync`；四处入口（`inspect`/`sync`/`reset`/`watcher`）统一经 `isBaselineHeadDrifted` 判漂移（含 `currentHead === null` fail-closed）；拦截目录替换防未捕获 `EISDIR`。<br>4. **`skipped-no-source` 双向门控与纯只读 `--inspect`**：`scripts/sync-content.ts` 找不到源仓时遇既有活跃清单 fail-closed 报错，支持零写盘 `--inspect`；`scripts/reset-content.ts` 正确处理空 `skipped-no-source` 与空 `committed` 空目录清理。<br>5. **单路径受管监听助手与未接线边界**：导出并实测 `applySinglePathWatcherEvent`（防 `..` 穿越、写前单条 WAL 零泄漏、全链路 `try/catch`）；**`astro.config.mjs` 三处 dev 影子写入口（`contentRepoWatcher` `L855-972` 及 dev API 写 `src/config/friendsConfig.ts` `L255-269`、镜像写 `public/wallpapers/chat/...` `L739-748`）暂未接线，待专项授权**。<br>6. **验证**：`tests/refactor/content-sync-boundary.test.ts`（5/5 通过，含真实临时 `git init` 仓 + 跨平台 `writeManifestAtomic` `syscall === "rename"` 实测）。 | **CLI/库层已静态与单测闭合（`astro.config.mjs` 未接线；实仓未跑）** |
| **D2** | **P0** | 聊天室同账号普通房间切换时待发附件（`pendingImages` / `pendingImageSources`）未隔离，可能串房发送 | 1. `src/components/pages/chat/window/chatDraftScope.ts` 新增 `buildComposerScopeKey`（普通房 `u:<owner>|<roomId>|__room__`、线程 `u:<owner>|<roomId>|<threadUid>`，共用 `u:<owner>|` 前缀被 `purgeOwnedEntriesFromMap` 全清）、`buildActiveAttachmentScopeTag`、`createScopedAttachmentCache` 与 `assertAttachmentsMatchScope`。<br>2. `src/components/pages/chat/window/ChatComposer.svelte` 新增模块级内存 `roomAttachmentDrafts`（注册 `registerOwnerScopedCleanup`，绝不落盘 `localStorage`），在增删图/媒体、`login-preserve-and-claim`（`"" -> userA` 认领）、发送成功后全同步；`scope-switch` 无论 `isEditingNow` 一律切换/清空附件（匿名态不进共享缓存）；发送与原图上传回包前后双验作用域快照并刷新 `uploadNote`。<br>3. **验证**：`tests/refactor/chat-draft-scope.test.ts` + Svelte 编译 0 错 0 警 + `R-C02-B1` 通过。 | **已静态与单测闭合（运行态未验）** |
| **D3** | **P0** | 音频焦点归属竞态：`MusicManager.astro` 迟到 `ended`/`error` 与 2000ms 跳曲定时反向抢焦；`chatPrivateMusic.svelte.ts` 同元素乱序 `await player.play()` 误停更新的私有播放及漏网 `onended`/`onpause` | 1. `src/components/features/MusicManager.astro` 在 `ended`、`error` 入口及 2000ms `errorSkipTimeout` 回调对称补齐 `activePlayVersion !== playVersion \|\| !canControlMediaSession() \|\| (activeFocusToken && !activeFocusToken.isCurrent())` 守卫（保留无协调器早启正常切曲与单曲循环）。<br>2. `src/components/pages/chat/chatPrivateMusic.svelte.ts` 新增 `isSupersededByNewerPrivateFocus(expectedToken, player)`，修复全部 5 处 `await player.play()` 过期守卫（`onerror` 两处统一使用闭包捕获的 `boundToken`，7 处焦权校验全用 `boundToken`），仅非同源接管时 `player.pause()`；`onended` 补 `requestSeq` + `boundToken.isCurrent()`，`onpause` 补 `audioEl`/`paused`/`requestSeq` 守卫。<br>3. **验证**：`tests/refactor/coordinator-handles.test.ts` + `tests/refactor/c2b2-chat-consumers.test.ts`（含 Svelte 编译真实状态机实跑）+ `R-C02-B1` 通过。 | **已静态与单测闭合（运行态未验）** |
| **D4** | **P1** | 显式 `?theme=` 软导航被忽略、跨路径 `popstate` 与 BFCache `pageshow(e.persisted)` 失步、慢切时 `history.replaceState` 误改未提交历史项、`pathsEqual` 未剥离 `?query` 误判首页/聊天页 | 1. `src/core/selectionStore.ts` 同步原子维护 `committedPathname` + `committedSearch`（懒种入同拍捕获 `pathname+search`），导出 `parseCommittedRouteParts`、`getCommittedSearch`、`getCommittedUrl`、`getSelectionIntentSeq`、`getCurrentPageInstanceId`。<br>2. `src/components/home-themes/state.ts` 建立唯一外部边界入口 `applyExternalThemeBoundary(rawUrl, opts)`：统一服务 `content:replace`、同路径 `popstate`、BFCache `pageshow(e.persisted)`；尊重软导航在途更新的用户选择意图；命中同主题或同步提交前均先调 `beginSelectionIntent()` 作废更早异步换肤；仅 4 类资源全在内存就绪才同步提交，否则不预写存储改走 `switchHomeThemeWithStatus(..., { preserveScrollPosition: !fromRouteSync, fromRouteSync })`（禁用路由进入时回拽旧页 `scrollY` 且不掐断新页 Swup 滚顶）；`setHomeTheme` 删冲突 `?theme=` 前同时校验归一化 `pathname` 与 `committedSearch` 并回写 `committedSearch`。<br>3. `src/utils/swup-transitions.ts` 4 处 `pathsEqual` 全剥离 query/hash、5 处冷启动/回落带 `search`、`link:click` 比对 `getCommittedSearch()`、`visit:start` 用 `WeakMap` 传 `intentSeqAtVisitStart`。<br>4. `src/components/home-themes/services/themeRuntime.svelte.ts` 对齐 `normalizeRoutePathname` `popstate` 与 `pageshow(e.persisted)`（`recheckStorage: true, skipPersist: true`）并对称解绑。<br>5. **验证**：`tests/refactor/swup-visit-ownership.test.ts`（真实转译执行 `state.ts` 覆盖 Codex R02 `/archive/?theme=classic-firefly` 反例、异步竞态取消、非 0 `scrollY` 路由同步异步降级、同路径异查询慢切 `replaceState` 保护、BFCache 零回写）+ `R-C02-B2-R2` 通过。 | **已静态与单测闭合（运行态未验）** |
| **D5** | **P1** | 显式直达静态分页（如 `/3/`）被陈旧 `anchorPostId` 劫持回第 2 页；跨族换肤高卡片负 `rect.top` 缺相对偏移钳位 | 1. `src/core/homeFeedState.ts` 新增绑定 `{ postId, relativeOffsetPx, filterSig, targetFamily, pageInstanceId }` 的 `PendingThemeSwitchAnchor` 与 `consumePendingThemeSwitchAnchor`、`clearPendingThemeSwitchAnchor`、`buildHomeFeedFilterSig`、`clampAnchorViewportOffset`、`captureVisibleHomePostAnchor`（动态测可见顶栏高度并带残缺 DOM 守卫，钳位 `[headerOffset, max(headerOffset, vh - 120)]`）及 `alignViewportToPostAnchor(..., preferredOffsetPx)`。<br>2. `src/components/home-themes/state.ts` 跨族换肤仅在 `commit()` 落盘一次性锚点，并在 `syncHomeThemeForRoute` / 新换肤 / `astro-static` 对齐后清空。<br>3. `src/components/home-themes/macaron/MacaronCenterFeed.svelte` 保持 `computeRestoredPage` 纯函数（零消费副作用）、基于 `feed`/`persisted` 算 `filterSig`（C4-3）、仅三键全匹配时由 `$effect` 消费并 rAF 复核 `pageInstanceId` 后对齐（`onMount` 清理 rAF）；默认流无一次性锚点时 `initRoutePage > 1` **无条件压过旧 `anchorPostId` 与 `familyPages`**，零自动改写 URL。<br>4. **验证**：`tests/refactor/old-page-and-rail.test.ts`（覆盖 Codex R02 精确反例：36 篇、旧 `anchorPostId="post-7"`、classic=10/8 映射至页 4/3、顶栏 100→118 vs 隐藏回落 92）+ `R-C02-B2-R2` 通过。 | **已静态与单测闭合（运行态未验）** |
| **D6** | **P1** | 导航抽屉缺焦点陷阱与跨断点 DOM 可见性收起、浮层 `Escape` 门控不统一与向隐藏触发器归焦、`Ctrl+K` 阻塞模态放行条件不完整 | 1. `src/components/home-themes/macaron/MacaronNavbar.svelte` 统一 `openMobileDrawer`/`dismissMobileDrawer`、C5 `isElementVisible`（`isConnected` + `!closest("[inert]")` + `display/visibility` + `getClientRects`）、`tick()` 复核 `mobileDrawerOpen`、`activeBeforeClose` 排除 `document.body`/`document.documentElement`、可见元素 `Tab` 陷阱与 `Escape` 避让 `hasActiveBlockingModal` + `.mj-search-overlay`、零 `>= 1120` 魔数改按 DOM 可见性 `onResize` 自动收起。<br>2. `src/components/home-themes/SiteStyleSwitcher.svelte`、`src/components/home-themes/macaron/MacaronSearchModal.svelte`、`src/utils/floating-panel-utils.ts` 统一 `Escape` 守卫（`defaultPrevented`/`isComposing`/`hasActiveBlockingModal`/`.mj-search-overlay`）与可见归焦（移除 `?? triggers[0]`）。<br>3. `src/layouts/siteHostAdapter.ts` `Ctrl+K` 在 `hasActiveBlockingModal(document)` 为真时无条件放行。<br>4. **验证**：`tests/refactor/c2b2-site-consumers.test.ts` + `tests/refactor/coordinator-handles.test.ts` + `R-C02-B3-R2` 通过。 | **已静态与单测闭合（运行态与真机键盘未验）** |
| **P1-07** | **P1** | `BackgroundWallpaperConfig` 未声明可选 `assetOverrides` / `extraAssets` 覆写字段 | `src/types/backgroundWallpaper.ts` 按 `SiteWallpaperCatalogOverrides` 精确补齐可选 `assetOverrides?: Readonly<Record<string, Partial<SiteWallpaperAsset>>>` 与 `extraAssets?: readonly SiteWallpaperAsset[]`；`tsc --noEmit` 0 错。 | **已静态与单测闭合** |
| **P1-08** | **P1** | `Navbar.astro` 与 `search.astro` 双套 Pagefind 加载器失败写入假 mock `window.pagefind` 阻断重试、`!response.ok` 处理与事件派发不一致、`search.astro` 脚本在 `</MainGridLayout>` 外跨页泄漏 | 1. `src/components/layout/Navbar.astro` 与 `src/pages/search.astro` 统一 `window.__loadPagefind` + 共享 `window.__pagefindLoadPromise`（同步别名 `window.__pagefindLoading` 兼容 `global.d.ts`）；`!response.ok` 抛错；失败清空双槽且**绝不写入假 mock `window.pagefind`**，支持真实重试；仅实际发起加载的函数单次双派发 `document` 与 `window`。<br>2. `src/pages/search.astro` 将 Pagefind `<script is:inline>` 完整移入 `<MainGridLayout>` 内归属 `#swup-container` 生命周期（离开卸载、软切重进加载并复用已有加载器）。<br>3. **验证**：`tests/refactor/c2b2-site-consumers.test.ts` 真实 `node:vm` 提取并执行两份 `.astro` 内联脚本覆盖 4 大场景 + `R-C02-B3-R2` 通过。 | **已静态与单测闭合（生产产物与真实 `/pagefind/pagefind.js` 未验）** |

---

## 四、R02 实际派单、写锁移交与零复用独立审查台账（完整 Conversation ID）

> **合规核验**：全程严格遵守“最多 2 实现者（`Impl-A`/`Impl-B`）+ 1 轮换全新最高阶独审（`Gemini Neon (XHigh)`）”；每共享文件唯一写者、单批书面移交并在通过后交还；**作者零自审**；**R02 全部 13 次独立审查（2 轮设计 + 9 轮批次代码与增量复验 + 1 轮跨模块集成 + 1 轮整轮终审）100% 使用全新独立只读上下文（Conversation ID 互异、零复用）**。前置 C01 的 6 名实现者与 20 次零复用独审台账完整保留于 [`docs/site-audit-antigravity-dbcc421f-c01.md`](site-audit-antigravity-dbcc421f-c01.md) §四。

### A. R02 实现代理派单记录

| 角色代号 | 完整 Conversation ID | 负责批次与独占写锁范围 | 临时书面移交与归还状态 |
| :--- | :--- | :--- | :--- |
| **Chief Architect** | `ad859355-4e6d-46e7-9a9f-c314207c4541`（本主会话） | Design `c02`/`c02.1`；Batch R2-1 D1（4 文件及 R2–R5 收口）；Batch R2-2 Phase 2a（6 文件及 R2 收口）；Batch R2-3 宿主 3 文件 + R2 3 文件与 `coordinator-handles.test.ts` 收口；总报 `c02.md` | 持有共享核心写锁；作者不自审，全部送全新独审 |
| **Impl-A（Batch R2-1）** | `7fbd4fc7-39ca-4a91-ab68-98a5c3098186` | Batch R2-1 D3-Site（`MusicManager.astro`、`coordinator-handles.test.ts`） | 获批单批移交 `MusicManager.astro`，R2-1 通过后已收回 |
| **Impl-B（Batch R2-1）** | `914e9976-dba2-43fc-ae9f-b7afd9c9479a` | Batch R2-1 D2 + D3-Chat（`chatDraftScope.ts`、`ChatComposer.svelte`、`chatPrivateMusic.svelte.ts`、`chat-draft-scope.test.ts`、`c2b2-chat-consumers.test.ts`） | 严格限定聊天目录与对应测试，零越界 |
| **Impl-A（Batch R2-2 2b）** | `beadb1f7-392f-48a2-bb29-e621fb23af68` | Batch R2-2 Phase 2b D5（`MacaronCenterFeed.svelte`、`old-page-and-rail.test.ts`），硬串行于 Phase 2a 落盘之后 | 无共享核心移交 |
| **Impl-A（Batch R2-3）** | `1606ec1e-c243-443f-a702-47a02ed4d9ea` | Batch R2-3 D6 + P1-08（`MacaronNavbar.svelte`、`SiteStyleSwitcher.svelte`、`MacaronSearchModal.svelte`、`Navbar.astro`、`search.astro`、`c2b2-site-consumers.test.ts`） | 获批单批移交上述 6 文件，R2-3 初版落盘后收回，二轮 3 文件由总负责人收口后通过 |

### B. R02 独立最高阶只读审查台账（全部 `Gemini Neon (XHigh)`，零复用）

| 序号 | 审查代号 | 完整 Conversation ID | 审查范围 | 静态/逻辑结论 | 运行/Chrome/真机结论 | 关键拦截与复验结果 |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `R-C02-DES` | `1d6d61d2-cd6b-4b68-85e7-957180ca403a` | Design `c02` 与写锁方案 | `需修复` | `未验` | 拦截 6 组设计缺口（流式工作树还原、写前 `in-progress` 实态哈希对账、`PendingThemeSwitchAnchor` 生命周期与安全钳位、移除 `>=1120` 魔数、Pagefind 共享槽与 `global.d.ts` 兼容） |
| 2 | `R-C02-DES-V2` | `20f7bf40-a3f8-4487-8be6-f00fc2362401` | Design `c02.1` 复核 | `有条件通过` | `未验` | 放行实施并列 C1–C5 硬性收口条件（含 `swup-transitions.ts` 4 处 `pathsEqual` 去参、`MacaronCenterFeed` 基于 `persisted` 算 `filterSig`、C5 可见性判定） |
| 3 | `R-C02-B1` | `6353a45d-d17a-4ce4-a272-58a47a795c60` | Batch R2-1（D1+D2+D3）全量盲审 | D2/D3 **`通过`**；D1 `需修复` | `未验` | 一次性通过 D2、`MusicManager`（D3-Site）与 `chatPrivateMusic`（D3-Chat）；检出 D1 3 项状态机/门控缺陷（D1-1/2/3） |
| 4 | `R-C02-B1-R2` | `d60b28ec-f125-4f1a-9a92-889fa28832b1` | D1 二轮复验 | `需修复` | `未验` | 确认 D1-1 主路径与 D1-2 闭合；检出 `inspectContentWorkspace` 漏判 `currentHead===null`、watcher `add/change` 未全包 `try/catch`、`reset` 缺 `isDirectory()` 防 `EISDIR` |
| 5 | `R-C02-B1-R3` | `a21f67ac-449c-41d1-8dca-34beffa6f3a8` | D1 三轮复验 | `需修复` | `未验` | 确认生产源码 3 项 P1 全闭合；检出单测 2 项 P1（`MappingSpec` 多余 `cleanable` 属 TS2353、Windows 专属 `chmod 0o444` 在 POSIX 必挂）及 watcher 写前 WAL 建议 |
| 6 | `R-C02-B1-R4` | `23fa024b-5620-45ca-aaae-a5202435fd80` | D1 四轮复验 | `需修复` | `未验` | 确认 watcher 写前单条 WAL、预检 `hadIoFailure` 与 `MappingSpec` 闭合；揪出 1 处假绿单测（`recordSkippedNoSourceLifecycle` 在 `readFileSync(dir)` 提前抛 `EISDIR` 未到达 `writeManifestAtomic`） |
| 7 | `R-C02-B1-R5` | `3a9696da-31bf-425e-ae9d-9a6c6e01df3e` | D1 五轮收口复验 | **`通过`** | `未验` | 确认导出并实测 `writeManifestAtomic` 真实 `syscall === "rename"` 与 `.tmp.*` 零残留、非 `cleanable` `unlink` 前置 `getHeadFileSha256 === null` 门控与双 WAL 回归测试全部闭合 |
| 8 | `R-C02-B2` | `488729ab-6019-46bd-adbd-c650207be113` | Batch R2-2（D4+D5 8 文件）全量盲审 | `需修复` | `未验` | 确认 D4-2/3/4 与 D5 通过；检出 2 项竞态 P1（`applyExternalThemeBoundary` 同主题早退漏 `beginSelectionIntent()`；软导航异步降级回拽旧页 `scrollY`）与 1 项顶栏高度 `74+18=92` 假绿 P2 |
| 9 | `R-C02-B2-R2` | `e95ba5e8-9b7d-4be6-9f0a-5bbf8c610d29` | Batch R2-2 二轮复验 | **`通过`** | `未验` | 确认 2 项 P1 与 1 项 P2 及新增真实异步挂起单测全部闭合，0 P0 / 0 P1，无回归 |
| 10 | `R-C02-B3` | `645144f2-2422-417b-9845-454e0a6f2b34` | Batch R2-3（D6+P1-07+P1-08 10 文件）全量盲审 | `需修复` | `未验` | 确认 9 份文件核心逻辑达标；检出 `search.astro` Pagefind 内联脚本位于 `</MainGridLayout>` 外缺 Swup 卸载的 P1 及 `MacaronNavbar` `document.body` 聚焦回退 P2 |
| 11 | `R-C02-B3-R2` | `03adf13d-0f2b-4352-869e-632d44f4afe6` | Batch R2-3 二轮复验 | **`通过`** | `未验` | 确认 `search.astro` 脚本移入 `<MainGridLayout>` 内归属 `#swup-container`、`MacaronNavbar` 排除 `body/documentElement` 与两项新增断言全部闭合，0 P0 / 0 P1 |
| 12 | `R-C02-INT` | `6647e0cb-7be1-4cf9-9ba4-346132d72edf` | 全站跨模块集成审查（R02 28 文件 + C01 宿主边界） | **`有条件通过`** | `未验` | R02 冻结 28 份文件跨模块 **0 P0 / 0 P1**；逐项验证 D1–D6 + P1-07/08 及 `/3/`、`/search/`、`/chat/`、`/archive/` 软导航联动，登记 6 项 P2 观察项与 `astro.config.mjs` 三处 dev 未接线入口 |
| 13 | `R-C02-FINAL` | `8c296224-83ea-4738-bced-c03f219d02cf` | 整轮终审（`c02.md` 真实性、89 份指纹完整性、43 ID 零复用与发版红线） | **`有条件通过`**（已按全部纯文档勘误闭环修订） | `未验` | 核实 D1–D6 + P1-07/08 全覆盖、全周期 43 个 Conversation ID 100% 互异零复用、89/28 份指纹与双聚合摘要一致；按勘误回填本行、`astro.config.mjs` 行号（`L255-269`/`L739-748`）、补跑 `pnpm type-check`（`--isolatedDeclarations` 0 错）及补充 C01 延后项与 `predev --inspect` 提示（按 `AGENTS.md` 纯文档回填不递归派审） |

> 归档路径：`C:\Users\LengxiQwQ\.gemini\antigravity\brain\ad859355-4e6d-46e7-9a9f-c314207c4541\scratch\` 留存 `design-c02.md`、`design-c02.1.md`、`c02-manifest-89.txt` 及全部独审归档（`reviewer-R-C02-*.md`），完整原始独审消息同步留存于对应子代理会话 `transcript.jsonl`。

---

## 五、冻结候选范围与完整 64 位 SHA-256 指纹清单

> **汇总指纹（按 ASCII `Ordinal` 字典序排列、LF 换行、`<64位小写SHA256>  <相对路径>\n` 格式计算 UTF-8 SHA-256，与 `LC_ALL=C sha256sum` 100% 可复现）**：
> - **合并总候选集（C01 83 份 + R02 新增触及 6 份 = 89 份：75 份修改 + 14 份新建）**：  
>   `AGG_ALL_SHA256 = 7dcc58f90ecc45b869b49c2b9da6247efdbf2079cdf468da0574fff461d378a0`
> - **其中 R02 本轮直接改动子集（28 份：22 份继承自 C01 再修 + 6 份 R02 新增触及）**：  
>   `AGG_R02_SHA256 = 2c74ed86fdc6a238a032b8935726f64b759fb5581196c367a6f31ddcbd11716a`
> - **明确排除在候选集外**：2 份用户既有未提交说明（`scripts/chat-music-sync/README.md`、`src/components/README.md`）、同步影子（`src/content/`、`src/config/`、`public/`）、5 份保留原件的外审/历史报告及本交付文档 `docs/site-audit-antigravity-dbcc421f-c02.md`。

### A. R02 本轮直接改动子集（28 份，按路径字典序）

```text
1ad53abbd97030e0a3bbfde8c3889657cba2c2c6910ab6c54858f27ec120370f  scripts/content-materialization.ts
5f24a2d0c99e1d08e4b6ee59be4e2f219a9f86c5db6056fc4c73b90ae5940bc9  scripts/reset-content.ts
6267d0313858e64c65403a537d80b8c8f33302bcc71598f3e2b525158d089c04  scripts/sync-content.ts
e28f169dc67a92b967ebfc79f025cf14477782f535d72308d5a4e011e460d4b0  src/components/features/MusicManager.astro
2bdfbb6f010582ca508cba071f1c0499b3af31cce87dddf1828dafe8c987ee00  src/components/home-themes/SiteStyleSwitcher.svelte
612b26bc18ac96b02ac9f7436ba685acd0b8d75de27a3fc345a4bd9c56fa1085  src/components/home-themes/macaron/MacaronCenterFeed.svelte
85266c2bd2842fb9aee9a5c78fdf32e74962fb06ca3b170156ffea6f366c2d5e  src/components/home-themes/macaron/MacaronNavbar.svelte
8e42b536f4640fe5c761ec6ea7f836768062f322702ef8b68183437c404948e8  src/components/home-themes/macaron/MacaronSearchModal.svelte
8fa86231e3ee250a16b3d5010e09c3146119470ae1b8ef1f4ceb6e8134b79e7e  src/components/home-themes/services/themeRuntime.svelte.ts
a4a15762e2fbfe7be819899f8e42ff58fb803f586069efd4537c04ed8fe69136  src/components/home-themes/state.ts
4a1713b5cd7f2f38359cd9b4a48017c2ed07cbfe4cf9325fce931331ca1c02dc  src/components/layout/Navbar.astro
06b8c3dd9315647c4af095db8d84c7e9e7826cb13501440c14138dd912329d9e  src/components/pages/chat/chatPrivateMusic.svelte.ts
76b73dd3e3eea1eb2b3433a3cbe0d7b2fc8bd3cf7db7dd378561ca6e121b8831  src/components/pages/chat/window/ChatComposer.svelte
39c260ffbfae12c2d0005d0c367667e47d20ae115b3d9877e765c35df71789ca  src/components/pages/chat/window/chatDraftScope.ts
6d3638ea30bbee5e8d8303e4b630bc7b330376646196582c47a3f1fe170e0598  src/core/homeFeedState.ts
c16cd2da9b0162f13752dfb3d319c5a35e770df337e96dec878193cccaaa5800  src/core/selectionStore.ts
6f5e39612c317eefdc5311b46241905e3eb0aba69c99cbd46ccb42ff38fe09dd  src/layouts/siteHostAdapter.ts
0513a141c9fdf804ada5aa5720564d85f56eaac282906c77d26ee6bdfb027957  src/pages/search.astro
d67a0e38fc4fece61303a70fa75295c1d824c3e39612605bea622228fc83575b  src/types/backgroundWallpaper.ts
2c9e01fa6eaf6e8f5d699bc7f83536f8758cf252d9d8c37a91c14b93d4ba6e1a  src/utils/floating-panel-utils.ts
bfb4783f77bdfc1a48dad82ecea4fbb4b9cba01f9d0da11710752f8755d29014  src/utils/swup-transitions.ts
53c6c3b83d801b2d0c54eedc3d3856a2d339950b815c90c26622c94f6453e211  tests/refactor/c2b2-chat-consumers.test.ts
bb393826c188a0b3df4c7c00bfa27219656f4e12425382116fb50ae9f4a58ad8  tests/refactor/c2b2-site-consumers.test.ts
b2606ed962977e0ba66f644213bbf140abe0ee956270841c16c632f9a112d83b  tests/refactor/chat-draft-scope.test.ts
bd882139ac271ce8b1823ecfd3bb3e09bb38071799bdd7119a1406567bbe9895  tests/refactor/content-sync-boundary.test.ts
bdf0a4c0fb5397c35cfcca3dbf23ff01d839f33aac519542403e945ee9187d97  tests/refactor/coordinator-handles.test.ts
6ce4134c30c74ebd053dca363036a59bc001681554c8372af0245f907761f13e  tests/refactor/old-page-and-rail.test.ts
2e0d19e4600c59f805d79780f1e1db10f426f25b2f355367330fca400e0736cc  tests/refactor/swup-visit-ownership.test.ts
```

### B. 全量合并冻结候选清单（89 份，按 ASCII `Ordinal` 字典序）

```text
1ad53abbd97030e0a3bbfde8c3889657cba2c2c6910ab6c54858f27ec120370f  scripts/content-materialization.ts
9996fa8f9e278ac43fe65829e60194edb51d3f9b045648c1e07c977f4b6727a8  scripts/generate-lqips.ts
5f24a2d0c99e1d08e4b6ee59be4e2f219a9f86c5db6056fc4c73b90ae5940bc9  scripts/reset-content.ts
6267d0313858e64c65403a537d80b8c8f33302bcc71598f3e2b525158d089c04  scripts/sync-content.ts
d07f773e493d92cc8f3f194b56fbfc8ef6e5be63eea211eb27af0c64b5e71375  src/components/comment/Waline.astro
b9863fc16f4b6ec15138d8a2d6e6186759e570c488588ef5adc7eddde6b29e71  src/components/controls/DisplaySettingsIntegrated.svelte
b70253cd926461e42552944ee9e614f9e0e8bfe1ed09b15b66470b43cfd770a8  src/components/controls/Search.svelte
ec8f80e77dbdb4ea5f67653601b243d2d0457d23c5ff94894f3453de59d7b417  src/components/features/FancyboxManager.astro
8fc01bb978299fccef95bd2ad7e1e18c7355870da91dec1282e4ebe85cc731dd  src/components/features/Live2DWidget.astro
e28f169dc67a92b967ebfc79f025cf14477782f535d72308d5a4e011e460d4b0  src/components/features/MusicManager.astro
ea5658143b277bc593b97596e865e5d2908c9788a90c125ff54a1072484a8814  src/components/features/MusicPlayerView.astro
70559fbe2c597ec7d77ad9a8de0bccaa1e61ada30f6d3dab169c6b52f4e651b7  src/components/features/SakuraEffect.astro
a7cb8de2f9e4ad1e4c87798467d10eb22699b804e74311fd9d22224c27ad53a1  src/components/features/SpineModel.astro
fda77ab9f6f76f3e8a98f81f12776142d3d10a04aba961486d5058373c6511fb  src/components/home-themes/HomeThemeInit.astro
2bdfbb6f010582ca508cba071f1c0499b3af31cce87dddf1828dafe8c987ee00  src/components/home-themes/SiteStyleSwitcher.svelte
db97164afdda227d6a27a02160112568be63210d0aedbfa3437018ec85ba3244  src/components/home-themes/ThemeChromeSlot.svelte
612b26bc18ac96b02ac9f7436ba685acd0b8d75de27a3fc345a4bd9c56fa1085  src/components/home-themes/macaron/MacaronCenterFeed.svelte
85266c2bd2842fb9aee9a5c78fdf32e74962fb06ca3b170156ffea6f366c2d5e  src/components/home-themes/macaron/MacaronNavbar.svelte
8e42b536f4640fe5c761ec6ea7f836768062f322702ef8b68183437c404948e8  src/components/home-themes/macaron/MacaronSearchModal.svelte
a21b3315bbb3acdbe24f61631d1ad031ab94b6227ceb1c037031a10c86e80f08  src/components/home-themes/macaron/feedPagination.ts
bec6b2a67fd2146e25d42de25b47e62d1a5d35235e2abd2959ff37d0cd153c0a  src/components/home-themes/macaron/stickyBottomRail.ts
8fa86231e3ee250a16b3d5010e09c3146119470ae1b8ef1f4ceb6e8134b79e7e  src/components/home-themes/services/themeRuntime.svelte.ts
a4a15762e2fbfe7be819899f8e42ff58fb803f586069efd4537c04ed8fe69136  src/components/home-themes/state.ts
dea4d54038d558b2dab4e17e445910dd3c4319e4715834e0d4f633ff6bd92e44  src/components/layout/CategoryBar.astro
4a1713b5cd7f2f38359cd9b4a48017c2ed07cbfe4cf9325fce931331ca1c02dc  src/components/layout/Navbar.astro
0e1d01baa910acdc7d66a13269cc2dd0cc0641cda28ff30a37e98cc85928adaa  src/components/layout/SidebarColumn.astro
4df6ff8ef72eaa45f148d63a1bced339d519b4cc3547a1cbf569a47b2049477e  src/components/layout/SiteOverlayHost.svelte
08fe0254f431ffe50249dd24235d26d611165142a6f62c3c01d0882fa7a90916  src/components/layout/WallpaperSection.astro
f1ab43f499c12fd15cbd74ada9e5e08bce9d3cb5de14500d3738ec71f77f5f09  src/components/pages/chat/ChatModal.svelte
bc1b30ce7f83222bf77c43a23c20d1ec03fb473360015d9dd85441c1244bbecc  src/components/pages/chat/ChatThreadView.svelte
dc8d05324650f64310510c038130f4c1927664e9bf5a0792713aaddad8039c86  src/components/pages/chat/ChatWindow.svelte
39446fd0d067107460995757b766c6c17c95047efc87c072e73aebc3670837e1  src/components/pages/chat/aiAssistantAdminClient.ts
59378d6e64f55a5356eb110ad753f06e3bf0267affa8048b193ad4855895297e  src/components/pages/chat/chatAppearance.ts
e539c29792e0c25ab3f4239f254750004429342db4e20f9c02d2130c0b04594a  src/components/pages/chat/chatPreferences.ts
06b8c3dd9315647c4af095db8d84c7e9e7826cb13501440c14138dd912329d9e  src/components/pages/chat/chatPrivateMusic.svelte.ts
a34a201f39046e88e1e9dc90ee5c3ee864d9ff5f41e8e6299cf454b8e6b8dd37  src/components/pages/chat/chatPush.ts
29ac9f6e7dfdbc95db135178325bde40e964a49dc40ba4edd547ac817952de07  src/components/pages/chat/chatViewport.ts
7d00c86c3990dbbdc6838f10c54408f08ad612c0f7750c55401c5e65a83b4e19  src/components/pages/chat/music/musicPanelState.svelte.ts
ffbe6c8039636207b2a3ec33c36678e5331771935edd235b2247c1ecdda07ae1  src/components/pages/chat/services/auth.ts
92b41eb690030290adfa491eec3c0454286a8b0d0ddb53216346a60be9879850  src/components/pages/chat/services/format.ts
aaa5bc8226a059475d49413db063f438c33e11f9f0419eb13da2e187289c5ec6  src/components/pages/chat/stores/chatEngine.svelte.ts
d74729be2f18ca588240ffa75d158bd62660ee3190cb8aaedd560a8b94b17d35  src/components/pages/chat/stores/chatRoomStore.svelte.ts
76b73dd3e3eea1eb2b3433a3cbe0d7b2fc8bd3cf7db7dd378561ca6e121b8831  src/components/pages/chat/window/ChatComposer.svelte
39c260ffbfae12c2d0005d0c367667e47d20ae115b3d9877e765c35df71789ca  src/components/pages/chat/window/chatDraftScope.ts
b65c20db5b35dce2dfbdf144f6a8bcce7e9c6f591b81344359014982e16a1190  src/core/audioCoordinator.ts
6d3638ea30bbee5e8d8303e4b630bc7b330376646196582c47a3f1fe170e0598  src/core/homeFeedState.ts
3e796d6d5e86df07fd43c35f0890d0f7787b83af071a1e7270cd71e10976aceb  src/core/overlayCoordinator.ts
c16cd2da9b0162f13752dfb3d319c5a35e770df337e96dec878193cccaaa5800  src/core/selectionStore.ts
50eaa10d547bef163dd394ae0ee19e24996ed89ced7cbba9d57a373936a1c5d8  src/core/siteActions.ts
dfdbafa4adba35a5dd9ca3a9f33a48f0930e5922f74c8264c74bf8cb93d49877  src/core/siteOverlayState.svelte.ts
7442ac1ba799a098446aae577e37a1abe67dd0d6c856d2e13a2304c55859d59c  src/core/swupVisitGuard.ts
8dc4e01d310013b67f86b8f838a019311128da4ab01a6bd3b10acf87a0b80cf4  src/core/themeResolver.ts
55d530f0ef408054dc0774b7e21541ca1dc52f140d440888a6504ca065b7f45a  src/layouts/Layout.astro
63c534e70265f9d37d274d0779210fc61fbbb17d371e3ea3d91281ccd49c88f4  src/layouts/MainGridLayout.astro
6f5e39612c317eefdc5311b46241905e3eb0aba69c99cbd46ccb42ff38fe09dd  src/layouts/siteHostAdapter.ts
aeccd3e2c443027aee51951e2596b9177cc81580c0d72561ec6aee25d03fbe0b  src/pages/[...page].astro
83b9caf05ace782eea49d0470b9f8bb2d24363592c2762bb3dde1875a4b5cbad  src/pages/api/allPostMeta.json.ts
60dac2a039db0b815b109dd3bc8db04c27f76a93476918de35eb09e772947f22  src/pages/chat.astro
edfb0223285834f5fba6455acadff5fb0edb8f6f4e9e60c5cfa62301dcafc7fd  src/pages/dynamic/index.astro
275b3a73d758856779160cf8f5626f4a69d0594f784543eab78a9bbbb32e7459  src/pages/posts/[...slug].astro
0513a141c9fdf804ada5aa5720564d85f56eaac282906c77d26ee6bdfb027957  src/pages/search.astro
94f5a629e564ed570c2537ffd00a0f871740dc2032aba5d63ba19bb1616ab101  src/services/audioService.ts
0d35f81efee478cbf89fe9a34b10825893ede746a183e67c03da3e50546c8bc6  src/services/searchService.ts
d55fbaf787e94b62f087fccef10dcf6f421947c50ee0e03b62d69c93570a2f47  src/services/siteWallpaperCatalog.ts
659aae90348a3d4cffdcb073c9adc649bb5c7832b18ead2f1231a8badd346ab1  src/styles/host-workspace.css
1ce0be337d9facd8812ecb59823b6724bb5293e7fa13daa3f8c97dca58bb5406  src/styles/pages/chat/message.css
85e8aefa6f8d312350532260e476c85021127aad697d478741a7f383a1ab1b23  src/themes/assembly.ts
b9ef02228cefa13d751221611b7b4b428ef63dbb78f811946ff0c068a75d366a  src/themes/families/firefly/family.ts
d67a0e38fc4fece61303a70fa75295c1d824c3e39612605bea622228fc83575b  src/types/backgroundWallpaper.ts
e2955807ea80d4f48688a83ecba5d9ff948a608e08c9c200378487a2c0660b33  src/utils/color-extract-utils.ts
2c9e01fa6eaf6e8f5d699bc7f83536f8758cf252d9d8c37a91c14b93d4ba6e1a  src/utils/floating-panel-utils.ts
62bbb05a133acfc4e135927857dab99579e4d0ebc56798961f387e9ae235bd4e  src/utils/grid-layout-utils.ts
aa228d8998dbd1ea1725b81bcdc41ef077b894140e667e99e75887ae3fd49b66  src/utils/immersive-reading-utils.ts
db867c6c79ca007d6171c36b5d3a5f1e453866587618b17303f585f09904a41e  src/utils/setting-utils.ts
5dc97dd56d5c3278d76e34964a570aa454a2b879b873cde52ebf0ef36e8d418a  src/utils/sidebar-effective-utils.ts
059baa4fda576ea06fcf0fe3a089eefe38a34a37ca2aa729d623ec98731cb398  src/utils/swup-scroll-transition.ts
bfb4783f77bdfc1a48dad82ecea4fbb4b9cba01f9d0da11710752f8755d29014  src/utils/swup-transitions.ts
d5b1d9000f3e2664b63bff542e14400b6c18d378251aa5bfb18824eb631c2951  src/utils/toc-utils.ts
6a3bcdf62cdff2bb10f50d588fbadc8cb5e51d98a52599422113d67e8caba4c7  src/utils/wallpaper-input-guard.ts
53c6c3b83d801b2d0c54eedc3d3856a2d339950b815c90c26622c94f6453e211  tests/refactor/c2b2-chat-consumers.test.ts
bb393826c188a0b3df4c7c00bfa27219656f4e12425382116fb50ae9f4a58ad8  tests/refactor/c2b2-site-consumers.test.ts
b2606ed962977e0ba66f644213bbf140abe0ee956270841c16c632f9a112d83b  tests/refactor/chat-draft-scope.test.ts
bd882139ac271ce8b1823ecfd3bb3e09bb38071799bdd7119a1406567bbe9895  tests/refactor/content-sync-boundary.test.ts
bdf0a4c0fb5397c35cfcca3dbf23ff01d839f33aac519542403e945ee9187d97  tests/refactor/coordinator-handles.test.ts
6ce4134c30c74ebd053dca363036a59bc001681554c8372af0245f907761f13e  tests/refactor/old-page-and-rail.test.ts
05e80ff78f05a87c87f48165513ff26d856a7adea26227b172afb8d480198a6d  tests/refactor/selection-store.test.ts
88923935b31c72b3c86f1fbc625834d4e092bc7b77f53c88611e2055efe539a0  tests/refactor/storage-safety.test.ts
2e0d19e4600c59f805d79780f1e1db10f426f25b2f355367330fca400e0736cc  tests/refactor/swup-visit-ownership.test.ts
e98a7bf8acf807bbace8512ef154616126cc9c8b2884c19173e6fde517b900c8  tests/refactor/wallpaper-guard.test.ts
```

---

## 六、已知非阻塞观察项、未接线/受阻项与基于差异的逆序回退策略

### A. 明确登记的未接线与受阻项（维持【不可发布】）
1. **`astro.config.mjs` 开发期影子写入口未接线（需专项授权修改 `astro.config.mjs`）**：
   - `astro.config.mjs:855-972` 的 `contentRepoWatcher`（当前仍直调 `fs.copyFileSync` 与 `fs.rmSync(..., { recursive: true, force: true })`）以及同文件 dev API 影子写入口（`friendsAuditDevApiPlugin` 写 `src/config/friendsConfig.ts` `L255-269`、`chatWallpapersDevApiPlugin` 镜像写 `public/wallpapers/chat/...` `L739-748`）尚未接入 `scripts/content-materialization.ts` 的 `applySinglePathWatcherEvent` 与 `.temp-content-sync/manifest.json` WAL；在接线前，`pnpm dev` 实时监听与后台写入可能与 CLI `sync`/`reset` 清单产生未登记阴影冲突。
2. **隔离后台 Chrome 三端点击（0/30）、真机实测与生产构建未验**：`Port4321Listening=False`，严禁代启服务，待用户启动 `4321` 后交全新独立只读审查代理执行桌面（`1280/1440px`）、平板（`768/1024/1180/1200px`）、手机（`320/360/390px`）5 主题组合实测，并补真机与生产产物校验。
3. **Batch C3 视觉/布局 CSS 与 C01 其余专项延后项**：`isolation.css` / `host-workspace.css` / `main.css` 级联与 `data-chat-compact` 24 处 `@media` 原子迁移维持延后，避免无 `4321` 盲改引入视觉回归或 JS/CSS 脑裂；C01 §三中其余已标延后或待专项授权项（`P1-04`、`P1-10`、`P1-11`、`P1-13`、`P1-14`、`P1-15` 等）仍维持 C01 原判未实施。

### B. 已知非阻塞 P2/P3 观察项（透明留档，供后续顺手收口）
1. **C01 基线 `SiteOverlayHost.svelte` 接缝（P2）**：`#site-color-mode-overlay` 归焦仅校验 `isConnected`、键盘打开 `SiteStyleSwitcher` 与 `SiteOverlayHost` 的互斥可进一步统一；`floating-panel-utils.ts` 的 `body.menu-open` 滚锁与 `siteOverlayState` 滚锁双套并存待 C3/iOS Safari 实测统一。
2. **C01 基线 `AdvancedSearch.svelte` / `Search.svelte` Pagefind 消费端体验（P2）**：`AdvancedSearch.svelte` 尚未监听 `pagefindloaderror` 提示重试且 `onMount` 未解绑未触发的 `pagefindready`；`Search.svelte` 失败置位 `initialized = true` 后需重新打开才能触发重试；`src/global.d.ts` 后续可补齐 `__pagefindLoadPromise` 与 `__fireflyMusic.pause/restoreMediaSession` 声明。
3. **`MacaronNavbar.svelte` 极窄程序化调用边角（P2）**：若不传 `triggerEl` 且焦点恰在桌面常显元素时，`drawerTriggerEl` 与 `drawerReturnFocusEl` 后续可拆为双字段。
4. **D4/D5 低频边界（P2/P3）**：DEV-only `?devThemes=0` 异步降级成功后可补调 `persistDevThemesDisabledIfNeeded()`；未来若新增 `astro-static + hasCustomHomeFeed: true` 家族需在 `prepareResourcesForTarget` 补对称预载；直访 `/3/` 后点顶栏 `/` 的页码记忆语义可由产品确认。
5. **D1 低频 P3**：`syncContentWorkspace` `restore-worktree-tracked` 在三并发外部删盘+删源+崩溃下 `priorSha256` 可统一取 `exists ? (prior.materializedSha256 ?? diskHash) : null`（当前仍 fail-closed 不损数据）。

### C. 基于差异的逆序回退策略（严禁 `git checkout --` 覆盖既有 C01/无关改动，严禁 `git clean` / `git reset --hard`）
如需撤回 R02 增量改动而保留 C01 基线，必须按批前基线哈希与增量 diff **先消费方、后契约**逆序精准撤回：
1. **第 1 步（撤回 Batch R2-3）**：先按 diff 撤回 `tests/refactor/c2b2-site-consumers.test.ts` 与 `tests/refactor/coordinator-handles.test.ts` 的 R2-3 断言 → 撤回 `src/pages/search.astro`、`src/components/layout/Navbar.astro`、`MacaronSearchModal.svelte`、`SiteStyleSwitcher.svelte`、`MacaronNavbar.svelte` → 最后撤回 `src/layouts/siteHostAdapter.ts`、`src/utils/floating-panel-utils.ts`、`src/types/backgroundWallpaper.ts`。
2. **第 2 步（撤回 Batch R2-2）**：先按 diff 撤回 Phase 2b（`tests/refactor/old-page-and-rail.test.ts`、`MacaronCenterFeed.svelte`）→ 再撤回 Phase 2a（`tests/refactor/swup-visit-ownership.test.ts`、`swup-transitions.ts`、`themeRuntime.svelte.ts`、`state.ts`、`homeFeedState.ts`、`selectionStore.ts`）。
3. **第 3 步（撤回 Batch R2-1）**：按独立子域分别按 diff 撤回 D2（`chat-draft-scope.test.ts` → `ChatComposer.svelte` → `chatDraftScope.ts`）、D3（`coordinator-handles.test.ts`/`c2b2-chat-consumers.test.ts` → `MusicManager.astro`/`chatPrivateMusic.svelte.ts`）与 D1（`content-sync-boundary.test.ts` → `sync-content.ts`/`reset-content.ts` → `content-materialization.ts`）。

---

## 七、等待交回 Codex 复审与后续发版放行清单

1. **交回 Codex 复审**：本报告与 89 份冻结候选文件（聚合 SHA-256 `7dcc58f90ecc45b869b49c2b9da6247efdbf2079cdf468da0574fff461d378a0`；R02 28 份子集聚合 SHA-256 `2c74ed86fdc6a238a032b8935726f64b759fb5581196c367a6f31ddcbd11716a`）已在本地冻结，待交 Codex 执行 R03 独立复审。
2. **解阻发布前硬性门槛**：
   - 提示：因实仓当前存在无清单既有影子差异，用户在本地直接启动 `pnpm dev`（含 `predev` 同步）前建议先运行纯只读 `sync-content.ts --inspect` 排查或于独立干净验收副本中起服；待 `4321` 就绪后，由全新最高阶独立只读审查代理在隔离后台 Chrome 完成桌面/平板/手机三端全路径真实点击验证（含跨房发图、三源音频抢焦、`/archive/?theme=classic-firefly` 软导航、`/3/` 直达分页与跨族换肤对齐、抽屉 `Tab`/`Escape`/跨断点 `resize` 实测）；
   - 专项授权修改 `astro.config.mjs` 接线 `applySinglePathWatcherEvent` 与 dev API 写入清单闭环；
   - 在 `4321` 就绪后实施 Batch C3（CSS 级联、宽度预算、`data-chat-compact` 24 处媒体查询原子对齐）并完成真机与生产构建产物（含 `/pagefind/pagefind.js`）终验。
