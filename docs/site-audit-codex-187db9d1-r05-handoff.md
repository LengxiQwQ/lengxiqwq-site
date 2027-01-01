# BLOG-ARCH-C-C04 → Codex R05 独立终审交接文档

> **交接对象**：原 Codex 架构审查者（执行 **R05** 独立终审）
> **对应整改轮次**：`BLOG-ARCH-C-C04`（回应 [Codex R04 独立终审报告](site-audit-codex-187db9d1-r04.md)，原裁决 `CHANGES_REQUIRED`）
> **交接主报告**：[BLOG-ARCH-C-C04 整站架构整改交付与独立审查总报](site-audit-antigravity-187db9d1-c04.md)
> **同步台账**：[全站重构实施记录](site-refactor-status.md)
> **工程发布总判定**：**`BLOCKED`（不可放行 / 严禁判 `RELEASE_PASS`）**
> **公开文档脱敏声明（F15）**：本文件面向公开主仓 `main`，严格仅使用仓库相对 POSIX 路径、提交哈希、64 位 SHA-256 摘要与匿名审查代号（`R-C04-*`），**不含任何本机绝对路径、用户目录、内部会话 ID / UUID、私密配置、凭据或聊天正文**。

---

## 一、精确基线与交付工件指纹（全部经实时工作树核实）

| 核验项 | 精确值 / 相对路径 | 64 位 SHA-256 / 状态 |
| :--- | :--- | :--- |
| **主仓基线与当前 `HEAD`** | `main@187db9d15d60ce7df45abbb866d7541a5ec3c726` | 相对 R04 受审提交 **0 漂移**；`STAGED_COUNT=0` |
| **相邻私有内容仓** | 不属于本次公开交付范围 | 未改动 |
| **本地开发服务状态** | `127.0.0.1:4321` / `::1:4321` | `Port4321Listening=False`（未启停 `pnpm dev`） |
| **R04 外部原件（零改动）** | `docs/site-audit-codex-187db9d1-r04.md` | `1e34fd87224e5a1c83ec1db513777044ab8cb11c848cdfe6815898b6d58a0fe3` |
| **C04 最终总报** | `docs/site-audit-antigravity-187db9d1-c04.md` | `12483cdeb8d4dbc4fab4e7105bdeecfdd1c6130097b2c77bb0d1c70c786a75a0` |
| **重构实施台账** | `docs/site-refactor-status.md` | `6f9cda0a949c2f8cda1fbd0a5c173d9cae0228b5e550a1f5cf3c0f8dcc5f734b` |
| **40 份冻结代码与测试候选聚合指纹** | 第六节完整清单（40 份已跟踪文件修改，0 新增、0 删除） | `4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b` |

> **聚合口径**：将第六节 40 份仓库相对 POSIX 路径按 ASCII `Ordinal` 升序排列，每行格式化为 `<64位小写SHA256>  <相对路径>\n`（两个半角空格、LF 换行），对完整 UTF-8 字节流计算 SHA-256（与 `LC_ALL=C sha256sum` 一致）。本交接文件、C04 总报、状态台账与 R04 原件均**不纳入**上述 40 份代码/测试聚合指纹。

---

## 二、候选代码仍在本地工作树的硬边界（R05 复审必读）

1. **当前代码落位边界**：
   - 截至本交接文档写入时刻，C04 的全部 **40 份冻结代码与测试候选文件** 仍位于**本地未暂存工作树**（`HEAD` 仍为 `187db9d15d60ce7df45abbb866d7541a5ec3c726`，`STAGED_COUNT=0`），**尚未在本地执行 `git add` / `git commit` / `git push` 或任何部署操作**。
   - 若后续由发布流程仅推送文档或按序分批提交推送 40 份候选至主仓 `main`，Codex R05 复核时**必须首先核对受审目标究竟是本地工作树还是推送后的精确提交**：
     - 无论审查本地工作树还是提交后快照，40 份候选文件的逐文件 64 位 SHA-256 与聚合指纹均须与第六节 `4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b` 精确一致；
     - 若受审远端提交仅含文档而未提交 40 份代码，不得将未提交代码视为已进入 `main`；若受审提交包含 40 份代码，须核验提交对象零夹带本地同步影子。
2. **工作区隔离与零越界声明**：
   - 当前本地工作区常规 `git status --porcelain` 共 `233` 条：`40` 份 `[ M]` 已跟踪候选文件 + `4` 份审计/台账文档（`docs/site-audit-codex-187db9d1-r04.md`、`docs/site-audit-antigravity-187db9d1-c04.md`、`docs/site-refactor-status.md`、`docs/site-audit-codex-187db9d1-r05-handoff.md`）+ `189` 项本地同步影子（`public/` 82、`src/config/` 26、`src/content/` 81；`git status -uall` 展开为 `543` 个文件）。
   - 全程**零触碰** 189 项本地同步影子、**零触碰**相邻私有内容仓 （不在本次审查范围）、**零修改** `astro.config.mjs`、**零修改**任何 Batch 3（`F13 / C3`）布局与聊天视口样式文件、**零改动** R04 原件。

---

## 三、七轨分离结论与发布 `BLOCKED` 声明

| 验证轨道 | 当前判定 | 事实依据与硬边界 |
| :--- | :---: | :--- |
| **1. 架构设计与排他写锁（`c04.1` + D-1～D-7）** | **`有条件通过`** | `R-C04-DES`（`需修复`）→ `R-C04-DES-V2`（`有条件通过`，0 P0），D-1～D-7 七条收口条件全部落入代码批次并复验闭合。 |
| **2. 代码实现与跨模块集成（K01–K10 + P2-A/B/C）** | **`有条件通过`** | 全部 5 个代码批次 + 跨模块集成（`R-C04-INT` 检出 1 P1 `INT-P1-01` → 修复 → `R-C04-INT-R2` 复验通过）+ 终稿交付（`R-C04-FINAL` 复验通过），全部 **0 P0 / 0 P1**。Batch 3（F13 / C3）未实施。 |
| **3. 离线只读自动化与静态检查** | **`通过`** | 40 份冻结快照实跑：`pnpm test:refactor` **214/214**、`pnpm type-check` **0 错**、`astro check` **468 文件 0 错 0 警告**、`biome check`（38 非 `.astro` 候选）**0 错**、`git diff --check`（40 候选 + 台账）**0 告警**；F15 脱敏扫描 0 违规。 |
| **4. 隔离后台 Chrome 三端实测与 Batch 3（F13 / C3）** | **`BLOCKED / 未验`** | `Port4321Listening=False`，桌面 / 平板 / 手机 **0/30 组合实测**；Batch 3（F13 / C3）零代码改动。 |
| **5. 物理真机验证** | **`未验`** | iOS Safari / PWA standalone / 安全区 / iPad 分屏 / Android 软键盘 / 物理媒体键均为 `未验`。 |
| **6. 生产构建与真实双仓/开发服联调** | **`未验`** | 未执行 `pnpm build`、`pnpm check`、真实 `/pagefind/pagefind.js`、真实 `astro dev` HTTP 中间件与 `sharp`、真实 Chokidar 监听及实仓 `sync`/`reset`。 |
| **7. 工程发布放行结论** | **`BLOCKED`（非 `RELEASE_PASS`）** | 仅完成 R04 全部可离线证伪代码缺陷闭环；因第 4–6 轨缺少运行环境与授权证据，**工程发布严格维持 `BLOCKED`，绝不签发 `RELEASE_PASS`**。 |

---

## 四、审查证据汇总（19 轮全新最高阶独立只读审查 + 离线门禁 + 残余 P2）

### 4.1 整改范围与关键架构收口摘要
- **物化与开发写入口（K01–K05 + P2-C + D-4/D-6）**：
  - `scripts/content-materialization.ts` / `sync-content.ts` / `reset-content.ts`：建立唯一 `resolveTrustedFirstTakeoverBaseline`（全文件 0 处 `?? diskHash` 回退，K01/D-4）；普通 `acquireOperationLock` 永不自动搬删 `op.lock`，失效/损坏锁恢复收敛至互斥 `recoverStaleOperationLock` / `recoverStaleReclaimLock`，`withOperationLock` 编译期与运行期双防 thenable 并以 `WeakSet` 校验不可伪造 `OperationLockGrant`（K02）；`reconcileInProgressManifest` 两阶段只读分类原地冻结暂存冲突路径的目标、前像、索引与 WAL（K04）；`applySinglePathWatcherEvent` 零落盘瞬时错自动回滚 WAL 至 `committed`（P2-C）。
  - `scripts/dev-content-bridge.ts`：4 写入口先持跨进程 `op.lock` 再校验/写源并透传 `heldLock` 实现部分完成幂等收敛（K05）；`checkDestShadowCleanForApiWrite` 逐段 `lstatSync` 巡检闭合 Windows 下祖先普通文件占位抛 `ENOENT` 绕过 `ENOTDIR` 的漏洞；`writeSourceFileWithCas` 前像隔离、哈希复核、非 `EEXIST` / 哈希报错原地归还与冲突双留流式备份（K03）；三类配置全面升级 TypeScript AST 范围改写 + 二次 AST 零诊断复核，含 `validateExistingChatWallpapersInitializer` 13 键静态白名单与 `formatWallpapersPropertyBody` 无损保留标准/自定义 `thumbSrc` 及 `formatWallpapersTsBlock` 兼容导出（K03/D-6）。
- **聊天匿名恢复、搜索与全站统一协调器（K06–K10 + P2-A/B + D-1/2/3/5/7 + `INT-P1-01`）**：
  - **K06 + D-5**（`chatDraftScope.ts`、`chatSession.svelte.ts`、`ChatComposer.svelte`）：纯内存 `createAnonymousRecoveryStore`（零 Web Storage、零跨房附件、不覆写目标房已有草稿、UTF-16 `@mention` 偏移平移与 `mentionRanges` 边界裁剪、`ChatSessionStore.dispose()` 反注册清理）；`resolveComposerAnonymousRecoveryBanner` 仲裁桌面分栏双框、`centerViewMode === "stats"` 与互联房 Matrix `$eventId` 规范化别名。
  - **K07 + D-3**（`selectionStore.ts`、`swup-transitions.ts`、`state.ts`、`themeRuntime.svelte.ts` + 全站 8 处调用方）：除 R04 点名的 `DynamicFeed.svelte` 与 `chatRoomStore.svelte.ts` 外，额外收口 `chatSession.svelte.ts`、`chat/services/auth.ts`、`TabNav.svelte`、`CommentsSidebar.svelte`、`src/pages/dynamic/[slug].astro`、`Waline.astro` 全部走 `replaceCommittedPageUrl` / `pushCommittedPageHash`（保留 Swup 4.9.2 `history.state`、`state.url`、`committedSearch`、`swup.location`，受 `isSwupVisitUncommitted()`、`expectedPageInstanceId` 与 `/chat` 路由守卫保护；`Waline.astro` 补齐 `.trim()` 对称剥离 `?token=`）。
  - **K08 + D-7**（`pagefind-client.ts`、`Search.svelte`）：结果显式绑定 `resultKeyword` 消除关后重开错词残影，关闭取消防抖、重开 `syncCurrentKeyword()` 自动补查且对在途词去重、未就绪待载不无意义递增 `searchRequestId`。
  - **K09**（`searchService.ts`、`MacaronSearchModal.svelte`）：`resolveSearchModalKeydownAction` 将 `Enter` 跳转严格限定为“无修饰键 + 焦点在输入框 + 非 IME + 栈顶无阻塞”，按钮/链接/修饰键一律透传；`fetchPostSearchIndex` 与 `ensureRemotePosts` 补齐请求序号守卫。
  - **K10 + D-1/D-2 + `INT-P1-01`/`INT-P2-01`**（`overlayCoordinator.ts`、`siteActions.ts`、`siteOverlayState.svelte.ts`、`siteHostAdapter.ts`、`floating-panel-utils.ts`、`MacaronNavbar.svelte`、`MacaronSearchModal.svelte`、`SiteStyleSwitcher.svelte`、`SiteOverlayHost.svelte`、`ChatModal.svelte`、`themeRuntime.svelte.ts`）：抽象三角色模态栈（`nav-drawer` / `site-overlay` / `workspace-modal`，`src/core/` 零 DOM 面板 ID）与句柄化滚锁；关闭态 `#nav-menu-panel` 恒保 `inert=true`（D-1）；移除 `themeRuntime.svelte.ts` 切页粗暴清空滚锁；修复 `floating-panel-utils.ts` 300ms 退场窗重开自锁并保证先解背景 `inert` 再归焦（D-2）；`MacaronNavbar` 抽屉 Portal 后持锁并将释放权唯一收敛至 `destroy()`（真实 Svelte 5.57.0 验证同 tick 关闭重开不断锁、先解 `inert` 再归焦）；`MacaronSearchModal` 绑定外层 `.mj-search-overlay`（`overlayEl ?? dialogEl`）入栈，移除模态抽屉端硬编码 `.mj-search-overlay` 探测消除双向叠层键盘死锁（`INT-P1-01`），非模态浮层统一经 `hasActiveModal()` / `getSiteChromeInertCount() > 0` 让出 `Escape`（`INT-P2-01`）。
  - **P2-A / P2-B**（`state.ts`、`selectionStore.ts`、`wallpaperSelector.ts`、`wallpaperCatalog.ts`）：异步换肤等待期滚动优先（`try/finally` 于 `commit()` 前解绑）；单一 `commitThemeWallpaperPreference` 与 `extraAssets`/`legacyIds` 往返无损。

### 4.2 19 轮独立只读审查链（全部为全新最高阶实例，零复用、作者零自审）

| 批次 / 阶段 | 匿名审查轨迹 | 最终静态/离线裁决 | 备注 |
| :--- | :--- | :---: | :--- |
| **Batch 0（设计）** | `R-C04-DES`（需修复）→ `R-C04-DES-V2` | **`有条件通过`**（0 P0） | 绑定 D-1～D-7 |
| **Batch 1A（K01/K02/K04/P2-C）** | `R-C04-B1A` | **`有条件通过`**（0 P0 / 0 P1 / 4 P2） | 移交测试写锁至 1B |
| **Batch 1B（K03/K05/D-6）** | `R-C04-B1B` → `R2` → `R3` → `R4`（需修复）→ `R-C04-B1B-R5` | **`通过`**（0 P0 / 0 P1 / 3 P2） | 4 组隔离沙箱验证真实 3 份配置往返与 CAS 双竞态 |
| **Batch 2A-Core（K07/K10/P2-A/B）** | `R-C04-B2A-CORE` → `R2` → `R3`（需修复）→ `R-C04-B2A-CORE-R4` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | 放行 Batch 2B-A / 2B-B |
| **Batch 2B-A（K07/K08/K09/K10 站点）** | `R-C04-B2B-A`（需修复）→ `R-C04-B2B-A-R2` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | 真实 Svelte 5.57.0 实证抽屉同 tick 关开与归焦顺序 |
| **Batch 2B-B（K06/K07/K10 聊天）** | `R-C04-B2B-B`（需修复）→ `R-C04-B2B-B-R2` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | 分栏/`stats`/Matrix 别名全象限闭合 |
| **全站跨模块集成（40 文件）** | `R-C04-INT`（需修复，1 P1 / 3 P2）→ `R-C04-INT-R2` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | 4 组真实 Svelte 5.57.0 与跨模块探针全通过 |
| **终稿交付与脱敏审查** | `R-C04-FINAL` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） | 2 项纯文档精校已吸收，1 项代码 P2 留档，40 份代码零变动 |

### 4.3 离线只读工具链实测结果（基于最终 40 份冻结快照）
- `pnpm test:refactor`：**EXIT 0 · 214 / 214 PASS**（38 suites，0 fail，0 skipped；`R-C04-INT-R2` 与 `R-C04-FINAL` 均独立复跑通过）
- `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`）：**EXIT 0 · 0 errors**（`R-C04-INT-R2` 与 `R-C04-FINAL` 均独立复跑通过）
- `.\node_modules\.bin\astro.cmd check`（纯只读，跳过 `precheck` 同步）：**EXIT 0 · 468 files，0 errors，0 warnings**（30 hints 均为既有非候选文件；`R-C04-INT-R2` 独立复跑通过）
- `.\node_modules\.bin\biome.cmd check <38 份非 .astro 候选>`：**EXIT 0 · 38 files，0 errors，0 warnings**（`R-C04-INT-R2` 与 `R-C04-FINAL` 均独立复跑通过）
- `git diff --check -- <40 份候选 + docs/site-refactor-status.md>`：**EXIT 0 · 0 issues**
- F15 逐字节脱敏扫描（`docs/site-audit-antigravity-187db9d1-c04.md` 与 `docs/site-refactor-status.md`）：**0 违规、0 行尾空白**

### 4.4 已如实披露的非阻塞残余 P2 重点（供 Codex R05 独立核验，完整清单见 C04 总报第 6 节）
1. **`INT-R2 P2-01`（单测可证伪性缺口）**：`tests/refactor/c2b2-chat-consumers.test.ts:3687-3708`（核心行 `3699`）误引不存在的 `nonChatEnv.mockDoc`（为 `undefined`）且未调用 `setCommittedPathname`，使该段断言即使移除 `/chat` 路由守卫也会短路；**生产代码本身的 `/chat` 路由守卫已由 `R-C04-INT-R2` Probe C 构造反向证伪对照实证有效**，留待后续迭代补强该单测夹具。
2. **`FINAL P2-EDGE-01`（守卫对称性）**：`src/core/selectionStore.ts:526-610` `pushCommittedPageHash` 相比 `replaceCommittedPageUrl` 缺少 `window.location.search === getCommittedSearch()` 对称守卫（仅外源脚本制造查询串漂移态下可触发，常规协调路径与 Swup 未提交窗口均已拦截）。
3. **其余局部非阻塞 P2**：`SiteOverlayHost.svelte:131-142` `onOpenColorMode` `tick()` 聚焦守卫未补入 `getSiteChromeInertCount() > 0`（正常宿主入口已先调 `closeAllHostOverlays`）；`B1B-R5 P2-1/2`（`safeFiniteNumber` 将 JSON `null`/`""` 归 `0`、锁忙上传新槽位预建空目录）；`B1B-R4 P2-1`（`rename2` 遇 `EBUSY` 保留 HTTP 500 兼容 C03 断言）；`B2B-A-R2 P2-1..3`（0ms 链接延迟关闭句柄与 `forceRetry` 同步抛错边界）；`B2B-B-R2 P2-1..3`（反向 Matrix 别名极窄分栏竞态与退预览 `tick()` 二次快照）；`ConsoleDashboard.svelte` 豁免页保留原 `replaceState`；`tsconfig.json` `include` 未覆盖 `tests/`。

---

## 五、明确未验项目与历史延期边界（全部不得外推为通过）

1. **Batch 3（`F13 / C3` 三端布局与聊天视口）**：**未实施 / `BLOCKED`**（聊天工作区外框与安全区、紧凑态 23+1 处 CSS/JS 迁移、48rem/80rem 容器降档、手机 16px 根字号、桌面 1280px 栏宽、中立吸附高度测量与长文换肤帧率，均零改动）。
2. **隔离后台 Chrome 三端真实点击（0/30 组合）**：`4321` 端口未监听，未测五主题 × 亮暗 × 桌面/平板/手机真实点击、Swup 真实动画/取消/前进后退/BFCache、真实 `MutationObserver` 与屏幕阅读器 `inert` 可达性、中文 IME 与真实焦点环。
3. **物理真机验证**：iOS Safari、PWA standalone、真实 `env(safe-area-inset-*)`、iPad 分屏、Android 软键盘与硬件媒体键未验。
4. **生产静态构建与真实文件系统/线上产物**：未执行 `pnpm build`、`pnpm check`、生产 `/pagefind/pagefind.js` 索引与断连重试、真实 `astro dev` HTTP 中间件与 `sharp` 编码器、真实 Chokidar 文件监听、真实双仓 `sync`/`reset` 及 CI 部署。
5. **真实聊天网关与音频媒体栈**：未向真实聊天室发消息、点歌或上传原图，未观测真实 WebSocket 断连/首登换房与真实浏览器音频栈并发事件。

---

## 六、40 份冻结代码与测试候选逐文件 64 位 SHA-256（ASCII 升序）

- **聚合 SHA-256**：`4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b`

```text
b4ad345407612a806c251d6528f68690429f5664f3aba230f09ffcd023ca5261  scripts/content-materialization.ts
3e91175bf73d0db79e16638d84e04a0c7d893692005ba8f0b8be9e0409fa2473  scripts/dev-content-bridge.ts
19cf87186a7a101f0c9acb0e2c7f812036eae2792468ad486a2b5e581903c5b9  scripts/reset-content.ts
8343577b88b4b950c7e92f5bf7688bdee06625bae2a83e801711c49d50d1e7df  scripts/sync-content.ts
f4863fc30aae69c4e2469055094966fbd81b49fc89e45ab9b895536713dfdc72  src/components/comment/Waline.astro
81af8c298afe02cf964b2fb6602a796dda3d4ac263a177cb83e7e0311392da0f  src/components/common/TabNav.svelte
994eddee95604dc949bd2927ffe6a509c018f1e05d792e08bfb9727736b2f71e  src/components/controls/Search.svelte
1183c77180c999c39278a9646e00c1858d79b34aa5df050cf6c09ddf91ce96ee  src/components/home-themes/SiteStyleSwitcher.svelte
80560d3482eefdcba1fb621d780695af7febbb8f4979e7cc76b142fe87d308ba  src/components/home-themes/macaron/MacaronNavbar.svelte
5a222e5968c94621599e5c3f743d3a550777a35ec2101e32fc94215f7c0df9af  src/components/home-themes/macaron/MacaronSearchModal.svelte
a504dc9d8100067a51a9573f1ec8309c700c12c09b536fc04b5ebbc644a9f1c6  src/components/home-themes/services/themeRuntime.svelte.ts
5be9b90b7b4e7287bae16a8f7dcab3f8aa8c0a1f73a1179e7b18e6f06b4598b6  src/components/home-themes/state.ts
eeb8e57a7d7ccad25cc7307d1f6896c100896027b25f538f3c5524313cc5cd91  src/components/layout/SiteOverlayHost.svelte
b639a86cf980936d845a4110ce7ac0f5f273f308dfabe2c697315004e85c8608  src/components/pages/chat/ChatModal.svelte
d7e20ccee7ac87a3f4549dadd74dc6753fabe51065ce2e4e52e67ad60cfa32a5  src/components/pages/chat/services/auth.ts
36c93d631a4877b98149cb15bb79de099e79b0876c03f7882fd7e9aeade9191c  src/components/pages/chat/stores/chatRoomStore.svelte.ts
fe3ead8e65bdd700904e1d8990f0a928b17e2a9844f2dfa436ed0b1bd33e9569  src/components/pages/chat/stores/chatSession.svelte.ts
8c4265bc5c0e1cca8626dd02581f94692ddaedc27125fe843a8a45d37cf734d3  src/components/pages/chat/window/ChatComposer.svelte
4730a926696e4619d93f1686078c52ddec0f28ceaa79e2594d67f1f7174f7c0c  src/components/pages/chat/window/chatDraftScope.ts
370d305ec0abdfd029b1b80e36bb00894475fca37b55a7a5d6018cc2d592e678  src/components/pages/dynamic/DynamicFeed.svelte
b1875887d2e834b8666a0ebfbb0156b1bf10b57ece8b48152b295c461a2965cb  src/components/widget/CommentsSidebar.svelte
f100592fbbce2d97c7bb23e7f3255e10650588f7715aef2d5cc6e2f7a406ac76  src/core/overlayCoordinator.ts
0020029ebbe4f83e4be1e6d2f1644307288e2e6072b21979e3e2fac3c3148dd5  src/core/selectionStore.ts
90c1ad11463ee37a5214f526137216f32002493b1cb4d4bb85476502f91c4f07  src/core/siteActions.ts
909e6998fa8740e480cb563f519e0eab65fd0363988826a597c43772c9e5f2e8  src/core/siteOverlayState.svelte.ts
b2e10ebff872a69c80d7517a56b7f0bde81b283fc7bcffbcaeced512dabd2100  src/core/wallpaperSelector.ts
bc6ff43cd37d6ca7924667708192258f76410171101cacb068889c6e3f857fa6  src/layouts/siteHostAdapter.ts
957506b5b198954f6033913ca53fce652903e8712134c53e414f017329939422  src/pages/dynamic/[slug].astro
1ab56adc1ef4b45ab9032c2846c5cd3cc9ab899d88934eccf27ed2f4346956a7  src/services/searchService.ts
b0ac904869faabb402483118bcdcf5fb611681d33c644713c9b84a3e529eedbc  src/themes/wallpaperCatalog.ts
3c6c578b81fd300e7d1f5a6971a4938c964ee9d207018f402639902c92be547e  src/utils/floating-panel-utils.ts
48d79a2f30cf86f561c3c19927b7834c5a3f13844b3386d69f23150307767949  src/utils/pagefind-client.ts
0e2d1858f627c5e93a542adb5ee9cc11c1e8341f4cc6b09071a79c0edc6fb405  src/utils/swup-transitions.ts
212324b64d1428297f709212105d210063396a3d697a922fc8eff195e7886c11  tests/refactor/c2b2-chat-consumers.test.ts
994dd2e44f8e1e57987077e0efa05534cf05360aecacde238af7e993d2394671  tests/refactor/c2b2-site-consumers.test.ts
80f3a13551a1342c019d9fd447162c93b081ac2c4212cf44203ab0742bb3fb84  tests/refactor/chat-draft-scope.test.ts
418a8a3d8d4ec556c89e3570ca3de3fc0313f16f14270a2777793111701a61b3  tests/refactor/content-sync-boundary.test.ts
bd72402cf6d30ba2ce1bd0057576b98fb2cad78de5a14015aa8b49d988bc7b72  tests/refactor/pagefind-client.test.ts
a380d5b6341501006d00b030bebe2131b7abdfceb739ce67d8d1bd7444eafb16  tests/refactor/swup-visit-ownership.test.ts
45a308b026b2d31f0d5d902e42248f780d106d63d1997c5c029aa6883aca8213  tests/refactor/wallpaper-selector.test.ts
```

---

## 七、给原 Codex R05 独立复核的操作步骤

> **复核纪律**：全程严格只读，**禁止**执行 `pnpm build`、`pnpm check`（会触发同步）、`pnpm lint` / `pnpm format`（会写盘）、实仓 `content:sync` / `content:reset`、启停 `pnpm dev`、`git add/commit/push` 或触碰 （不在本次审查范围） 与 189 项本地影子。

1. **第 1 步：核对基线、候选位置与指纹一致性**
   - 检查 `git rev-parse HEAD`、`git status --porcelain`（区分当前是否仍在本地工作树或已由发布流单独提交）及 （不在本次审查范围） 工作区是否干净；
   - 独立复算 `docs/site-audit-codex-187db9d1-r04.md`、`docs/site-audit-antigravity-187db9d1-c04.md`、`docs/site-refactor-status.md` 与第六节 40 份候选文件的逐文件及聚合 SHA-256（预期 `4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b`），确认零漂移、零影子混入、`astro.config.mjs` 与 Batch 3 样式文件零修改。
2. **第 2 步：独立复跑允许的纯只读离线校验**
   - `pnpm test:refactor`（预期 214/214 通过，38 套件，0 失败）；
   - `pnpm type-check`（预期 0 errors）；
   - `.\node_modules\.bin\biome.cmd check` 对第六节全部 38 份非 `.astro` 候选文件只读检查（预期 0 errors / 0 warnings）；
   - `git diff --check -- <40 份候选>`（本地工作树态，预期 0 告警）；如需验证全站 Astro/Svelte 模板且确认不触碰实仓同步，可只读执行跳过 `precheck` 的 `astro check`（预期 468 files 0 errors / 0 warnings）。
3. **第 3 步：逐项独立抽核 R04 阻断项与跨模块交互（勿轻信总报自述）**
   - **K01 / K02 / K04 / P2-C**：直读 `scripts/content-materialization.ts` 核实 `resolveTrustedFirstTakeoverBaseline` 零 `?? diskHash`、`acquireOperationLock` 永不搬删既有锁、`recoverStaleOperationLock` 互斥重领、`withOperationLock` 同步防 thenable + `WeakSet` 句柄、`reconcileInProgressManifest` 两阶段只读冻结暂存冲突及零落盘 WAL 回滚；
   - **K03 / K05 / D-6**：直读 `scripts/dev-content-bridge.ts` 核实先锁后写、`heldLock` 透传与幂等重同步、`checkDestShadowCleanForApiWrite` 逐段 `lstatSync` 祖先碰撞守卫、`writeSourceFileWithCas` 前像隔离/归还/冲突备份、三类 TS AST 改写器及 `chatConfig.wallpapers` 13 键白名单与 `thumbSrc` 无损持久化；
   - **K06 / D-5**：直读 `chatDraftScope.ts`、`chatSession.svelte.ts`、`ChatComposer.svelte`，复核纯内存恢复槽、零附件携带、不覆盖目标房草稿、UTF-16 偏移平移、`dispose()` 反注册与分栏/`stats`/Matrix `$eventId` 别名提示条仲裁；
   - **K07 / D-3**：直读 `selectionStore.ts`、`swup-transitions.ts` 及全站 8 处消费者，核实全仓（除豁免管理页）无裸 `history.replaceState`/`pushState` 绕过协调器，并重点复查 `INT-R2 P2-01`（`tests/refactor/c2b2-chat-consumers.test.ts:3687-3708`）与 `FINAL P2-EDGE-01`（`selectionStore.ts:526-610` `pushCommittedPageHash`）；
   - **K08 / K09 / D-7**：直读 `pagefind-client.ts`、`Search.svelte`、`searchService.ts`、`MacaronSearchModal.svelte`，核实结果绑定关键词防残影、关后重开补查与 `Enter` 仅限输入框无修饰键触发；
   - **K10 / D-1 / D-2 / `INT-P1-01` / P2-A / P2-B**：直读 `overlayCoordinator.ts`、`siteHostAdapter.ts`、`floating-panel-utils.ts`、`MacaronNavbar.svelte`、`MacaronSearchModal.svelte`、`SiteStyleSwitcher.svelte`、`SiteOverlayHost.svelte`、`ChatModal.svelte`、`state.ts`、`themeRuntime.svelte.ts`、`wallpaperSelector.ts`、`wallpaperCatalog.ts`，重点验证双向叠层零死锁（外层 `.mj-search-overlay` 隔离 + 抽屉仅认协调器栈顶）、`MacaronNavbar` 句柄唯一归 `destroy()` 释放、关闭态 `#nav-menu-panel` 恒保 `inert=true`、`src/core/` 零反向依赖与零 DOM 面板 ID。
4. **第 4 步：核验 F15 公开文档合规性与独立输出 R05 结论**
   - 对 `docs/site-audit-codex-187db9d1-r05-handoff.md`、`docs/site-audit-antigravity-187db9d1-c04.md`、`docs/site-refactor-status.md` 复检零本机绝对路径、零用户目录、零内部会话 ID / UUID、零秘密与零行尾空白；
   - 请 Codex R05 独立给出分轨裁决（区分「C04 离线代码与文档质量」与「Batch 3 / 运行态 / 发布仍 `BLOCKED`」），明确指出是否存在阻断关闭 K01–K10 的实质缺陷或新的高优回归。
