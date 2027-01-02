# BLOG-ARCH-C-C05 整站架构整改交付与独立审查总报

> **任务回执编号**：`BLOG-ARCH-C-C05`（对应 Codex R05 独立终审整改，接续 `C01` / `C02` / `C03` / `C04`）
> **总负责人**：总负责人（Antigravity Chief Architect）
> **源码基线提交**：`main@187db9d15d60ce7df45abbb866d7541a5ec3c726`
> **当前主仓 `HEAD`**：`main@a9ade63c7bdce1a755f37f95d632a65c2132f056`（相对 `187db9d1` 仅新增 R05 交接文档 `docs/site-audit-codex-187db9d1-r05-handoff.md`，**0 代码漂移**；`STAGED_COUNT=0`，全部代码与文档改动均停靠本地工作区，未暂存、未提交、未推送、未部署）
> **相邻私有内容仓状态**：未改动（`CONTENT_DIRTY_COUNT=0`，全程零修改、零同步、零重置，不在本次公开交付范围内）
> **本地交付与运行边界**：本轮仅在本地交付冻结候选，未执行 `git add` / `git commit` / `git push` / 部署 / `pnpm build` / `pnpm check` / `pnpm lint` / `pnpm format` / 实仓 `content:sync` / `content:reset`，未启停本地 `pnpm dev`（`Port4321Listening=False`），零触碰 189 项（`-uall` 展开 543 文件）本地同步影子与 Batch 3（`F13 / C3`）布局及聊天视口 CSS。**离线静态与单测闭环绝不等同运行态或发布放行；Batch 3（`F13 / C3`）、隔离 Chrome 30 格实测、物理真机、实仓双仓与生产构建均维持 `BLOCKED / 未验`，工程发布结论严格为 `BLOCKED`（非 `RELEASE_PASS`）。**
> **保留原件的 R05 外部审计证据（64 位 SHA-256 校验一致，零改动）**：
> - [`docs/site-audit-codex-187db9d1-r05.md`](site-audit-codex-187db9d1-r05.md) — `57dbc79078ed392791d87509b2fbda95c758a4d8b1f3ef80ba4cf61fe78c1d45`
> - [`docs/site-audit-codex-187db9d1-r05-remediation.md`](site-audit-codex-187db9d1-r05-remediation.md) — `d55a2908d441ac781e84d1d0277572a6532d4f3407c27a3182378d0aae297de3`
> **F15 脱敏与隐私声明**：本总报、独立交接文档 [`docs/site-audit-codex-187db9d1-r06-handoff.md`](site-audit-codex-187db9d1-r06-handoff.md) 与同期更新的 [`docs/site-refactor-status.md`](site-refactor-status.md) 面向公开主仓 `main`，严格仅使用仓库相对 POSIX 路径、匿名审查代号（`R-C05-*`）、提交哈希与 64 位 SHA-256 摘要；**不含任何本机绝对路径、用户目录、内部会话 ID / UUID、私密配置、凭据或聊天正文**。

---

## 一、七轨分离裁决（严禁将离线通过等同为运行态或发布放行）

本报告严格区分架构设计、代码实现、离线自动化校验、隔离浏览器三端实测、物理真机、生产构建与工程发布结论：

| 验证轨道 | 当前判定 | 确切依据、范围与阻塞原因 |
| :--- | :---: | :--- |
| **1. 架构设计与排他写锁（`c05.1` + `E-1`～`E-8` + `P1-1`～`P1-5`）** | **`有条件通过`** | 经全新独立只读审查 `R-C05-DES`（`需修复`，1 P0 / 7 P1 / 2 P2）→ 修订吸收 `E-1`～`E-8` 与 `P2-1/2` → 全新 `R-C05-DES-V2` 判 **`有条件通过`**（0 P0），其绑定的 5 条硬实施条件（`P1-1`～`P1-5`）与 5 条硬化项（`P2-1`～`P2-5`）全部落入后续代码批次并逐批复验闭合。 |
| **2. 代码实现与跨模块集成（R05-01～07 + 2B 测试纠偏 + 2C 浮层解耦）** | **`有条件通过`** | 全部 6 个代码批次（Batch 1A / 1B / 2A-History / 2A-Search / 2B / 2C）均经全新最高阶独立只读审查代理（`Gemini Neon (XHigh)`，零复用、作者零自审）逐批复验至 **`通过` / `有条件通过`**（**0 P0 / 0 P1**）；全站 46 份冻结候选跨模块集成审查 `R-C05-INT` 判 **`有条件通过`**（**0 P0 / 0 P1 / 3 非阻塞 P2**），终稿交付与脱敏审查 `R-C05-FINAL` 判 **`有条件通过`**（**0 P0 / 0 P1 / 3 项纯文档 P2 微调已吸收 / 0 新增代码级发现**）。Batch 3（`F13 / C3`）未实施。 |
| **3. 离线只读自动化与静态检查** | **`通过`** | 在最终冻结 46 份候选快照上，总负责人与 `R-C05-INT` 分别独立实跑全部项目允许的纯只读检查均退出码 `0`：<br>- `pnpm test:refactor`：**242 / 242 通过**（41 个测试套件，0 失败，0 跳过；较 C04 的 214 增 28 项核心边界与前后端联调测试）；<br>- `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`）：**0 errors**；<br>- `astro check`（纯只读调用，跳过 `precheck` 同步）：**469 文件 0 errors / 0 warnings**（30 hints 全部在既有未改动历史文件，46 份候选 `0 errors / 0 warnings / 0 hints`）；<br>- `biome check`（全部 44 份非 `.astro` 候选代码与测试文件）：**0 errors / 0 warnings**；<br>- `git diff --check`（44 份已跟踪修改候选）+ 2 份新增文件空白检查：**0 告警**；<br>- 另经多轮独立审查代理在真实 `swup@4.9.2`、`delegate-it@6.4.0`、`svelte@5.57.0`、`sharp` 及 `os.tmpdir()` 隔离双仓与临时 Git 仓执行 30+ 组越界反例探针实证闭合。 |
| **4. 隔离后台 Chrome 三端实测与 Batch 3（`F13 / C3`）** | **`BLOCKED / 未验`** | 只读检测本地 `127.0.0.1:4321` 与 `::1:4321` 均未监听（`Port4321Listening=False`），严格遵守不擅自启停 `pnpm dev`、不触发 `predev` 同步的铁律。**桌面 / 平板 / 手机三端 0/30 组合实测**，Batch 3（`F13 / C3` 聊天工作区外框与安全区、紧凑态 23+1 处 CSS/JS 迁移、48rem/80rem 容器降档、手机 16px 根字号、1280px 栏宽、吸附测量与长文换肤帧率）未改动任何样式代码、保持明确 `BLOCKED`。 |
| **5. 物理真机验证** | **`未验`** | iOS Safari / PWA standalone、真实 `env(safe-area-inset-*)` 安全区、iPad 分屏、Android 软键盘 / IME 与物理媒体键均为 `未验`。 |
| **6. 生产静态构建与真实双仓 / 开发服联调** | **`未验`** | 遵守禁止擅自构建与禁止在实仓运行同步/重置的规则，未执行 `pnpm build`、`pnpm check`、真实双仓 `sync`/`reset`/watcher、`astro dev` 真实进程 HTTP 联调、生产 `/pagefind/pagefind.js` 全文索引、真实跨进程 OS 锁并发及聊天室真实 WebSocket 网关验证。 |
| **7. 工程发布放行结论** | **`BLOCKED`（不可放行 / 非 `RELEASE_PASS`）** | 已消除 Codex R05 全部 7 项阻断缺陷（R05-01～R05-07）及 2 项随批项（2B 测试可证伪性、2C 浮层宿主解耦）的可离线证伪代码根因（0 未决 P0/P1）；因 Batch 3（`F13 / C3`）及第 4–6 轨缺少必要运行环境与授权证据，**工程发布严格维持 `BLOCKED`，绝不签发 `RELEASE_PASS`**，现冻结本地候选等待 Codex R06 独立终审。 |

---

## 二、基线版本、工作区严格分层与零越界声明

### 2.1 起点核对与当前边界（零漂移、零暂存、零触碰内容仓与原件）
- **起点基线验证**：接手 C05 时先只读确认主仓 `HEAD` 为 `a9ade63c7bdce1a755f37f95d632a65c2132f056`（仅新增 R05 交接文档）、`STAGED_COUNT=0`、C04 的 40 份本地候选聚合 SHA-256 精确匹配 `4098510350e00cda75dd8c80b7c420667070cc568d105673c12cee7eba6db27b`（40/40 匹配、0 漂移）、R05 两份原件完整匹配预期指纹。
- **终态双仓边界**：主仓 `HEAD` 保持 `a9ade63c7bdce1a755f37f95d632a65c2132f056`（`STAGED_COUNT=0`），相邻私有内容仓保持 `CONTENT_DIRTY_COUNT=0`（零修改），R04 与 R05 外部原件均零改动。

### 2.2 主仓本地未提交工作区分层统计
1. **C05 冻结代码与测试候选集（共 46 份 = C04 40 份基线 + C05 新增触及 4 份已跟踪文件 + 2 份新增未跟踪文件）**：
   - 44 份 `[ M]` 已跟踪文件修改（相对 C04 40 份新增触及：`astro.config.mjs`、`src/components/controls/DisplaySettingsIntegrated.svelte`、`tests/refactor/architecture-guard.test.ts`、`tests/refactor/coordinator-handles.test.ts`）；
   - 2 份 `[??]` 新增未跟踪文件：`src/components/controls/displaySettingsSave.ts`、`tests/refactor/display-settings-save.test.ts`；
   - 完整 46 份逐文件 64 位 SHA-256 见第 7 节，可复算聚合 SHA-256 为 **`16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac`**。
   - **零修改**任何 Batch 3（`F13 / C3`）样式文件、`src/layouts/Layout.astro` 与 `src/utils/swup-scroll-transition.ts`。
2. **C05 公开文档交付（3 份，不纳入 46 份代码/测试聚合指纹）**：
   - `docs/site-audit-antigravity-187db9d1-c05.md`（本总报）
   - `docs/site-audit-codex-187db9d1-r06-handoff.md`（独立 R06 交接文档）
   - `docs/site-refactor-status.md`（同步更新当前交接并追加第五轮 C05 台账，完整保留 R01–R39、C03、C04 历史记录）
3. **保留原件的既有审计文档（4 份，零改动）**：`docs/site-audit-codex-187db9d1-r04.md`、`docs/site-audit-antigravity-187db9d1-c04.md`、`docs/site-audit-codex-187db9d1-r05.md`、`docs/site-audit-codex-187db9d1-r05-remediation.md`（均零改动）。
4. **本地同步影子（常规 `git status --porcelain` 折叠显示 189 项：`public/` 82、`src/config/` 26、`src/content/` 81；`git status -uall` 展开为 543 个文件，C05 全程零触碰、零清理）**。

---

## 三、R05-01～R05-07 与随批项逐项整改闭环台账

> 证据等级说明：`[L1 离线生产源码/状态机/真实依赖与隔离沙箱实证]` 表示生产函数、真实临时 Git/文件系统沙箱或真实 `swup@4.9.2` / `delegate-it@6.4.0` / `svelte@5.57.0` / `sharp` 已直接执行并证伪旧反例；`[L0 BLOCKED/未验]` 表示缺少运行环境/权限未实施或未实测。**任何 `[L1]` 项均不得外推替代隔离 Chrome、物理真机、真实双仓或生产构建验证。**

### R05-01（P0）：旧设置页仍会覆盖先前已经保存成功的配置
- **根因与架构取舍**：旧实现缺少客户端基线版本校验与无旁路三路合并：壁纸色相保存将历史 `localStorage["wallpaperHuePresets"]` 全量回传覆盖 `backgroundWallpaper.ts`，超时后甚至伪报“已保存至本地缓存”；聊天壁纸目录缺少 `GET` 版本接口且以打包期静态目录整份覆盖 `chatConfig.ts`；在初版实现中，独立审查 `R-C05-B1B` 进一步抓出前端合并保存或 409 刷新后未同步未改动槽位 `selectedWallpapers` 导致二次保存静默抹除他方 `defaults[slot]` 的深层缺口（`P0-1`）。
- **根治方案**：
  - **后端版本闸门与严格三路合并**（`scripts/dev-content-bridge.ts` + `astro.config.mjs`）：
    - `readWallpaperHuePresetsFromContentSource()` 与新增 `readChatWallpapersFromContentSource()` 保持同步签名，返回原始文件 `Buffer` 64 位 SHA-256 `version`（后者兼容尚无 `wallpapers` 属性的 `chatConfig.ts`，且遇符号链接配置目录直接返 `409 symlink-not-supported` 不静默回落主仓模板）；
    - `astro.config.mjs` 开放 `GET /api/chat-wallpapers[/]`，5 条开发 API 路由透传 `version` / `baseVersion` / `basePresets` / `baseWallpapers` / `merged` / 全部 409 诊断字段，并统一修复 IPv6 回环 `Origin: http://[::1]:4321` 白名单；
    - 严格保持 **400 `invalid-params` 优先 → 409 `missing-base-version` 其次（零未版本化旁路）**；
    - 色相三路合并使用 `Object.hasOwn(currentPresets, k)` 免疫原型链键名（如 `toString`）；
    - 聊天壁纸严格 fail-closed 拒绝非法 `slot`（绝不静默改 `"center"`）、空或重复 `item.id`、悬空或错槽 `defaults[slot]`（绝不静默清空 `""`），按稳定 `item.id` + `defaultOpacity` + 4 槽 `defaults` 执行三路合并并在合并后二次拦截悬空目标。
  - **前端基线锁定、差量提交与权威回刷**（新增 `src/components/controls/displaySettingsSave.ts` + `src/components/controls/DisplaySettingsIntegrated.svelte`）：
    - `onMount` 与用户显式点“刷新最新配置”拉取版本基线，**严禁保存入口现场懒拉基线再写**；色相仅提交当前目标壁纸别名键差量 + 缺失别名键显式 `null`，仅 200 OK 后才写 `localStorage` 与 `setHue(targetHue)`，超时/网络异常与 409 均诚实提示并显示刷新按钮（`hueNeedsRefresh` / `chatNeedsRefresh`）；
    - 聊天壁纸以 `dirtySelectedSlots` 追踪本会话显式改动槽位，未触碰槽位严格继承服务器权威 `baseline.wallpapers.defaults[slot]`，200 OK（含 `merged: true`）以服务端权威 `authoritativeSelected: Record<ChatPanelSlot, string>` 全量回刷（同步消除 `TS2322`），409 刷新通过 `reconcileSelectedWallpapersOnRefresh` 对齐未改动槽位、保留未提交编辑并提醒远程已删壁纸 ID；引入 `chatPendingEpoch`、`isClearingOwnCommittedPreview` 与保存/刷新互斥禁用保护在途并发。
- **审查与验证轨迹** `[L1]`：总负责人独占 Batch 1B（前后端 6 文件）→ `R-C05-B1B`（`需修复`，检出前端 `P0-1` / `P1-1` / `P1-2` 与 3 P2）→ 定向根治 → **`R-C05-B1B-R2`（`有条件通过`，0 P0 / 0 P1 / 4 P2）** → **`R-C05-INT` 探针 1 端到端全链路实证闭合**（`display-settings-save.test.ts` 6/6 + `content-sync-boundary.test.ts` 36/36 + `astro check` 0 错 0 警告）。
- **未验项与最小回退**：真实 `astro dev` HTTP 进程与真实浏览器双标签页操作未验；回退可成组还原 Batch 1B 6 文件（严禁回退为无版本校验覆盖版并视作通过）。

### R05-02（P1）：暂存重命名只保护新路径，遗漏旧路径
- **根因与架构取舍**：`scripts/content-materialization.ts` 原 `git diff --cached --name-only` 默认开启重命名检测且受用户仓库 `diff.renames=copies` / `core.quotepath=true` 影响，仅返回新路径，导致首次接管、单路径监听与 `reset` 可能在旧路径重建已移走文件或触发路径转义/空格截断。
- **根治方案**：在 `scripts/content-materialization.ts` 抽出唯一 `parseGitNulPaths(raw)`（禁止 `.trim()`，保前导空格与非 ASCII 字符），全量 Git 路径读路径统一加 `-c core.quotepath=false -c diff.renames=false --no-renames -z`，并移除 `unborn HEAD` 分支吞掉损坏 `.git/index` 错误的 `catch`（统一 fail-closed 上抛保留现场）。
- **审查与验证轨迹** `[L1]`：`Impl-A` 独占 Batch 1A → `R-C05-B1A`（R05-02 通过）→ **`R-C05-B1A-R2`（`通过`，0 P0 / 0 P1）** → `R-C05-INT` 探针 1 在真实临时 Git 仓（开启 `diff.renames=copies` + `core.quotepath=true`、含双前导空格与中文跨目录 `git mv`）复验双端拦截与不重建旧路径通过。
- **未验项与最小回退**：真实双仓大型索引未验；回退同 Batch 1A。

### R05-03（P1）：不支持硬链接时的回退锁发布，仍会与显式恢复交错
- **根因与架构取舍**：在不支持硬链接且允许删除已打开文件的文件系统上，`openSync(op.lock, "wx")` 创建 0 字节文件到写完负载间存在短暂空文件窗口，若并发调用 `recoverStaleOperationLock({ mode: "corrupt-confirmed", expectedSha256: SHA256("") })` 可能删除正在发布的新锁导致双活跃写者；初审 `R-C05-B1A` 的独立探针 1b 进一步发现外层加门后若 `recoverStaleOperationLock` 遭 `SIGKILL` 同时遗留 `op.lock.reclaim.gate` 与 `op.lock.reclaim`，`recoverStaleReclaimLock` 会被门阻死并输出自指死循环指引（`P1-01`）。
- **根治方案**：
  - 引入单系统调用原子目录互斥门 `op.lock.reclaim.gate`（`fs.mkdirSync(gatePath)` + `owner.json`，绝不由任何普通或恢复路径自动删除）：正常硬链接路径保持 0 窗口零触碰门；硬链接回退发布路径与 `recoverStaleOperationLock` / `recoverStaleReclaimLock` 均先独占获取 `gatePath`（回退遇门忙直接返回独立 `lockState: "reclaim-busy"`，并在写完 `op.lock` 后执行二次路径身份核验；`recoverStaleReclaimLock` 补齐 `secondCheck`）；
  - 新增显式人工确认导出函数 `recoverStaleReclaimGate(repoRoot, manifestPath, target, options)`（支持 `dead-pid` / `corrupt-confirmed` / `empty-gate-confirmed` 三模式，拒绝符号链接、活跃 PID 与未知文件/子目录，带 `beforeUnlinkGateImpl` + `secondCheck`，仅 `unlinkSync(owner.json)` + `rmdirSync(gatePath)` 绝不递归删除）；
  - 更新 `buildReclaimLockedFailure` / `formatOperationLockDiagnosticLines` 彻底消除自指死循环，清晰提示两步人工确认顺序（先 `recoverStaleReclaimGate` 再 `recoverStaleReclaimLock`）。
- **审查与验证轨迹** `[L1]`：`Impl-A` 独占 Batch 1A → `R-C05-B1A`（检出 `P1-01` + 2 P2）→ 修复并补 `SIGKILL` 双残留闭环单测 → **`R-C05-B1A-R2`（`通过`，0 P0 / 0 P1 / 1 非阻塞 P2，正式放行写锁移交 Batch 1B）** → `R-C05-INT` 探针 4 复验 0 字节窗口阻断与三步人工恢复通过。
- **未验项与最小回退**：真实非硬链接 POSIX NFS/FUSE/exFAT 内核级多进程并发未验（仅合成 `ENOSYS`/`EXDEV` 验证）；回退同 Batch 1A。

### R05-04（P1）：壁纸上传成功和配置登记之间缺少恢复点，遇中段安装失败后难以连续重试
- **根因与架构取舍**：前端上传 200 后即清除本地预览，若随后 `/api/chat-wallpapers/` 遇 409 或同步安装遇 `EBUSY` 会丢失已上传项或造出重复孤儿图；后端单路径同步在目标安装 `EBUSY` 后未能区分“无变化/安全归还”与“冲突残留”，常将 WAL 滞留 `in-progress` 阻断立即重试。
- **根治方案**：
  - **物化底座**（`scripts/content-materialization.ts`）：新增 `destInstallOptions` 精确透传至目标 `installExclusive`，修复 `executeProtectedCopy` / `executeProtectedRemove` / `executeProtectedRestore` 在 `sha256File(activePreimage)` 抛错时即时归还前像；严格区分 `diskUnchanged`（新建文件无残留、无暂存、HEAD 未变、空目录已净删）与 `diskRestoredCleanly`（既有文件字节原样归还验证一致），仅在证明安全时自动回滚 WAL 至 `committed`（否则保守留 `in-progress` 提示对账）；
  - **开发桥连续重试**（`scripts/dev-content-bridge.ts`）：`uploadChatWallpaperToContentSource` 支持严格校验的 `retryUploadId`（`/^[a-z0-9_-]{1,128}$/` 且必须 `${slot}-` 开头），仅对无软链普通文件且 `sha256File === expectedHash` 的已有图片安全复用（篡改一律 409），区分 `mainNewlyInstalled` vs `mainReused` 防缩略图失败误删已物化主图，主/缩略图同步失败均回传 `retryUploadId`；`chatConfig.ts` 目标 `EBUSY` 后原 `baseVersion + baseWallpapers` 连续重试经三路合并幂等收敛（且中途外部修改严格 409 拦截）；
  - **前端上传暂留**（`displaySettingsSave.ts` + `DisplaySettingsIntegrated.svelte`）：按槽暂留 `pendingUploadedItems[slot]` 与 `pendingRetryUploadIds[slot]`，仅在配置保存 200 OK 后才清理预览，409 后二次调滑块重试叠加最新参数并按 `id` 去重，重选/拖放/切预设/清除预览/重置背景时同步清空对应槽位暂留。
- **审查与验证轨迹** `[L1]`：Batch 1A（`R-C05-B1A-R2` 通过）+ Batch 1B（`R-C05-B1B-R2` 有条件通过）+ `R-C05-INT` 探针 1 全链路双 `EBUSY` 连续重试实证 0 孤儿图、0 重复上传、三方 SHA-256 收敛一致。
- **未验项与最小回退**：真实 `sharp` 进程 + 真实 IndexedDB 预览清理未在浏览器实测；回退按 Batch 1B → Batch 1A 逆序。

### R05-05（P1）：先匿名切换房间或关闭线程，再登录时会丢失原先输入
- **根因与架构取舍**：`chatDraftScope.ts` 与 `ChatComposer.svelte` 仅在登录瞬间暂存当前匿名框内容，匿名态下切换房间或关闭线程抽屉卸载时会直接丢弃未发草稿；且 `chatSession.svelte.ts:323` 与 `ChatComposer.svelte` 4 处 `!activeUserKey` 硬阻断了匿名态恢复条。
- **根治方案**：
  - `chatDraftScope.ts`：允许 `createAnonymousRecoveryStore()` 使用 `sessionOwnerKey: ""` 纯内存暂存（0 Web Storage、0 附件），新增 `claimAnonymousEntriesForOwner(nextOwnerKey)` 供首个登录账号认领，登出/切号 `clearForOwner` 同步清空原账号与 `""` 槽（零跨账号泄漏）；`resolveComposerAnonymousRecoveryBanner` 同时支持匿名与登录态精确匹配，并顺手闭合 `B2B-B-R2 P2-1`（分栏挂线程框时仅 `!activeThreadComposerContext` 才降级匹配 `fallbackActiveThreadCandidates`）；
  - `chatSession.svelte.ts` 与 `ChatComposer.svelte`：新增 `isDisposed` 标记（`dispose()` 置位并清空含 `""` 在内的恢复槽），在匿名 `scope-switch` 与线程卸载守卫（`isThreadMode && lastComposerScope !== null && !lastComposerScope.ownerKey && !activeUserKey && !session.isDisposed && !editingMessage && !hadEditingInScope`）中暂存非空文本（含 `inputText`/`inputMentionEntities` 回退），4 类登录/初载分支统一认领 `""` 槽，解除 4 处 `!activeUserKey` 阻断并按登录/匿名区分文案。
- **审查与验证轨迹** `[L1]`：`Impl-B` 独占 Batch 2B → **`R-C05-B2B`（`有条件通过`，0 P0 / 0 P1 / 1 非阻塞 P2）** → `R-C05-INT` 探针 3 复验匿名双暂存 → 反向 Matrix 别名单条提示 → 首登认领 → UTF-16 `@mention` 追加 → 登出清 `""` → `dispose()` 阻回填全部闭合。
- **未验项与最小回退**：真实浏览器分栏双框与真机键盘未验；回退可独立还原 Batch 2B 5 文件。

### R05-06（P1）：评论登录回调在等待期间仍会把 `?token=` 留在前一条历史记录里
- **根因与架构取舍**：`Waline.astro` 原在 `await fetch("/api/token")` 之后才剥离 `?token=`，等待期间若用户点击锚点或侧栏评论，敏感参数会固化在前一条历史记录中；且 `selectionStore.ts` 的 `pushCommittedPageHash` 缺少 `window.location.search === getCommittedSearch()` 对称守卫；独立审查 `R-C05-B2A-HIST` 与 `R-C05-B2A-HIST-R2` 先后抓出 `fetch` 同步抛错中毒全局 Promise 槽、快 `fetch` + 慢 Swup 回滚提前清空 `__walinePendingStripToken`、以及真实 `swup@4.9.2` + `delegate-it@6.4.0` 不检查 `defaultPrevented` 导致同页评论点击冒泡被 Swup 劫持等深层隐患。
- **根治方案**：
  - `src/core/selectionStore.ts`：`pushCommittedPageHash` 补齐 `window.location.search !== getCommittedSearch()` 守卫；`syncSwupLocationAfterHistoryUpdate` 兼容鸭子类型 `swup.location` 并以独立 `try/catch` 隔离只读/冻结镜像异常；
  - `src/components/comment/Waline.astro`：`consumeUrlWalineToken()` 去掉外层 `async` 使并发重入返回严格相同 Promise 引用（挂 `window.__walineTokenConsumePromise` / `PageId`、`onContentReplace` 跨闭包清零、`settled` 守卫防 `fetch` 同步抛错中毒槽位）；在首个 `await fetch` 前同步执行 `stripUrlWalineToken`（协调器存在时严格服从 `__lengxiReplaceCommittedUrl`，不降级裸写）；未提交窗口挂载 `window.__walinePendingStripToken` 并在 `finally` 保留 `stillPendingOnSamePage` 交由 `lengxi:swup-visit-rollback` 微任务精准补清；`showReplyTargets` 与 `jumpToReplyTarget` 标记 `data-no-swup` 并透传 `expectedPageInstanceId`；
  - `src/components/widget/CommentsSidebar.svelte`：同页判定改读 `getCommittedPathname()` + `!isSwupVisitUncommitted()` + 透传 `expectedPageInstanceId`，同页分支同步临时标记 `data-no-swup` 并在 `queueMicrotask` 恢复，既 100% 阻止 Swup 4.9.2 冒泡劫持，又完整保留向 `document` 冒泡关闭外部浮层与后续跨页 SPA 跳转。
- **审查与验证轨迹** `[L1]`：总负责人独占 Batch 2A-History → `R-C05-B2A-HIST`（1 P1 + 4 P2）→ `R-C05-B2A-HIST-R2`（2 P1 + 2 P2，含真实 `swup@4.9.2` 证伪）→ 修复并补齐运行期单测 → **`R-C05-B2A-HIST-R3`（`有条件通过`，0 P0 / 0 P1 / 1 非阻塞 P2）** → `R-C05-INT` 探针 2 实证真实 Swup 4.9.2 冒泡 + 外部关浮层 + 回滚补清全闭合。
- **未验项与最小回退**：真实浏览器前进/后退堆栈、BFCache 与真实 Waline OAuth 回调未验；回退可独立还原 Batch 2A-History 4 文件。

### R05-07（P1）：桌面和移动端切换搜索入口时，慢请求仍可能覆盖当前关键词的结果
- **根因与架构取舍**：`Search.svelte` 桌面与移动双 `<input>` 共享一个 `pagefind-client.ts` 控制器，旧实现仅按关键词字符串判重、无入口归属仲裁，导致桌面慢查返回覆盖移动端结果、切入口命中缓存时未废止异源在途请求、或在加载态卡死；初审 `R-C05-B2A-SEARCH` 进一步抓出 `handlePanelOpen()` 对 `searchError` 一刀切早退致跨入口泄漏桌面错误，以及面板保持打开跨越 `1024px` 断点时 `activeInputMode` 与 `handleRetry()` 滞留隐藏入口。
- **根治方案**：
  - `src/utils/pagefind-client.ts`：新增向后兼容的 `getActiveSource?: () => string`（默认 `"default"`），记录 `inflightSource` / `pendingDebounceSource` / `pendingLoadSource`；`syncCurrentKeyword()` 对空词废止防抖/在途/待载并清 `hasPendingQueryAfterLoad`（`P2-4`），对就绪态命中缓存但存在异源未决任务时递增 `searchRequestId` 废止旧任务并复位加载态同时保留缓存结果；双层落地守卫（含 `item.data()` 展开期）在关键词或来源漂移时绝不覆写结果并复位 `isSearching: false`；`retry()` 空词同步 `clearPendingLoad()`；
  - `src/components/controls/Search.svelte`：传入 `getActiveSource: () => activeInputMode`；`handlePanelOpen()` 尊重焦点优先（`mobileInputEl` → `desktopInputEl` → `isDesktopViewportActive()`）并拆分 `loadStatus === "error"` 与同入口非空 `searchError` 早退，确保跨入口或空词打开必调 `syncCurrentKeyword()` 干净清错；新增 `isMobileViewportActive()` 与 `resize` 监听 `handleViewportBreakpointSync()`（卸载对称移除）及焦/可见性优先的 `handleRetry()` 归属判定。
- **审查与验证轨迹** `[L1]`：`Impl-Search` 独占 Batch 2A-Search → `R-C05-B2A-SEARCH`（2 P1 + 2 P2）→ 修复 → **`R-C05-B2A-SEARCH-R2`（`有条件通过`，0 P0 / 0 P1 / 1 非阻塞 P2）** → `R-C05-INT` 探针 3 复验跨入口与 `1024px` 断点清错全闭合。
- **未验项与最小回退**：真实浏览器跨 `1024px` 拖拽、中文 IME 与生产 `/pagefind/pagefind.js` 索引未验；回退可独立还原 Batch 2A-Search 3 文件。

### 随批项 2B（测试有效性纠偏）与 2C（浮层 P2 解耦 + `INT-R2 P2-02`）
- **2B 测试可证伪性纠偏**（`tests/refactor/c2b2-chat-consumers.test.ts`）：修复 C04 遗留 `INT-R2 P2-01`（原引用不存在的 `nonChatEnv.mockDoc` 且未设 `setCommittedPathname` 导致断言短路），补齐真实 `mockDoc`、`setCommittedPathname("/posts/hello/?msg=keep-me")`、正向可证伪对照与内存剥除 `/chat` 路由守卫反向证伪对照，经 `R-C05-B2B` 与 `R-C05-INT` 独立确认闭环 `[L1]`。
- **2C 浮层 P2 解耦与所有权隔离**（`src/core/overlayCoordinator.ts`、`src/layouts/siteHostAdapter.ts`、`src/core/siteOverlayState.svelte.ts`、`src/components/layout/SiteOverlayHost.svelte` 及 3 份核心/守卫测试）：
  - 移除 `src/core/overlayCoordinator.ts` 中 `#chat-modal-layer` / `[data-chat-modal-*]` / `.fancybox__container` DOM 选择器并迁至 `siteHostAdapter.ts` (`detectHostBlockingModal`)，以 `architecture-guard.test.ts` 静态锁死；`registerHostBlockingModalDetector` 挂 `globalThis[Symbol.for("lengxi.hostBlockingModalDetector.v1")]`，采用每次注册独立 entry 令牌 + 一次性 `cleaned` 守卫（闭合 `R-C05-B2C P2-1`）；`hasActiveBlockingModal` 对宿主探测器与 `dialog:modal` / `dialog[open]` 做三段独立 `try/catch` 异常隔离（闭合 `R-C05-B2C P1-1`）；
  - `siteHostAdapter.ts` 的 `safeApplyCoordinatorInert` 仅当 `effectiveInert && !el.inert` 时接管并入 `coordinatorInertedNodes`，绝不误清外部原有 `inert = true`；
  - `siteOverlayState.svelte.ts` 按句柄实例维护 `ownsInlineOverflow` 与原内联 `overflow`（含 `!important`、单轴 `overflow-x`/`overflow-y` 及无 CSSOM 的 mock DOM `P2-5`），遇外部已有 `overflow: hidden` 不抢占不回写锁滚（闭合 `R-C05-B2C P2-2`），`resetDocumentScrollLocks()` 彻底移除无条件清零；
  - `SiteOverlayHost.svelte` 的 `onOpenColorMode` `tick()` 聚焦守卫补齐 `getSiteChromeInertCount() > 0`（闭合 C04 `INT-R2 P2-02`）；
  - 经 `R-C05-B2C`（1 P1 + 2 P2）→ 修复 → **`R-C05-B2C-R2`（`有条件通过`，0 P0 / 0 P1 / 2 非阻塞 P2）** → `R-C05-INT` 探针 2/3 跨模块复验全闭合 `[L1]`。

### Batch 3（`F13 / C3` 三端布局与聊天视口）
- **当前状态** `[L0 BLOCKED]`：**明确阻塞未实施，零改动任何样式与布局文件**。原因：本地 `Port4321Listening=False`，无法获取同候选基线的桌面/平板/手机隔离 Chrome 交互与视口对照证据，且规则禁止擅自启停 `pnpm dev`。待运行环境就绪并另获授权后，先补基线再按序实施。

---

## 四、全程独立只读审查台账（16 轮次，全部全新最高阶实例，零复用）

> 本轮共派发 **16 轮次** 独立只读审查代理（全部为全新上下文的最高阶推理模型 `Gemini Neon (XHigh)`、严格只读零写盘、前后 64 位 SHA-256 不可变性证明、作者零自审、批次零复用）。第 16 轮 `R-C05-FINAL` 已完成独立审核，本表仅纯文档回填其最终裁决，46 份已冻结代码/测试候选全程零变动。

| 序号 | 匿名审查代号 | 对应批次与审查范围 | 被审作者 | 静态与离线裁决 | 运行态 / Chrome | 核心检出与处置轨迹 |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `R-C05-DES` | Batch 0 初始架构设计与写锁方案 | 总负责人 | `需修复` | `未验` | 检出 1 P0 / 7 P1 / 2 P2（目录互斥门、无旁路版本校验、WAL 目录清理、匿名线程卸载、并发重入、2C 宿主探测）→ 修订为 `c05.1` |
| 2 | `R-C05-DES-V2` | Batch 0 修订设计 `c05.1` 复审 | 总负责人 | **`有条件通过`** | `未验` | **0 P0**，放行实施并绑定 `P1-1`～`P1-5` 与 `P2-1`～`P2-5` |
| 3 | `R-C05-B2A-HIST` | Batch 2A-History（R05-06，4 文件）初审 | 总负责人 | `需修复` | `未验` | 检出 1 P1（`fetch` 同步抛错中毒全局 Promise 槽）+ 4 P2（鸭子 `swup.location`、`CommentsSidebar` 归属、单测、回滚微任务） |
| 4 | `R-C05-B2B` | Batch 2B（R05-05 + 2B 测试纠偏，5 文件）初审 | `Impl-B` | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 1 非阻塞 P2**（38/38 单测、Svelte 5 0 错、4 组独立探针全通） |
| 5 | `R-C05-B1A` | Batch 1A（R05-02/03/04 物化底座，2 文件）初审 | `Impl-A` | `需修复` | `未验` | R05-02 与 R05-04 底座通过；R05-03 独立探针 1b 检出 1 P1（`SIGKILL` 遗留门+回收锁致 `recoverStaleReclaimLock` 自指死锁）+ 2 P2 |
| 6 | `R-C05-B2A-HIST-R2` | Batch 2A-History R2 复验 | 总负责人 | `需修复` | `未验` | 上轮 `P1-1`/`P2-1` 闭合；真实 `swup@4.9.2` 探针检出 2 P1（快 `fetch`+慢回滚提前清待剥 token；Swup 4.9.2 不认 `defaultPrevented` 冒泡劫持）+ 2 P2 |
| 7 | `R-C05-B1A-R2` | Batch 1A R2 复验与共享测试写锁移交 | `Impl-A` | **`通过`** | `未验` | **0 P0 / 0 P1 / 1 非阻塞 P2**；`recoverStaleReclaimGate` 三模式与 `SIGKILL` 闭环通过，正式放行 `content-sync-boundary.test.ts` 写锁至 Batch 1B |
| 8 | `R-C05-B2A-HIST-R3` | Batch 2A-History R3 复验 | 总负责人 | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 1 非阻塞 P2**；真实 `swup@4.9.2` + `delegate-it@6.4.0` + `svelte@5.57.0` 冒泡负对照与全部 4 组探针闭环 |
| 9 | `R-C05-B1B` | Batch 1B（R05-01 P0 + R05-04 FE&BE，6 文件）初审 | 总负责人 | `需修复` | `未验` | 后端 `0 P0 / 0 P1`；前后端联调探针检出前端 1 P0（合并/刷新后未同步 `selectedWallpapers` 致二次保存静默抹除他方 `defaults[slot]`）+ 2 P1（`TS2322` 与超时无刷新按钮/在途竞态）+ 3 P2 |
| 10 | `R-C05-B2A-SEARCH` | Batch 2A-Search（R05-07，3 文件）初审 | `Impl-Search` | `需修复` | `未验` | `pagefind-client.ts` 核心状态机全过；`Search.svelte` 检出 2 P1（`handlePanelOpen` 跨入口泄漏 `searchError`；开窗跨 `1024px` 与 `handleRetry` 归属缺口）+ 2 P2 |
| 11 | `R-C05-B1B-R2` | Batch 1B R2 复验（6 文件） | 总负责人 | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 4 非阻塞 P2**；上轮 6 项全闭合，严格 `tsc` 核验前端脚本与单测 0 错，4 组独立探针全通 |
| 12 | `R-C05-B2A-SEARCH-R2` | Batch 2A-Search R2 复验（3 文件） | `Impl-Search` | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 1 非阻塞 P2**；上轮 4 项全闭合，8 组独立沙箱探针与严格 `tsc` 全通 |
| 13 | `R-C05-B2C` | Batch 2C（浮层 P2 + `INT-R2 P2-02`，7 文件）初审 | 总负责人 | `需修复` | `未验` | 解耦、`inert` 归属与 37/37 路由可达通过；检出 1 P1（`hasActiveBlockingModal` 缺 `hostDetector` 异常隔离）+ 2 P2（注册令牌一次性守卫、外部 `overflow: hidden !important` 乱序释放与单轴保留） |
| 14 | `R-C05-B2C-R2` | Batch 2C R2 复验（7 文件） | 总负责人 | **`有条件通过`** | `未验` | **0 P0 / 0 P1 / 2 非阻塞 P2**；上轮 3 项 100% 闭合，60+26 单测与 4 组双态探针全通 |
| 15 | `R-C05-INT` | 全站跨模块集成审查（全部 46 份冻结候选） | 全体实现者 + 总负责人 | **`有条件通过`** | `BLOCKED / 未验` | **0 P0 / 0 P1 / 3 非阻塞 P2**；五大跨批次接缝与 4 组交叉探针全绿，确认无既有 P2 跨模块升级，5 项离线门禁全 0 退出码 |
| 16 | `R-C05-FINAL` | 终稿交付、F15 脱敏、46 份指纹核对与代表性源码抽核 | 总负责人 | **`有条件通过`** | `BLOCKED / 未验` | **0 P0 / 0 P1 / 3 项纯文档 P2 微调已同次吸收 / 0 新增代码级发现**；核实 F15 零违规、30/30 链接有效、46 份聚合与原件零漂移、242/242 单测/类型/Biome/Svelte 5 15 模块编译与 4 组独立探针全绿 |

---

## 五、全量离线只读工具链验证记录与诚实未验项边界

### 5.1 最终 46 份冻结快照只读校验结果（总负责人与 `R-C05-INT` 双重独立复跑均退出码 `0`）

| 校验项 | 实际执行命令（纯只读、零写盘、跳过同步） | 实得结果 | 覆盖与局限 |
| :--- | :--- | :---: | :--- |
| 重构与防御单测 | `pnpm test:refactor` | **EXIT 0 · 242 / 242 PASS**（41 suites, 0 fail, 0 skipped） | 覆盖隔离临时 Git/双仓、真实 `swup@4.9.2`/Svelte 5 编译器、前后端桥接联调与状态机；不等同真实浏览器/线上环境 |
| TypeScript 类型检查 | `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`） | **EXIT 0 · 0 errors** | 覆盖 `src/**/*` 与 `scripts/**/*`（`display-settings-save.test.ts` 与 `pagefind-client.test.ts` 另经隔离 `tsc --strict` 校验 0 错） |
| 全站 Astro/Svelte 检查 | `.\node_modules\.bin\astro.cmd check`（跳过 `precheck`） | **EXIT 0 · 469 files, 0 errors, 0 warnings**（30 hints） | 覆盖全站 `.astro`/`.svelte`/`.ts` 模板与类型（30 hints 全部位于未改动既有历史文件，46 份候选 0 错 0 警告 0 hint）；不产出构建产物 |
| 代码风格与静态规则 | `.\node_modules\.bin\biome.cmd check <44 份非 .astro 候选>` | **EXIT 0 · 44 files, 0 errors, 0 warnings** | 覆盖全部非 `.astro` 候选代码与测试文件（无 `--write`） |
| 空白与补丁整洁度 | `git diff --check -- <44 份已跟踪候选>` + 2 份新增文件空白检查 | **EXIT 0 · 0 issues** | 44 份已跟踪候选与 2 份新增文件零行尾空白、零冲突标记 |
| 双仓、端口与原件完整性 | 只读 Git 状态、SHA-256、4321 端口探测 | `HEAD=a9ade63c...` · `STAGED=0` · `CONTENT_DIRTY=0` · `Port4321=False` · R05 两份原件 SHA-256 100% 匹配 | 零漂移、零暂存、零触碰 189/543 同步影子、零触碰内容仓与外部原件 |

### 5.2 明确未验项边界（绝不以离线单测或沙箱代签）
1. **隔离后台 Chrome 三端真实点击（`0/30` 组合）**：本地 `Port4321Listening=False`，五主题 × 亮暗 × 桌面/平板/手机及临界断点（320/360/390/767.x/768/960/1024/1120/1279.x/1280/1440px）、真实 Swup 4.9.2 过渡/取消/前进后退/BFCache、真实浏览器焦点环、中文 IME、真实 CSSOM 与 `MutationObserver`、长文换肤帧率均未实测。
2. **Batch 3（`F13 / C3` 三端布局与聊天视口）**：整批阻塞未实施，零改动任何样式与布局文件。
3. **物理真机**：iOS Safari、独立 PWA、真实安全区 `env(safe-area-inset-*)`、iPad 分屏、Android 软键盘与物理媒体键均未实测。
4. **生产静态构建与线上产物**：`pnpm build`、生产 `/pagefind/pagefind.js` 索引加载与断连重试、静态首帧水合与 CI/部署均未实测。
5. **实仓双仓与真实运行时并发**：未对真实私有内容仓执行 `content:sync` / `content:reset` / `astro dev` HTTP 写 API / 真实 Chokidar 监听；真实跨进程 OS 锁、聊天室真实 WebSocket 网关与三源音频媒体栈均未实测。

---

## 六、非阻塞 P2 残余技术债清单（诚实留档，供后续迭代消化）

> 经对应批次复验与 `R-C05-INT` 独立研判，以下残余 P2 均**不构成 P0/P1 阻断且在跨模块组合下无升级风险**：

1. **物化与开发桥接（Batch 1A / 1B / `R-C05-INT`）**：
   - `INT-P2-03`（延续维护性）：`scripts/content-materialization.ts`（9,456 行）与 `scripts/dev-content-bridge.ts`（4,124 行）体量较大，建议在后续非应急批次保持现有入口导出不变，在内部拆分为 Git 路径、锁与文件保护、物化对账、AST 编辑、开发桥接子模块。
   - `B1A-R2 P2-01`：仅残留失效/损坏/空互斥门且无 `op.lock.reclaim` 时，`buildReclaimLockedFailure` 仍附带 `reclaimLockState: "active"`（人类可读诊断与两步指引准确）。
   - `B1B-R2 P2-R2-1/2/3/4` & `INT-P2-01`：本地 DEV 保存聊天壁纸网络在途毫秒窗内跨槽外部拖放/改既有项滑块可细化为按槽 `slotPendingEpoch` 与 `clearingOwnCommittedSlot`；`chatNeedsRefresh` 二次非冲突失败不反清；直调 `uploadChatWallpaperToContentSource` 返回对象的 `offsetX`/`offsetY` 补 `|| 0`；`copyPresetsCode` 定时器纳管与 `resetChatBackground` 在途早退。
2. **导航、搜索、聊天与浮层（Batch 2A / 2B / 2C / `R-C05-INT`）**：
   - `B2A-HIST-R3 P2-1`：极窄“微任务间隙 + Swup 投机 `pushState` + 快 `fetch` + 回退”下 `Waline.astro` `finally` 读取投机 `window.location.search` 可能提前清零 `__walinePendingStripToken`。
   - `B2A-SEARCH-R2 P2-R2-1` & `INT-P2-02`：若浏览器 `resize` 同步回调先于隐藏元素的 HTML focus fixup 执行，`handleMobileBlur()` 可在微任务补做一次断点同步（下次聚焦/输入/按 Esc 自愈）。
   - `B2B P2-1`：`ChatThreadModal` 180ms `out:` 退场动画窗内并发登录时卸载读取冻结 `$derived` `activeUserKey`（零跨账号泄漏）。
   - `B2C-R2 P2-1/2`：外部同时设不同优先级双轴 `overflow-x: hidden !important; overflow-y: hidden;` 时 CSSOM shorthand 为 `""`；释放锁时若 `document` 缺失仍应清空保存字段；单测 `coordinator-handles.test.ts` 可补充 `isRealBrowserRuntime()` 分支回归。
   - **延续 C04 非阻塞 P2**：`ConsoleDashboard.svelte` 豁免后台页保留现有 `replaceState`、`tsconfig.json` `include` 未覆盖 `tests/` 等详见 [C04 总报第六节](site-audit-antigravity-187db9d1-c04.md)。

---

## 七、46 份冻结代码与测试候选清单与可复算 64 位 SHA-256 指纹

### 7.1 聚合口径与校验值
- **覆盖集合**：C05 冻结代码与测试候选共 **46 份**（44 份已跟踪文件修改 + 2 份新增未跟踪文件；0 删除）。
- **可复算口径**：按仓库相对 POSIX 路径的 ASCII `StringComparer.Ordinal` 升序排列，每行格式化为 `<64位小写SHA256>  <相对路径>\n`（两个半角空格、LF 换行），对完整 UTF-8 字节流计算 SHA-256（与 `LC_ALL=C sha256sum` 一致）。
- **46 份候选聚合 SHA-256**：`16ebbb5243e33dd9136c854a96c576f883bd86fa484580f18bbe76286a6970ac`
- **不纳入上述 46 份聚合的文件**：本总报 `docs/site-audit-antigravity-187db9d1-c05.md`、独立交接文档 `docs/site-audit-codex-187db9d1-r06-handoff.md`、`docs/site-refactor-status.md`、保留原件的 R04/C04/R05 历史报告及 189 项（`-uall` 展开 543 文件）本地同步影子。

### 7.2 46 份冻结代码与测试候选逐文件 SHA-256（ASCII 字典序）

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

## 八、分批回退原则与后续放行前置条件

1. **分批最小回退顺序**：按写锁逆序可独立回退 Batch 2C → Batch 2A-Search / Batch 2A-History / Batch 2B → Batch 1B → Batch 1A（其中 Batch 1B 依赖 Batch 1A 导出的 `destInstallOptions` 与 `diskUnchanged`/`diskRestoredCleanly`，若回退 Batch 1A 须先回退 Batch 1B）；所有回退仅恢复对应文件集合，严禁连带清理本地同步影子或修改内容仓。
2. **解除 `BLOCKED` 所需后续最小步骤**：
   - 先由原 Codex 架构审查者执行 **R06 独立终审**（详见 [`docs/site-audit-codex-187db9d1-r06-handoff.md`](site-audit-codex-187db9d1-r06-handoff.md)）；
   - 待用户启动本地 `pnpm dev` 并授权后，先建立同候选隔离后台 Chrome 三端（30 格）交互基线，再实施并独立验收 Batch 3（`F13 / C3`）、物理真机、同版生产构建（`pnpm build`）与真实双仓验证，全部闭合后方可重新评估工程发布状态。
