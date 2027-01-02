# BLOG-ARCH-C-C04 整站架构整改交付与独立审查总报

> **任务回执编号**：`BLOG-ARCH-C-C04`（对应 Codex R04 独立终审整改，接续 `C01` / `C02` / `C03`）
> **总负责人**：总负责人（Antigravity Chief Architect）
> **R04 原受审基线与当前主仓 HEAD**：`main@187db9d15d60ce7df45abbb866d7541a5ec3c726`（**0 漂移**，`STAGED_COUNT=0`，全部改动停靠本地工作区未暂存、未提交、未推送、未部署）
> **相邻内容仓状态**：`../lengxiqwq-site-content` 位于 `main@b407f0841068fe4ab7355cf9653e60590c719e2c`（工作区干净 `CONTENT_DIRTY_COUNT=0`）；**C04 全程零修改、零同步、零重置内容仓**
> **本地交付与运行边界**：本轮仅在本地交付冻结候选，未执行 `git add` / `git commit` / `git push` / 部署 / `pnpm build` / `pnpm check` / `pnpm lint` / `pnpm format` / 实仓 `content:sync` / `content:reset`，未启停本地 `pnpm dev`（`Port4321Listening=False`），零触碰 189 项（`-uall` 展开 543 文件）本地同步影子与 `astro.config.mjs`。**离线静态与单测闭环绝不等同运行态或发布放行；Batch 3（F13 / C3）、隔离 Chrome 30+ 组合、物理真机与生产构建均维持 `BLOCKED / 未验`，工程发布结论严格为 `BLOCKED`（非 `RELEASE_PASS`）。**
> **保留原件的 R04 外部审计证据（64 位 SHA-256 校验一致，零改动）**：
> - [`docs/site-audit-codex-187db9d1-r04.md`](site-audit-codex-187db9d1-r04.md) — `1e34fd87224e5a1c83ec1db513777044ab8cb11c848cdfe6815898b6d58a0fe3`
> **F15 脱敏与隐私声明**：本总报与同期更新的 [`docs/site-refactor-status.md`](site-refactor-status.md) 严格遵守 F15 脱敏纪律，仅保留仓库相对路径、匿名审查代号、提交哈希与可复算聚合指纹；**不含任何本机绝对路径、用户目录、会话 UUID、私密配置、凭据或聊天正文**。完整原始会话与归档记录留存于受控工作区外部追溯位置。

---

## 一、七轨分离裁决（严禁将离线通过等同为运行态或发布放行）

本报告严格区分架构设计、代码实现、离线自动化校验、隔离浏览器三端实测、物理真机、生产构建与发布放行结论：

| 验证轨道 | 当前判定 | 确切依据、范围与阻塞原因 |
| :--- | :---: | :--- |
| **1. 架构设计与排他写锁（`c04.1` + D-1～D-7）** | **`有条件通过`** | 经全新独立只读审查 `R-C04-DES`（`需修复`，2 P0 / 9 P1 / 4 P2）→ 修订 `c04.1` → 全新 `R-C04-DES-V2` 判 **`有条件通过`**（0 P0），所绑定的 D-1～D-7 七条强制收口条件已全部落入后续代码批次并逐批及跨模块复验闭合。 |
| **2. 代码实现（K01–K10 + P2-A/B/C + D-1～D-7）** | **`有条件通过`** | 全部 5 个代码批次（Batch 1A / 1B / 2A-Core / 2B-A / 2B-B）均经全新最高阶独立只读审查代理（`Gemini Neon (XHigh)`，零复用）复验至 `通过`/`有条件通过`（**0 P0 / 0 P1**）；全量跨模块集成审查 `R-C04-INT` 检出 1 项跨批 P1（`INT-P1-01`）与 3 项 P2，经定向修复并由全新 `R-C04-INT-R2` 在 40 份冻结候选上复验为 **`有条件通过`**（**0 P0 / 0 P1 / 3 非阻塞 P2**）；终稿交付与脱敏审查 `R-C04-FINAL` 判 **`有条件通过`**（**0 P0 / 0 P1**，2 项纯文档精校已同次吸收，1 项独立非阻塞代码 P2 `P2-EDGE-01` 留档）。Batch 3（F13 / C3）未实施。 |
| **3. 离线只读自动化与静态检查** | **`通过`** | 在最终冻结 40 份候选快照上实跑全部项目允许的纯只读检查均退出码 0：<br>- `pnpm test:refactor`：**214 / 214 通过**（38 个测试套件，0 失败，0 跳过，~9.9–10.4s）；<br>- `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`）：**0 errors**；<br>- `astro check`（纯只读调用，跳过 `precheck` 同步）：**468 文件 0 errors / 0 warnings**（30 条均为既有非候选文件 hints）；<br>- `biome check`（全部 38 份非 `.astro` 候选代码与测试文件）：**0 errors / 0 warnings**；<br>- `git diff --check`（全部 40 份已跟踪候选修改文件）：**0 告警**；<br>- 另经 `R-C04-INT-R2` 等独立代理在真实 Svelte 5.57.0 客户端运行时与 `os.tmpdir()` 隔离双仓沙箱执行 15+ 组清单外内存探针验证通过。 |
| **4. 隔离后台 Chrome 三端实测与 Batch 3（F13 / C3）** | **`BLOCKED / 未验`** | 只读检测本地 `127.0.0.1:4321` 端口未监听（`Port4321Listening=False`），严格遵守不擅自启停 `pnpm dev`、不触发 `predev` 同步的铁律。**桌面 / 平板 / 手机三端 0/30 组合实测**，Batch 3（F13 / C3 聊天工作区外框与安全区、紧凑态 23+1 处迁移、48rem/80rem 容器降档、手机 16px 根字号、合栏吸附与长文换肤帧率）未改动任何样式代码、保持明确 `BLOCKED`。 |
| **5. 物理真机验证** | **`未验`** | iOS Safari / PWA standalone、真实 `env(safe-area-inset-*)` 安全区、iPad 分屏、Android 软键盘与物理媒体键均为 `未验`。 |
| **6. 生产静态构建与真实文件系统/线上产物** | **`未验`** | 遵守禁止擅自构建与禁止在真实双仓运行同步/重置的规则，未执行 `pnpm build`、`pnpm check`、真实双仓 `sync`/`reset`/watcher、`astro dev` 真实 HTTP 中间件写 API、真实 `sharp` 转码与生产 `/pagefind/pagefind.js` 全文索引验证。 |
| **7. 工程发布放行结论** | **`BLOCKED`（不可放行 / 非 `RELEASE_PASS`）** | 已消除 Codex R04 全部可离线证伪的确定性代码缺陷（K01–K10 + P2-A/B/C + D-1～D-7 静态与离线单测闭环，0 未决 P0/P1）；因 Batch 3（F13 / C3）及第 4–6 轨缺少必要运行环境与授权证据，**严禁判 `RELEASE_PASS`**，现冻结本地候选等待 Codex R05 独立终审及后续授权。 |

---

## 二、基线版本、工作区严格分层与零越界声明

### 2.1 双仓基线核验（零漂移、零暂存、零触碰内容仓）
- **主仓受审基线与当前 `HEAD`**：`187db9d15d60ce7df45abbb866d7541a5ec3c726`（与 R04 受审提交 100% 一致，0 漂移；`STAGED_COUNT=0`）。
- **相邻私有内容仓（`../lengxiqwq-site-content`）**：`HEAD b407f0841068fe4ab7355cf9653e60590c719e2c`（`CONTENT_DIRTY_COUNT=0`），全程仅只读核对。
- **保留原件核验**：`docs/site-audit-codex-187db9d1-r04.md` 实测 SHA-256 `1e34fd87224e5a1c83ec1db513777044ab8cb11c848cdfe6815898b6d58a0fe3`，零改动。

### 2.2 主仓未提交工作区分层统计
1. **C04 冻结代码与测试候选集（40 份：全部为已跟踪文件修改，0 新增、0 删除）**：见第 7 节完整逐文件 64 位 SHA-256 清单，可复算聚合 SHA-256 为 `4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b`。未修改 `astro.config.mjs` 及任何 Batch 3（F13 / C3）样式文件。
2. **C04 公开文档交付（2 份，不纳入 40 份代码/测试聚合指纹）**：
   - `docs/site-audit-antigravity-187db9d1-c04.md`（本总报，不纳入自身聚合，另于最终回执单列 64 位 SHA-256）
   - `docs/site-refactor-status.md`（更新当前交接并追加 C04 整改台账，保留全部历史记录，另于最终回执单列 64 位 SHA-256）
3. **保留原件的 R04 外部报告（1 份，未跟踪，零改动）**：`docs/site-audit-codex-187db9d1-r04.md`。
4. **本地同步影子（常规 `git status --porcelain` 折叠显示 189 项：`public/` 82、`src/config/` 26、`src/content/` 81；`git status -uall` 展开为 543 个文件，C04 全程零触碰、零清理）**。

---

## 三、K01–K10、P2-A/B/C 与 D-1～D-7 逐项整改闭环台账

> 证据等级说明：`[L1 静态+离线生产函数/状态机/Svelte5 内存运行时实证]` 表示生产函数、真实临时 Git/文件系统沙箱或真实 Svelte 5.57.0 运行时已直接执行并证伪旧反例；`[L0 BLOCKED/未验]` 表示缺少运行环境/权限未实施或未实测。**本轮所有 `[L1]` 项均不替代隔离 Chrome、物理真机、真实双仓或生产构建证据。**

### K01（P0）+ D-4：初次接管仍会把扫盘后新保存的改动当成可信模板基线
- **根因与架构取舍**：旧 `syncContentWorkspace` / `applySinglePathWatcherEvent` 在无历史清单首次接管已跟踪配置时，多处使用 `git.getHeadFileSha256(rel) ?? diskHash` 回退，将预检后保存的同长或 CRLF 改动误认作“干净模板基线”覆盖。取舍：在 `scripts/content-materialization.ts` 建立唯一可信基线判定函数 `resolveTrustedFirstTakeoverBaseline`（仅以过滤后 `git.getHeadFileSha256` 字节指纹为准，彻底消除全文件全部 16 处 `?? diskHash` 回退），统一供复制、删除预设、同内容跳过与单路径监听复用；缺失可信基线或实际字节偏离 HEAD 一律 fail-closed 拒写。
- **实际改动与审查轨迹**：`Impl-A` 独占 Batch 1A（`scripts/content-materialization.ts`、`scripts/sync-content.ts`、`scripts/reset-content.ts`、`tests/refactor/content-sync-boundary.test.ts`）→ `R-C04-B1A`（**`有条件通过`**，0 P0 / 0 P1 / 4 P2）→ `R-C04-INT` / `R-C04-INT-R2` 跨批核验闭合。
- **反例与验证证据** `[L1]`：`content-sync-boundary.test.ts` 覆盖初次接管扫盘后同长编辑、CRLF 漂移编辑（跨 `sync` / `delete-preset` / `same-content` / `watcher` 四路径），证伪旧回退逻辑并确认原文件零覆盖。
- **未验项与回退**：真实双仓磁盘与真实 `core.autocrlf` 跨工具编辑器并发保存未验；回退须停止写请求并保留清单与前像，与 Batch 1B 逆序回退（严禁退回带 `?? diskHash` 的旧版并视作通过）。

### K02（P0）：`acquireOperationLock` 清理失效锁时仍有双写窗口，且 `withOperationLock` 可被异步回调提前解锁
- **根因与架构取舍**：旧实现在普通 `acquireOperationLock` 内尝试搬离/删除失效锁，多进程并发抢占时存在短暂双活跃写者窗口；同时 `withOperationLock` 未阻断 `async` 回调导致锁在 Promise 兑现前提前释放。取舍：普通 `acquireOperationLock` 遇任何既有 `op.lock`（活 PID、死 PID 或损坏锁）一律只读 fail-closed，绝不搬离或删除；将死锁与损坏锁恢复收敛至显式互斥入口 `recoverStaleOperationLock`（经独立 `op.lock.reclaim` 互斥锁 + `pid`/`token`/`corruptSha256` 校验后原子替换）与 `recoverStaleReclaimLock`；将 `withOperationLock` 收紧为编译期禁止 `PromiseLike` + 运行期检测 thenable 抛 `TypeError`，并以 `WeakSet` 校验的不可伪造 `OperationLockGrant` 透传给内层受管操作。
- **实际改动与验证**：随 Batch 1A（`Impl-A`，触及 `content-materialization.ts`、`sync-content.ts`、`reset-content.ts`、`content-sync-boundary.test.ts`）通过 `R-C04-B1A`；`R-C04-INT` Probe 1b 实证伪造 `OperationLockGrant` 被 `file-locked` 拒绝 `[L1]`。
- **未验项与回退**：真实多进程操作系统级 `SIGKILL` 并发压测未验；回退同 Batch 1A。

### K03（P0）+ P0-2：开发写入口改写私有源配置时缺少同文件 CAS，且正则改写会破坏合法格式
- **根因与架构取舍**：旧开发写入口直接覆盖内容仓源文件，既无写前同文件原字节校验（CAS），又依赖正则改写 `friendsConfig` / `wallpaperHuePresets` / `chatConfig.wallpapers`，易破坏同行多键、空格缩进、CRLF、无尾逗号与注释。取舍：在 `scripts/dev-content-bridge.ts` 实现 `writeSourceFileWithCas`（捕获前像隔离、校验读前原字节哈希、`sha256File(preimagePath)` 或非 `EEXIST` 安装报错时经 `returnCapturedPreimage` 原地归还、`EEXIST`/`ECONCURRENT_MODIFIED` 冲突时保留外部新文件并将前像流式备份至主仓 `.temp-content-sync/conflicts/`）；将三类配置改写全部升级为 TypeScript AST 范围编辑器 + 二次 AST 零诊断复核，包括 `validateExistingChatWallpapersInitializer` 严格静态 13 键白名单（拒绝变量引用、函数调用、展开、计算键、访问器、未知自定义键与 `__proto__`/`constructor`/`prototype`）及 `formatWallpapersPropertyBody` 无损保留标准/自定义 `thumbSrc` 与 `formatWallpapersTsBlock`（D-6）向后兼容。
- **实际改动与审查轨迹**：Batch 1A 书面移交 `content-sync-boundary.test.ts` 写锁后由总负责人独占 Batch 1B（`scripts/dev-content-bridge.ts`、`tests/refactor/content-sync-boundary.test.ts`）→ 经 `R-C04-B1B`（4 P1）→ `R-C04-B1B-R2`（1 离表 P1）→ `R-C04-B1B-R3`（2 P1：`items[i]` 白名单与 Windows 祖先碰撞）→ `R-C04-B1B-R4`（1 P1：`thumbSrc` 序列化往返）→ **`R-C04-B1B-R5`（`通过`，0 P0 / 0 P1 / 3 非阻塞 P2）**。
- **反例与验证证据** `[L1]`：29/29 边界单测 + `R-C04-B1B-R5` 4 组 `os.tmpdir()` 隔离沙箱探针实测仓库真实 `src/config/chatConfig.ts`（11 项 `thumbSrc`、CRLF、简写 `interconnectSites,`）、真实 `backgroundWallpaper.ts`（45→46 项）、真实 `friendsConfig.ts`（878 行）往返均为 `200 OK`、0 语法诊断且字段完整保留；CAS 双重竞态实证保留外部新文件并备份前像。
- **未验项与回退**：真实 `astro dev` HTTP 路由联调与真实 Chokidar 长时监听未验；回退可独立还原 Batch 1B 2 份文件（不得回退至正则无 CAS 旧版并视作通过）。

### K04（P1）：中断清单对账遇到已暂存路径时会动到磁盘或前像
- **根因与架构取舍**：旧 `reconcileInProgressManifest` 边扫描边执行清理，遇到存在 Git 暂存冲突的路径仍可能先移动/删除目标、前像或清空 WAL。取舍：将 `reconcileInProgressManifest` 升级为严格两阶段只读分类（阶段一先全量扫描归类 `stagedConflicts`，阶段二原地冻结所有暂存冲突路径的 `op`、前像与工作树字节，零改目标、零删前像、零改索引），同步收紧 `resetContentWorkspace` 在空清单守卫、`carriedFrozenOps` 与 `untouchedPaths` 中完整保留 `frozenSet`。
- **实际改动与验证**：随 Batch 1A（`Impl-A`）交付并通过 `R-C04-B1A`；`R-C04-INT` Probe 1a 实证存在冻结暂存冲突清单时，磁盘目标与前像零变动，且 `dev-content-bridge` 全部 4 个写入口均返回 `409 manifest-in-progress` `[L1]`。
- **未验项与回退**：真实双仓硬中断对账未验；回退同 Batch 1A。

### K05（P1）+ D-6：开发写入口在抢到跨进程写锁前就先改了私有内容仓，且同步中断后不可幂等收敛
- **根因与架构取舍**：旧开发写 API 先修改内容仓再尝试拿 `op.lock`，锁忙返回 409 时内容仓已被写脏；且 `addFriend` / `saveWallpaperHuePresets` / `saveChatWallpapers` 在写源成功、同步主仓受阻后重试因内容相同而跳过同步；另在 Windows 下 `fs.lstatSync("regular-file/child")` 抛出 `ENOENT` 而非 `ENOTDIR`，导致祖先非目录占位碰撞漏拦。取舍：全部 4 个写入口改为先持跨进程 `op.lock`（`runUnderOperationLock` 同步防 thenable）再校验源与主仓影子（`checkDestShadowCleanForApiWrite` 逐段 `lstatSync` 巡检祖先目录碰撞、`materializedSha256: null` 与跟踪文件缺失），同一次 `heldLock` 透传给 `applySinglePathWatcherEvent` 并在源已达目标态时仍执行幂等受管同步收敛；`uploadChatWallpaperToContentSource` 在锁外转码前先做只读预检、持锁内再做权威复检（防源路径变化与 TOCTOU 碰撞）。
- **实际改动与验证**：随 Batch 1B（总负责人）完成，经 `R-C04-B1B-R4` / `R-C04-B1B-R5` 实证闭合（含 Windows 顶层/中层/缩略图/配置目录与内容仓自身祖先碰撞、锁忙 409 零改源、无 watcher 部分完成幂等重试） `[L1]`。
- **未验项与回退**：真实 `sharp` 编码器与真实 `astro dev` 中间件未验；回退同 Batch 1B。

### K06（P1）+ D-5：首次登录且同时切换房间或线程时，原匿名草稿未保底留存
- **根因与架构取舍**：C03 阻止了跨房/跨线程首登把旧匿名草稿静默带入目标房，但原匿名未发文本随重置直接丢失。取舍：在 `src/components/pages/chat/window/chatDraftScope.ts` 建立纯内存 `createAnonymousRecoveryStore()`（零 `localStorage`/`sessionStorage`、复合键免疫分隔符冲突、绝不携带附件、绝不覆盖目标房已有草稿），并在 `ChatSessionStore` 管理账号绑定暂存及 `dispose()` 反注册（D-5，防止离页后保留全局清理闭包）；在 `ChatComposer.svelte` 接入单条提示条（支持原上下文非覆盖恢复/UTF-16 `@mention` 偏移平移追加、非原上下文复制/忽略与 `editingMessage` 保护、Markdown 预览态退预再 `tick()` 聚焦），并抽离 `resolveComposerAnonymousRecoveryBanner` 统一仲裁桌面分栏双 `ChatComposer`、`centerViewMode === "stats"` 与互联房 Matrix `$eventId` 规范化别名（闭合 `R-C04-B2B-B P1-1`）。
- **实际改动与审查轨迹**：`Impl-B` 独占 Batch 2B-B（8 份聊天文件）→ `R-C04-B2B-B`（检出 1 P1 + 2 P2）→ 修复并补全全象限单测与 `sanitizeDraftMentionEntities` → **`R-C04-B2B-B-R2`（`有条件通过`，0 P0 / 0 P1 / 3 P2）** → `R-C04-INT-R2` 跨模块复验通过 `[L1]`。
- **未验项与回退**：真实浏览器分栏双框交互、真机软键盘与真实 WebSocket 首登换房时序未验；回退可独立还原 Batch 2B-B 相关文件。

### K07（P1）+ D-3：全站多处 `history.replaceState` / `pushState` 仍绕过 Swup 历史协调器
- **根因与架构取舍**：除 R04 点名的 `DynamicFeed.svelte` 与 `chatRoomStore.svelte.ts` 外，本轮全仓主动排查还发现 6 处裸历史写入口（`chatSession.svelte.ts`、`chat/services/auth.ts`、`TabNav.svelte`、`CommentsSidebar.svelte`、`src/pages/dynamic/[slug].astro`、`Waline.astro`），会清空 Swup 4.9.2 `history.state`、导致后退复活旧 `?theme=` / `?token=` 或在 Swup 未提交窗口写脏新页 URL。取舍：在 `src/core/selectionStore.ts` 收口唯一受控枢纽 `replaceCommittedPageUrl` 与 `pushCommittedPageHash`（零变化短路防误触发 `FloatingTOC` 监听、`isSwupVisitUncommitted()` 守卫并于 `swup-transitions.ts` `commitSwapNavigationState` 同步清窗、同步 `history.state.url` / `committedSearch` / `swup.location`、`expectedPageInstanceId` 防过期、`allowSearchDriftForSensitiveParamStrip` 抹除敏感 `?token=`，同时暴露 `window.__lengxiReplaceCommittedUrl` 供 Astro 内联脚本消费）；将全站全部 8 处调用方迁入唯一枢纽（聊天室补充 `/chat` 路由守卫，`Waline.astro` 补齐 `.trim()` 对称剥离；仅后台豁免页 `ConsoleDashboard.svelte` 保留现状）。
- **实际改动与验证**：跨越 Batch 2A-Core（总负责人，经 `R-C04-B2A-CORE-R4`）、Batch 2B-A（`Impl-A`，经 `R-C04-B2B-A-R2`）、Batch 2B-B（`Impl-B`，经 `R-C04-B2B-B-R2`）及 `R-C04-INT` / `R-C04-INT-R2`（Probe 2 + Probe C 端到端 Swup 4.9.2 `Location` 实证零 `?token=`/旧 `?theme=` 复活、非 `/chat` 路由零误写） `[L1]`。
- **未验项与回退**：真实浏览器前进/后退堆栈与 BFCache 实测未验；回退须按 Batch 2B → Batch 2A-Core 逆序还原。

### K08（P1）+ D-7：流萤搜索关后重开会显示旧关键词结果或漏查新输入
- **根因与架构取舍**：`Search.svelte` 在短于 300ms 防抖窗内 `A -> B -> 关闭 -> 重开` 时，关闭取消了 `B` 的防抖查询，但输入框仍停在 `B`、结果数组仍残留 `A`，重开后既显示错词结果也不触发补查。取舍：在 `src/utils/pagefind-client.ts` 将结果显式绑定 `resultKeyword`（附 `inflightKeyword` / `pendingDebounceKeyword` 去重），在 `syncCurrentKeyword()` 中按当前词补查且对未就绪已挂待载查询不无意义递增 `searchRequestId`（D-7）；在 `Search.svelte` 以 `$: visibleResults = resultKeyword === activeKeyword.trim() ? result : []` 与 `no-results` 门控彻底消除跨词残影，在 `handlePanelOpen` / `togglePanel` 触发补查，同时保留修饰键新开标签与 0ms 延后关闭。
- **实际改动与验证**：随 Batch 2B-A（`Impl-A`）交付，经 `R-C04-B2B-A` / `R-C04-B2B-A-R2` 与 `R-C04-INT` Probe 7 实证闭合 `[L1]`。
- **未验项与回退**：真实浏览器点击与生产 `/pagefind/pagefind.js` 全文索引未验；回退可独立还原 `pagefind-client.ts`、`Search.svelte` 与 `pagefind-client.test.ts`。

### K09（P1）：手账搜索弹窗的 `Enter` 劫持覆盖了按钮、链接与修饰键
- **根因与架构取舍**：`MacaronSearchModal.svelte` 原键盘监听无条件截获 `Enter` 跳转当前选中结果，导致焦点在清空按钮、ESC 按钮、重试按钮、全文搜索链接或用户按 `Ctrl+Enter` / `Cmd+Enter` 时被强行劫持。取舍：在 `src/services/searchService.ts` 抽离纯仲裁函数 `resolveSearchModalKeydownAction`，仅当无修饰键、焦点位于搜索输入框、非 IME 合成、无阻塞模态且当前为模态栈顶时才触发 `navigate-active`，其余按钮/链接/修饰键一律 `passthrough` 交由原生激活与 Swup 委托；同时在 `MacaronSearchModal.svelte` 同步结果项 `onfocus` 与方向键焦点，并为 `fetchPostSearchIndex` / `ensureRemotePosts` 补齐过期请求序号守卫。
- **实际改动与验证**：随 Batch 2B-A（`Impl-A`）交付，经 `R-C04-B2B-A-R2` 与 `R-C04-INT` / `R-C04-INT-R2` 实证闭合 `[L1]`。
- **未验项与回退**：真实浏览器中文 IME 合成与键盘焦点环未验；回退可独立还原 `searchService.ts` 与 `MacaronSearchModal.svelte`。

### K10（P1）+ D-1 / D-2：模态隔离、抽屉滚动锁与跨组件叠层仲裁仍然分散
- **根因与架构取舍**：旧实现分别维护 `siteChromeInertDepth`、`body.menu-open`、各组件私有 `inert` 与硬编码 `.mj-search-overlay` DOM 探测，导致手账抽屉未先 Portal 再持锁、外置抽屉与手账/聊天模态多层叠加互锁或解封关闭态 `#nav-menu-panel`、`themeRuntime` 切页粗暴清空所有滚锁，以及 `R-C04-INT` 跨批检出的 `MacaronSearchModal` 注册内层 `dialogEl` 致叠层键盘死锁（`INT-P1-01`）。取舍：
  - 在 `src/core/overlayCoordinator.ts` 建立中立抽象三角色模态栈 `createModalLayerCoordinator`（`nav-drawer` / `site-overlay` / `workspace-modal`，`src/core/` 零 DOM 面板 ID）与句柄化 `ScrollLockCoordinator`；
  - 在 `src/layouts/siteHostAdapter.ts` 实现 `syncModalIsolationToDom`（`WeakSet` 记账、隔离 `.floating-controls-container`、仅避让 `topModalEls`、`trackedInertedPanels` 差集回收、关闭态 `#nav-menu-panel` 恒保 `inert=true` [D-1]、Swup 离页按断连与工作区精确回收），并向 `floating-panel-utils.ts` 桥接 `isTopModal` 与 `hasActiveModal`；
  - 在 `themeRuntime.svelte.ts` 移除 `onSwupSync` 中的粗暴 `resetDocumentScrollLocks()`；
  - 在 `floating-panel-utils.ts` 修复关闭先解 `inert` 再归焦及 300ms 退场窗重开先换新句柄（防触屏自锁），在 `MacaronNavbar.svelte` 将抽屉经 `portalToSiteOverlayLayer` 移入 `#site-overlay-layer` 后持锁并将释放权唯一收敛至 `destroy()`（真实 Svelte 5.57.0 验证同 tick 关闭重开不断锁且先解 `inert` 再归焦），在 `MacaronSearchModal.svelte` 绑定外层 `.mj-search-overlay`（`overlayEl ?? dialogEl`）入栈，在 `ChatModal.svelte` 与 `SiteStyleSwitcher.svelte` / `SiteOverlayHost.svelte` 全面对齐统一模态栈、滚锁与 `getSiteChromeInertCount() > 0` 避让（D-2、`INT-P1-01`、`INT-P2-01`）。
- **实际改动与验证**：跨越 Batch 2A-Core（`R-C04-B2A-CORE-R4`）、Batch 2B-A（`R-C04-B2B-A-R2`）、Batch 2B-B（`R-C04-B2B-B-R2`）及 `R-C04-INT` → 修复 → **`R-C04-INT-R2`** 4 组真实 Svelte 5.57.0 双向叠层与三层乱序出栈探针全部通过 `[L1]`。
- **未验项与回退**：真实浏览器 DOM 渲染、真 `MutationObserver`、屏幕阅读器与三端多层实操未验；回退须按 Batch 2B + `SiteOverlayHost` → Batch 2A-Core 逆序还原。

### 第四节 P2 主动顺带收口（P2-A / P2-B / P2-C）
- **P2-A（异步换肤等待期滚动优先）**：`src/components/home-themes/state.ts` 在异步换肤等待资源期间监听用户主动滚动（`try/finally` 于 `commit()` 前必解绑），同家族直接沿用等待期新滚动位，跨家族在 `commit()` 改 DOM 前实时重采滚动位与可见锚点（`swup-visit-ownership.test.ts` 实证闭合 `[L1]`）。
- **P2-B（单一壁纸偏好提交 + `legacyIds` 往返无损）**：在 `src/core/selectionStore.ts` 抽出唯一 `commitThemeWallpaperPreference` 供 `siteActions.selectSiteWallpaper` 与 `state.setHomeTheme` 共用；修复 `wallpaperSelector.ts` ↔ `wallpaperCatalog.ts` 对 `extraAssets` 与覆写 `legacyIds`（含显式 `[]`）及 `.trim()` 对称性往返保留（`wallpaper-selector.test.ts` 实证闭合 `[L1]`）。
- **P2-C（零落盘 WAL 回滚与共享基线/锁收敛）**：`scripts/content-materialization.ts` 在 `applySinglePathWatcherEvent` 零改写磁盘遭遇瞬时错时自动将 WAL 回滚至 `committed`（回滚写失败仍保 `in-progress` + `io-error`），并收敛共用可信基线与锁内执行路径（`content-sync-boundary.test.ts` 与 `R-C04-INT` Probe 1b 实证闭合 `[L1]`）。

### Batch 3（F13 / C3）及 R04 第五节历史延期项交代
- **当前状态** `[L0 BLOCKED]`：**本轮明确阻塞未实施，零改动任何 C3 布局与聊天视口 CSS**。
- **明确未关闭的历史项（绝不默算通过）**：
  - `C3` / `F13`（聊天外框与安全区、紧凑态锁存与 23+1 处 CSS 迁移、48rem/80rem 宿主容器网格、中立吸附高度测量、手机 16px 根字号切换、桌面 1280px 栏宽实测）；
  - 真实浏览器 30+ 组合实测（五主题 × 亮暗 × 三端、Swup 真实过渡/前进后退/BFCache、长文换肤帧率与内存、真实 WebSocket 与媒体栈）；
  - 物理真机专项（iOS Safari / PWA standalone / 安全区 / iPad 分屏 / Android 软键盘）；
  - 同版生产构建（`pnpm build`）、生产 `/pagefind/pagefind.js` 索引实测与真实双仓同步/重置验证。

---

## 四、全程独立只读审查台账（匿名代号，全部全新最高阶实例，零复用）

> 本轮共派发 **19 轮次** 独立只读审查代理（全部为最高阶推理模型 `Gemini Neon (XHigh)`、全新上下文、只读零写盘、作者零自审、批次零复用；其中第 19 轮 `R-C04-FINAL` 为终稿交付审查，本表已按 `AGENTS.md` 纯文档回填其最终裁决，绝未改动任何冻结代码文件）。

| 序号 | 匿名审查代号 | 对应批次与审查范围 | 被审作者 | 静态与离线裁决 | 运行态 / Chrome | 核心检出与处置轨迹 |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `R-C04-DES` | Batch 0 初始设计 `c04` 与排他写锁 | 总负责人 | `需修复` | `未验` | 检出 2 P0 / 9 P1 / 4 P2（补齐 `P0-2` 无尾逗号 AST、K02 `reclaim` 互斥与 K10 抽象角色）→ 修订为 `c04.1` |
| 2 | `R-C04-DES-V2` | Batch 0 修订设计 `c04.1` 复审 | 总负责人 | **`有条件通过`** | `未验` | 0 P0，放行实施并绑定 D-1～D-7 七条强制收口条件 |
| 3 | `R-C04-B2A-CORE` | Batch 2A-Core（K07 核心 / K10 宿主 / P2-A / P2-B，16 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 1 P0（`state.ts:735` 残留旧函数名）、5 P1（跨层自豁免、下层残 `inert`、兜底边沿去重、`Waline.astro` 兜底绕过守卫等）与 4 P2 |
| 4 | `R-C04-B2A-CORE-R2` | Batch 2A-Core 二轮复验 | 总负责人 | `需修复` | `未验` | 原 10 项全闭合；清单外检出 1 P1（`themeRuntime.svelte.ts:485` 切页粗暴 `resetDocumentScrollLocks()`） |
| 5 | `R-C04-B1A` | Batch 1A（K02 / K01 / K04 / P2-C / D-4，4 文件）初审 | `Impl-A` | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 4 非阻塞 P2**；书面移交 `content-sync-boundary.test.ts` 写锁至 Batch 1B |
| 6 | `R-C04-B2A-CORE-R3` | Batch 2A-Core 三轮复验 | 总负责人 | `需修复` | `未验` | 原 P1 闭合；检出新引入 1 P0（`floating-panel-utils.ts` 300ms 关闭窗内重开触屏自锁） |
| 7 | `R-C04-B1B` | Batch 1B（K03 / K05 / P0-2 / D-6，2 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 4 P1（`runUnderOperationLock` 包装绕过防 thenable、`checkDestShadowCleanForApiWrite` 缺 `materializedSha256: null`、外层 spread/访问器漏拒、`sha256File(preimagePath)` 抛错未还前像）与 2 P2 |
| 8 | `R-C04-B2A-CORE-R4` | Batch 2A-Core 四轮复验 | 总负责人 | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 3 P2**（P2-2 `drawerInertedByCoordinator` 守卫在 Batch 2B-A 补齐）；书面放行 Batch 2B-A / 2B-B |
| 9 | `R-C04-B1B-R2` | Batch 1B 二轮复验 | 总负责人 | `需修复` | `未验` | 原 6 项全闭合；清单外检出 1 P1（`updateChatWallpapersConfigAst` 未校验既有 `wallpapers` initializer）与 5 P2 |
| 10 | `R-C04-B2B-B` | Batch 2B-B（K06 / D-5 / K07 聊天侧 / K10 `ChatModal`，8 文件）初审 | `Impl-B` | `需修复` | `未验` | K07/K10 聊天侧通过；K06 检出 1 P1（桌面分栏双 `ChatComposer` 重复/漏显提示条及 `stats`/Matrix `$eventId` 别名失配）与 2 P2 |
| 11 | `R-C04-B1B-R3` | Batch 1B 三轮复验 | 总负责人 | `需修复` | `未验` | 检出 2 P1（`items[i]` 漏白名单/保留键、Windows 下 `lstatSync` 祖先普通文件抛 `ENOENT` 绕过 `ENOTDIR` 拦截）与 4 P2 |
| 12 | `R-C04-B2B-A` | Batch 2B-A（K07 站点侧 / K08 / K09 / K10 手账侧，11 文件）初审 | `Impl-A` | `需修复` | `未验` | K07/K08/K09/`MacaronSearchModal` 通过；真实 Svelte 5.57.0 复现 `MacaronNavbar` 1 P1（同 tick 关闭重开提前释放句柄丢锁与 `inert`）与 4 P2 |
| 13 | `R-C04-B1B-R4` | Batch 1B 四轮复验 | 总负责人 | `需修复` | `未验` | K05 与跨平台祖先碰撞闭合；检出 1 P1（`formatWallpapersPropertyBody` 序列化遗漏 `thumbSrc` 致磁盘 11→0）与 2 P2 |
| 14 | `R-C04-B2B-B-R2` | Batch 2B-B 二轮复验 | `Impl-B` | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 3 非阻塞 P2**；K06+D-5、K07/K10 聊天侧全闭环 |
| 15 | `R-C04-B1B-R5` | Batch 1B 五轮复验 | 总负责人 | **`通过`** | `未验` | **0 P0 / 0 P1 / 3 非阻塞 P2**；K03/K05/D-6 与仓库真实 3 份配置沙箱往返全部闭环 |
| 16 | `R-C04-B2B-A-R2` | Batch 2B-A 二轮复验 | `Impl-A` | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 3 非阻塞 P2**；真实 Svelte 5.57.0 验证同 tick 重开不断锁与先解 `inert` 再归焦；K07/K08/K09/K10 站点与手账侧全闭环 |
| 17 | `R-C04-INT` | 全站跨模块集成初审（39 份冻结文件） | 全体实现者 + 总负责人 | `需修复` | `BLOCKED / 未验` | 检出 1 项跨批 P1（`INT-P1-01`：`MacaronSearchModal` 传内层 `dialogEl` 与抽屉硬编码 `.mj-search-overlay` 叠加致叠层键盘死锁）与 3 P2（`INT-P2-01`～`03`） |
| 18 | `R-C04-INT-R2` | 全站跨模块集成复验（40 份冻结文件） | 全体实现者 + 总负责人 | **`有条件通过`** | `BLOCKED / 未验` | **0 P0 / 0 P1 / 3 非阻塞 P2**；`INT-P1-01` 与 `INT-P2-01`～`03` 全部在生产代码闭环，4 组真实 Svelte 5.57.0 / 跨模块内存探针与全量只读门禁 214/214 全绿 |
| 19 | `R-C04-FINAL` | 终稿交付、脱敏、指纹一致性、七轨诚实度与代表性冻结源码抽核 | 总负责人 | **`有条件通过`** | `BLOCKED / 未验` | **0 P0 / 0 P1**；核实 F15 逐字节零违规、40 份聚合与 3 份文档指纹 100% 匹配、双仓与 `r04.md` 零越界、214/214 单测/类型/Biome/diff-check 复跑通过；2 项纯文档精校（`P2-DOC-01`/`02`）已同次吸收，1 项清单外代码 P2（`P2-EDGE-01`）留档 |

---

## 五、离线只读工具链验证记录与未验项边界

### 5.1 本轮已执行且通过的只读命令（基于最终 40 份冻结快照）

| 校验项 | 实际执行方式（均只读、零写盘、跳过同步） | 实得结果 | 覆盖与局限 |
| :--- | :--- | :---: | :--- |
| 重构与防御单测 | `pnpm test:refactor` | **EXIT 0 · 214 / 214 PASS**（38 suites, 0 fail, 0 skipped） | 覆盖隔离双仓 `git init`、编译态控制器、真实 Svelte 5 与生产纯函数；不等同真实浏览器/生产环境 |
| TypeScript 类型检查 | `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`） | **EXIT 0 · 0 errors** | 覆盖 `src/**/*` 与 `scripts/**/*`（不含 `tests/`，见第 6 节 `INT-R2 P2-03`） |
| 全站 Astro/Svelte 检查 | `.\node_modules\.bin\astro.cmd check`（跳过 `precheck` 同步） | **EXIT 0 · 468 files, 0 errors, 0 warnings**（30 hints） | 覆盖全站 `.astro`/`.svelte`/`.ts` 模板与类型（30 hints 均为既有非候选文件）；不产出构建产物 |
| 代码风格与静态规则 | `.\node_modules\.bin\biome.cmd check <38 份非 .astro 候选文件>` | **EXIT 0 · 38 files, 0 errors, 0 warnings** | 覆盖全部非 `.astro` 候选代码与测试文件（既有 `Waline.astro:2-5,17` frontmatter 未触碰） |
| 空白与补丁整洁度 | `git diff --check -- <40 份已跟踪修改候选>` | **EXIT 0 · 0 issues** | 确认 40 份候选零行尾多余空白与冲突标记 |
| 双仓与原件完整性 | `git rev-parse HEAD` / `git status` / SHA-256 / 4321 端口探测 | `HEAD=187db9d1...` · `STAGED=0` · `CONTENT_DIRTY=0` · `Port4321=False` · `r04.md` SHA-256 100% 匹配 | 确认零漂移、零暂存、零触碰内容仓与外部原件 |

### 5.2 明确未验项清单（绝不以静态或离线单测冒充）
1. **隔离后台 Chrome 三端真实点击（0/30 组合）**：五主题 × 亮暗 × 桌面/平板/手机真实断点切换、真实 CSS 计算样式与叠层点击、Swup 真实页面过渡/取消/前进后退/BFCache、真实 `MutationObserver` 与屏幕阅读器 `inert` 可达性、中文 IME 合成与键盘焦点环。
2. **Batch 3（F13 / C3）布局与聊天视口**：聊天工作区外框与安全区、紧凑态 23+1 处 CSS/JS 同批迁移、48rem/80rem 宿主容器网格、中立吸附高度测量、手机 16px 根字号切换、桌面 1280px 栏宽与长文换肤帧率。
3. **物理真机硬件**：iOS Safari / PWA standalone、真实 `env(safe-area-inset-*)` 安全区、iPad 分屏、Android 软键盘与物理媒体键。
4. **生产静态构建与真实文件系统/线上产物**：`pnpm build`、真实 `/pagefind/pagefind.js` 索引生成与断连重试、真实 `astro dev` HTTP 中间件与 `sharp` 编码器、真实 Chokidar 文件监听并发、真实双仓 `sync`/`reset` 与 CI 部署。
5. **真实聊天网关与媒体栈**：未向真实聊天室发消息、点歌或上传原图，未验证真实 WebSocket 断连/首登换房与浏览器真实音频栈并发事件。

---

## 六、非阻塞 P2 残余技术债与跨模块后续跟进清单

> 以下各项经对应批次独立审查与 `R-C04-INT-R2` 确认均不构成 P0/P1 阻断，按诚实透明原则完整留档，供后续迭代或 Batch 3 阶段统一消化：

1. **物化与开发桥接（Batch 1A / 1B）**：
   - `B1A P2-1..4`：`recoverStaleReclaimLock` 二次核验、`resetContentWorkspace` 冻结暂存冲突空目录清理边界、`formatOperationLockDiagnosticLines` 3 参数提示、旧清单缺失 `materializedSha256` 键读取归一化；
   - `B1B-R2 P2-4/5` & `B1B-R3 P2-3`：属性级内层 `as const` / `satisfies` 原地替换后不保留外包后缀、自定义根目录清单 `conflictsDir` 路径配置；
   - `B1B-R4 P2-1`（有意识保留兼容契约）：上传缩略图 `rename2` 遇 `EBUSY` 保持返回 HTTP 500 以兼容既有 C03 测试断言（已回滚主图）；
   - `B1B-R5 P2-1/2`：`safeFiniteNumber` 将 JSON 序列化 `NaN`/`Infinity` 后的 `null` 或 `""` 转为合法有限数 `0`（前端均经 `resolveSlotEffectiveTransform` 传入有限数）；`op.lock` 忙时上传新槽位会在锁外预建空目录（零文件、零临时文件残留，Git 忽略空目录）。
2. **导航、浮层、搜索与主题核心（Batch 2A-Core / 2B-A / `R-C04-INT-R2`）**：
   - `DES-V2 P2`：后台豁免管理页 `src/components/pages/console/ConsoleDashboard.svelte:79,157` 保留现有 `history.replaceState`（非访客主路由）；
   - `B2A-CORE-R4 P2-1 / P2-3`：`floating-panel-utils.ts` 300ms 退场窗重开时存在瞬态 `1 -> 0 -> 1` 滚动锁回调与 `FLOATING_PANEL_OPEN_EVENT` 监听器内重入关闭边界（当前零生产监听器）；既有未触碰的 `Waline.astro:2-5,17` frontmatter 存在历史 Biome 格式差异；
   - `B2B-A-R2 P2-1..3`：`MacaronSearchModal.svelte` 链接 0ms 延迟关闭定时器未保存句柄取消；`MacaronNavbar.svelte` 同 tick 无参重开时 `activeBeforeClose` 未排除抽屉内部元素且 `dismissMobileDrawer`/`toggleSiteMenu` 未清理 `navCloseTimer`（全路径 `finalLocks === 0` 零锁泄漏）；`searchService.ts` `forceRetry=true` 在 `nextToken()` 后若 `fetch()` 同步抛错未先清空 `inflightRemotePosts`；既有 `DynamicFeed.svelte:389-468` 异步 `load()` 前卸载残留 `hashchange` 监听（注册 L453，清理 L462–468）与 `dynamic/[slug].astro:108,187` `sessionStorage.getItem` / 跨页 `swup:page:view` 历史债；
   - `INT-R2 P2-02 / P2-03`：`SiteOverlayHost.svelte:131-142` `onOpenColorMode` 的 `tick()` 聚焦守卫未同步补入 `getSiteChromeInertCount() > 0`（正常宿主入口已先调 `closeAllHostOverlays`）；`tsconfig.json` `include` 未纳入 `tests/` 目录；`src/utils/immersive-reading-utils.ts:212-233` 后续扩展新模态角色时建议补充 `getSiteChromeInertCount() > 0`；
   - `FINAL P2-EDGE-01`：`src/core/selectionStore.ts:526-610` `pushCommittedPageHash` 相比 `replaceCommittedPageUrl` 缺少 `window.location.search === getCommittedSearch()` 对称守卫（仅外源脚本制造查询串漂移态下可触发，常规协调路径与 Swup 未提交窗口均已拦截）。
3. **聊天工作区与测试可证伪性（Batch 2B-B / `R-C04-INT-R2`）**：
   - `B2B-B P2-2 part 2`：剪贴板双路径均失败且用户无权切回原房时，`.chat-reply-bar-text` 单行省略对多行长文手工复制略有不便（暂存不误清）；
   - `B2B-B-R2 P2-1..3`：分栏已挂载 `activeThreadComposerContext`（规范 `m_100`）时仍 `||` 匹配 `fallbackActiveThreadCandidates`（含 `$ev1`），极窄反向 Matrix 别名竞态下分栏可显 0 条提示条（关闭分栏即恢复，零数据丢失）；退预览 `tick()` 聚焦未二次核对 `captureComposerMutationSnapshot()`；未来若扩展非线程 `modal` inspector 需同步收紧 `isMainComposerVisible`；
   - `INT-R2 P2-01`（诚实记录单测可证伪性缺口）：`tests/refactor/c2b2-chat-consumers.test.ts:3687-3708`（核心行 `3699`）引用了不存在的 `nonChatEnv.mockDoc`（为 `undefined`）且未调用 `setCommittedPathname`，导致该单测段落即使移除路由守卫也会短路（**生产代码本身的 `/chat` 路由守卫已由 `R-C04-INT-R2` Probe C 构造反向证伪对照实证有效**，后续迭代可补齐该单测夹具）。

---

## 七、冻结候选清单与可复算 64 位 SHA-256 指纹

### 7.1 聚合口径与校验值
- **覆盖集合**：C04 冻结代码与测试候选 **40 份**（全部为已跟踪文件修改，0 新增、0 删除）。
- **可复算口径**：按仓库相对 POSIX 路径的 ASCII `StringComparer.Ordinal` 字典序排列，每行格式化为 `<64位小写SHA256>  <相对路径>\n`（两个半角空格、LF 换行），对完整 UTF-8 字节流计算 SHA-256（与 `LC_ALL=C sha256sum` 一致）。
- **40 份候选聚合 SHA-256**：`4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b`
- **不纳入上述 40 份聚合的文件**：本总报 `docs/site-audit-antigravity-187db9d1-c04.md`、`docs/site-refactor-status.md`（两者 SHA-256 于交付回执单列）、保留原件 `docs/site-audit-codex-187db9d1-r04.md`（`1e34fd87224e5a1c83ec1db513777044ab8cb11c848cdfe6815898b6d58a0fe3`）及 189 项（`-uall` 展开 543 文件）本地同步影子。

### 7.2 40 份冻结代码与测试候选逐文件 SHA-256（ASCII 字典序）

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

## 八、分批回退原则与需要用户决定的最小事项

### 8.1 安全回退原则
- **按批次逆依赖增量回退**，严禁对混合工作区执行 `git reset --hard` 或 `git clean`（避免误伤 189 项本地同步影子与保留的 R04 原件）：
  - **Batch 2B-B（K06 / K07 聊天侧 / K10 `ChatModal`）** 与 **Batch 2B-A（K07 站点侧 / K08 / K09 / K10 手账侧）** 可各自先于 Batch 2A-Core 逆序回退（注意若单独回退 `MacaronSearchModal` 或 `MacaronNavbar` 须同步核对 `SiteOverlayHost`、`SiteStyleSwitcher` 与 `floating-panel-utils` 的叠层协调契约）；
  - **Batch 2A-Core（K07 核心 / K10 宿主 / P2-A / P2-B）** 须在 Batch 2B 回退之后还原；
  - **Batch 1B（K03 / K05）** 须先于 **Batch 1A（K01 / K02 / K04 / P2-C）** 回退；若运行期曾触发物化异常，须先停止所有写请求、保留清单与前像文件并逐路径对账，绝不删清单重试或强制 `reset`，亦不得把退回至存在数据覆写风险的旧实现视作通过。

### 8.2 需要用户决定的最小事项
1. **Codex R05 复审与本地候选处置**：40 份冻结候选与本组公开文档目前全部安全停靠在本地工作区（`STAGED_COUNT=0`，零提交、零推送、零部署）；请确认是先基于本地冻结指纹交付 Codex R05 复审，还是另行授权提交推送主仓 `main`（零夹带影子、零触碰内容仓）后交 Codex R05 按精确提交复审。
2. **Batch 3（F13 / C3）与 30+ 隔离 Chrome 实测启动条件**：主仓仍存在 189 项旧同步影子且无默认物化清单，直接执行 `pnpm dev` 会先触发 `predev` 同步脚本；请确认是否先安排旧影子只读诊断并授权启动同版 `4321` 开发服务，以推进 Batch 3（F13 / C3）样式迁移与隔离 Chrome 三端实测。
3. **生产构建与真实双仓实盘验收授权**：是否以及何时授权在独立干净环境运行 `pnpm build`、验证生产 `/pagefind/pagefind.js` 全文索引与真实双仓同步/重置流程。
