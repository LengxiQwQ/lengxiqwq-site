# BLOG-ARCH-C-C06 整站架构整改交付与独立审查总报

> **任务回执编号**：`BLOG-ARCH-C-C06`（对应 Codex R06 独立终审报告 [`docs/site-audit-codex-187db9d1-r06.md`](site-audit-codex-187db9d1-r06.md) 的 A–D 四项整改，接续 `C01`–`C05`）
> **源码历史基线**：`main@187db9d15d60ce7df45abbb866d7541a5ec3c726`
> **本轮整改起点基线（已按用户当轮明确授权先行归档推送至 `origin/main`）**：
> - `main@1594d67e`（归档 C05 冻结 46 份代码与测试候选，聚合 SHA-256 `16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac` 精确匹配 R06 基线，零同步影子）
> - `main@e574e365129f412dac66fca8bb6e6a417d650231`（归档 R04/C04/R05/C05/R06 审计原件与实施台账，零同步影子）
> **相邻私有内容仓状态**：`CONTENT_DIRTY_COUNT=0`（全程零修改、零同步、零重置）
> **保留原件的既有审计报告（零改动）**：[`site-audit-codex-187db9d1-r05.md`](site-audit-codex-187db9d1-r05.md)、[`site-audit-codex-187db9d1-r05-remediation.md`](site-audit-codex-187db9d1-r05-remediation.md)、[`site-audit-antigravity-187db9d1-c05.md`](site-audit-antigravity-187db9d1-c05.md)、[`site-audit-codex-187db9d1-r06-handoff.md`](site-audit-codex-187db9d1-r06-handoff.md)、[`site-audit-codex-187db9d1-r06.md`](site-audit-codex-187db9d1-r06.md) 均原字节保留，不做覆写。
> **公开文档脱敏声明（F15）**：本总报与同步更新的 [`docs/site-refactor-status.md`](site-refactor-status.md) 面向公开主仓 `main`，仅使用仓库相对 POSIX 路径、匿名审查代号（`R-C06-*`）、提交哈希与 64 位 SHA-256 摘要，**不含任何本机绝对路径、用户目录、内部会话 ID / UUID、私密配置、凭据或聊天正文**。

---

## 一、历史闭合主张更正声明（回应 Codex R06 第 6 节文档要求）

根据 [`docs/site-audit-codex-187db9d1-r06.md`](site-audit-codex-187db9d1-r06.md) 第 1、3、6 节独立复证，正式更正历史文档中的过度闭合声明（保留原件不改，以本节及更新后的 [`docs/site-refactor-status.md`](site-refactor-status.md) 为最新权威口径）：

1. **更正点**：原 [`site-audit-antigravity-187db9d1-c05.md`](site-audit-antigravity-187db9d1-c05.md)（23–28、109–110 行）、[`site-audit-codex-187db9d1-r06-handoff.md`](site-audit-codex-187db9d1-r06-handoff.md)（47–52 行）与 [`site-refactor-status.md`](site-refactor-status.md)（旧第 7、381 行）中关于 C05 候选「0 未决 P0/P1」「R05-01/04/05/06 全闭环」的表述**不成立**。
2. **相反证据摘要（保留历史判断与 R06 相反证据对照）**：
   - C05 确实闭合了 R05-02、R05-03、R05-07、2B 测试可证伪性、2C 浮层解耦，以及 R05-01/04/05/06 的多条核心路径；
   - 但 Codex R06 在冻结快照 `16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac` 上独立证伪了 1 项 P0 与 3 项 P1 残余/相邻遗漏（A：设置页全量变换覆盖与无基线旧偏好回写；B：共享 IndexedDB 按槽存储无文件身份致跨标签错传、读空跳过误报成功；C：同房首登直写覆盖账号已有旧稿；D：`queueMicrotask` 在浏览器受信任点击的监听器间 microtask checkpoint 提前剥离 `data-no-swup`，导致真实点击下 Swup 4.9.2 仍拦截并丢失查询串）。
   - **测试方法论更正**：同步调用单测模型不能替代真实浏览器受信任点击（`isTrusted === true`）在多个事件监听器之间的 microtask checkpoint 冒泡时序，也不能以 Node 环境（`DEV=false`）下的简化桩替代真实编译组件与真实浏览器 IndexedDB 双标签交互。

---

## 二、七轨分离裁决（离线整改闭合与工程发布严格分开裁决）

| 轨道 | C06 裁决 | 确切依据、覆盖范围与阻塞原因 |
| :--- | :---: | :--- |
| **1. 架构与协作** | **`通过（离线范围）`** | 保持公共宿主、家族、皮肤三层与原有手账默认，未触碰后端开发桥、物化脚本、Swup 配置与任何 Batch 3 样式文件；3 组并行实施严格执行零重叠文件写锁，每份交付、总负责人自写实现、每次返工复验及整轮集成终审均由全新最高阶独立只读审查者（`Gemini Neon (XHigh)`，零复用、作者零自审）逐批把关。 |
| **2. 代码与集成（R06 A–D）** | **`通过`** | R06 全部 4 项（A · P0、B · P1、C · P1、D · P1）及内部初审检出的 1×P0 + 12×P1 全部定向根治并经全新复审代理实证闭合：**`R-C06-D`（通过，0 P0 / 0 P1）**、**`R-C06-C-R2`（通过，0 P0 / 0 P1）**、**`R-C06-AB-R2`（通过，0 P0 / 0 P1）**，另已移除 `R-C06-AB-R2` 指出的无 CAS `clearDevPanelWallpaperPreview()` 导入与调用（`P2-R2-1`），并获整轮集成终审 **`R-C06-FINAL` 正式判通过（0 P0 / 0 P1 / 0 新增代码 P2）**；关联 R05-02/03/07/2B/2C 全量回归 0 退化。 |
| **3. 离线工具链（只读）** | **`PASS`** | 在 12 份本轮冻结改动快照（聚合 SHA-256 `48960c92c2230510bbd64ec92cb65a009529041a10188d2b84b62fdfd7618da1`）上实跑全部项目允许的纯只读检查退出码均为 `0`：<br>- `tsx --test tests/refactor/*.test.ts`：**259 / 259 PASS**（43 suites，0 fail / 0 skipped / 0 cancelled；较 C05 的 242 净增 17 项深度边界与真实抽取回归用例）；<br>- `tsc --noEmit --isolatedDeclarations`（等价 `pnpm type-check`）：**0 errors**；<br>- `astro check --noSync`（显式跳过同步）：**469 文件 0 errors / 0 warnings**（30 hints 全部在既有未改文件，本轮 12 文件 0 hint）；<br>- `biome check`（全部 12 份改动文件）：**0 errors / 0 warnings**；<br>- `git diff --check`（全部 12 份改动文件）：**0 空白告警**。 |
| **4. F13/C3 与实站三端** | **`BLOCKED / 未验`** | 本地 `127.0.0.1:4321` / `::1:4321` 全程未监听，未代启 `pnpm dev`；**整站五主题 × 亮暗 × 三端组合仍为 `0/30`**；Batch 3（`F13 / C3`）三端样式与工作区布局零代码改动。隔离 Chrome 159 组件级合成实测不抵扣实站 30 格验收。 |
| **5. 物理设备** | **`未验`** | iOS Safari / 独立 PWA、真实 `env(safe-area-inset-*)` 安全区、iPad 分屏、Android 软键盘 / IME 与物理媒体键均未实测。 |
| **6. 生产构建与业务联调** | **`未验`** | 遵守本地禁擅自构建与禁实仓同步/重置铁律，未在本地执行 `pnpm build`、`pnpm check`、生产 `/pagefind/pagefind.js`、真实图片编码器（`sharp`）、真实文件系统监听或真实聊天 WebSocket 网关与媒体链路联调。注：用户当轮明确授权提交推送主仓代码，推送到 `origin/main` 会触发远端 GitHub Actions（`.github/workflows/deploy.yml`），远端 CI 结果须另核实，不预签为已部署成功。 |
| **7. 工程发布放行线** | **`BLOCKED`（非 `RELEASE_PASS`）** | **离线代码整改（第 2、3 轨）已闭合可单独结案**；但因第 4–6 轨缺少运行态与实站 30 格必需证据，按 R06 第 6 节标准**工程发布裁决维持 `BLOCKED`，绝不签发 `RELEASE_PASS`**。 |

---

## 三、A–D 四项整改详情与修复前后实测对照

### A · P0：保留编辑时的基线和实际改过的字段
- **修改范围**：`src/components/controls/displaySettingsSave.ts`、`src/components/controls/DisplaySettingsIntegrated.svelte`、`tests/refactor/display-settings-save.test.ts`（零改动后端开发桥、物化脚本与 `astro.config.mjs`）。
- **核心架构改进**：
  1. 在 `displaySettingsSave.ts` 引入**字段级变换账本（`ChatTransformEditLedger`）**与**槽位选择账本（`ChatSlotSelectionLedger`）**：仅记录用户在可信服务器基线（`chatBaseline`）之上明确修改过的字段/槽位、首次修改时的远端基线原值与递增 `revision`；从 `localStorage` 恢复的无基线旧 `devItemTransforms` 严格降级为纯本地预览，绝不写回仓库配置。
  2. 统一三关卡基线对账：在「刷新最新配置」、「保存 200 OK（含 `merged: true`）后对剩余在途编辑对账」及「提交前 `getChatTransformLedgerBlockingIssues` / `getChatSlotSelectionBlockingIssues` 兜底比对」三处强制执行三路冲突检查，同字段或同槽两端改成不同值时保留本地草稿并明确拒绝覆盖，支持用户重调/重选确认或一键「采用远端最新值」；远端已删除条目支持「放弃已删除项草稿」或同槽重选脱困，不连累其余槽位。
  3. 仅清理已确认 `revision` 的字段与槽位编辑（在途拖动且 `keepEntryEvenIfEqualToBase: isSavingChatWallpapers` 保护拖回原基线值不跳回提交值）；`chatBaseline === null` 时禁用既有条目调参/选槽控件防静默丢改；`toggleActivePanelBlur()` 仅参考账本/基线权威 `blur`，绝不抄无基线旧 `localStorage`；保存 200 后未在途改选槽位逐槽回刷权威 `outcome.nextSelected[slot]` 防左栏回弹旧图。
- **修复前后实测对照**：
  - **Before（基线 `e574e365`）**：A 保存 `c1.scale=1.5`，B 仅调 `c1.opacity=0.55` → 409 → 刷新 → 重试保存成功，磁盘读回 **`c1.scale = 1`（被覆写）**；重载带无基线旧偏好 `c1.scale=1` 改另一栏保存，远端 `1.7` 被覆写回 `1`。
  - **After（离线实桥 + Chrome 159 真实编译 Svelte 5 组件）**：409 刷新重试后磁盘 **`c1.scale = 1.5, c1.opacity = 0.55`**；旧 `localStorage` 重载改左栏保存返回 `merged = false` 且磁盘 **`c1.scale = 1.7, l1.opacity = 0.6`**；同字段冲突、槽位选择冲突、在途 `merged: true` 并发冲突、远端删除脱困、基线未就绪锁控、`toggleActivePanelBlur` 保 `blur = 18`、在途切右栏不回弹左栏新图、在途拖回原基线值全部在单元测试与独立审查 `R-C06-AB-R2` Chrome 159 实测通过。

### B · P1：把显示中的预览、上传和清理绑定到同一份文件
- **修改范围**：`src/components/pages/chat/chatAppearance.ts`、`src/components/controls/displaySettingsSave.ts`、`src/components/controls/DisplaySettingsIntegrated.svelte`、`src/components/pages/chat/stores/chatTheme.svelte.ts`、`src/components/pages/chat/ChatWindow.svelte`、`src/components/pages/chat/window/ChatComposer.svelte`（仅 `handleInputBgDrop` 异常捕获）、`tests/refactor/display-settings-save.test.ts`。
- **核心架构改进**：
  1. IndexedDB 记录升级为 `version: 2`（同 store key 兼容无须升 DB 版本），生成唯一稳定 `previewId`；旧版无版本裸 `Blob` 兼容预览（`previewId: null`），保存读检时按 `legacy-unversioned` 拒绝并提示重选。
  2. `getDevPanelWallpaperBlobChecked(slot, expectedPreviewId)` 强制身份比对，读空、读错、无版本或 `preview-id-mismatch` 均 fail-closed 立即中止，彻底删除 `if (!payload) continue;` 跳过假成功路径；`blobToDataUrl` 纳入 `try/catch` 保留其他已上传成功槽位的暂留项；`PendingChatUploadState` 同时绑定 `uploadedPreviewIds` / `retryPreviewIds` 防跨图误复用。
  3. `clearDevPanelWallpaperPreviewChecked(slot, { expectedPreviewIds })` 在单个 `readwrite` 事务中先 `get` 校验 `previewId` 再条件 `delete`，不匹配则跳过保留新图；清理异常与登记成功严格分轨反馈（`cleanupWarnings` vs `ok: true`）。
  4. `DisplaySettingsIntegrated.svelte` 彻底移除运行时全槽回扫共享 IDB（仅 `onMount` 读轻量元信息 `loadDevPanelWallpaperPreviewMeta`），改由单槽事件增量同步 + CAS 跳过后 `dispatchLocalDevPreviewDismissed` 同步退出本页 `ChatThemeStore` 画布旧预览，并移除了对无 CAS `clearDevPanelWallpaperPreview()` 的导入与全部调用（`chatAppearance.ts` 保留兼容导出，全仓生产 0 调用）；聊天窗、左右侧栏与输入框三处拖放调用均补 `try/catch` 与用户错误通知。
- **修复前后实测对照**：
  - **Before（基线 `e574e365`）**：读空返回 `ok: true, postCount: 1, clearCount: 1, committedItems: 0`（假成功）；跨标签页同槽换图后 A 页上传并删除 B 页文件。
  - **After（Chrome 159 双同源标签页真实 IndexedDB + 真实编译组件）**：A 选 File A、B 选 File B → A 保存（或 A 先改他槽再保存）返回 `preview-id-mismatch`、`uploads = 0`（不传 B）、`saves = 0`、B 页 IDB 完好保留；A 点预设/无图片/清除预览/连点清除/重置背景均不删 B 页且不卡死；A 在途保存期间 B 换图保留 B 页且 A 退出旧图 A，本页自己在途换图 C 则三处完整保留 C；三处拖放在 `SecurityError`/`QuotaExceededError` 下 0 `unhandledrejection` 且 6/6 明确提示；多槽 `FileReader` 失败保留首槽上传暂留。

### C · P1：同房首登遇到账号旧稿时保留两份
- **修改范围**：`src/components/pages/chat/window/chatDraftScope.ts`、`src/components/pages/chat/stores/chatSession.svelte.ts`、`src/components/pages/chat/window/ChatComposer.svelte`、`tests/refactor/chat-draft-scope.test.ts`。
- **核心架构改进**：
  1. 沿用已登录账号现有房间草稿键 `chat_input_draft:u:<ownerKey>:<roomId>`（零新增匿名存储键、零跨账号键），无冲突仍输出原样 `{ version: 2, content, mentionEntities }`；同房首登遇到非等价账号旧稿时，通过 `writeScopedRoomDraftWithPreserved` 原子保存 `{ version: 2, content: A, mentionEntities, preservedDraft: S }`，并在会话恢复槽同步登记 `source: "saved-draft"` 条目（绝不覆盖同上下文较早的 `source: "anonymous"` 待恢复项 `D0`）。
  2. 持续输入 `A -> A'` 实时写入主字段并自动保全 `preservedDraft: S`（刷新或 `session.dispose()` 重载恢复双份）；进入编辑历史消息再取消/提交或编辑态点忽略均保住 `A'` 不复活已忽略 `S`；直接发送 `A`（或仅发附件）仅清空主字段，保留 `preservedDraft: S` 与恢复条（按钮自动切为「恢复到输入框」），仅发送等价 `S` 时一并清理且保 `D0`；主框、跨房或手机 `modal` / 平板 `center` / 桌面 `split` 线程框点忽略均按 `originRoomId` 调用 `clearScopedPreservedRoomDraft` 移除 `preservedDraft` 保留主字段 `A'`。
  3. 完整覆盖嵌套三/四稿（`{A1, S0} -> 登出 -> 匿名 A2 -> 重登`）、匿名仅有附件+空文本载入旧文字稿且保附件、文字相同但有效 `@mention` 不同 vs 清洗后等价、重复登录幂等与编辑态对照。
- **修复前后实测对照**：
  - **Before（基线 `e574e365`）**：同房已有 `账号既有旧稿`、匿名输入 `匿名当前输入` 后首登 → `localStorage` 被直写覆盖为 `匿名当前输入`，`recoverySize = 0`，旧稿永久丢失。
  - **After（36/36 单测 + 13/13 消费方回归 + `R-C06-C-R2` 真实组件函数抽取探针 Probe A–L）**：同房首登同时保留 `A'` 与 `S`（以及较早 `D0`）；继续打字刷新/离页重载、进编辑取消/提交、直接发 `A`、手机 `modal`/平板 `center` 线程点忽略、嵌套三/四稿、跨账号登出直切隔离、重复登录幂等全部实证通过。

### D · P1：保证同页评论的拦截标记活到整次点击结束
- **修改范围**：`src/components/widget/CommentsSidebar.svelte`、`tests/refactor/swup-visit-ownership.test.ts`（零改动 `selectionStore.ts`、`Waline.astro` 与 Swup 配置）。
- **核心架构改进**：
  1. 移除 `queueMicrotask` 提前清理，改为组件实例级 `tempNoSwupTimers = new Map<HTMLAnchorElement, ReturnType<typeof setTimeout>>()`：同页点击时仅对非外部持久标记的元素设置临时 `data-no-swup`，推迟至下一宏任务 `setTimeout(..., 0)` 释放（支持连点续期与句柄身份防旧回调误删），确保标记活过 `<astro-island>` → 监听器间 microtask checkpoint → `<html>`（Swup 4.9.2 + `delegate-it@6.4.0`）→ `document`（外部浮层点外关闭）的整次 DOM 派发。
  2. 修饰键（Ctrl/Meta/Shift/Alt/非左键）、跨页点击及 Swup 未提交窗口立即调用 `clearTempNoSwup(anchor)` 同步撤销未到期临时标记；外部预先存在的持久 `data-no-swup` 永不接管或误删；注册 `onDestroy(clearAllTempNoSwup)` 释放组件自有计时器与标记。
  3. 更新回归单测显式插入监听器间 `await Promise.resolve()` microtask checkpoint，经内存变异反证确认旧 `queueMicrotask` 实现会在新套件上 **4/26 实际失败**。
- **修复前后实测对照**：
  - **Before（基线 `e574e365`，Chrome 159 `isTrusted = true`）**：`/posts/demo/?page=2` 真实鼠标点击评论 → `local-scroll` 后 `hasNoSwup = false`，Swup 触发 `link:click` → `visit:start` → `page:view`，最终 URL 洗为 `/posts/demo/#comment-42`（`?page=2` 丢失）；无查询串 `/posts/demo/` 触发双定位 `link:anchor`。
  - **After（Chrome 159 真实编译组件 + 真实 `svelte@5.57.0` / `swup@4.9.2` / `delegate-it@6.4.0`，1280 / 820 / 390px 三视口）**：带查询串与不带查询串的真实鼠标点击（含 `<p>`/`<img>` 嵌套节点）及键盘 `Enter` 均只触发 **1 次本地定位、0 次 Swup 钩子**、保留 `?page=2#comment-42`、冒泡关闭外部浮层、宏任务后释放临时标记；跨页 SPA 与浏览器后退完整恢复 `/posts/demo/?page=2#comment-43`；修饰键、编码中文路径、快速双连点、外部持久标记与多实例卸载均实证通过。

---

## 四、C06 全程独立只读审查台账（全部全新 `Gemini Neon (XHigh)`，零复用、作者零自审）

| 序号 | 匿名审查代号 | 审查批次与受审文件数 | 被审作者 | 裁决 | 核心检出与复验轨迹 |
| :---: | :--- | :--- | :--- | :---: | :--- |
| 1 | `R-C06-D` | 组 2：D 项（2 文件） | 控件实施者 `Impl-D` | **`通过`** | **0 P0 / 0 P1 / 1 P2 + 1 范围外观察项**；Chrome 159 三视口（1280/820/390px）真实鼠标点击 + 键盘 Enter + 旧逻辑变异反证（4 fail）全部通过 |
| 2 | `R-C06-C` | 组 3：C 项初审（4 文件） | 聊天实施者 `Impl-C` | `需修复` | 真实生产源码抽取探针检出 4×P1（进编辑丢 A、发 A 双杀 S、线程弹窗/居中线程点忽略未落盘 A、续编刷新丢 A'）+ 2×P2 → 退回改用方案 A（兼容 `preservedDraft`） |
| 3 | `R-C06-AB` | 组 1：A+B 初审（4 文件） | 总负责人 | `需修复` | Chrome 159 真实编译组件 + 双标签真实 IDB 检出 1×P0（在途 `merged: true` 未对账静默覆写）+ 8×P1（A-2..A-6、B-1..B-3）+ 5×P2 → 退回总负责人逐项根治 |
| 4 | `R-C06-C-R2` | 组 3：C 项二轮复审（4 文件） | 聊天修复实施者 `Impl-C-R2` | **`通过`** | **0 P0 / 0 P1 / 3 P2**；36/36 单测 + 13/13 消费方 + 真实源码抽取探针 Probe A–L 全绿，4×P1 全部闭合 |
| 5 | `R-C06-AB-R2` | 组 1：A+B 二轮复审（7 文件） | 总负责人 | **`通过`** | **0 P0 / 0 P1 / 4 P2**；Chrome 159 真实编译组件 + 双标签真实 IDB + 真实桥接 15 项端到端用例全通，1×P0 + 8×P1 全部闭合；随后拔除 `P2-R2-1` 无 CAS 清理残留 |
| 6 | `R-C06-FINAL` | 整轮集成与终稿脱敏终审（12 代码测试 + 2 文档） | 全体实现者 + 总负责人 | **`通过`** | **代码与集成 0 P0 / 0 P1 / 0 新增代码 P2**；F15 脱敏与本地链接全通过，Chrome 159 真编译组件双标签 IDB 与 D 组三视口真 CDP 点击 0 异常全通；2 项纯文档一致性微调（`DOC-P2-1/2`）已同次吸收，工程发布线维持 `BLOCKED` |

---

## 五、本轮 12 份冻结代码与测试清单及 64 位 SHA-256 指纹

- **口径**：相对基线 `main@e574e365129f412dac66fca8bb6e6a417d650231` 的全部非文档、非同步影子代码与测试改动共 **12 份**（全为已跟踪修改，0 新增、0 删除），按仓库相对 POSIX 路径 ASCII 升序拼接 `<sha256>  <path>\n`（LF）计算聚合 SHA-256：
- **12 份代码/测试聚合 SHA-256**：`48960c92c2230510bbd64ec92cb65a009529041a10188d2b84b62fdfd7618da1`

```text
8a933a9f05605e98bc67d3f739d4046254236fe080ebe9cd3d6cf6a9a9052642  src/components/controls/DisplaySettingsIntegrated.svelte
fc1091d7703c6126784d7a375877d53a88a8837d477ef961a0f157263ee1bea6  src/components/controls/displaySettingsSave.ts
0320c1fed08bfc50816211b3b46af4edec4e7984f5f409003c6e2425808f3ad7  src/components/pages/chat/ChatWindow.svelte
2f7814c07798d67de993d12b64ddabec11a0c4ae572268c5de1c3aa8f95c087e  src/components/pages/chat/chatAppearance.ts
e63f0d3b14a44adf1e80c7ab1702c81eb4e7e52f81e1ab05a8098c497b62c7a2  src/components/pages/chat/stores/chatSession.svelte.ts
79fdba9dc149d4843e1e88106c9aec85870a56157eb4db2078c8a2ef49acadba  src/components/pages/chat/stores/chatTheme.svelte.ts
f5c1010c2bfc46037ea3424fdd6ef6470996769b2642afeef4f33e8faf01c485  src/components/pages/chat/window/ChatComposer.svelte
dae51902b38f00c0542b263b90994e3ec4db3eb17056087bbcb9f06919bf4447  src/components/pages/chat/window/chatDraftScope.ts
08e33d1ce1fde3a50a193c648d84e9fe4a72a382fd64ef191a64cfa2fe348e71  src/components/widget/CommentsSidebar.svelte
c8152624b423f631c2774e04efc0eafeaa7a8664abd33382b1c83a24af251d5c  tests/refactor/chat-draft-scope.test.ts
a93269f541513e0b717ec6f3c401ca7517ae5ce01bb86e0a812e4f96335f8b7a  tests/refactor/display-settings-save.test.ts
9e793cb67dd99446f5add92fb61f237ab5789c7da5089e160ee1cffa4249e9b9  tests/refactor/swup-visit-ownership.test.ts
```

---

## 六、剩余风险、非阻塞观察项、未验项与回退路径

1. **范围外既有相邻观察项（未越界修改，供后续排期）**：
   - `src/components/home-themes/macaron/MacaronRightRail.svelte:530–563` 的「最新评论」小纸条 `<a href>` 当前未绑定同页点击保留查询串拦截（非 R06 D 写锁范围，后续可抽取公共评论点击辅助供流萤与手账共享）。
2. **本轮留档非阻塞 P2 观察项**：
   - **A/B 组**：默认槽已删条目需点「放弃已删除项草稿」脱困（`P2-R2-2`）；跨页首入 `/chat/` 时常驻面板与新挂载 `ChatThemeStore` 的跨标签展示同步差异（不影响上传/清理安全，`P2-R2-3`）；基线获取失败时调参区角标文案与色相非冲突错误 3 秒自动清零等细节（`P2-R2-4`）。
   - **C 组**：嵌套三稿第 3 份仅会话内存保底不无限扩容单键 JSON（`P2-1`）；仅 `preservedDraft` 房间 0 附件与 1 附件重登的载入形态差异（`P2-2`）；键入成与 `S` 相同文本不发送而刷新时横幅仍显提示可手动忽略（`P2-3`）。
   - **D 组**：离线单测采用脚本抽取模型，真实 Svelte 5 编译由隔离 Chrome 159 三视口实测补齐（`P2-1`）。
   - **历史延续观察项**：物化/开发桥体量拆分（后续真正改该文件时按边界整理）及 C05 第六节其余非阻塞观察项维持不变。
3. **明确未验项（不得外推为通过）**：
   - 实站 `4321` 开发服务五主题 × 亮暗 × 三端 `0/30` 组合及 Batch 3（`F13 / C3`）布局改造；
   - 物理移动设备（iOS Safari / PWA standalone / 安全区 / iPad 分屏 / Android 软键盘与输入法 / 物理媒体键）；
   - 本地生产静态构建（`pnpm build`）、生产 `/pagefind/pagefind.js` 索引、真实图片编码器（`sharp`）、真实文件系统并发锁/监听、真实 Matrix 聊天网关与三源音频联调。
4. **分批最小回退路径（基线 `main@e574e365`）**：
   - **B → A 逆序回退**：先退回 `chatAppearance.ts` / `ChatWindow.svelte` / `chatTheme.svelte.ts` / `ChatComposer.svelte`（仅 L2024 拖放捕获）的预览身份与 CAS 清理，再退回 `displaySettingsSave.ts` / `DisplaySettingsIntegrated.svelte` 的字段与槽位账本；兼容旧无版本记录预览。
   - **C 独立回退**：退回 `chatDraftScope.ts` / `ChatComposer.svelte` / `chatSession.svelte.ts` 中 C06 改动，保留 `tests/refactor/chat-draft-scope.test.ts` 新增失败用例。
   - **D 独立回退**：退回 `CommentsSidebar.svelte` 宏任务释放逻辑，保留 `tests/refactor/swup-visit-ownership.test.ts` 新增失败用例。
   - 所有回退严禁触碰本地同步影子与相邻私有内容仓。
