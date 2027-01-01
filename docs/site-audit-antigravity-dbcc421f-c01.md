# LengxiQwQ Site 全站架构复审整改交付与验收总报（`BLOG-ARCH-C-R01` / `c01`）

> **任务回执编号**：`BLOG-ARCH-C-R01`（含跟进 `BLOG-ARCH-C-R01-FOLLOWUP-B2A2-R2`）  
> **总负责人**：Antigravity Chief Architect  
> **受审主仓基线**：`D:\Projects\lengxiqwq-site` · 分支 `main` · 冻结提交 `HEAD dbcc421ff9d6e4227d1c6aaea7a71cb54fddc6d0`（`dbcc421f`；本轮零暂存、零提交、零推送、零部署）  
> **相邻内容仓基线**：`D:\Projects\lengxiqwq-site-content` · 分支 `main` · `HEAD 39a8fdd1462516b2fb34f0340c6e722addf4a8a9`（`39a8fdd`；**100% 干净零修改**）  
> **保留原件的外部/历史审计依据（SHA-256 全文核验一致，零改动）**：
> - [`docs/site-audit-codex-dbcc421f-r01.md`](site-audit-codex-dbcc421f-r01.md) — `8cc95ed4f7ca26b687cc7628c240eff16d66bb35c30629357422de9a00094e43`（Codex R01 外审证据：`CHANGES_REQUIRED`，禁止发布）
> - [`docs/site-audit-codex-dbcc421f-r01-remediation.md`](site-audit-codex-dbcc421f-r01-remediation.md) — `5515f30e26d0de62df0af1e0d4adb45d6ef2e0739719d702a8725b80a2397733`
> - [`docs/site-audit-dbcc421f-01.md`](site-audit-dbcc421f-01.md) — `997cf193a7f0b9342d37a54bec64e8bb7badfca2a04960fd3c5c14036fe9ca1c`（原全站审计终稿 v2.1）

---

## 一、总体结论与四轨验证分离声明

本报告严格遵循 `AGENTS.md`、`docs/site-refactor.md`、`docs/repository-workflow.md` 及 `BLOG-ARCH-C-R01` 纪律，**绝不将设计通过、离线静态/单测通过或子代理会话结束混同为运行态通过或可发版**。

| 验证轨道 | 当前状态 | 确切依据与范围 |
| :--- | :---: | :--- |
| **1. 修订设计（Design `v3.1` 与排他写锁表）** | **有条件通过** | 经全新最高阶独立只读审查 `R-C01-DES`（`需修复`）→ 修订为 `v3.1` → 全新 `R-C01-DES-V31` 判 **`有条件通过`**，并将其指出的 `@swup/scripts-plugin` `priority: -100`、`ChatComposer` `"" -> userA` 草稿保留、`MusicManager` 纯 `pause()` 等要求全部落入实施。 |
| **2. 已实施 5 批 + 跨模块收口（83 份候选文件）的离线静态、类型、编译与单测验证** | **通过（静态与离线单测层）** | 5 个授权实施批次（`C1`、`C2A-1`、`C2A-2`、`C2B-1`、`C2B-2`）+ 跨模块集成收口（`INT-R2` + `aiAssistantAdminClient.ts` 3 文件收口）均已完成各自对应的独立最高阶只读代码审查（全流程共 **20 轮**零复用 `Gemini Neon (XHigh)` 独审：含 2 轮设计审查 + 15 轮分批代码审查 + 2 轮跨模块集成审查 + 1 轮整轮终审 `R-C01-FINAL`，其中 `R-C01-FINAL` 已独立判 `aiAssistantAdminClient.ts` 3 文件收口 **`通过`**），且最终全量只读命令实测通过：<br>- `pnpm test:refactor`：**123 / 123 通过**（29 suites，0 fail，含 `os.tmpdir()` 双仓夹具、Node `vm` 实跑 `Layout.astro`/`MusicManager.astro`/`chat.astro` 脚本与 `svelte/compiler` 实跑聊天音频与禁存储状态机）；<br>- `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`）：**0 errors**；<br>- `pnpm check:only`（`astro check`）：**0 errors | 0 warnings**；<br>- `pnpm exec biome check`（全 53 份受改/新建 `.ts` 与单测文件）：**0 errors | 0 warnings**。 |
| **3. 隔离后台 Chrome 三端（桌面 / 平板 / 手机）真实点击验证** | **未验 / 阻塞** | 只读探测确认本地 `127.0.0.1:4321`（及 `4322/3000/3001/5173`）均 **未监听（`Port4321Listening=False`）**；按 `AGENTS.md` §3 与本次授权硬红线**严禁代启 `pnpm dev` 或任何本地服务**，因此隔离后台 Chrome 桌面/平板/手机真实点击流、Swup 慢网预取中止、叠层 `z-index` 与软键盘交互均**未验**。 |
| **4. 真机运行验证（iOS Safari / PWA / iPad 分屏 / Android 软键盘）** | **未验** | 未在真实移动/平板设备上执行任何点击、软键盘、MediaSession 与弱网测试。 |
| **5. 最终发版 / 合入发布状态** | **【不可发布】** | 存在以下硬性未闭合门禁：① 本地无 `4321` 服务致隔离 Chrome 三端点击与真机实测 `未验`；② 原计划 Batch C3（19 份大规模视觉/布局 CSS 迁移，含 `data-chat-compact` 24 处聊天 CSS 媒体查询原子对齐、手机根字号 `14px -> 16px`、平板两列上限等）已按 `v3.1` 诚实延后至 `4321` 就绪后实施；③ 本地改动未暂存、未提交、未推送、未部署。 |

---

## 二、硬性边界与工作区完整性核验

1. **双仓隔离**：主仓 `HEAD` 仍为 `dbcc421ff9d6e4227d1c6aaea7a71cb54fddc6d0`（`main`）；内容仓 `HEAD` 仍为 `39a8fdd1462516b2fb34f0340c6e722addf4a8a9`，`git -C D:\Projects\lengxiqwq-site-content status --short` 输出**完全为空**。
2. **禁止目录零触碰**：`.github/workflows/`、`astro.config.mjs`、同步影子（`src/content/`、`src/config/`、`public/`）以及用户既有未提交改动（如 `scripts/chat-music-sync/README.md`、`src/components/README.md` 等）均原样保留、零触碰；三份外审/原终稿文档 SHA-256 校验 100% 一致。
3. **开发环境零干预**：全程未启停、重启或杀任何本地服务进程；全程未在实仓运行会写盘/同步/清理/构建的 `pnpm check`、`pnpm build`、`pnpm lint`、`pnpm format`、`scripts/sync-content.ts`、`scripts/reset-content.ts`（同步与重置验证 100% 隔离在 `fs.mkdtempSync` 临时双仓夹具中完成）。
4. **原有入口与未决产品交互零破坏**：
   - 保留桌面 `/chat/` 顶栏 `.mj-music-btn`（用三源 `AudioFocusCoordinator` + 纯 `audio.pause()` 替代隐藏按钮与 `stop()` 丢进度）；
   - 保留 `/chat/` 5 槽 SSR 稳定挂载点与 Swup 6 容器现状；
   - 保留两项未决产品交互现状（Hero 壁纸圆点语义不变、跨静态分页不自动改写浏览器 URL）；
   - 保留经典壁纸键盘/触屏操作（仅收窄门控）、`ChatComposer` `"" -> userA` 首登保留已输入草稿及同账号离页草稿，零弱化密码保护与既有单测。

---

## 三、Codex R01 与 `R-CA-V2` 逐项裁决与整改闭环总表

> 以下编号严格一一对应 [`docs/site-audit-codex-dbcc421f-r01.md`](site-audit-codex-dbcc421f-r01.md) 第 3 节（`P0-01 ～ P0-11`）、第 4 节（`P1-01 ～ P1-15`）及第 5 节（`R-CA-V2` 的 `P0-A/B`、`P1-A/B` 与 §5.1 六项三端标准）。

### A. Codex R01 P0 级议题（`P0-01` ～ `P0-11`）

| 编号 | Codex R01 原定核心议题 | 本轮裁决与最小替代方案 | 当前状态 | 精确证据与关联批次 |
| :--- | :--- | :--- | :---: | :--- |
| **P0-01** | 工作区安全区与外层几何冲突（`isolation.css` vs `chat/responsive.css`、`host-workspace.css` 键盘高度/top 竞争） | 采纳 `v3.1` 审慎分期：无 `4321` 实测渲染时绝不盲改 19 份大规模视觉/布局 CSS；本轮仅在 `host-workspace.css:116` 补 1 行 `#pio-container` 工作区隐藏，几何与安全区竞争迁移整体延后。 | **延后至 Batch C3（待 `4321` 就绪）** | `scratch/design-v3.1-c01.md` §三；`host-workspace.css:116` |
| **P0-02** | CSS Cascade L5 低层 `!important` 反转风险与输入字号竞争（`main.css`、`chat/responsive.css`、`chat/layout.css`） | 接受 Codex 撤回“四处已在线上生效”的修正；级联层序重排、竞争选择器清除与输入/消息字号核验须在 `4321` 实测计算值后按属性成对迁移。 | **延后至 Batch C3（待 `4321` 就绪）** | `scratch/design-v3.1-c01.md` §三 |
| **P0-03** | 禁存储 / `QuotaExceededError` / 严格隐私 `SecurityError` 导致首帧与聊天启动/交互崩溃 | 全站存储读写统一经 `getSafeLocalStorage()` / `getSafeSessionStorage()` + `try/catch` 隔离与浏览器端 `Symbol.for` 会话回退；`Layout.astro` 隔离单条 `JSON.parse` 保护静态壁纸色相；补齐 `MusicManager.astro` 及 `/chat/` 启动链（`chatPrivateMusic`/`auth`/`format`/`chatRoomStore`/`chatPush`）与成员名片（`aiAssistantAdminClient`）全部裸探测。 | **已实施并静态/单测闭合（运行态未验）** | Batch C1 + `INT-R2` + `R-C01-FINAL`；`storage-safety.test.ts` + `c2b2-chat-consumers.test.ts` |
| **P0-04** | `main.css:449–451` 长文过渡性能（Codex R01 已降级为“性能待证”） | 接受 Codex 降级意见：保留现状不整段盲删，待本地 `4321` 与隔离 Chrome 做同版本长文前后样式/绘制耗时对比后再定级。 | **保留现状 / 延后至 `4321` 性能实测** | `docs/site-audit-codex-dbcc421f-r01.md` §3 P0-04 |
| **P0-05** | Swup 预取失败误杀模态锁、预取转点击吞错死锁、提前 `pushState` 裂脑、旧页提前销毁与中止回滚 | 按 `visit` 实例 `WeakSet` 建账；外层 `page:load` 守卫对 `visit.done === true` 返回无害空占位不抛非 aborted 错、`fallbackFetch` 透传 `visit`；`is-page-transitioning` 移入 `visit:start`；中止清理调用 `classes?.clear?.()`、补齐流萤标题/顶栏透明态恢复且绝不碰模态锁/滚锁/视觉锁；冷启动 4 点种入 `committedPathname` 供全站统一读取；`Waline` 与 `FancyboxManager` 清理落 `on("content:replace", ..., { priority: -100 })`（早于 `@swup/scripts-plugin` `priority: 0`）仅清己方引用；`CategoryBar` 取消挂起 rAF 并监听 `SWUP_VISIT_ROLLBACK_EVENT` 回滚。 | **已实施并静态/单测闭合（运行态未验）** | Batch C2A-1 + C2A-2 + `INT-R2`；`swup-visit-ownership.test.ts` + `old-page-and-rail.test.ts` |
| **P0-06** | 三源音频互斥、MediaSession 抢占覆写、`MusicPlayerView` 拖拽/卸载与工作区音乐桥接（禁止藏桌面 `.mj-music-btn`） | 新建三源 `AudioFocusCoordinator`（`"site-music" | "chat-room" | "chat-private"` + 单调 `epoch` + 迟到释放空操作 + 合法释放以 `"paused"` 归还博客 MediaSession 不自播）；`MusicManager.astro` 暴露纯 `pause()`（保留进度）、`canControlMediaSession()` 全守卫、拆分 `trackVersion`/`playVersion`/`activePlayVersion`、合并并发 `initPromise`、处理 `audio.error` 重载与 `playNext(false)` 跳曲、8 项 MediaSession 回调全走状态机；`ThemeChromeSlot` 改响应式 `$state`（冷启 `/chat/` 0 抢跑，已初始化时维持桌面 `.mj-music-btn` 实时同步，切流萤自动释放）；`MusicPlayerView` 单点托管拖拽与卸载清理；`musicPanelState`、`chatPrivateMusic`、`chatEngine` 全量接入 token、暂停快路径重绑事件与离页清扫。 | **已实施并静态/单测闭合（运行态未验）** | Batch C2B-1 + C2B-2；`coordinator-handles.test.ts` + `c2b2-site-consumers.test.ts` + `c2b2-chat-consumers.test.ts` |
| **P0-07** | 浮层 / 模态 `inert` 与滚锁泄漏、`Ctrl+K` / `Escape` 抢占与堆叠冲突 | 升级 `overlayCoordinator` 独立句柄式 `acquireHandle(owner)`（同 owner 多开互不误释）；`ChatModal` 换每实例独立句柄；`MacaronNavbar` 开抽屉前调 `siteActions.closeAllOverlays()`；`Ctrl+K`（排除 `altKey/shiftKey`）与 `Escape`（`MacaronNavbar`、`SiteOverlayHost`、`immersive-reading-utils`）全链路尊重 `hasActiveBlockingModal(document)`。堆叠上下文（`FloatingControls` / 抽屉 Portal）留待后续 CSS/Batch 4 配合 `4321` 实测。 | **已实施核心锁与按键守卫（堆叠 CSS/运行态未验）** | Batch C2B-1 + C2B-2 + `INT-R2`；`coordinator-handles.test.ts` + `c2b2-site-consumers.test.ts` + `c2b2-chat-consumers.test.ts` |
| **P0-08** | 流萤壁纸键盘/触屏劫持他页与控件、死 `data-route-mode`、离屏取色竞态与工作区进出 | 抽出 `wallpaper-input-guard.ts` 统一门控键盘/触屏（保留原有可用快捷键）；移除 4 处死 `data-route-mode`；`color-extract-utils.ts` 取消过期离屏 `Image`、检测祖先可见性、回流萤重触发取色并对 `previewOnly: true` 短路；`WallpaperSection` `restoreBlogDefault` 守卫 `isWallpaperBlockedByHost()`。 | **已实施并静态/单测闭合（运行态未验）** | Batch C1 + C2B-2 + `INT-R2`；`wallpaper-guard.test.ts` |
| **P0-09** | 流萤 `/404/` 单列布局契约错误 + 窄屏 `isolation.css:344–353` 三行、`1280px` `92vw` 正文 `553.6px` 宽度预算与 `layout-base.css:67–71` | **前半（契约）已闭合**：全家族统一输出 `data-theme-layout`（核实所有 CSS 受 `[data-theme-chrome="persistent"]` / `[data-home-theme-active="true"]` 门控对流萤零误命中）；`FIREFLY_FAMILY` 修正 `two-col-right` 与 `isExempt`；`MainGridLayout` / `SidebarColumn` / `sidebar-effective-utils` / `grid-layout-utils` 在 SSR 与 `content:replace` 同拍刷新流萤列几何及移动端 `#mobile-bottom-sidebar`。<br>**后半（宽度预算与网格 CSS）延后**：`isolation.css:344–353`、`1280px` 宽度预算与 `layout-base.css:67–71` 延后至 Batch C3（待 `4321` 就绪）。 | **部分闭合（契约已静态闭合；宽度/网格 CSS 延后至 Batch C3）** | Batch C2A-1；`swup-visit-ownership.test.ts` |
| **P0-10** | 首页分页跨家族锚点提前写入与跨容量页码硬等价（6 篇/页 vs 配置页容量） | `state.ts` 将 `anchorPostId` 留在请求局部至 `commit()` 才落盘，并支持 `/2/`+ 顶部捕获首篇稳定 ID；`feedPagination.ts` + `MacaronCenterFeed.svelte` 读取 `siteConfig.pagination.postsPerPage` 做 0-based 首篇索引容量换算，严守不自动改写浏览器 URL。 | **已实施并静态/单测闭合（运行态未验）** | Batch C2A-1 + C2A-2；`swup-visit-ownership.test.ts` + `old-page-and-rail.test.ts` |
| **P0-11** | 内容同步/重置脚本数据安全（整目录删除、默认回写内容仓、宽泛 `git clean`、`.astro/` 清单自毁） | 抽出纯可注入 `scripts/content-materialization.ts`；清单落盘 gitignored `.temp-content-sync/manifest.json`（原子写盘、免疫 `.astro/` 清理）；废弃整目录 `fs.rmSync` 改为逐文件协调 + 等长 SHA-256 精确判等 + 3 次连跑血缘继承；`reset-content.ts` 零默认回写内容仓、禁用任何范围 `git clean`、无清单/手改冲突/删除预设撞名均 fail-closed；`generate-lqips.ts` 补忽略 `public/_thumbs/**`（`deploy.yml` CI 入口同步留待工作流专项授权）。 | **已实施脚本层并离线双仓夹具闭合（`deploy.yml` 延后）** | Batch C1；`content-sync-boundary.test.ts`（`mkdtemp` 合成双仓隔离验证） |

### B. Codex R01 P1 全部 15 组精准对账（`P1-01` ～ `P1-15`）

| 编号 | Codex R01 原定范围 | 本轮处理状态 | 确切改动或未实施/延后说明 |
| :--- | :--- | :---: | :--- |
| **P1-01** | `dynamic/index.astro` 重复 Fancybox CSS + `chat/message.css:662+` 裸 `.hljs*` 选择器 | **已静态/单测闭合（运行态未验）** | `chat/message.css` 将 `.hljs*` 限定于 `:is(#chat-page, #chat-modal-layer)`；`dynamic/index.astro` 移除顶部重复静态 Fancybox CSS 导入（暂挂无障碍隐藏探针由 `FancyboxManager.astro` 单点加载，后续可改由 `<dynamic-gallery>` 显式触发）。 |
| **P1-02** | 聊天账号草稿隔离、`chat/message.css:398–402` `:global(.dark)`、`chat.astro` 看门狗 | **已静态/单测闭合（运行态未验）** | `chatDraftScope.ts` + `ChatComposer`/`ChatWindow`/`ChatThreadView` 实现 `(userKey, roomId, threadUid)` 隔离、`"" -> userA` 首登保留已输入草稿、不读不删历史无归属键、`composerEpoch` 守卫并发上传/发送；修正 `:global(.dark)`；`chat.astro` 拆分 `disarmWatchdogSensors()`/`clearWatchdog()` 保留失败重试按钮可点击。 |
| **P1-03** | 全站特效工作区隔离与泄漏（`Live2DWidget`、`SpineModel`、`SakuraEffect`） | **已静态/单测闭合（运行态未验）** | `Live2DWidget` 移除 `document.body` 观测改为自身根节点并在工作区同步隐藏 `#pio-container`/`#l2d-widget-container`（联动 `host-workspace.css:116`）；`SpineModel` 两处 `await` 后重检工作区、存 `window.__spineIdleIntervalId` 并清理、泛工作区调用 `cleanupSpineModel()`；`SakuraEffect` 工作区停启与防重复监听。 |
| **P1-04** | 首帧页面推导合并与可见主图预加载 | **延后（待 `4321` 与实测）** | 仅完成首帧与运行态 `data-theme-layout` 同源对齐（属 P0-A）；预加载策略与页面事实序列化精简延后。 |
| **P1-05** | `assembly.ts` 生产可达性与扩展边界验证 | **已静态/单测闭合** | `assembly.ts` 保持 100% 生产纯净并新增 `validateThemeAssemblyIntegrity`（不限 `chromeHost`、验 `resolved.family === familyId`、允许共享与无皮肤家族），在 `old-page-and-rail.test.ts` 交叉核对磁盘真实 CSS 皮肤选择器。 |
| **P1-06** | 四款手账子页材质统一、强调色优先级与皮肤视觉去重 | **延后至 Batch C3（待 `4321` 就绪）** | 属大规模视觉 CSS 改造，无 `4321` 禁止盲改。 |
| **P1-07** | Hero 圆点语义 + `DisplaySettingsIntegrated` 预览色相落盘 + `siteWallpaperCatalog` 覆写口 | **部分闭合（契约与预览闭合；Hero 圆点保留待拍板）** | **已闭合**：`DisplaySettingsIntegrated` 隔离 DEV 色相预览不写持久化、过滤废弃 `"165"`、进入 `/chat/` 不回写 `--hue` 或 `restoreBlogDefault`、监听正式换主题/壁纸退出；`WallpaperSection` 透传 `previewOnly` 且 `color-extract-utils` 短路；`siteWallpaperCatalog` 完整透传 `assetOverrides`/`extraAssets`。<br>**保留现状**：`ZakkaGrandHero` 圆点语义属未决产品交互，未改动。 |
| **P1-08** | `Search.svelte` 修饰键与双 `$:` 竞态、`allPostMeta.json.ts` → `searchService.ts` `tags`、`toc-utils.ts` 解绑 | **已静态/单测闭合（运行态未验）** | `Search.svelte` 保留修饰键/中键、消除双 `$:` 竞态、Swup 延后收起；`allPostMeta.json.ts` 输出 `tags` 且 `searchService.ts` 同步映射清洗；`toc-utils.ts` 存稳定 `boundHandleClick` 并在 `cleanup()` 解绑。 |
| **P1-09** | `stickyBottomRail` `navH === 0`、沉浸阅读 `Escape` + `SideBar.astro` 合并顺序/`markdown.css`/320px 溢出 | **部分闭合（纯数学吸附与沉浸 `Escape` 闭合；CSS/侧栏顺序延后至 C3）** | **已闭合**：`stickyBottomRail.ts` + `swup-scroll-transition.ts` 共用 `resolveMeasuredNavHeight` 区分 `navH === 0` 与未知高度且核对 DOM 内联值防失步；`immersive-reading-utils.ts` `Escape` 尊重 `defaultPrevented`/`isComposing`/高层模态且换家族不强退。<br>**延后**：`SideBar.astro` 侧栏合并顺序、`markdown.css` 外边距扣减与 320px 溢出归 Batch C3。 |
| **P1-10** | `/dynamic/comments/` 轻布局与跳过冗余初始化 | **延后（待 `4321` 与实测）** | 本轮未触碰 `dynamic/comments.astro`。 |
| **P1-11** | `/console/` 半豁免、`astro.config.mjs` `ignoreVisit`/Sitemap、`robots.txt.ts`、`404` 收录意图 | **未实施 / 延后至专项授权** | 本轮严格不修改 `astro.config.mjs`、`console.astro`、`robots.txt.ts` 与 `sitemapHelper.ts`（83 份清单零触及），待构建产物核验阶段单列。 |
| **P1-12** | `posts/[...slug].astro` `#outdated-card` 软导航刷新 + `[...page].astro` `resize` 监听去重 | **已静态/单测闭合（运行态未验）** | `posts/[...slug].astro` 补 `data-published`/`data-updated` 与单次守卫幂等刷新；`[...page].astro` 以 `__homeDeviceClassInit` 消除重复 `resize` 监听泄漏。 |
| **P1-13** | `generate-steam-data.ts`/`generate-lqips.ts` 写受跟踪 `src/constants/`、开源个人硬编码与双平台缓存/安全头 | **未实施 / 延后至 Batch 5 与专项授权** | 本轮仅在 `generate-lqips.ts` 补忽略 `public/_thumbs/**`（属 P0-11 联动）；未触及 `generate-steam-data.ts`、`src/constants/`、`public/_headers` 与 `deploy.yml`。 |
| **P1-14** | `MainGridLayout` 数据切片与首屏/懒请求载荷优化 | **延后至 Batch 4/5（待构建与实测）** | 保留现有切片与搜索/冷启动数据可用性，未做字节裁剪假设。 |
| **P1-15** | `browserChrome.ts` / `Layout.astro` / `icon-loader.ts` 观察器帧耗优化 | **延后（待 `4321` 帧采样实测）** | 缺乏运行态帧采样证据前不盲目改写观察器。 |

### C. `R-CA-V2`（`P0-A/B`、`P1-A/B`）与 §5.1 三端标准专项对账

| 事项 | Codex R01 要求 | 本轮裁决与当前状态 |
| :--- | :--- | :--- |
| **`R-CA-V2 P0-A` 工作区锚点与流萤统一输出** | 首帧与运行态统一 `data-theme-layout` 与 `data-scroll-owner`，业务样式限聊天根 | **已静态/单测闭合（运行态未验）**：`HomeThemeInit.astro`、`themeResolver.ts`、`FIREFLY_FAMILY` 全家族统一输出 `data-theme-layout` 与 `data-scroll-owner="workspace"`，验证对流萤 CSS 零误命中（Batch C2A-1）。 |
| **`R-CA-V2 P0-B` 供应商样式与 `!important` 级联承诺** | 撤回“未分层表必压过第三方 `!important`”的确定性承诺，改按具体属性配对登记并实测 | **已接受撤回承诺；实际 CSS 迁移延后至 Batch C3（待 `4321` 就绪）**。 |
| **`R-CA-V2 P1-A` 聊天汉堡与活跃家族导航抽屉注册口** | 覆盖未水合、失效注销、跨族切换与祖先隐藏（手机 `/chat/` `#theme-chrome-top` `display: none`），保留可用兜底入口 | **已静态/单测闭合（运行态未验）**：`siteActions.ts` 新增纯核心 `registerNavigationDrawerHandler`（浏览器端唯一真源 `globalThis[Symbol.for]` 防复活旧处理器），`siteHostAdapter.ts` 未注册/返 `false`/抛错平滑回退 `#nav-menu-panel`，`MacaronNavbar.svelte` 校验 `headerEl.getClientRects().length === 0` 在手机 `/chat/` 精准回退 `#nav-menu-panel`（Batch C2B-1 + C2B-2）。 |
| **`R-CA-V2 P1-B` 五槽拆包与冷启 `/chat/` 返文章/首页** | 保留替换区外稳定挂载点，先不以删岛换字节 | **已接受并保留现状；按需拆包延后至 Batch 4**：本轮保留 `MainGridLayout.astro` 5 处 `<ThemeChromeSlot client:load>` 稳定挂点，确保冷启 `/chat/` 软切回文章/首页槽位完整激活；`ThemeChromeSlot` 在冷启 `/chat/` 保持零抢跑音乐初始化。 |
| **§5.1 六项三端标准（含 `data-chat-compact` 键盘锁存）** | 根字号 `100%`、平板 `48–80rem` 两列上限、级联、材质、320px 顶栏、以及 `chatViewport`/`chatEngine`/24 处聊天 CSS 媒体查询同步切换 `data-chat-compact` | **延后至 Batch C3（待 `4321` 就绪）**：按 `R-C01-INT` 反脑裂原则，本轮已在 `chatViewport.ts` 保留 `isEditingChatInput` 聊天根隔离（`#chat-page, #chat-modal-layer`）、`#site-overlay-layer` 切焦释放及已单测的纯函数 `createChatCompactLatch`，但保持 `chatEngine` 与 24 处未迁聊天 CSS 1:1 同步（零脑裂），待 `4321` 就绪后在 Batch C3 执行 JS + 24 处 CSS 原子启用。 |

---

## 四、本轮实际派单、写锁移交与零复用独立审查台账（完整 Conversation ID）

> **合规核验**：全场并发严格遵守“最多 2 实现者（`Impl-A` / `Impl-B`）+ 1 轮换全新最高阶独审（`Gemini Neon (XHigh)`）”；同一共享文件任何时刻唯一写者、单批书面移交并在通过后交还；**作者零自审**；**全流程共 20 次独立审查（2 轮设计审查 + 15 轮批次代码审查 + 2 轮跨模块集成审查 + 1 轮整轮终审）均使用全新独立只读上下文（Conversation ID 100% 互异、零复用）**。

### A. 实现子代理派单记录（`batch-implementer`）

| 角色代号 | 完整 Conversation ID | 负责批次与独占范围 | 临时书面移交文件与归还状态 |
| :--- | :--- | :--- | :--- |
| **Chief Architect** | `ad859355-4e6d-46e7-9a9f-c314207c4541`（本主会话） | Design `v3`/`v3.1`、Batch C1（1A+1B）、Batch C2A-1 独占、Batch C2A-2 `swup-scroll-transition.ts`、Batch C2B-1 契约层独占、Batch C2B-2 跨模块 4 文件、集成修复核心 5 文件、整合裁决与终稿 `c01.md` | 持有共享核心写锁；作者不自审，全部送全新独审 |
| **Impl-A（Batch C1）** | `69fa5fd9-2f8d-4370-b8ee-2bd40b9b50ef` | Batch C1 1D（壁纸键盘/触屏门控与离屏取色取消）及 R1 修复 | 获批单批移交 `WallpaperSection.astro`，C1 通过后已收回 |
| **Impl-B（Batch C1）** | `bbed43eb-b0c9-4f28-ad4f-3c12917bf6c2` | Batch C1 1C（聊天账号草稿隔离、`chat.astro` 看门狗、`chat/message.css` 作用域）及 R1/R2 修复 | 无共享核心移交 |
| **Impl-A（Batch C2A-2）** | `4cd5ddb4-ed37-4950-929d-d509152a901e` | Batch C2A-2（`Waline`、`FancyboxManager`、`CategoryBar`、`feedPagination`、`MacaronCenterFeed`、`stickyBottomRail`、`assembly`）及 R1/R2 修复 | 获批单批移交 `src/themes/assembly.ts`，C2A-2 通过后已收回 |
| **Impl-A（Batch C2B-2 & INT）** | `2df4fd70-44ef-4881-b9d5-5630a05a2808` | Batch C2B-2 A 路 14 个站内非聊天消费方文件、R1 修复及 `INT-R2` 跨模块 6 文件修复 | 获批单批移交 `DisplaySettingsIntegrated.svelte`、`SiteStyleSwitcher.svelte`、`SiteOverlayHost.svelte`，`INT-R2` 通过后已全部收回 |
| **Impl-B（Batch C2B-2 & INT）** | `4d6eb216-d53d-486e-a680-33102fe96114` | Batch C2B-2 B 路 6 个聊天消费方文件、R1 状态机修复、`INT-R2` 禁存储+反脑裂 8 文件修复及 `aiAssistantAdminClient.ts` `sessionStorage` 收口 | 严格限定于 `src/components/pages/chat/**` 与 `c2b2-chat-consumers.test.ts` |

### B. 独立最高阶只读审查台账（全部 `Gemini Neon (XHigh)`，零复用）

| 序号 | 审查代号 | 完整 Conversation ID | 审查范围 | 静态/逻辑结论 | 运行/Chrome/真机结论 | 关键拦截与复验结果 |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | `R-C01-DES` | `146f0ba6-0602-4639-a27f-01647bf24bd1` | Design `v3` 与写锁方案 | `需修复` | `未验` | 拦截 `.astro/` 清单自毁、`page:load` 预取转点击守卫、`C2B-1 -> C2B-2` 契约前置、`MusicManager` 禁存储与延后 C3 视觉 CSS |
| 2 | `R-C01-DES-V31` | `466aed39-4070-4ec2-a5ca-9f9dcecb1da7` | Design `v3.1` 复核 | `有条件通过` | `未验` | 指出 `@swup/scripts-plugin` `priority: -100`、`"" -> userA` 首登保留草稿、`MusicManager` 纯 `pause()`，设计放行实施 |
| 3 | `R-C01-B1` | `3baf0693-8d97-4e7f-b018-937543f3fb65` | Batch C1 冻结代码盲审 | `需修复` | `未验` | 检出 6 项真实缺陷（`deleted-preset` 撞名、僵尸条目、`errno 1224`、`Layout.astro` 同 `try` 误跳静态色相、`ChatComposer` 误清父级回复态、切回流萤未重取色） |
| 4 | `R-C01-B1-R2` | `31134a5d-9199-46b1-8d55-cf3e1300f18b` | Batch C1 修订复验 | `需修复` | `未验` | 确认上轮 6 项全部闭合；新增检出 `chat.astro` 看门狗失败前误卸 `retryBtn` 点击监听 |
| 5 | `R-C01-B1-R3` | `ed46bcf0-280b-4b19-81d7-35b61971193b` | Batch C1 最终复验 | **`通过`** | `未验` | 确认 `chat.astro` 看门狗、Node `vm` 4 路径单测及 `utimesSync` / `getWallpaperHuePresets` 全部闭合 |
| 6 | `R-C01-B2A1` | `ea7d0faa-e8e8-47d0-8703-05efff7edaa2` | Batch C2A-1 冻结代码盲审 | `需修复` | `未验` | 检出 3 项 Swup 4 / `committedPathname` 阻断缺陷（`visit.done` 抛错触发 `history.back()`、冷启动未种入与下游 4 处直读 `location.pathname`、`link:click` 竞态与 `LEAVING` 白屏） |
| 7 | `R-C01-B2A1-R2` | `804771dc-1cf3-46fc-bd39-6acf7169b5df` | Batch C2A-1 第二轮复验 | **`通过`**（综合 `有条件通过`） | `未验` | 确认全部 3 项 P0/P1 与中低缺口（含多跳重检、`content:replace` 流萤网格、移动端 `#mobile-bottom-sidebar`）完全闭合 |
| 8 | `R-C01-B2A2` | `62c94474-e2c0-4902-a097-73b42e7719f3` | Batch C2A-2 冻结代码盲审 | `需修复` | `未验` | 检出 2 项 P1（`stickyBottomRail` 缓存失步 + `swup-scroll-transition` 吞 `navH===0`、`CategoryBar` 未取消 rAF 污染回滚）与 3 项 P2 |
| 9 | `R-C01-B2A2-R2` | `8c0d39e9-6d1d-4ba7-8dfe-a03cc73f6276` | Batch C2A-2 第二轮复验 | `有条件通过` | `未验` | 确认 2 项 P1 与 `assembly.ts` 全部闭合；指出 `Waline.astro` 回滚延迟预载链 5 行级残余 P2-1 |
| 10 | `R-C01-B2A2-R3` | `ce18f9f4-332e-42c1-92b6-17e366848927` | Batch C2A-2 残余 P2-1 增量复验 | **`通过`** | `未验` | 确认 `Waline.astro` 与 `old-page-and-rail.test.ts` 0 P0 / 0 P1 / 0 P2 彻底闭合 |
| 11 | `R-C01-B2B1` | `605db167-e349-4550-87c5-688efbadb745` | Batch C2B-1 契约层盲审 | `需修复` | `未验` | 检出 4 项 P1（`MusicManager` 异步媒体事件覆写 MediaSession、`loadVersion` 共用与并发 `init()`、`siteActions` 跨岛回落局部副本、`ThemeChromeSlot` 非响应式与订阅泄漏） |
| 12 | `R-C01-B2B1-R2` | `b07d7659-33fc-47c8-94bc-7d1ff8addf9c` | Batch C2B-1 第二轮复验 | `需修复` | `未验` | 确认其余 9 份冻结文件全部通过；集中检出 `MusicManager.astro` 3 项 HTMLMediaElement 状态机 P1 |
| 13 | `R-C01-B2B1-R3` | `f00aaa9d-d594-47bd-a159-8e4c067bd136` | `MusicManager` 第三轮增量复验 | `需修复` | `未验` | 依 WHATWG §4.8.11.8 检出 `audio.error` 非空时 `togglePlay()` 与单曲循环未重置 `audio.src` 的 2 项 P1 及 4 处 VM 单测盲区 |
| 14 | `R-C01-B2B1-R4` | `21ffe1d0-50db-4a56-8577-312f83b61ae1` | `MusicManager` 第四轮增量复验 | `MusicManager` **`通过`**；单测 `需修复` | `未验` | 确认 `MusicManager.astro` 彻底通过（C2B-1 全部 9 份生产文件闭合）；检出 `coordinator-handles.test.ts` Scenario 1 final fallback 漏注 `NotSupportedError` 假阳性 |
| 15 | `R-C01-B2B1-R5` | `7dadf7f0-e98d-4295-b93a-fddae182b21a` | `coordinator-handles.test.ts` 闭环复验 | **`通过`** | `未验` | 确认变异反证成立，Batch C2B-1 全部 10 份文件静态闭环 |
| 16 | `R-C01-B2B2` | `4a8a8430-1fac-40a0-bfc4-6fce0df6b1cb` | Batch C2B-2 20 份文件盲审 | `需修复` | `未验` | 确认 16 份文件通过；检出 1 P0（`chatPrivateMusic` 暂停快路径续播自杀漏焦）与 3 P1（`MacaronNavbar` 缺 `getClientRects()`、`musicPanelState` 脏写抢焦与空曲广播、`DisplaySettingsIntegrated` 预览色相穿透落盘） |
| 17 | `R-C01-B2B2-R2` | `c3ca76d3-9992-4ab3-8ae9-17b80222922e` | Batch C2B-2 13 份修订复验 | **`通过`**（综合 `有条件通过`） | `未验` | 确认上轮 1 P0 + 3 P1 + 3 顺手收口全部闭合，`svelte/compiler` 状态机单测无假阳性 |
| 18 | `R-C01-INT` | `cec5b67d-dda5-4b97-aebd-c6f5e5aa8b34` | 5 批跨模块集成 6 大组合路径联审 | `需修复` | `未验` | 猎杀跨批 1 P0（`/chat/` 禁存储顶层/启动裸 `localStorage` 崩溃）+ 5 P1（`data-chat-compact` JS/CSS 脑裂、4 处裸 `location.pathname`、DEV 色相进 `/chat/` 串味、Live2D `#pio-container`、`MacaronNavbar`/`SiteOverlayHost` 浮层互斥与 `Escape` 让权） |
| 19 | `R-C01-INT-R2` | `02476f82-b9a9-4915-9e71-9b9e73e7839a` | 21 份跨模块集成修复复验 | `有条件通过` | `未验` | 确认原 1 P0 + 5 P1 全部闭合；顺查检出邻近文件 `aiAssistantAdminClient.ts` `sessionStorage` 裸探测残余（已随即由 `Impl-B` 闭合并交 `R-C01-FINAL` 终审核验） |
| 20 | `R-C01-FINAL` | `3a96553d-4c7c-42de-a588-aca00f4d27de` | 全站整轮终审（`aiAssistantAdminClient.ts` 3 文件收口 + 83 份冻结清单 + 双仓边界 + `c01.md` 真实性核验） | 3 文件代码收口 **`通过`**；`c01.md` 初稿 `需修复`（已按 4 项纯文档勘误闭环修订） | `未验` / `不可发布` | 确认 `getSafeSessionStorage()` 与 `aiAssistantAdminClient.ts` 3 文件静态与单测通过（全部 83 份冻结代码文件至此 100% 静态通过）；纠偏 `c01.md` 初稿中 Codex R01 编号错位、`P1-11`/`P1-13` 误标、补列 `R-CA-V2`、统一 20 轮口径及归档/1224 表述 |

> 归档路径说明：本会话持久化 `scratch/` 目录（`C:\Users\LengxiQwQ\.gemini\antigravity\brain\ad859355-4e6d-46e7-9a9f-c314207c4541\scratch\`）留存 `design-v3-c01.md`、`design-v3.1-c01.md` 及全部 20 轮独审归档（`reviewer-*.md`）：其中第 1–6 轮（`R-C01-DES` 至 `R-C01-B2A1`）留存完整独审原文，第 7–20 轮（`R-C01-B2A1-R2` 至 `R-C01-FINAL`）留存独审结论摘要与完整 Conversation ID（完整原始消息亦留存于对应子代理会话 `transcript.jsonl`）。

---

## 五、冻结候选范围与 SHA-256 前 12 位指纹清单（共 83 份文件）

> 说明：不含 2 份用户既有未提交说明文件（`scripts/chat-music-sync/README.md`、`src/components/README.md`）及本交付报告 `docs/site-audit-antigravity-dbcc421f-c01.md`。其中 **69 份为现有文件修订**，**14 份为本轮新建文件**（标注 `[新]`）。

### 1. 同步脚本与数据安全（4 文件）
- `a4199c3a221f` `scripts/content-materialization.ts` `[新]`
- `9996fa8f9e27` `scripts/generate-lqips.ts`
- `19837ad6e833` `scripts/reset-content.ts`
- `235d472e2072` `scripts/sync-content.ts`

### 2. 核心协调器、服务、主题组装与布局宿主（17 文件）
- `b65c20db5b35` `src/core/audioCoordinator.ts`
- `3e796d6d5e86` `src/core/overlayCoordinator.ts`
- `c6681e3671f3` `src/core/selectionStore.ts`
- `50eaa10d547b` `src/core/siteActions.ts`
- `dfdbafa4adba` `src/core/siteOverlayState.svelte.ts`
- `7442ac1ba799` `src/core/swupVisitGuard.ts` `[新]`
- `8dc4e01d3100` `src/core/themeResolver.ts`
- `55d530f0ef40` `src/layouts/Layout.astro`
- `63c534e70265` `src/layouts/MainGridLayout.astro`
- `06eae9163b26` `src/layouts/siteHostAdapter.ts`
- `94f5a629e564` `src/services/audioService.ts`
- `0d35f81efee4` `src/services/searchService.ts`
- `d55fbaf787e9` `src/services/siteWallpaperCatalog.ts`
- `85e8aefa6f8d` `src/themes/assembly.ts`
- `b9ef02228cef` `src/themes/families/firefly/family.ts`
- `659aae90348a` `src/styles/host-workspace.css`
- `1ce0be337d9f` `src/styles/pages/chat/message.css`

### 3. 公共工具链（9 文件）
- `e2955807ea80` `src/utils/color-extract-utils.ts`
- `62bbb05a133a` `src/utils/grid-layout-utils.ts`
- `aa228d8998db` `src/utils/immersive-reading-utils.ts`
- `db867c6c79ca` `src/utils/setting-utils.ts`
- `5dc97dd56d5c` `src/utils/sidebar-effective-utils.ts`
- `059baa4fda57` `src/utils/swup-scroll-transition.ts`
- `f34236b9d151` `src/utils/swup-transitions.ts`
- `d5b1d9000f3e` `src/utils/toc-utils.ts`
- `6a3bcdf62cdf` `src/utils/wallpaper-input-guard.ts` `[新]`

### 4. 站内组件与页面（27 文件）
- `d07f773e493d` `src/components/comment/Waline.astro`
- `b9863fc16f4b` `src/components/controls/DisplaySettingsIntegrated.svelte`
- `b70253cd9264` `src/components/controls/Search.svelte`
- `ec8f80e77dbd` `src/components/features/FancyboxManager.astro`
- `8fc01bb97829` `src/components/features/Live2DWidget.astro`
- `fd89c309b6cd` `src/components/features/MusicManager.astro`
- `ea5658143b27` `src/components/features/MusicPlayerView.astro`
- `70559fbe2c59` `src/components/features/SakuraEffect.astro`
- `a7cb8de2f9e4` `src/components/features/SpineModel.astro`
- `fda77ab9f6f7` `src/components/home-themes/HomeThemeInit.astro`
- `a21b3315bbb3` `src/components/home-themes/macaron/feedPagination.ts` `[新]`
- `923cdb9b3eaf` `src/components/home-themes/macaron/MacaronCenterFeed.svelte`
- `6572974e2455` `src/components/home-themes/macaron/MacaronNavbar.svelte`
- `bec6b2a67fd2` `src/components/home-themes/macaron/stickyBottomRail.ts`
- `45f992123cf1` `src/components/home-themes/services/themeRuntime.svelte.ts`
- `71a6fad81d1a` `src/components/home-themes/SiteStyleSwitcher.svelte`
- `15d571fbd08d` `src/components/home-themes/state.ts`
- `db97164afdda` `src/components/home-themes/ThemeChromeSlot.svelte`
- `dea4d54038d5` `src/components/layout/CategoryBar.astro`
- `0e1d01baa910` `src/components/layout/SidebarColumn.astro`
- `4df6ff8ef72e` `src/components/layout/SiteOverlayHost.svelte`
- `08fe0254f431` `src/components/layout/WallpaperSection.astro`
- `aeccd3e2c443` `src/pages/[...page].astro`
- `83b9caf05ace` `src/pages/api/allPostMeta.json.ts`
- `60dac2a039db` `src/pages/chat.astro`
- `edfb02232858` `src/pages/dynamic/index.astro`
- `275b3a73d758` `src/pages/posts/[...slug].astro`

### 5. 聊天工作区消费方与安全边界（16 文件）
- `39446fd0d067` `src/components/pages/chat/aiAssistantAdminClient.ts`
- `59378d6e64f5` `src/components/pages/chat/chatAppearance.ts`
- `f1ab43f499c1` `src/components/pages/chat/ChatModal.svelte`
- `e539c29792e0` `src/components/pages/chat/chatPreferences.ts`
- `76dbeb77f957` `src/components/pages/chat/chatPrivateMusic.svelte.ts`
- `a34a201f3904` `src/components/pages/chat/chatPush.ts`
- `bc1b30ce7f83` `src/components/pages/chat/ChatThreadView.svelte`
- `29ac9f6e7dfd` `src/components/pages/chat/chatViewport.ts`
- `dc8d05324650` `src/components/pages/chat/ChatWindow.svelte`
- `7d00c86c3990` `src/components/pages/chat/music/musicPanelState.svelte.ts`
- `ffbe6c803963` `src/components/pages/chat/services/auth.ts`
- `92b41eb69003` `src/components/pages/chat/services/format.ts`
- `aaa5bc8226a0` `src/components/pages/chat/stores/chatEngine.svelte.ts`
- `d74729be2f18` `src/components/pages/chat/stores/chatRoomStore.svelte.ts`
- `b534e4538f1b` `src/components/pages/chat/window/ChatComposer.svelte`
- `8eb5f5adc37a` `src/components/pages/chat/window/chatDraftScope.ts` `[新]`

### 6. 离线单测与架构守卫套件（10 文件：1 加强 + 9 新建）
- `8c5055101171` `tests/refactor/c2b2-chat-consumers.test.ts` `[新]`
- `f4d9b5b6567d` `tests/refactor/c2b2-site-consumers.test.ts` `[新]`
- `260dfc4bea9b` `tests/refactor/chat-draft-scope.test.ts` `[新]`
- `dec88bc73ead` `tests/refactor/content-sync-boundary.test.ts` `[新]`
- `bbca92baf82a` `tests/refactor/coordinator-handles.test.ts` `[新]`
- `68fd71206098` `tests/refactor/old-page-and-rail.test.ts` `[新]`
- `05e80ff78f05` `tests/refactor/selection-store.test.ts`
- `88923935b31c` `tests/refactor/storage-safety.test.ts` `[新]`
- `82f27ac4c290` `tests/refactor/swup-visit-ownership.test.ts` `[新]`
- `e98a7bf8acf8` `tests/refactor/wallpaper-guard.test.ts` `[新]`

---

## 六、已知非阻塞观察项、回归与精确回退策略

### A. 已知非阻塞 P2/P3 观察项（记录透明，留待后续专项顺手收口）
1. **P2-1（分页跨导航粘滞）**：`MacaronCenterFeed.svelte:98-115` 中 `feed.anchorPostId` 无条件优先于 `initRoutePage > 1`，显式从文章页直达 `/3/` 时旧锚点可能覆盖 `/3/` 容量映射（后续可区分一次性换肤锚点与显式分页导航）。
2. **P2-2（聊天同账号跨房待发图片）**：`ChatComposer.svelte` 已完全隔离跨账号草稿/附件与并发上传，但同账号在两个非线程房间间切换时未按 `(ownerKey, roomId)` 隔离 `pendingImages`。
3. **P2-3（Windows 锁冲突错误码扩展）**：`scripts/content-materialization.ts` 当前针对 `errno === 1224` 恢复旧清单条目并 fail-closed 结构化记录 `file-locked` 冲突（不盲目重试覆盖）；`EBUSY`/`EPERM`/`EACCES` 当前走 `throw err` 立即中止，后续可统一纳入结构化 `file-locked` 冲突条目。
4. **P2-4（音频极窄竞态）**：`chatPrivateMusic.svelte.ts` 5 处 `await player.play()` 后过期守卫与 `MusicManager.astro` `'ended'` 监听在同帧极窄重入窗口内可进一步统一同源豁免/版本校验；`DefaultChatShell.svelte` `{#key room.currentRoom}` 切房重建 `MusicPanel` 会瞬态闪烁一次 `"paused"` MediaSession。
5. **P2-5（邻近 `Escape` 与 DEV 极窄路径）**：`SiteStyleSwitcher.svelte:145`、`floating-panel-utils.ts:253` 的 `Escape` 监听可补 `hasActiveBlockingModal(document)`；`dynamic/index.astro` 的无障碍隐藏探针 `<span hidden data-fancybox="dynamic-gallery-probe">` 后续可在放开 `FancyboxManager.astro` 写锁后改由 `<dynamic-gallery>` 显式触发取代。

### B. 按批独立回退方式（禁止使用 `git clean` 或 `git reset --hard`）
- **单文件回退**：对上述 69 份修订文件均可通过 `git checkout -- <path>` 精准回退，对 14 份新建文件可直接 `Remove-Item <path>` 移除（注意按以下契约依赖倒序回退）：
  1. 先回退消费方（Batch C2B-2：`tests/refactor/c2b2-*.test.ts` 与 A/B 路消费方文件）；
  2. 再回退契约层（Batch C2B-1：`audioCoordinator` / `overlayCoordinator` / `siteActions` / `MusicManager` 等）；
  3. 再回退旧页清理与分页吸附（Batch C2A-2：`Waline` / `FancyboxManager` / `CategoryBar` / `feedPagination` / `MacaronCenterFeed` / `stickyBottomRail` / `assembly`）；
  4. 再回退 Swup 归属与流萤布局（Batch C2A-1：`swupVisitGuard` / `selectionStore` / `swup-transitions` / `state` / `themeRuntime` 等）；
  5. 最后回退基础数据与禁存储保护（Batch C1：`content-materialization` / `setting-utils` / `wallpaper-input-guard` / `chatDraftScope` 等）。

---

## 七、后续放行清单（解阻发版前必做项）

1. **启动本地开发服务后执行隔离后台 Chrome 三端点击验收（硬性门禁）**：由用户启动 `pnpm dev`（`4321`）后，另开全新最高阶独立只读审查代理在隔离后台 Chrome 对桌面（`1280/1440px`）、平板（`768/1024/1180/1200px`）、手机（`320/360/390px`）执行 5 套公开主题全组合路径点击实测（含悬停预取失败不解模态锁、慢网提前 `pushState` 换肤、`/404/` 与 `/chat/` 往返、三源音频焦点互抢与暂停续播、手机 `/chat/` 导航抽屉回退、禁存储模式 `/chat/` 冷启与名片点击）。
2. **完成真机抽验**：iOS Safari / PWA、iPad 分屏、Android Chrome 软键盘与锁屏 MediaSession。
3. **排期实施 Batch C3（需 `4321`）**：在 `4321` 运行态下成对迁入 19 份视觉/布局 CSS 与 24 处聊天紧凑断点 `@media` → `html[data-chat-compact="true"]` 原子对齐，以及手机 `14px -> 16px` 根字号与平板两列上限。
4. **专项决策与授权**：由用户拍板两项未决产品交互（Hero 壁纸圆点语义、跨静态分页自动改 URL）及 Batch 4/5 与工作流改动授权。
