# BLOG-ARCH-C-C05 → Codex R06 独立终审交接文档

> **交接对象**：原 Codex 架构审查者（执行 **R06** 独立终审）
> **对应整改轮次**：`BLOG-ARCH-C-C05`（回应 [Codex R05 独立终审报告](site-audit-codex-187db9d1-r05.md) 与 [R05 整改执行单](site-audit-codex-187db9d1-r05-remediation.md)，原裁决 `CHANGES_REQUIRED`）
> **交接主报告**：[BLOG-ARCH-C-C05 整站架构整改交付与独立审查总报](site-audit-antigravity-187db9d1-c05.md)
> **同步台账**：[全站重构实施记录](site-refactor-status.md)
> **工程发布总判定**：**`BLOCKED`（不可放行 / 严禁判 `RELEASE_PASS`）**
> **公开文档脱敏声明（F15）**：本文件面向公开主仓 `main`，严格仅使用仓库相对 POSIX 路径、提交哈希、64 位 SHA-256 摘要与匿名审查代号（`R-C05-*`），**不含任何本机绝对路径、用户目录、内部会话 ID / UUID、私密配置、凭据或聊天正文**。

---

## 一、精确基线与交付工件指纹（全部经实时工作树核实）

| 核验项 | 精确值 / 相对路径 | 64 位 SHA-256 / 状态 |
| :--- | :--- | :--- |
| **源码基线提交** | `main@187db9d15d60ce7df45abbb866d7541a5ec3c726` | 0 代码漂移 |
| **当前主仓 `HEAD`** | `main@a9ade63c7bdce1a755f37f95d632a65c2132f056` | 相对 `187db9d1` 仅含 R05 交接文档；`STAGED_COUNT=0` |
| **相邻私有内容仓** | 不属于本次公开交付范围 | 未改动（`CONTENT_DIRTY_COUNT=0`） |
| **本地开发服务状态** | `127.0.0.1:4321` / `::1:4321` | `Port4321Listening=False`（未启停 `pnpm dev`） |
| **R05 外部报告原件（零改动）** | `docs/site-audit-codex-187db9d1-r05.md` | `57dbc79078ed392791d87509b2fbda95c758a4d8b1f3ef80ba4cf61fe78c1d45` |
| **R05 整改执行单原件（零改动）** | `docs/site-audit-codex-187db9d1-r05-remediation.md` | `d55a2908d441ac781e84d1d0277572a6532d4f3407c27a3182378d0aae297de3` |
| **C05 最终总报** | `docs/site-audit-antigravity-187db9d1-c05.md` | `4ff48976b6742e5a0cee4a6f46bd276e5ba73ab50419c1871d5cd6d037598ead` |
| **重构实施台账** | `docs/site-refactor-status.md` | `2065575662404d69ac22c187dae955022cb2f3a6866c5bfa81a8ec0b616af8c7` |
| **46 份冻结代码与测试候选聚合指纹** | 第六节完整清单（44 份已跟踪修改 + 2 份新增，0 删除） | **`16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac`** |

> **聚合口径**：将第六节 46 份仓库相对 POSIX 路径按 ASCII `Ordinal` 升序排列，每行格式化为 `<64位小写SHA256>  <相对路径>\n`（两个半角空格、LF 换行），对完整 UTF-8 字节流计算 SHA-256（与 `LC_ALL=C sha256sum` 一致）。本交接文件、C05 总报、状态台账与历史 R04/C04/R05 文档均**不纳入**上述 46 份代码/测试聚合指纹。

---

## 二、候选代码仍在本地工作树的硬边界（R06 复审必读）

1. **当前代码落位边界**：
   - 截至本交接文档写入时刻，C05 的全部 **46 份冻结代码与测试候选文件**（含 C04 40 份基线及本轮新增触及的 4 份已跟踪修改与 2 份新增未跟踪文件）均位于**本地未暂存工作树**（`HEAD` 仍为 `a9ade63c7bdce1a755f37f95d632a65c2132f056`，`STAGED_COUNT=0`），**尚未执行 `git add` / `git commit` / `git push` 或任何部署操作**。
   - 若后续由发布流程单独推送文档或按序提交推送 46 份候选至主仓 `main`，Codex R06 复核时**必须首先核对受审目标究竟是本地工作树还是提交后的精确快照**：
     - 无论审查本地工作树还是提交后快照，46 份候选文件的逐文件 64 位 SHA-256 与聚合指纹均须与第六节 `16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac` 精确一致；
     - 若受审远端提交仅含文档而未提交 46 份代码，不得将未提交代码视为已进入 `main`；若提交包含 46 份代码，须核验提交对象零夹带本地同步影子。
2. **工作区隔离与零越界声明**：
   - 全程**零触碰** 189 项（`git status -uall` 展开 543 文件）本地同步影子（`public/`、`src/config/`、`src/content/`）、**零触碰**相邻私有内容仓、**零改动** R04/C04/R05 既有审计原件、**零修改**任何 Batch 3（`F13 / C3`）布局与聊天视口样式文件。

---

## 三、七轨分离结论与发布 `BLOCKED` 声明

| 验证轨道 | 当前判定 | 事实依据与硬边界 |
| :--- | :---: | :--- |
| **1. 架构设计与排他写锁（`c05.1`）** | **`有条件通过`** | `R-C05-DES`（`需修复`）→ `R-C05-DES-V2`（`有条件通过`，0 P0），全部 `E-1`～`E-8` 与 `P1-1`～`P1-5` 绑定条件均已落盘复验。 |
| **2. 代码实现与跨模块集成（R05-01～07 + 2B/2C）** | **`有条件通过`** | 全部 6 个代码批次 + 跨模块总集成（`R-C05-INT`）+ 终稿交付审查（`R-C05-FINAL`）均经全新最高阶独立只读审查复验达 **`通过` / `有条件通过`**（**0 P0 / 0 P1**），无既有 P2 跨模块升级；Batch 3（`F13 / C3`）未实施。 |
| **3. 离线只读自动化与静态检查** | **`通过`** | 46 份冻结快照实跑：`pnpm test:refactor` **242/242**（41 套件）、`pnpm type-check` **0 错**、只读 `astro check` **469 文件 0 错 0 警告**（46 候选 0 hint）、`biome check`（44 非 `.astro` 候选）**0 错**、`git diff --check`（44 跟踪）+ 2 新增文件空白扫描 **0 告警**。 |
| **4. 隔离后台 Chrome 三端实测与 Batch 3（`F13 / C3`）** | **`BLOCKED / 未验`** | `Port4321Listening=False`，桌面 / 平板 / 手机 **0/30 组合实测**；Batch 3（`F13 / C3`）零代码改动。 |
| **5. 物理真机验证** | **`未验`** | iOS Safari / PWA standalone / 安全区 / iPad 分屏 / Android 软键盘 / 物理媒体键均为 `未验`。 |
| **6. 生产构建与真实双仓 / 开发服联调** | **`未验`** | 未执行 `pnpm build`、`pnpm check`、生产 `/pagefind/pagefind.js`、真实 `astro dev` HTTP 与 `sharp`、真实 Chokidar 监听、实仓 `sync`/`reset` 及真实聊天网关。 |
| **7. 工程发布放行结论** | **`BLOCKED`（非 `RELEASE_PASS`）** | 仅完成 R05 全部 7 项阻断缺陷及 2 项随批项的离线代码根因闭环；因第 4–6 轨缺少运行环境与授权证据，**工程发布严格维持 `BLOCKED`，绝不签发 `RELEASE_PASS`**。 |

---

## 四、审查证据汇总（16 轮全新最高阶独立只读审查链 + 残余 P2）

### 4.1 R05-01～07 与 2B / 2C 核心改动摘要
- **R05-01（P0）版本锁与无旁路三路合并**：`scripts/dev-content-bridge.ts` + `astro.config.mjs` 为色相与聊天壁纸双配齐 `GET` 版本接口（含无 `wallpapers` 属性兼容、符号链接 `GET` 409、IPv6 `[::1]` 放行）、`400 invalid-params → 409 missing-base-version` 严格校验顺序、色相 `Object.hasOwn` 原型键免疫三路合并、聊天壁纸 fail-closed 槽位/ID/悬空 `defaults` 校验与按 `item.id` 三路合并；新增 `src/components/controls/displaySettingsSave.ts` 并改造 `DisplaySettingsIntegrated.svelte`，实现基线锁定（绝不懒拉）、最小别名键差量提交、仅 200 OK 后落缓存与权威 `authoritativeSelected` 全量回刷、`dirtySelectedSlots` 差量覆写、`reconcileSelectedWallpapersOnRefresh` 防二次保存静默抹除他方 `defaults[slot]`、超时显式刷新按钮与 `chatPendingEpoch` 并发保护。
- **R05-02（P1）暂存重命名双端保护**：`scripts/content-materialization.ts` 统一 `parseGitNulPaths`（禁 `.trim()`）与 `-c core.quotepath=false -c diff.renames=false --no-renames -z`，移除 `unborn HEAD` 吞错，实证保护同/跨目录、双前导空格与中文 `git mv` 新旧双端路径。
- **R05-03（P1）回退锁互斥门与三步人工恢复**：引入单系统调用原子目录门 `op.lock.reclaim.gate`（零 0 字节窗口、绝不自动删门），串行化回退发布与显式恢复，补齐写后身份核验与 `recoverStaleReclaimLock` `secondCheck`；新增显式人工确认导出函数 `recoverStaleReclaimGate`（`dead-pid` / `corrupt-confirmed` / `empty-gate-confirmed`）彻底闭合 `SIGKILL` 双残留死锁并消除自指诊断文案。
- **R05-04（P1）上传暂留与中段 `EBUSY` 连续重试收敛**：`content-materialization.ts` 暴露 `destInstallOptions`、精准区分 `diskUnchanged` / `diskRestoredCleanly`（可证明安全时回滚 WAL 至 `committed` 并清净新建空目录，无法证明则保守留 `in-progress`）并补全删除/恢复路径前像读错归还与冲突 WAL 诊断保留；`dev-content-bridge.ts` 实现字节 SHA-256 校验 `retryUploadId`（槽位前缀 + 防软链 + `mainReused` 防误删主图）；前端暂留已上传项与 `retryUploadId` 至配置保存 200 OK 后才清预览。
- **R05-05（P1）匿名换房与线程卸载保底 + 2B 测试纠偏**：`chatDraftScope.ts` / `chatSession.svelte.ts` / `ChatComposer.svelte` 支持纯内存 `sessionOwnerKey: ""` 暂存（零存储、零附件）、首个登录账号统一认领、登出/切号清空 `""` 槽、`dispose()` 阻断离页回填与分栏反向 Matrix 别名单条仲裁；`tests/refactor/c2b2-chat-consumers.test.ts` 补齐 `mockDoc` + `setCommittedPathname` 与正反向可证伪对照。
- **R05-06（P1）评论回调先清原历史项 + Swup 4.9.2 冒泡防护**：`selectionStore.ts` `pushCommittedPageHash` 补齐 `window.location.search === getCommittedSearch()` 守卫与镜像异常隔离；`Waline.astro` 首个 `await` 前同步剥离 `?token=`、并发重入严格返回同 Promise 引用、`settled` 防 `fetch` 同步抛错中毒、`stillPendingOnSamePage` 接力 `lengxi:swup-visit-rollback` 微任务补清；`Waline.astro` 与 `CommentsSidebar.svelte` 借助 `data-no-swup`（侧栏同页临时标记 + 微任务移除）阻断真实 Swup 4.9.2 冒泡劫持同时保留外部浮层点击关闭与跨页 SPA 导航。
- **R05-07（P1）双搜索入口归属仲裁与跨 `1024px` 断点同步**：`pagefind-client.ts` 新增 `getActiveSource`、`inflightSource` / `pendingDebounceSource` / `pendingLoadSource` 与双层落地守卫（含 `item.data()` 展开期与空词 `retry()` 清 `hasPendingQuery`）；`Search.svelte` 拆分 `handlePanelOpen()` 的 `loadStatus === "error"` 与同入口 `searchError` 早退防跨入口错误泄漏，新增开窗跨 `1024px` 断点 `resize` 归属同步与 `handleRetry()` 焦点/可见性仲裁。
- **2C 浮层 P2 解耦与所有权隔离**：`overlayCoordinator.ts` 彻底剥离 `#chat-modal-layer` / `.fancybox__container` 至 `siteHostAdapter.ts`（`architecture-guard.test.ts` 锁定），注册使用独立 entry 令牌 + 一次性 `cleaned` 守卫，`hasActiveBlockingModal` 隔离抛错并兜底 `dialog:modal`；`siteHostAdapter.ts` 仅释放本方接管 `inert`；`siteOverlayState.svelte.ts` 仅还原本方接管内联 `overflow`（含 `!important`、单轴 `overflow-x`/`overflow-y`、不抢占外部 `hidden` 与 mock DOM `P2-5`）；`SiteOverlayHost.svelte` 补齐 `getSiteChromeInertCount() > 0` 聚焦守卫。

### 4.2 独立只读审查链（全部全新最高阶实例，零复用、作者零自审）

| 批次 / 阶段 | 匿名审查轨迹 | 离线最终裁决 |
| :--- | :--- | :---: |
| **Batch 0（设计）** | `R-C05-DES`（需修复）→ `R-C05-DES-V2` | **`有条件通过`**（0 P0） |
| **Batch 1A（R05-02/03/04 底座）** | `R-C05-B1A`（需修复）→ `R-C05-B1A-R2` | **`通过`**（0 P0 / 0 P1 / 1 P2） |
| **Batch 1B（R05-01 P0 + R05-04 FE&BE）** | `R-C05-B1B`（需修复，1 P0 / 2 P1）→ `R-C05-B1B-R2` | **`有条件通过`**（0 P0 / 0 P1 / 4 P2） |
| **Batch 2A-History（R05-06）** | `R-C05-B2A-HIST` → `R2`（需修复）→ `R-C05-B2A-HIST-R3` | **`有条件通过`**（0 P0 / 0 P1 / 1 P2） |
| **Batch 2A-Search（R05-07）** | `R-C05-B2A-SEARCH`（需修复）→ `R-C05-B2A-SEARCH-R2` | **`有条件通过`**（0 P0 / 0 P1 / 1 P2） |
| **Batch 2B（R05-05 + 2B 测试）** | `R-C05-B2B` | **`有条件通过`**（0 P0 / 0 P1 / 1 P2） |
| **Batch 2C（浮层 P2 + `INT-R2 P2-02`）** | `R-C05-B2C`（需修复）→ `R-C05-B2C-R2` | **`有条件通过`**（0 P0 / 0 P1 / 2 P2） |
| **全站跨模块集成（46 份候选）** | `R-C05-INT` | **`有条件通过`**（0 P0 / 0 P1 / 3 P2） |
| **终稿交付与脱敏审查** | `R-C05-FINAL` | **`有条件通过`**（0 P0 / 0 P1 / 3 纯文档 P2 已吸收 / 0 新增代码级发现） |

### 4.3 残余非阻塞 P2 摘要（完整列表见 C05 总报第六节）
- `INT-P2-03`：`scripts/content-materialization.ts`（9,456 行）与 `scripts/dev-content-bridge.ts`（4,124 行）后续可保持导出不变做内部子模块拆分；
- `INT-P2-01` / `B1B-R2 P2-R2-1..4`：DEV 在途毫秒窗内跨槽外部拖放/既有项滑块可细化为按槽 epoch、`chatNeedsRefresh` 二次非冲突错不反清、直调 upload `-0` 归一化、`copyPresetsCode` 计时器纳管与 `resetChatBackground` 在途早退；
- `INT-P2-02` / `B2A-SEARCH-R2 P2-R2-1`：隐藏移动输入框 focus fixup 晚于 `resize` 帧可在 `handleMobileBlur()` 微任务补同步；
- 其余极窄边界：`B1A-R2 P2-01`、`B2A-HIST-R3 P2-1`、`B2B P2-1`、`B2C-R2 P2-1/2`。经 `R-C05-INT` 独立确认均不构成 P0/P1 且无跨模块升级。

---

## 五、明确未验项目（全部不得外推为通过）

1. **Batch 3（`F13 / C3` 三端布局与聊天视口）**：**未实施 / `BLOCKED`**（零改动任何样式与布局文件）。
2. **隔离后台 Chrome 三端真实点击（`0/30` 组合）**：`4321` 端口未监听，未测 5 主题 × 亮暗 × 三端真实点击、真实 Swup 4.9.2 过渡/中止/前进后退/BFCache、中文 IME、真实 CSSOM / `MutationObserver` 与焦点环。
3. **物理真机**：iOS Safari、PWA standalone、安全区、iPad 分屏、Android 软键盘与物理媒体键未验。
4. **生产静态构建与线上/实仓运行态**：`pnpm build`、`pnpm check`、生产 `/pagefind/pagefind.js` 索引、真实 `astro dev` HTTP 中间件与 `sharp`、真实 Chokidar 监听、实仓 `sync`/`reset`、真实 OS 跨进程锁并发、聊天室真实 WebSocket 网关与音频媒体栈均未验。

---

## 六、46 份冻结代码与测试候选逐文件 64 位 SHA-256（ASCII 升序）

- **聚合 SHA-256**：`16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac`

```text
61d5a44b2a7f4203627bcb96f10e334761981e0db15795d2f9b77da5d7fcf791  astro.config.mjs
71f10c6d1f5a592436f651bed1c8c6d0ee8b36386d4b6b3ee3dd88fb70758183  scripts/content-materialization.ts
f7c0eb2c6af061f1b7f9606c7441535b07986170fff24574bdae1e98d48e271e  scripts/dev-content-bridge.ts
19cf87186a7a101f0c9acb0e2c7f812036eae2792468ad486a2b5e581903c5b9  scripts/reset-content.ts
8343577b88b4b950c7e92f5bf7688bdee06625bae2a83e801711c49d50d1e7df  scripts/sync-content.ts
b08a2629dd04ad9a9601b25d0a132748f0ce436779951ac0c60c0cefd291054a  src/components/comment/Waline.astro
81af8c298afe02cf964b2fb6602a796dda3d4ac263a177cb83e7e0311392da0f  src/components/common/TabNav.svelte
3771a32c5ece6ea1c1afe4b162c41a8894c9a0bc3b52161a4cc69cf4176400e1  src/components/controls/DisplaySettingsIntegrated.svelte
13b515519ed9044bdc55a2c0ef338ee8f36b45fe0b6476c844af337c9fa01845  src/components/controls/Search.svelte
6fa6c9fa529ab602cbd02720d671edcbf23fac64e3af216a621dfa9278bea9f7  src/components/controls/displaySettingsSave.ts
1183c77180c999c39278a9646e00c1858d79b34aa5df050cf6c09ddf91ce96ee  src/components/home-themes/SiteStyleSwitcher.svelte
80560d3482eefdcba1fb621d780695af7febbb8f4979e7cc76b142fe87d308ba  src/components/home-themes/macaron/MacaronNavbar.svelte
5a222e5968c94621599e5c3f743d3a550777a35ec2101e32fc94215f7c0df9af  src/components/home-themes/macaron/MacaronSearchModal.svelte
a504dc9d8100067a51a9573f1ec8309c700c12c09b536fc04b5ebbc644a9f1c6  src/components/home-themes/services/themeRuntime.svelte.ts
5be9b90b7b4e7287bae16a8f7dcab3f8aa8c0a1f73a1179e7b18e6f06b4598b6  src/components/home-themes/state.ts
9501ab859077358cb15cb48cd3f0dd15cc78a3cd28808e2e9bd3681d961ccaec  src/components/layout/SiteOverlayHost.svelte
b639a86cf980936d845a4110ce7ac0f5f273f308dfabe2c697315004e85c8608  src/components/pages/chat/ChatModal.svelte
d7e20ccee7ac87a3f4549dadd74dc6753fabe51065ce2e4e52e67ad60cfa32a5  src/components/pages/chat/services/auth.ts
36c93d631a4877b98149cb15bb79de099e79b0876c03f7882fd7e9aeade9191c  src/components/pages/chat/stores/chatRoomStore.svelte.ts
3a4b223c9ab02ed91deea4c43851d73dc25def7d99d59e37e4c65062988ce156  src/components/pages/chat/stores/chatSession.svelte.ts
88b449f9e517f39c8fa4d6e7fccdc5ae3b77c537f08cdc928516378a0bff4e38  src/components/pages/chat/window/ChatComposer.svelte
93b0fa393be9a9840099d946396e5f05dfc88d8201df97ccf2a00399f2c848bb  src/components/pages/chat/window/chatDraftScope.ts
370d305ec0abdfd029b1b80e36bb00894475fca37b55a7a5d6018cc2d592e678  src/components/pages/dynamic/DynamicFeed.svelte
cddc2b6bd7651001f72c8328d0affbc51a1cbaf719deb2109721e4c47d16b8f1  src/components/widget/CommentsSidebar.svelte
d31fe2106dd3fac02c95fcd97f02fb3727660eb32181b9959cf525381df2d69e  src/core/overlayCoordinator.ts
550757943f7418af968123d55f7051a9fac967856003f7747a0cbeb33ecb0046  src/core/selectionStore.ts
90c1ad11463ee37a5214f526137216f32002493b1cb4d4bb85476502f91c4f07  src/core/siteActions.ts
5e7554c7a7b022f4d9b864c924946fff7bad80a19f2fcb947ff4f37fc655a9dc  src/core/siteOverlayState.svelte.ts
b2e10ebff872a69c80d7517a56b7f0bde81b283fc7bcffbcaeced512dabd2100  src/core/wallpaperSelector.ts
db230981604490629dd79b8e48ecc4beff435022aff0e383b2f43adffe3ac737  src/layouts/siteHostAdapter.ts
957506b5b198954f6033913ca53fce652903e8712134c53e414f017329939422  src/pages/dynamic/[slug].astro
1ab56adc1ef4b45ab9032c2846c5cd3cc9ab899d88934eccf27ed2f4346956a7  src/services/searchService.ts
b0ac904869faabb402483118bcdcf5fb611681d33c644713c9b84a3e529eedbc  src/themes/wallpaperCatalog.ts
3c6c578b81fd300e7d1f5a6971a4938c964ee9d207018f402639902c92be547e  src/utils/floating-panel-utils.ts
df6de63dca68d3c24654697ba0538ec2f79d97f97b44845e94a7bcd5815853bc  src/utils/pagefind-client.ts
0e2d1858f627c5e93a542adb5ee9cc11c1e8341f4cc6b09071a79c0edc6fb405  src/utils/swup-transitions.ts
95581f4ef4293921d051df129737c7c641a1eaa5c72eda6d1490d847f40db36f  tests/refactor/architecture-guard.test.ts
297ef1f23d0f17cb59ac8d5e6de4be7b17a43e0323a5401c484dad27138e2803  tests/refactor/c2b2-chat-consumers.test.ts
fdc035c2611796d46b9afebdf69becbdeba5229b54f6faeaf78c1ad5485d5c2f  tests/refactor/c2b2-site-consumers.test.ts
9d3f6354b5fed186da94714161b24020c137b995b3bb67e2727a3b12bf01554f  tests/refactor/chat-draft-scope.test.ts
72eeb6a00c1905760eb791464bb83d82aa58057bfca6a1c7479be03c1b22d617  tests/refactor/content-sync-boundary.test.ts
3c60e370158109b9562aa4b537c441118b7f2c6e9f21eaabb7052755dc56d143  tests/refactor/coordinator-handles.test.ts
946f49cbdb6b4bed2d2be4e1e8ef633d87d9d4fd167956bc3be2d21762d6c021  tests/refactor/display-settings-save.test.ts
53b86a026008d9d9e3d8128a06f5ab326e8e0cf102624426843762069c3f3608  tests/refactor/pagefind-client.test.ts
4bee656006ec6b5a8a01f684a158571633daddf2cc8ae7af7de3283eb4cbf3eb  tests/refactor/swup-visit-ownership.test.ts
45a308b026b2d31f0d5d902e42248f780d106d63d1997c5c029aa6883aca8213  tests/refactor/wallpaper-selector.test.ts
```

---

## 七、给原 Codex R06 独立复核的操作步骤

> **复核纪律**：全程严格只读，**禁止**执行 `pnpm build`、`pnpm check`（会触发同步）、`pnpm lint` / `pnpm format`（会写盘）、实仓 `content:sync` / `content:reset`、启停 `pnpm dev`、`git add/commit/push` 或触碰相邻私有内容仓与 189 项本地影子。

1. **第 1 步：核对基线、候选位置与指纹一致性**
   - 检查 `git rev-parse HEAD`、`git status --porcelain`（区分当前是否仍在本地工作树或已由后续发布流提交）及相邻内容仓是否干净；
   - 独立复算 R05 两份原件、C05 总报、状态台账与第六节 46 份候选文件的逐文件及聚合 SHA-256（预期 `16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac`），确认零漂移、零影子混入、Batch 3 样式文件零修改。
2. **第 2 步：独立复跑允许的纯只读离线校验**
   - `pnpm test:refactor`（预期 242/242 通过，41 套件，0 失败）；
   - `pnpm type-check`（预期 0 errors）；
   - 跳过 `precheck` 同步的只读 `astro check`（预期 469 文件 0 errors / 0 warnings）；
   - `biome check` 对第六节全部 44 份非 `.astro` 候选文件只读检查（预期 0 errors / 0 warnings）；
   - `git diff --check -- <44 份已跟踪候选>` 及 2 份新增文件空白核验（预期 0 告警）。
3. **第 3 步：逐项独立抽核 R05-01～07、2B/2C 与跨模块接缝（勿轻信总报自述）**
   - **R05-01 & R05-04**：直读 `scripts/dev-content-bridge.ts`、`astro.config.mjs`、`src/components/controls/displaySettingsSave.ts`、`DisplaySettingsIntegrated.svelte`，独立验证无未版本化旁路、400→409 优先级、双标签页三路合并后二次保存与 409 刷新后再保存不静默抹除他方 `defaults[slot]`、`retryUploadId` 字节核验与 `mainReused` 防误删，以及 `destInstallOptions` 中段 `EBUSY` 连续重试收敛；
   - **R05-02 & R05-03**：直读 `scripts/content-materialization.ts`，独立验证 `--no-renames -z` + 禁 `.trim()` + `unborn HEAD` 损坏索引 fail-closed，以及 `op.lock.reclaim.gate` 原子目录互斥、0 字节窗口阻断与 `recoverStaleReclaimGate` 三步人工恢复；
   - **R05-05 & 2B 测试纠偏**：直读 `chatDraftScope.ts`、`chatSession.svelte.ts`、`ChatComposer.svelte`、`tests/refactor/c2b2-chat-consumers.test.ts`，核实匿名换房/关线程内存暂存、首登认领、登出清 `""`、`dispose()` 防回填与非 `/chat` 路由守卫正反向可证伪测试；
   - **R05-06**：直读 `selectionStore.ts`、`Waline.astro`、`CommentsSidebar.svelte`，核实首个 `await` 前同步剥离 `?token=`、快 `fetch`+慢回滚补清、`pushCommittedPageHash` 查询一致性守卫及真实 Swup 4.9.2 `[data-no-swup]` 防冒泡劫持；
   - **R05-07 & 2C**：直读 `pagefind-client.ts`、`Search.svelte`、`overlayCoordinator.ts`、`siteHostAdapter.ts`、`siteOverlayState.svelte.ts`、`SiteOverlayHost.svelte`，核实跨入口与跨 `1024px` 断点仲裁/清错、核心零聊天 DOM 选择器、宿主探测器异常隔离、`inert` 与内联 `overflow` 所有权保护。
4. **第 4 步：核验 F15 公开文档合规性与独立输出 R06 结论**
   - 对 `docs/site-audit-codex-187db9d1-r06-handoff.md`、`docs/site-audit-antigravity-187db9d1-c05.md`、`docs/site-refactor-status.md` 复检零本机绝对路径、零用户目录、零内部会话 ID / UUID、零秘密与零行尾空白；
   - 请 Codex R06 独立给出分轨裁决（区分「C05 离线代码与文档质量」与「Batch 3 / 运行态 / 发布仍 `BLOCKED`」），明确指出是否存在阻断关闭 R05-01～07 与 2B/2C 的实质缺陷或新的高优回归。
