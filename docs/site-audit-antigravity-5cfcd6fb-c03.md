# BLOG-ARCH-C-C03 整站架构整改交付与独立审查总报

> **任务回执编号**：`BLOG-ARCH-C-C03`（对应 Codex R03 独立复审整改，接续 `C01` / `C02`）
> **总负责人**：总负责人（Antigravity Chief Architect）
> **R03 原受审基线**：主仓 `main@5cfcd6fb6b3ec8683ad7313654cb0070db27ee68`
> **冻结前基线 HEAD**：`main@e7edfd4ba06af15fb000d9b71443adb74f745c5a`（漂移 3 笔用户无关友链/巡检提交，与本轮 37 份候选文件零交集；注：`R-C03-INT` 与 `R-C03-FINAL` 审阅时主仓为 `01a10805`，随后用户提交了原工作区 11 份友链改动形成 `e7edfd4b`，37 份冻结候选逐字节未变，详见第 2 节）
> **获授权后的代码提交对象（与 37 份冻结指纹 100% 逐字节一致）**：
> - `a4b25e55e7233b4cf929d8fd84b49650e15d0256`（Batch 1a/1b 物化锁、WAL 与开发桥接，6 文件：5 改 + 1 增，0 影子）
> - `2027b72a312ee7cff008948be9d6c7c100e06fc0`（Batch 2–4 聊天、试听、Swup 历史分页、抽屉焦点与搜索重试，31 文件：29 改 + 2 增，0 影子）
> **相邻内容仓状态**：`../lengxiqwq-site-content` 位于 `main@b407f0841068fe4ab7355cf9653e60590c719e2c`（工作区干净 `CONTENT_DIRTY=0`，与远端对齐）；**C03 全程零修改、零同步、零重置内容仓**
> **交付与推送边界**：本轮 25 轮独立审查均在未暂存本地冻结态完成；随后按用户单次推送部署授权分批提交上述 37 份候选代码/测试与本组审计文档并推送主仓 `main`（零触碰 189 项本地同步影子、零触碰内容仓、未启停本地 `pnpm dev`）。**推送触发 CI 构建与部署仅用于交付线上与供 Codex R04 按精确提交复审，不代表通过 Batch 5（F13 / C3）、隔离 Chrome 30+ 组合、物理真机或工程发布验收（仍维持 `BLOCKED` / 非 `RELEASE_PASS`）。**
> **保留原件的 R03 外部审计证据（64 位 SHA-256 校验一致，零改动）**：
> - [`docs/site-audit-codex-5cfcd6fb-r03.md`](site-audit-codex-5cfcd6fb-r03.md) — `8057b17270fc5abc2bf5d319330daaf3377dc19065aa13412bc014d2db775b77`
> - [`docs/site-audit-codex-5cfcd6fb-r03-remediation.md`](site-audit-codex-5cfcd6fb-r03-remediation.md) — `3bf51864ac23d46d2bdd483422a568986ad0060c0faa24035ac953083e5dfb0c`
> **F15 脱敏与隐私声明**：本总报与同期更新的 [`docs/site-refactor-status.md`](site-refactor-status.md) 严格遵守 R03 F15 要求，仅保留仓库相对路径、匿名审查代号、提交哈希与可复算聚合指纹；**不含任何本机绝对路径、用户目录、会话 UUID、私密配置、凭据或聊天正文**。完整原始会话与归档记录留存于受控工作区外部追溯位置。

---

## 一、七轨分离裁决（严禁将离线通过等同为运行态或发布放行）

本报告严格区分架构设计、代码实现、离线自动化校验、隔离浏览器三端实测、物理真机、生产构建与发布放行结论：

| 验证轨道 | 当前判定 | 确切依据、范围与阻塞原因 |
| :--- | :---: | :--- |
| **1. 架构设计与排他写锁（`c03.1` + C-1～C-8）** | **`有条件通过`** | 经全新独立只读审查 `R-C03-DES`（`需修复`，5 P0 / 11 P1）→ 修订 `c03.1` → 全新 `R-C03-DES-V2` 判 **`有条件通过`**，所绑定的 C-1～C-8 八条强制收口条件已全部落入后续代码批次并逐批复验闭合。 |
| **2. 代码实现（F01–F12、F14、F15）** | **`有条件通过`** | 全部 9 个代码批次（Batch 1a/1b/2a/2b/3a/3b-Core/3b-UI/4a/4b，共 37 份冻结代码与测试文件）均经全新最高阶独立只读审查代理（`Gemini Neon (XHigh)`，零复用）复验至 `通过`/`有条件通过`（**0 P0 / 0 P1**）；全量跨模块集成审查 `R-C03-INT` 判 **`有条件通过`**（**0 P0 / 0 P1 / 5 非阻塞 P2**）；终稿交付与脱敏审查 `R-C03-FINAL` 判 **`有条件通过`**（**0 P0 / 0 P1**，5 处文档精准度 P2 已同次纯文档吸收，1 项独立代码 P2 留档）。Batch 5（F13 / C3）未实施。 |
| **3. 离线只读自动化与静态检查** | **`通过`** | 在冻结 37 份候选快照上实跑全部项目允许的纯只读检查均退出码 0：<br>- `pnpm test:refactor`：**194 / 194 通过**（37 个测试套件，0 失败，12.52s）；<br>- `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`）：**0 errors**；<br>- `astro check`（纯只读调用，跳过 `precheck` 同步）：**468 文件 0 errors / 0 warnings**（30 hints）；<br>- `biome check`（全部 36 份非 `.astro` 候选代码与测试文件）：**0 errors / 0 warnings**；<br>- `git diff --check`（34 份已跟踪候选修改文件）：**0 告警**（另经只读正则复核 3 份新增候选与 2 份文档均 0 行尾空白）。 |
| **4. 隔离后台 Chrome 三端实测与 Batch 5（F13 / C3）** | **`BLOCKED / 未验`** | 只读检测本地 `4321` 端口未监听（`Port4321Listening=False`），严格遵守不擅自启停 `pnpm dev`、不触发 `predev` 同步的铁律。**桌面 / 平板 / 手机三端 0/30 组合实测**，Batch 5（F13 / C3 工作区几何、紧凑态 23+1 处迁移、三端容器与吸附、长文性能）未改动代码、保持明确 `BLOCKED`。 |
| **5. 物理真机验证** | **`未验`** | iOS Safari / PWA standalone、真实 `env(safe-area-inset-*)` 安全区、iPad 分屏、Android 软键盘与物理媒体键均为 `未验`。 |
| **6. 生产静态构建与真实文件系统/线上产物** | **`未验`** | 遵守禁止擅自构建与禁止在真实双仓运行同步/重置的规则，未执行 `pnpm build`、`pnpm check`、真实双仓 `sync`/`reset`/watcher、`astro dev` 真实写 API 与生产 `/pagefind/pagefind.js` 全文索引验证。 |
| **7. 工程发布放行结论** | **`BLOCKED`（不可放行 / 非 `RELEASE_PASS`）** | 已消除全部可离线证伪的确定性代码缺陷（F01–F12、F14、F15 静态与离线单测闭环，0 未决 P0/P1）；因 Batch 5（F13 / C3）及第 4–6 轨缺少必要运行环境与授权证据，**严禁判 `RELEASE_PASS`**，现冻结本地候选等待 Codex R04 复审及后续授权。 |

---

## 二、基线版本、HEAD 漂移与工作区严格隔离清单

### 2.1 提交基线与漂移核验
- **R03 受审提交**：`5cfcd6fb6b3ec8683ad7313654cb0070db27ee68`
- **当前主仓 `HEAD`**：`e7edfd4ba06af15fb000d9b71443adb74f745c5a`
- **漂移说明（`5cfcd6fb..e7edfd4b` 共 3 笔用户既有提交）**：
  1. `d3f8952e`：`chore: 自动同步友链巡检状态与互联茶室成员名单 [skip ci]`
  2. `01a10805`：`fix(friends): 增强动态 SPA 友链抓取与无头浏览器渲染兜底`
  3. `e7edfd4b`：`feat(friends): 全链路支持友链精确添加日期 addedAt 记录、排序与展示`（由用户在 `R-C03-FINAL` 后提交其既有 11 份友链工作区改动形成；这些文件在静态工具链全量校验时已以相同字节位于磁盘）
- **漂移影响核验**：`git diff --name-only 5cfcd6fb..HEAD` 仅涉及 15 个友链/管理端/Worker 文件（`.github/workflows/friend-link.yml`、`docs/friends-management.md`、`scripts/add-friend.ts`、`scripts/check-friends-reciprocal.ts`、`scripts/process-friend-apply.ts`、`src/components/pages/console/FriendsManager.svelte`、`src/constants/friends-audit.json`、`src/constants/friends-health.json`、`src/pages/api/friends.json.ts`、`src/pages/api/friendsAudit.json.ts`、`src/pages/friends.astro`、`src/types/friendsConfig.ts`、`tests/scripts/check-friends-reciprocal.test.ts`、`worker/src/routes/admin.ts`、`worker/src/types.ts`），与本轮 C03 的 **37 份代码/测试候选文件及 2 份文档零交集**，未污染受审基线；本轮完整保留，不做任何回滚。

### 2.2 工作区文件严格分层（共 230 条未提交工作区状态，含 2 份本轮文档）
1. **C03 冻结代码与测试候选集（37 份：34 修改 + 3 新增）**：见第 7 节完整逐文件 64 位 SHA-256 清单，聚合 SHA-256 为 `1a740e70d8797a69f94332741534bc7e012fe005d0939ae4955eb7550abd1969`。
2. **C03 公开文档交付（2 份，不纳入 37 份代码/测试聚合指纹）**：
   - `docs/site-refactor-status.md`（追加 C03 进展与当前交接，保留全部历史事实）
   - `docs/site-audit-antigravity-5cfcd6fb-c03.md`（本总报，不纳入自身聚合，另于最终回执与第 7 节单列说明）
3. **保留原件的 R03 外部报告（2 份，未跟踪，零改动）**：`docs/site-audit-codex-5cfcd6fb-r03.md`、`docs/site-audit-codex-5cfcd6fb-r03-remediation.md`。
4. **本地同步影子（189 项，C03 零触碰、零清理）**：`public/` 82 项、`src/config/` 26 项、`src/content/` 81 项。主仓目前仍无默认物化清单（与 R03 §1.1 一致），遵守 F03/R03 纪律，严禁借启动带 `predev` 的开发服务自动认领或清理。

---

## 三、F01–F15 与 C-1～C-8 逐项整改闭环台账

> 证据等级说明：`[L1 静态+离线生产函数/状态机单测]` 表示生产函数、真实临时 Git/文件系统夹具或编译态控制器已直接执行并证伪旧反例；`[L0 BLOCKED/未验]` 表示缺少运行环境/权限未实施或未实测。**本轮所有 `[L1]` 项均未替代浏览器/真机/真实双仓/生产构建证据。**

### F01（P0）预检结束后保存的新修改仍可被覆盖
- **根因与架构取舍**：旧实现仅在写前登记计划哈希，执行复制/删除/恢复时未锁定跨进程写边界，且 `rename` 覆写与 `sha256` 整文件读入均存在 TOCTOU 窗口。取舍：不增加重量级数据库，仅在 `scripts/content-materialization.ts` 内建立跨进程原子 `op.lock`（临时文件 + `linkSync` 原子发布 + 仅限 `ESRCH` 严苛白名单抢占，防空锁/半截锁 fail-open）、64KB 流式 `sha256File` / `stageCopyWithSha256`、逐项复核源/目标/暂存/HEAD、前像隔离（`preimageRelPath`）与 `installExclusive`（`EEXIST` 严禁回退、`wx` 回退后区分写坏与写后并发漂移 `ECONCURRENT_MODIFIED`，绝不删除外部新写入）；未变更文件零写盘仅流式复核源字节。
- **实际改动与写锁移交**：`Impl-A` 独占 `scripts/content-materialization.ts`、`scripts/sync-content.ts`、`scripts/reset-content.ts`、`tests/refactor/content-sync-boundary.test.ts` → 经 `R-C03-B1A`（需修复，4 P1）→ `R-C03-B1A-R2`（需修复，2 P1）→ `R-C03-B1A-R3`（**通过**，0 P0 / 0 P1 / 3 P2）后书面交还写锁给总负责人进入 Batch 1b。
- **反例与验证证据** `[L1]`：`tests/refactor/content-sync-boundary.test.ts` 在“写 A 期间改目标 B”、“写 A 期间改源 B”、“还原 A 期间改目标 B”、“`installExclusive` 写后并发改写”、“跨进程活锁/死锁/半截锁”、“中间目录 symlink/junction 阻断（保留顶层 `contentDir` symlink）”等场景下全部证伪旧实现并验证零数据丢失。
- **未验项与回退**：未在真实双仓与真实 NTFS/防病毒实时扫描下运行；回退时停止所有写请求、保留清单与前像文件并按路径对账，单独回退 Batch 1a 4 份文件（严禁删除清单重试或强制 `reset`）。

### F02（P0）开发写入口仍会绕过清单（含条件回退主仓分支）
- **根因与架构取舍**：`astro.config.mjs` 的 5 处开发 API 与 `contentRepoWatcher` 各自直接 `copyFileSync`/`rmSync`/硬编码相邻路径，绕开物化清单且在缺相邻配置时回退直写主仓。取舍：新增单一纯净桥梁模块 `scripts/dev-content-bridge.ts`，封装统一进程内串行异步队列、`resolveBoundDevContentSource`（绑定 `CONTENT_DIR` 与清单来源，未绑定/清单异常一律返回 `409` 只读拒绝，绝不回退写公开模板）、统一 `SYNC_TEMP_PREFIX` 原子暂存写源 + `applySinglePathWatcherEvent` 单条受管物化；禁用 shell 字符串拼接，改用无 shell `execFile(process.execPath, [tsxCliPath, ...])`；修复 `String.prototype.replace` 的 `$&`/`$$` 展开与缺失预设返回 200 漏洞、上传双图第二重 `rename` 失败回滚及 `run-full-check` 错误透传。
- **实际改动与写锁移交**：Batch 1a 独审通过后由总负责人接管，新增 `scripts/dev-content-bridge.ts` 并改造 `astro.config.mjs` 与 `tests/refactor/content-sync-boundary.test.ts` → 经 `R-C03-B1B`（需修复，4 P1）→ `R-C03-B1B-R2`（**通过**，0 P0 / 0 P1 / 4 P2）。
- **反例与验证证据** `[L1]`：在隔离双仓夹具中覆盖 5 条开发入口的受管单写、无源 409 拒绝、同长近时更新、`$&`/`$$` 特殊字符、`deleted-preset` 404、`upload` 缩略图/二次 rename 失败清理、watcher 异步抛错不导致 Node 22 未处理拒绝、TTL 真改 vs 回滚识别。
- **未验项与回退**：真实 `astro dev` HTTP 中间件与 Chokidar/fs.watch 长时运行未验；回退可单独移除 `scripts/dev-content-bridge.ts` 并还原 `astro.config.mjs` 至 Batch 1a 后状态（注意：不得将退回至绕过清单的旧写入口当作通过）。

### F03（P1）无源退出掩盖清单丢失与初次无基准问题
- **根因与架构取舍**：`recordSkippedNoSourceLifecycle` 此前未做映射区无副作用差异诊断即可写成功，掩盖了丢清单后的未知影子；且 Git 适配器在有效 HEAD 异常时曾 fail-open 返回空集合，0 提交 unborn HEAD 也会在到 `validateBaselineHead` 前崩溃。取舍：无源标记必须持 `op.lock`、先验有效非空基准 HEAD（对 0 提交 unborn HEAD 显式识别并阻止写入）、再做只读 `inspectContentWorkspace` 阻断 `unmanifested-mapping-changes`；有效 HEAD 下 Git 子命令（32MiB `maxBuffer`）任何失败严格 fail-closed；使用 `git rev-parse --git-path` 兼容 `.git/reftable` 与 `index.lock` 感知。
- **实际改动与验证**：随 Batch 1a（`Impl-A`，触及 `scripts/content-materialization.ts`、`scripts/sync-content.ts`、`tests/refactor/content-sync-boundary.test.ts`）完成并经 `R-C03-B1A-R3` 复验**通过** `[L1]`；已增补“丢清单+无源拒绝”、“0 提交 unborn HEAD”、“有效 HEAD Git 失败 fail-closed”与 `.git/reftable` 伪造可证伪测试。
- **未验项与回退**：主仓当前 189 项旧影子因规则未实跑 `--inspect` 或同步命令；回退同 Batch 1a。

### F04（P1）恢复中断与滞后 `unlink` 监听可重试性不完整
- **根因与架构取舍**：原 `reset` 无可重入 WAL，若在全部文件还原后、移除清单前崩溃，二次 `reset` 会误报已回基准的文件为 `modified-since-sync`；单条 `unlink` 入口也未复核源文件实态。取舍：为 `reset` 引入含 `targetHeadSha` 与 `preimageRelPath` 的 WAL（先持久化 `conflictBackupRelPath` 再清前像，杜绝 Case B 吞错），重试时接受精确前态或已达基准态并自愈，第三态继续保留并报错；`applySinglePathWatcherEvent` 入口统一以 `lstatSafe(sourceFull)` 复核最终源实态，滞后 `unlink` 遇在场文件自动转受管更新。
- **实际改动与验证**：随 Batch 1a/1b（触及 `scripts/content-materialization.ts`、`scripts/reset-content.ts`、`scripts/dev-content-bridge.ts`、`tests/refactor/content-sync-boundary.test.ts`）完成并经 `R-C03-B1A-R3`、`R-C03-B1B-R2` 与 `R-C03-INT` 核验 `[L1]`。
- **未验项与回退**：真实系统硬断电/进程 `SIGKILL` 未验；回退同 Batch 1a/1b（附 `R-C03-INT P2-1` 保守 fail-closed 观察见第 6 节）。

### F05（P1）同房发送期间修改草稿或移除附件被旧任务误清/误发
- **根因与架构取舍**：旧 `handleSend` 仅校验账号/房间/线程/epoch 与快照长度，未追踪草稿版本与附件稳定身份，导致原图异步上传期间用户继续输入的文字、新增的附件被旧任务清空，或已移除的待发项仍随旧快照发出。取舍：不以禁用输入规避竞态，在 `src/components/pages/chat/window/chatDraftScope.ts` 引入稳定 `localId`、`textDraftRevision`（区分 `isEditingSeed` 与编辑态不误覆写持久化草稿）、`inflightSendBatch` 撤项即失效与纯函数 `reconcilePostSendComposerState` 差集收尾，并在 `ChatComposer.svelte`、`ChatWindow.svelte`、`ChatThreadView.svelte` 接入。
- **实际改动与写锁移交**：`Impl-B` 独占 Batch 2a 5 份文件 → `R-C03-B2A` 首轮**通过**（0 P0 / 0 P1）。
- **反例与验证证据** `[L1]`：`tests/refactor/chat-draft-scope.test.ts` 直接调用生产状态机与 `reconcilePostSendComposerState`，完整覆盖 R03 四行反例（切房推进 epoch、同房续输新文字、同房新增附件、两项上传其一时撤除第二项）及拒绝发送、进入编辑态/切换回复态。
- **未验项与回退**：未在真实浏览器 Svelte 水合与真实聊天室上传流程实测（`R-C03-INT P2-5` 已标明组件 `$effect` 接线边界）；回退可独立还原 Batch 2a 5 份文件，保留用户既有草稿格式。

### F06（P1）首登认领缺少“房间与线程未变”前置条件
- **根因与架构取舍**：旧作用域迁移优先走 `login` 认领分支，未核对房间/线程是否同拍变化及是否处于编辑态。取舍：在 `chatDraftScope.ts` 收紧 `login-preserve-and-claim` 仅在 `sameContext && !isEditing` 成立；上下文同拍变更走 `login-switch-scope` / `login-reset-and-restore` 留存旧作用域并独立加载新房草稿；维持 `hadEditingInScope` 效应顺序防止切房时编辑正文污染旧房草稿。
- **实际改动与验证**：随 Batch 2a（`Impl-B`，触及 `src/components/pages/chat/window/chatDraftScope.ts`、`src/components/pages/chat/window/ChatComposer.svelte`、`src/components/pages/chat/ChatWindow.svelte`、`src/components/pages/chat/ChatThreadView.svelte`、`tests/refactor/chat-draft-scope.test.ts`）交付并通过 `R-C03-B2A` 与 `R-C03-INT` 核验 `[L1]`，覆盖首登同房、跨房、跨线程、登出迟到与账号切换。
- **未验项与回退**：真实房间同拍登录/换房水合顺序未验；回退同 Batch 2a。

### F07（P1）试听同次失败存在两个互相冲突的恢复负责人
- **根因与架构取舍**：`onerror` 与 `play()` reject 共享同一 `requestSeq`、元素与焦点令牌，并发到达时各自换源/取链，`attempt #2` 迟败会暂停已由 `attempt #1` 播起的音频并释放焦点。取舍：在 `src/components/pages/chat/chatPrivateMusic.svelte.ts` 为每次换源/续播分配单调 `sourceAttemptSeq` / `activeAttemptSeq`，先绑事件闭包再赋 `player.src`，所有失败汇聚至唯一 `handleSourceFailure` 原子认领恢复权；`stop()` / `teardownAudioOnly()` 同步推进 `activeAttemptSeq`，`existingSrc` 续播失败分支不跌穿破坏在途恢复。
- **实际改动与写锁移交**：总负责人独占 Batch 2b（`chatPrivateMusic.svelte.ts`、`tests/refactor/c2b2-chat-consumers.test.ts`）→ `R-C03-B2B`（需修复，2 P1）→ `R-C03-B2B-R2`（**通过**，0 P0 / 0 P1）。
- **反例与验证证据** `[L1]`：`c2b2-chat-consumers.test.ts` 直接编译执行真实 `PrivateMusicController`，验证同次失败两种到达顺序（`error` 先 vs `play()` reject 先）、代理成功后旧失败、同元素新请求、主动暂停、自然结束与退出释放，确认仅 1 次有效恢复、不误停不抢焦点。
- **未验项与回退**：浏览器真实媒体栈事件并发频次与真机媒体键未验；回退可独立还原 Batch 2b 2 份文件并与焦点令牌检查联动复核。

### F08（P1）地址栏剥参后历史项仍复活旧主题 & 在途本地选择先后顺序分裂
- **根因与架构取舍**：① `replaceState(window.history.state, ...)` 原样保留了 Swup 4.9.2 历史状态里的旧 `state.url`（含 `?theme=`），后退返回该项时 Swup 复活旧 URL；② 用户在带 `?theme=` 软导航途中选好新主题并先于换页完成时，投机地址保护阻止提前改写，但提交后未统一剥离旧 `?theme=`；③ 跨标签 `storage` 同步、失败/取消与本地主动选择混淆。取舍：在 `src/core/selectionStore.ts` 建立 `CommittedThemeMeta`（`source: "local-user" | "external-url" | "storage-sync" | "init"`）与 `activeLocalThemeIntentSeq`，抽离纯真值表 `resolveExternalBoundaryDecision`；在 `src/components/home-themes/state.ts` 仅于提交后浅拷贝 `history.state` 同步 `state.url`（保留 `#hash`、其他参数与插件字段）并以只读兼容方式更新 `swup.location.href`；在 `themeRuntime.svelte.ts` 补齐 `onPopState` 纯 `#hash` 与 `swup.location.url` 守卫；在 `SiteStyleSwitcher.svelte` 保留同主题重选触发 `unchanged` 剥参；在 `swup-transitions.ts` 确保 `hooks.on("content:replace")` 传入 `getCommittedUrl()` 防止陈旧 `visit.to.url` 倒写已剥离的 `?theme=`。
- **实际改动与写锁移交**：总负责人独占 Batch 3a（`selectionStore.ts`、`state.ts`、`themeRuntime.svelte.ts`、`swup-visit-ownership.test.ts`）→ `R-C03-B3A`（需修复，3 P1）→ `R-C03-B3A-R2`（**通过**，0 P0 / 0 P1 / 2 P2），再移交进入 Batch 3b-Core。
- **反例与验证证据** `[L1]`：`swup-visit-ownership.test.ts` 真实编译执行 `state.ts`/`themeRuntime`/`swup-transitions` 与真实 Swup 4.9.2 历史对象形状，覆盖已提交改主题后退不复活、本地先完成/后完成两种顺序、同路径 `#hash`、取消/失败/跨标签不误判主动选择、BFCache `persisted` 恢复。
- **未验项与回退**：真实浏览器前进/后退堆栈与 BFCache 实测未验；另登记既有 5 处站内直接 `history.replaceState` 与 `astro.config.mjs` 被 `@swup/astro@1.8.0` 忽略的死项 `skipPopStateHandling` 为跨模块 P2 技术债（见第 6 节）。回退需与 Batch 3b 一起按逆依赖回退。

### F09（P1）显式首次分页与同一历史项返回无法区分
- **根因与架构取舍**：`homeFeedState.ts` 仅按家族保存最后页，缺少按历史项标识区分“首次显式进 `/3/`”与“从 `/3/` 翻到第 5 页进文章再后退返回同一历史项”，且手账水合偶发抢跑于 `content:replace` 路由同步。取舍：复用 Swup 1-based `historyIndex`（含延迟 `swup:enable` 兼容迁移），在 `src/core/homeFeedState.ts` 维护 32 槽有界 LRU `historyEntries`（按 `pageInstanceId` 单次消费，不自动改 URL；`setCurrentNavigation()` 在下一次显式 push 时以 `Math.min(safeIndex, currentNavigation.historyIndex + 1)` 兜底清理前序 `visit:abort` 遗留的跨槽废弃前向桶，且 `replace` 保留 Forward、跨族离页清旧桶）；在 `src/utils/swup-transitions.ts` 以 `hooks.replace("content:replace")` 0 微任务抢先推进导航状态并读 `leavingNav.historyIndex`；在 `selectionStore.ts` + `state.ts` 增加 `routeThemeSyncedPageInstanceId` / `isRouteThemeSyncedForCurrentPage()` 门控配合 `MacaronJournalHome.svelte` / `MacaronCenterFeed.svelte` 双事件安全水合；在 `src/components/home-themes/macaron/feedPagination.ts` 抽离纯函数 `resolveMacaronFeedRestore` 与 `filterAndSortFeedPosts`。
- **实际改动与写锁移交**：总负责人先完成 Batch 3b-Core → `R-C03-B3B-CORE`（需修复，1 P0 / 2 P1）→ `R-C03-B3B-CORE-R2`（需修复，1 P1）→ `R-C03-B3B-CORE-R3`（**有条件通过**，0 P0 / 0 P1 / 2 P2）→ 书面交还 `old-page-and-rail.test.ts` 给 `Impl-A` 完成 Batch 3b-UI → `R-C03-B3B-UI`（需修复，2 P1）→ 补入 5 行核心 `routeThemeSyncedPageInstanceId` 门控与 `CORE-R3 P2-1` 截断修复 → `R-C03-B3B-UI-R2`（**通过**，0 P0 / 0 P1 / 2 P2）→ 全量合入 `R-C03-INT` 端到端双微任务顺序推演通过。
- **反例与验证证据** `[L1]`：`home-feed-state.test.ts`、`swup-visit-ownership.test.ts`、`old-page-and-rail.test.ts` 全面覆盖 `/3/` 首次映射 vs 同历史项翻页返回、两条同路径历史隔离、同页换肤消费历史防二次跳滚、跨家族带 `?theme=` 后退防卡死与防脏写、刷屏/筛选失配回退与 `visit:abort` 跨槽截断。
- **未验项与回退**：真实浏览器 Svelte 水合与浏览器历史栈实测未验；回退按 Batch 3b-UI → Batch 3b-Core 顺序还原，不改用户存储键。

### F10（P1）没有可见卡片时仍会制造滚动目标
- **根因与架构取舍**：旧 `captureVisibleHomePostAnchor` 将第一张非零尺寸屏外卡片当作“可见锚点”，导致在大 Hero 或滚过末卡时对齐制造数百像素跳动；`filterSig` 拼接也有分隔符碰撞；`state.ts` 与 `MacaronCenterFeed.svelte` 曾存在双重对齐风险。取舍：严格拆分 `captureVisibleHomePostAnchor`（仅与视口存在交集时返回，零交集严返 `null`）与 `captureFirstHomePostId`（仅用于无交集页码换算，配 `relativeOffsetPx: null` 零滚动）；改用 JSON 元组序列化无碰撞 `filterSig`；统一对齐权归稳定后的首页流，经 `feedPagination.ts` 的 `createInterruptibleAlignScheduler` 支持用户滚动意图即时打断并清理全部监听。
- **实际改动与验证**：随 Batch 3b-Core 与 Batch 3b-UI（触及 `src/core/homeFeedState.ts`、`src/components/home-themes/state.ts`、`src/components/home-themes/macaron/feedPagination.ts`、`src/components/home-themes/macaron/MacaronCenterFeed.svelte`、`tests/refactor/home-feed-state.test.ts`、`tests/refactor/old-page-and-rail.test.ts`）交付，经 `R-C03-B3B-CORE-R3`、`R-C03-B3B-UI-R2` 与 `R-C03-INT` 全量核验 `[L1]`，覆盖 R03 `viewport=700, scrollY=80, card top=1200` 屏外零滚动反例与分隔符碰撞反例。
- **未验项与回退**：真实大 Hero / 慢图加载布局抖动与触控打断未验；回退同 Batch 3b。

### F11（P1）手机聊天室与流萤实际使用的外置抽屉缺键盘和跨断点保护
- **根因与架构取舍**：手账手机聊天隐藏顶栏后经 `siteHostAdapter.ts` 回退至 `MainGridLayout.astro` 外置的 `#nav-menu-panel`（流萤同样复用），该路径此前缺首焦、Tab 环、阻塞模态让权、跨断点收起及归焦，且关闭时 300ms 延迟解锁在 Swup 切页或换肤时可能残留 `body.menu-open`。取舍：保留两套导航各自内容与回退链路，在 `src/utils/floating-panel-utils.ts` 建立共享 `data-floating-panel-modal-drawer` 契约（微任务可见首焦 + `tabindex="-1"` 回退、受 `isVisible(panel)`/`isVisible(fallbackDialog)` 守卫的 Tab/Shift+Tab 环、焦点外漂 Esc 归焦、跨断点收起并按家族中立 `[data-region="topbar"]` → `<header>`/`<nav>` 归焦、`closeFloatingPanel(..., { immediateUnlock: true })` 在 `swup:content:replace` / `closeAllHostOverlays` / `lengxi:home-theme-change` 即时冲刷延迟滚锁），同步收口 `NavMenuPanel.astro`、`siteHostAdapter.ts`、`SiteOverlayHost.svelte`（`data-floating-panel-no-expanded` 与 `searchOpen` 互斥）与 `SiteStyleSwitcher.svelte`（C-8b 互斥与同主题选择）。
- **实际改动与写锁移交**：总负责人独占 Batch 4a（9 份文件）→ `R-C03-B4A`（需修复，3 P1）→ `R-C03-B4A-R2`（需修复，2 P1）→ `R-C03-B4A-R3`（**有条件通过**，0 P0 / 0 P1 / 3 P2）。
- **反例与验证证据** `[L1]`：`tests/refactor/c2b2-site-consumers.test.ts` 真执行 `floating-panel-utils.ts` + 模拟可见矩形/焦点/Swup 4.9.2 事件顺序/滚动锁，验证顶栏隐藏走外置抽屉、Tab 环、跨断点收起归焦、阻塞模态让权、Swup 切页与跨页换肤双滚锁归零。
- **未验项与回退**：真实浏览器 DOM 渲染、真 `MutationObserver` / 焦点导航与三端实测未验；回退可独立还原 Batch 4a 中 F11 相关 6 份文件。

### F12（P1）搜索库允许重试但面向访客的重试路径失效
- **根因与架构取舍**：`Search.svelte` 将 `pagefindloaderror` 与 `pagefindready` 接到同一初始化标记，首次失败后 `initialized=true` 导致后续输入走成空结果；`AdvancedSearch.svelte` 无重试入口、无请求序号、卸载不清理监听与定时器。取舍：新建共享只读客户端与控制器 `src/utils/pagefind-client.ts`（`getStatus()`/`isReady()` 纯只读零副作用，失败绝不冒充就绪，由控制器统一持有 `snapshot.isRetrying`、单调 `searchRequestId`、`retrySeq`、防抖与 `dispose()` 清理）；改造 `Search.svelte`（显式 `desktopInteractionActive`/`mobileInteractionActive` 会话标记于 `cancelPending()` 前清零防 Esc 迟到反弹、桌面空输入点击重试不闪闭、显式重试按钮与继续输入双路径恢复）与 `AdvancedSearch.svelte`（`?q=` 立即回显、显式重试/继续输入恢复、卸载彻底清理）。保留流萤普通页不接管 `Ctrl+K`、保留修饰键/中键新开标签。
- **实际改动与写锁移交**：`Impl-B` 独占 Batch 4b（`pagefind-client.ts`、`Search.svelte`、`AdvancedSearch.svelte`、`tests/refactor/pagefind-client.test.ts`）→ `R-C03-B4B`（需修复，3 P1）→ `R-C03-B4B-R2`（需修复，2 P1）→ `R-C03-B4B-R3`（**通过**，0 P0 / 0 P1 / 3 P2）。
- **反例与验证证据** `[L1]`：`tests/refactor/pagefind-client.test.ts` 直接驱动生产 `PagefindClient` 与 `PagefindSearchController`，覆盖首载失败→继续输入/点重试恢复、桌面空输入重试不闪闭、Esc/点外关闭后后台迟到结果不反弹、慢查询乱序作废、跨页销毁清理、兄弟消费者唤醒与 SSR 安全。
- **未验项与回退**：真实生产构建后的 `/pagefind/pagefind.js` 全文索引与实测交互未验（另 `Navbar.astro`/`search.astro` 两份内联加载脚本去重记为 `R-C03-INT P2-3`）；回退可独立删除 2 份新增文件并还原 `Search.svelte` / `AdvancedSearch.svelte`。

### F13（P1）C3 三端布局和聊天视口仍未交付（含历史延期项总交代）
- **当前状态** `[L0 BLOCKED]`：**本轮明确阻塞未实施，零改动任何 C3 布局/聊天 CSS**。原因：本地 `4321` 端口未监听，无法获取同版可操作视觉基线与执行隔离 Chrome 三端计算样式/30+ 组合实测，且按规则严禁代理擅自启停 `pnpm dev` 或运行生产构建。
- **历史延期项逐项交代（绝不默认算完成）**：
  - `C3`（聊天外框/安全区/软键盘竞争、紧凑态聊天 23 处 + 宿主 1 处 + JS 锁存同批迁移、平板 48rem/80rem 容器降档、手机 16px 根字号同步、桌面 1280px 栏宽实测与合栏吸附）、`R02 P0-01/02/04`、`R-CA-V2 P0-A/B`：**仍延期 / `BLOCKED`**，须待授权启动同版服务后按 R03 §5.2 与执行单 Batch 5 专项推进；
  - `P1-B`（非必要挂载减载）、`P1-04`（首屏资源实测）、`P1-06`（子页皮肤共享实测）、`P1-09`（合栏末段吸附实测）、`P1-10`（嵌入评论实测）、`P1-11`（豁免及 404 实测）、`P1-13`（生成物归属与生产构建）、`P1-14`（数据切片网络实测）、`P1-15`（长文换肤帧率与内存性能实测）：**全部仍列为待补证或待范围决策项，未在本轮宣称闭合**。

### F14（P2）扩展壁纸资源身份锁定与消费三态隔离
- **根因与架构取舍**：`backgroundWallpaper.ts` 的 `Partial<SiteWallpaperAsset>` 允许覆写篡改 `id` 导致引用断裂；运行时也未阻断恶意覆写 `id` 或首尾空白重复键；需要显式分离“正式选图 / 自动轮播 / 仅预览”三态并覆盖多图同手机裁切。取舍：在 `src/themes/wallpaperCatalog.ts` 定义 `export type SiteWallpaperAssetOverride = Partial<Omit<SiteWallpaperAsset, "id">>` 并由 `src/types/backgroundWallpaper.ts` 导入消费；同时在 `src/themes/wallpaperCatalog.ts` 运行时强制锁定 `id` 为目录键、过滤非对象/数组补丁并对键执行 `.trim()` 去空去重；在 `tests/refactor/wallpaper-selector.test.ts` 补齐三态分离、双 ID 共享 `mobileSrc` 帧合并 vs 偏好独立计数、非法 `id` 锁定与重复键测试。
- **实际改动与验证**：随 Batch 4a（总负责人，触及 `src/themes/wallpaperCatalog.ts`、`src/types/backgroundWallpaper.ts`、`tests/refactor/wallpaper-selector.test.ts`）交付，经 `R-C03-B4A-R3` 与 `R-C03-INT` 核验 `[L1]`（诚实说明：`R-C03-B4A-R3` 指出 `Array.isArray(patch)` 与运行态 `.trim()` 两项细粒度子断言在单测中尚有可证伪深度补强空间，绝不夸大为已证伪，列入第 6 节 P2 债）。
- **未验项与回退**：多图实景浏览器渲染与 `extraAssets.legacyIds` 客户端序列化对称性（`R-C03-INT P2-4`）未验/留作 P2；回退可独立还原 3 份壁纸文件。

### F15（P2）公开文档去除非必要环境与审计元数据
- **根因与架构取舍**：历史 C01/C02 文档包含了本机绝对路径、用户目录路径与完整 36 位会话 UUID。取舍：严格遵守 R03 不改历史文档的边界，本轮新建的 `docs/site-audit-antigravity-5cfcd6fb-c03.md` 与更新的 `docs/site-refactor-status.md` 新增内容 **100% 仅使用仓库相对路径与匿名审查代号**，并通过机械正则门禁扫描零命中（零盘符路径、零用户目录、零 36 位 UUID）。已推送历史文档是否脱敏修订单列第 8 节请冷汐拍板。
- **验证与回退**：将经正则只读门禁检查及全新终审代理 `R-C03-FINAL` 复核；回退仅需还原/删除 2 份文档文件。

### 设计条件 C-1～C-8 落实总核
- `C-1`（`old-page-and-rail.test.ts` 与 `swup-visit-ownership.test.ts` 串行写锁移交）：已落实，零并发写冲突。
- `C-2`（`homeFeedState.ts` 有界 LRU 历史表 + `pageInstanceId` 单次消费 + 跨族清理）：已落实并通过 `R-C03-B3B-CORE-R3` / `R-C03-INT`。
- `C-3`（跨进程 `op.lock` + 流式校验 + `installExclusive` + `hasSymlinkSegment` + 合法 HEAD fail-closed）：已落实并通过 `R-C03-B1A-R3`。
- `C-4`（`astro.config.mjs` 全部写入口收口至 `dev-content-bridge.ts` 单一串行队列与 409 未绑定门控）：已落实并通过 `R-C03-B1B-R2`。
- `C-5`（`localId` + `textDraftRevision` + `reconcilePostSendComposerState` + `login-switch-scope`）：已落实并通过 `R-C03-B2A`。
- `C-6`（`sourceAttemptSeq` / `activeAttemptSeq` 单一恢复权与先绑闭包再赋 `src`）：已落实并通过 `R-C03-B2B-R2`。
- `C-7`（`CommittedThemeMeta` + `resolveExternalBoundaryDecision` + 浅拷贝 `history.state.url` + `swup.location.href`）：已落实并通过 `R-C03-B3A-R2`。
- `C-8a/b`（`restoredHistoryEntry` 单向交接 + `routeThemeSyncedPageInstanceId` 跨微任务门控 + `SiteStyleSwitcher` 互斥与同主题重选）：已落实并通过 `R-C03-B3B-UI-R2` / `R-C03-B4A-R3` / `R-C03-INT`。

---

## 四、全程独立只读审查台账（匿名代号，全部全新最高阶实例，零复用）

> 本轮共派发 **25 轮次** 独立只读审查代理（全部为最高阶推理模型 `Gemini Neon (XHigh)`、全新上下文、只读零写盘、作者零自审、批次零复用；其中第 25 轮 `R-C03-FINAL` 为终稿交付审查，本表已按 `AGENTS.md` 纯文档回填其最终裁决，未改动任何冻结代码文件）。

| 序号 | 匿名审查代号 | 对应批次与审查范围 | 被审作者 | 静态与逻辑裁决 | 运行态 / Chrome | 核心检出与处置轨迹 |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `R-C03-DES` | Batch 0 初始设计 `c03` 与写锁 | 总负责人 | `需修复` | `未验` | 检出 5 P0 / 11 P1（Batch 4 写锁冲突、合批审查违反单作者独审、F01 崩溃对账、F08/F09 边界）→ 修订为 `c03.1` |
| 2 | `R-C03-DES-V2` | Batch 0 修订设计 `c03.1` 复审 | 总负责人 | **`有条件通过`** | `未验` | 放行实施并绑定 C-1～C-8 八条强制收口条件 |
| 3 | `R-C03-B1A` | Batch 1a（F01/F03/F04，4 文件）初审 | `Impl-A` | `需修复` | `未验` | 检出 4 P1（`installExclusive` 回退误删外部写入、unborn HEAD 崩溃、`op.lock` 空锁 fail-open、无变更写放大） |
| 4 | `R-C03-B1A-R2` | Batch 1a 二轮复验 | `Impl-A` | `需修复` | `未验` | 原 4 P1 闭合；新检出 2 P1（有效 HEAD Git 查询 fail-open、Case B 先删后记 WAL 吞错）及 4 P2 |
| 5 | `R-C03-B1A-R3` | Batch 1a 三轮复验 | `Impl-A` | **`通过`** | `未验` | 0 P0 / 0 P1 / 3 非阻塞 P2；书面移交写锁进入 Batch 1b |
| 6 | `R-C03-B1B` | Batch 1b（F02，3 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 4 P1（`handleEvent` 未捕获拒绝、`$&`/`$$` 展开与 200 误返、`run-full-check` 吞错、upload 二次 rename 未回滚） |
| 7 | `R-C03-B1B-R2` | Batch 1b 二轮复验 | 总负责人 | **`通过`** | `未验` | 原 4 P1 与负向测试全部闭合；0 P0 / 0 P1 / 4 非阻塞 P2 |
| 8 | `R-C03-B2A` | Batch 2a（F05/F06，5 文件）初审 | `Impl-B` | **`通过`** | `未验` | 0 P0 / 0 P1；四行同房反例与首登跨房/跨线程隔离全部闭合 |
| 9 | `R-C03-B2B` | Batch 2b（F07，2 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 2 P1（`existingSrc` 续播失败分支跌穿、`stop`/`teardownAudioOnly` 未推进 `activeAttemptSeq`） |
| 10 | `R-C03-B2B-R2` | Batch 2b 二轮复验 | 总负责人 | **`通过`** | `未验` | 0 P0 / 0 P1；双失败 Order A/B 与焦点令牌全闭合 |
| 11 | `R-C03-B3A` | Batch 3a（F08，4 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 3 P1（URL-DOM 真源分裂、C-7 异步外链 `isLocalUserSelection`、同路径 `#hash` `onPopState`） |
| 12 | `R-C03-B3A-R2` | Batch 3a 二轮复验 | 总负责人 | **`通过`** | `未验` | 0 P0 / 0 P1 / 2 非阻塞跨模块 P2（见第 6 节）；移交进入 Batch 3b-Core |
| 13 | `R-C03-B3B-CORE` | Batch 3b-Core（F09/F10 核心，6 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 1 P0（`hooks.on("content:replace")` 晚于缓存岛水合）、2 P1（0-based vs 1-based `historyIndex`、跨族僵尸桶） |
| 14 | `R-C03-B3B-CORE-R2` | Batch 3b-Core 二轮复验 | 总负责人 | `需修复` | `未验` | 原 P0 与 2 P1 闭合；新检出 1 P1（`hooks.on("content:replace")` 传陈旧 `visit.to.url` 倒写已剥离的 `?theme=`） |
| 15 | `R-C03-B3B-CORE-R3` | Batch 3b-Core 三轮复验 | 总负责人 | **`有条件通过`** | `未验` | 0 P0 / 0 P1 / 2 P2（其中 `P2-1` `visit:abort` 跨槽截断已合入并由 `R-C03-INT` 核验）；写锁移交 Batch 3b-UI |
| 16 | `R-C03-B3B-UI` | Batch 3b-UI（F09/F10 视图，4 文件）初审 | `Impl-A` | `需修复` | `未验` | 检出 2 P1（跨家族带 `?theme=` 后退致 `feedStateHydrated` 永假与瞬态脏写）及 2 P2 |
| 17 | `R-C03-B3B-UI-R2` | Batch 3b-UI 二轮复验 | `Impl-A` | **`通过`** | `未验` | 原 2 P1 经 `isRouteThemeSyncedForCurrentPage()` 门控与双事件监听闭合；0 P0 / 0 P1 / 2 非阻塞 P2 |
| 18 | `R-C03-B4A` | Batch 4a（F11/F14，9 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 3 P1（流萤无 `[data-region="topbar"]` 回退与 `aria-hidden` 过滤、切页抽屉收起、F14 双 ID 同 `mobileSrc` 证伪） |
| 19 | `R-C03-B4A-R2` | Batch 4a 二轮复验 | 总负责人 | `需修复` | `未验` | 原 3 P1 闭合；新检出 2 P1（Swup 4.9.2 顺序下 300ms 延迟滚锁未冲刷、跨标签换肤未清隐身抽屉与 Tab 可见守卫） |
| 20 | `R-C03-B4A-R3` | Batch 4a 三轮复验 | 总负责人 | **`有条件通过`** | `未验` | 0 P0 / 0 P1 / 3 非阻塞 P2（诚实登记 `wallpaper-selector.test.ts` 两项子断言深度缺口） |
| 21 | `R-C03-B4B` | Batch 4b（F12，4 文件）初审 | `Impl-B` | `需修复` | `未验` | 检出 3 P1（桌面空输入点重试闪闭、Esc 后后台迟到重开、`getStatus`/`isReady` 隐式写状态） |
| 22 | `R-C03-B4B-R2` | Batch 4b 二轮复验 | `Impl-B` | `需修复` | `未验` | 原 `P1-3` 闭合；新检出 2 P1（`isRetrying` 过程态竞态、`data-floating-panel-focus-return` 时序导致 Esc 误反弹） |
| 23 | `R-C03-B4B-R3` | Batch 4b 三轮复验 | `Impl-B` | **`通过`** | `未验` | 0 P0 / 0 P1 / 3 非阻塞 P2；全部 Pagefind 双入口重试与清理闭合 |
| 24 | `R-C03-INT` | Batch 6 全量跨模块集成审查（37 份冻结文件） | 全体实现者 + 总负责人 | **`有条件通过`** | `BLOCKED / 未验` | **0 P0 / 0 P1**；3 例跨批次清单外边界场景逐行推演通过；登记 5 项非阻塞 P2 跨边界技术债（见第 6 节） |
| 25 | `R-C03-FINAL` | Batch 6 终稿交付独立审查（文档、脱敏、指纹一致性、未验声明与代表性源码抽查） | 总负责人 | **`有条件通过`** | `BLOCKED / 未验` | **0 P0 / 0 P1**；核实 F15 零泄漏、37 份边界、25 轮匿名链、194 用例声明与不可放行声明一致；5 处纯文档精准度 P2 已同次吸收，另登记 1 项清单外非阻塞代码 P2（`P2-CODE-1`，见第 6 节） |

---

## 五、离线只读工具链验证记录与未验项边界

### 5.1 本轮已执行且通过的只读命令（基于当前 37 份冻结快照）

| 校验项 | 实际执行方式（均只读、零写盘、跳过同步） | 实得结果 | 覆盖与局限 |
| :--- | :--- | :---: | :--- |
| 重构与防御单测 | `pnpm test:refactor` | **EXIT 0 · 194 / 194 PASS**（37 suites, 0 fail, 12.52s） | 覆盖隔离临时双仓 `git init`、编译态控制器与生产纯函数；不等同真实浏览器/生产环境 |
| TypeScript 类型检查 | `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`） | **EXIT 0 · 0 errors** | 覆盖全部 `.ts` 源码与导出声明；不含 Astro/Svelte 模板 |
| 全站 Astro/Svelte 检查 | `.\node_modules\.bin\astro.cmd check`（跳过 `precheck` 同步） | **EXIT 0 · 468 files, 0 errors, 0 warnings**（30 hints） | 覆盖全站 `.astro`/`.svelte`/`.ts` 模板与类型；不产生构建产物 |
| 代码风格与静态规则 | `.\node_modules\.bin\biome.cmd check <36 份非 .astro 候选文件>` | **EXIT 0 · 36 files, 0 errors, 0 warnings** | 覆盖 C03 全部 TS/Svelte/MJS 候选文件 |
| 空白与补丁整洁度 | `git diff --check -- <34 份已跟踪修改候选>` + 只读正则扫描 3 份新增与 2 份文档 | **EXIT 0 · 0 issues / 0 trailing whitespace** | 确认已跟踪修改文件与新增文件/文档均无行尾多余空格或冲突标记 |
| R03 原件完整性 | `Get-FileHash -Algorithm SHA256` | **两份 64 位哈希 100% 匹配原件** | 确认未改动外部审计依据 |
| 端口与暂存守卫 | `Get-NetTCPConnection -LocalPort 4321` & `git diff --cached` | `Port4321Listening=False` · `STAGED_COUNT=0` | 确认未启停服务、未暂存提交 |

### 5.2 明确未验项清单（绝不以静态或离线单测冒充）
1. **隔离后台 Chrome 三端真实点击（0/30 组合）**：5 主题 × 亮暗 × 桌面（1280/1440）/ 平板（768、959/960、1024、1120/1121、1180、1194、1199/1200、1279.x）/ 手机（320、360、390、767.x、触屏横屏），涵盖直达、刷新、前进后退、真实点击、慢资源、取消、存储拒绝、未水合与减少动态效果。
2. **Batch 5（F13 / C3）布局与聊天几何实测**：聊天外框安全区与软键盘、紧凑态 23+1 处 CSS/JS 迁移、48rem/80rem 容器降档、手机 16px 根字号、桌面 1280px 栏宽实测、合栏吸附与长文换肤帧率。
3. **物理真机硬件**：iOS Safari / PWA standalone、真实安全区、iPad 分屏、Android 输入法与物理媒体键。
4. **真实文件系统、真实双仓操作与生产静态构建**：`pnpm build`、DEV 虚拟模块生产 0 字节剥离、真实 `/pagefind/pagefind.js` 索引与加载重试、真实双仓 `sync`/`reset`/watcher/`astro dev` 写 API 及线上部署验证。
5. **真实聊天网关与媒体流**：未向真实聊天室发消息、点歌、上传原图，未观测真实浏览器媒体栈 `error` + `play()` reject 并发调度。

---

## 六、非阻塞 P2 残余技术债与跨模块后续跟进清单

> 以下各项经对应批次独审与 `R-C03-INT` 共同确认**不构成 P0/P1 阻断缺陷**，按诚实透明原则完整留档，供后续迭代或 C3 阶段按优先级消化：

1. **物化与开发桥接（Batch 1a/1b & `R-C03-INT P2-1/P2-2/P2-5`）**：
   - `R-C03-INT P2-1`：`applySinglePathWatcherEvent` 写 WAL `in-progress` 后若在零改写磁盘前提下遭遇瞬时锁错（如防病毒 `EBUSY`），清单保持 fail-closed `in-progress` 需手动 `sync` 恢复，后续可按 `diskUnchangedOrRestored && !conflictBackupRelPath` 安全回滚为 `committed`；
   - `R-C03-INT P2-2`：`uploadChatWallpaperToContentSource` 在双图改名落盘内容仓后若同步主仓遇 409 短锁失败，100ms 后 watcher 可能补同步未引用孤儿图（唯一随机文件名，不覆写已有资产）；
   - `R-C03-FINAL P2-CODE-1`：`scripts/dev-content-bridge.ts` 中 `addFriendToContentSource` 沿用 `original.includes(siteurl)` 判重存在两项开发期局部边界——写内容仓成功后若同步主仓遇 409，重试同 `siteurl` 会因已存在源文本而跳过同步却返 200；且 URL 前缀子串（如已有 `https://example.com/blog` 再加 `https://example.com`）可能误判已存在，后续可改为精确字段匹配并在 `alreadyInSource` 时补核主仓同步；
   - `B1A-R3 P2`：`listFilesRecursive` 对源内符号链接可考虑显式回报 `symlink-not-supported`、`preimageRelPath`/`removeEmptyCreatedDirs` 补齐 `hasSymlinkSegment`、以及未来将约 6250 行的 `scripts/content-materialization.ts` 按 `lock / git / wal / reconcile / ops` 拆分模块；
   - `B1B-R2 P2`：`hueBlockPattern` 缩进锚定与键内 `}` 边界、`httpServer.once("close")` 前置、写 API 顶层 `classifyFsError` 归口及单测少量未使用行清理。
2. **导航、历史与列表（Batch 3a/3b & `R-C03-INT P2-5`）**：
   - `B3A-R2` 跨模块既有债：站内 5 处组件级直接 `history.replaceState`（`chatRoomStore`、`DynamicFeed`、`auth.ts`、`chatSession`、`Waline.astro`）与 `astro.config.mjs` 中被 `@swup/astro@1.8.0` 忽略的死配置 `skipPopStateHandling`；
   - `B3B-CORE-R3 P2-2`：可增补 `fromRouteSync: true` 与同索引 `replace` 推断的额外直接断言（注：其 `P2-1` 已在本轮修复并经 `R-C03-INT` 核验）；
   - `B3B-UI-R2 P2`：未来引入懒加载第三家族时的极窄异步路由窗口（`goPage` 写桶与 `defer-to-pending-local` 标记同步）；
   - `R-C03-INT P2-5`：`ChatComposer` 与 `MacaronJournalHome`/`MacaronCenterFeed` 的 Svelte `$effect` 组件层接线目前由纯决策驱动器 + 源码守卫覆盖，待具备 DOM/jsdom 或真实浏览器环境后补齐组件挂载实测。
3. **浮层、壁纸、音频与搜索（Batch 4a/4b/2b & `R-C03-INT P2-3/P2-4`）**：
   - `B4A-R3 P2`：跨标签页换肤时移动端 `SiteStyleSwitcher` Portal 或非模态 `#top-row` 面板的同步收起；`resolveSiteWallpaperCatalog` 与覆写链路的 `.trim()` 细粒度对称性；**诚实声明 `tests/refactor/wallpaper-selector.test.ts` 对 `Array.isArray(patch)` 与运行态 `.trim()` 两项子断言尚缺严格反向证伪，本报告不宣称该两项子断言已完成证伪**；
   - `R-C03-INT P2-3`：`Navbar.astro` 与 `search.astro` 两份内联 Pagefind 加载器代码尚未去重（共享 `window.__loadPagefind` 槽位互不冲突）；未来非 `#search-switch` 入口在流萤 `<1024px` 调用 `siteActions.openSearch()` 时将延至输入框聚焦才预热加载；
   - `R-C03-INT P2-4`：`buildSerializableWallpaperRuntimeConfig` 序列化至客户端时暂未透传扩展壁纸可选 `extraAssets.legacyIds`；`privateMusic.resetSessionState()` 离开聊天室时未 `clearTimeout` 50ms 幂等只读分享计数批次定时器；
   - `B4B-R3 P2`：断点缩窄后手机端空词 `hasPendingQueryAfterLoad` 复位、桌面转手机残留结果展示及静默挂载新消费方广播细节。

---

## 七、冻结候选清单与可复算 64 位 SHA-256 指纹

### 7.1 聚合口径与校验值
- **覆盖集合**：C03 冻结代码与测试候选 **37 份**（34 份修改 + 3 份新增：`scripts/dev-content-bridge.ts`、`src/utils/pagefind-client.ts`、`tests/refactor/pagefind-client.test.ts`）。
- **可复算口径**：按仓库相对 POSIX 路径的 ASCII `StringComparer.Ordinal` 字典序排列，每行格式化为 `<64位小写SHA256>  <相对路径>\n`（两个半角空格、LF 换行），对完整 UTF-8 字节流计算 SHA-256（与 `LC_ALL=C sha256sum` 一致）。
- **37 份候选聚合 SHA-256**：`1a740e70d8797a69f94332741534bc7e012fe005d0939ae4955eb7550abd1969`
- **不纳入上述 37 份聚合的文件**：本总报 `docs/site-audit-antigravity-5cfcd6fb-c03.md`（交付回执单列其 SHA-256）、`docs/site-refactor-status.md`（交付回执单列其 SHA-256）、2 份保留原件的 R03 外部报告及 189 项本地同步影子。

### 7.2 37 份冻结代码与测试候选逐文件 SHA-256（ASCII 字典序）

```text
0d4c7f539fbba046b2ae6b9b06f3cb586dcbb2822f3ab9452687cee319555051  astro.config.mjs
fc361f90f45a976ab9f050b1935d3d2ba9cfdf7a5fc07745ea23f0dd81f7028c  scripts/content-materialization.ts
e573b1608d94bc87aedbbab82832203bdc00a25718939bba821368b920c5abb6  scripts/dev-content-bridge.ts
598a669658b82c43f639d22b9fa49651966dfe2db4fc012cc1ea575b41b27fca  scripts/reset-content.ts
8e607a6acd55ed37b512258635dd1ebdecdd6dbb1904b5caf5d2af0e997d1b9d  scripts/sync-content.ts
f3648019788a7731310a2a345cadfe18c3a49d9a8553d6e1ed3fad1c252689eb  src/components/controls/Search.svelte
deaf71b8076323b24d7256e03078a83aba1010ae5038326b3ee9b8e6840ae4d0  src/components/home-themes/SiteStyleSwitcher.svelte
1f55e673997626d33910b9f5fdec126c18adbb959dda1c6345718930821e6180  src/components/home-themes/macaron/MacaronCenterFeed.svelte
b00a2f168c59739fac045feea24ba64f6cd5405b76c4308dcf61108b135668c2  src/components/home-themes/macaron/MacaronJournalHome.svelte
01ab1d13cc1d8d494f166368783655a604e90f8896286d81c1fb599a18f7c4b7  src/components/home-themes/macaron/feedPagination.ts
f0ee2130af3e7d18cbc59cfb849b9c5cba424da1f91d6e081d2ce021a8b5f967  src/components/home-themes/services/themeRuntime.svelte.ts
c9a36885ca39544fa9506fa613825195495ddd65625f0cf521e79dae8644eb83  src/components/home-themes/state.ts
8edfeeee65c0bcf1d295e59a387e524a08efdf3f4992c7de89a70f511de9c221  src/components/layout/NavMenuPanel.astro
de6296337c9ea13b3204d0d56935dbdf6a81ec6cc5beef5704bb59fd84094541  src/components/layout/SiteOverlayHost.svelte
1c137ed214a0ffaad0badf12f747c26f6cbd823f1943ade07ba6a36f1afdba01  src/components/pages/AdvancedSearch.svelte
1b1b030a5f6733fac0751ea8eb0ec6003dfc66d0ccd7f2a576bc7b9f5215b55c  src/components/pages/chat/ChatThreadView.svelte
8937faa769d885b8ed0b514a9e9f38bf5d2cd984951e8f269087bfc8f2831d8e  src/components/pages/chat/ChatWindow.svelte
07c7d35d4d5079dbb0695b0454423ee2f0e622cbddb6f0b31a4a25a0e4e7a9ad  src/components/pages/chat/chatPrivateMusic.svelte.ts
c52462d59cc36fc7a49606fb16a94da7860de48b238148735f35cf890e1c9e46  src/components/pages/chat/window/ChatComposer.svelte
5561461c1c3fe59138779b99d476bbdd825415b7e3eac45e36dcdbc3cb652429  src/components/pages/chat/window/chatDraftScope.ts
fa0480c6748a6d5411e89f5c628538392339d459c308873c4b17fe6353e0671a  src/core/homeFeedState.ts
5c5903512a3540eb4a520624819f9a4dbd11d5698e5c2588c447b1cffe6f67cd  src/core/selectionStore.ts
86c13a879fc46488c536bffdd410bc1c2da4c4818406ddf95b8e899b1d7e3b22  src/layouts/siteHostAdapter.ts
900ac7db4b459438a4cbdfdd5ab0864c08b7b805694c273fc3022fcb4a9f247c  src/themes/wallpaperCatalog.ts
8e3d90b5d5d00b8196819f345b1814d0af91824a61e3cb9def557de108e57a67  src/types/backgroundWallpaper.ts
dc74ff464403562b4881d94a4b89789131dfec9e6a2112156174b509dcd1baca  src/utils/floating-panel-utils.ts
1c7f99d85d984889e58ea89f0526e0915a8dff79c82adb1d0eb05ea09b412032  src/utils/pagefind-client.ts
354831c12c8b789ed1fb4905b79f45178940bfbcd5ca8f23c8460e677da800d9  src/utils/swup-transitions.ts
e82bb0ab1216b74cc657747bf55c42a05fb21daf7340fca747dbb06da8987377  tests/refactor/c2b2-chat-consumers.test.ts
753daa0f4721550b024afb4cc6ee5bd81f846cb613dea35627c0ae8689a3bd65  tests/refactor/c2b2-site-consumers.test.ts
6a4aaa2221928fdebcf58f7b4617dea92b72c999b076ec162b618a8adf9b3ebf  tests/refactor/chat-draft-scope.test.ts
dc368c2d03436a8b5582e8fefc206ea4be86f2bf56542c39fb7e6bfd82b14993  tests/refactor/content-sync-boundary.test.ts
02cc248eb693d08ab962163d8689068072a749ccfdc2e1a7b97f1a0f77d1c9be  tests/refactor/home-feed-state.test.ts
dd7c723a35840bc7eebd0a3a96e53d72def030401075dc25df2e0f608eb5633c  tests/refactor/old-page-and-rail.test.ts
0a4d118e880daf6fc05f1bdad977cf9a549c18df8812580f34e716771ea7c4f1  tests/refactor/pagefind-client.test.ts
323cdac6485d0b1bb201278955a50f991134241a999ceea6d3eecf1e48c66e06  tests/refactor/swup-visit-ownership.test.ts
00021dc9a1ca24ba3f94fe5dfe2ac8688260ddba6266567231a6ccb05794de01  tests/refactor/wallpaper-selector.test.ts
```

---

## 八、分批回退原则与需要冷汐决定的最小事项

### 8.1 安全回退原则
- **按批次逆依赖增量回退**，严禁对混合工作区执行 `git reset --hard` 或 `git clean`（避免误伤 189 项本地同步影子与保留的 R03 原件）：
  - Batch 4b（F12）与 Batch 4a（F11/F14）可各自独立回退；
  - Batch 3b-UI → Batch 3b-Core → Batch 3a（F08–F10）须按逆依赖成组回退；
  - Batch 2a（F05/F06）与 Batch 2b（F07）可各自独立回退（F07 回退时须同步核对音频焦点令牌）；
  - Batch 1b → Batch 1a（F01–F04）若发现物化异常，先停止新写请求、保留清单与前像并逐路径对账，不得删除清单重试或强制 `reset`，也不得将回退到存在数据覆写风险的旧实现视作通过。

### 8.2 需要冷汐决定的最小事项
1. **Batch 5（F13 / C3）与 30+ 浏览器实测启动前提**：主仓当前存在 189 项旧影子且无默认物化清单，直接执行 `pnpm dev` 会先触发 `predev` 同步脚本；请确认先以只读诊断核实旧影子处置方案，再授权启动同版 `4321` 服务推进 F13（C3）及隔离 Chrome 三端实测。
2. **生产构建与真实双仓验证授权**：是否以及何时在独立干净环境中授权执行 `pnpm build`、验证生产 `/pagefind/pagefind.js` 索引与真实双仓同步/重置流程。
3. **已推送历史文档元数据处理（F15）**：是否需要另开单独整理任务对已推送的 `docs/site-audit-antigravity-dbcc421f-c01.md`、`docs/site-audit-antigravity-dbcc421f-c02.md`、`docs/site-audit-dbcc421f-01.md` 中的绝对路径与会话标识做脱敏（本轮未触碰任何历史文档）。
4. **Codex R04 复审与后续验证**：37 份 C03 代码/测试候选已按单次授权逐字节提交为 `a4b25e55` 与 `2027b72a`，本总报、状态台账与两份 R03 原件随文档提交推送至主仓 `main`（189 项本地同步影子未暂存、未提交）；请基于该推送提交安排 Codex R04 独立复审，并留意 CI 部署运行结果与后续 Batch 5（F13 / C3）服务授权。
