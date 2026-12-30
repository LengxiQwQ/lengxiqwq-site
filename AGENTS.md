# LengxiQwQ Site — 项目规则与协作手册（AGENTS.md）

> 本文件是 **主代码仓** 的项目宪法。任何 AI Agent（DeepSeek / Claude / Codex 等）在本仓库开会话时都会自动加载它。
> 私有内容仓 `d:\Projects\lengxiqwq-site-content` 有独立的 `AGENTS.md`；两仓规则不一致时，以**更严格**的一条为准。
> 本文件由早期 Antigravity 规则（`~/.gemini/config/rules/lengxiqwq-site-rules.md`）与项目实际约定合并而成，规则条目只增不减。

---

## 0. 10 秒速览（开工前先看这里）

- **站点**：LengxiQwQ / 冷汐 的个人网站，正式地址 <https://lengxiqwq.com>。
- **技术栈**：Astro 7 + Svelte 5 + TypeScript 6 + Tailwind CSS 4 + Biome 2；Node `>=22.23.0`，pnpm `11.22.0`。
- **双仓库**：
  - 主代码仓（本目录）：`LengxiQwQ/lengxiqwq-site` —— 管“网站怎么运行”。
  - 私有内容仓（同级目录）：`LengxiQwQ/lengxiqwq-site-content` —— 管“网站里放什么”。
- **第一问**：这次要改的是 **内容/配置/媒体**，还是 **代码/样式/脚本**？改错仓库会被同步直接覆盖。
- **本地 dev**：若用户运行了 `pnpm dev`（http://localhost:4321），Agent 不启动、不重启、不终止它；但是否正在运行应**先只读检测**，不要盲目假设一直在运行。
- **不要擅自 build**：样式、数值、文案、排版改动靠 HMR 即时生效；全量构建只在用户明确要求时执行。
- **不要擅自提交**：只有用户说“做完了”或“提交推送”才允许 `git commit` / `git push`。
- **VPS 与聊天室**：VPS 运行独立聊天网关与 Matrix 联邦，SSH 连接 `root@43.134.93.105`（私钥 `$HOME\.ssh\id_ed25519_antigravity`），详见第 8.5 节。

---

## 1. 双仓库职责与修改目标辨析（修改前必查！绝对禁止改错仓库）

主代码仓与内容仓完全解耦，每次接收任务时**必须首先分析任务性质，精准锁定目标仓库**，绝对禁止在代码仓改文章或在内容仓改组件！

### A. 私有内容仓：`d:\Projects\lengxiqwq-site-content`

**凡涉及“数据、正文、个人偏好、私密配置、媒体资源”，必须且只能在内容仓修改！**

- 📝 **文章正文与文稿**：`content/posts/`（所有 Markdown / MDX 博客正文）
- 💬 **动态与说说**：`content/dynamic/`
- 💼 **个人项目数据**：`content/projects/`
- 📄 **专属单页文案**：`content/spec/`（`about.md`、`friends.mdx`、`guestbook.md` 等）
- ⚙️ **个人专属私有配置**：`config/`
  - `siteConfig.ts`（站名、作者名称、头像、Bio、个人多站点切换列表等）
  - `musicConfig.ts`（个人音乐歌单与播放源）
  - `friendsConfig.ts`（个人友链名单与分类）
  - `navBarConfig.ts`（个人导航栏排序、个人特定菜单项）
  - `steamConfig.ts`（包含真实个人 Steam API Key、Steam ID 的私密配置）
- 🖼️ **静态媒体资源**：`public/`
  - 个人相册：`public/gallery/`
  - 电脑/手机壁纸：`public/wallpapers/`
  - 音乐音频文件：`public/assets/music/`
  - 正文与说说引用的图片等

> ⚠️ **红线警告**：严禁在主代码仓的 `src/content/` 或 `src/config/` 修改上述内容！因为代码仓里的这些文件只是构建或本地运行时从内容仓临时物化同步过来的**影子**，一旦执行同步或 CI 构建，代码仓中的改动会被内容仓瞬间覆盖抹掉！

### B. 开源主代码仓：`d:\Projects\lengxiqwq-site`

**凡涉及“功能、样式、页面框架、组件逻辑、构建脚本”，必须在主代码仓修改！**

- 🎨 **样式与主题**：`src/styles/`、Tailwind CSS 类名、CSS 变量、主题配色
- 🧩 **UI 组件与页面**：`src/components/`（Svelte / Astro 组件）、`src/pages/`、`src/layouts/`
- 🌐 **语言与国际化字典**：`src/i18n/`（系统通用词条翻译，非文章正文）
- 🛠️ **底层逻辑与工具函数**：`src/utils/`、`src/plugins/`
- 🤖 **构建与自动化脚本**：`scripts/`、`.github/workflows/`
- 📋 **纯净模板预设**：`src/config/`（仅保留开源主题默认预设/占位符，严禁反向污染个人私密数据）

### C. 两边都要改时

先改内容仓的“数据源”，再改主仓的“消费代码”；本地 `pnpm dev` 的 `predev` 会把内容仓重新物化到主仓。**永远不要反向操作**（先改主仓影子再指望它留下）。

---

## 2. Git 提交与双仓联动推送规则（核心铁律）

- **单次授权原则**：用户要求“提交推送”仅为对该次操作的**单次授权**，绝对不得视作后续修改的长期许可。平时修改后**严禁擅自执行 `git commit` 或 `git push`**，改动必须留在本地供用户测试。
- **唯二允许提交推送的时机**：
  1. 用户明确说 **“做完了”**；
  2. 用户明确下达 **“提交推送”**（或“提交代码”、“push”）的指令。
- **双仓联动检查机制**：
  - 当收到推送指令时，除非用户特别指定单一仓库，必须**同时检查两个仓库**的 Git 状态：
    - 主代码仓：`d:\Projects\lengxiqwq-site`
    - 私有内容仓：`d:\Projects\lengxiqwq-site-content`
- **防重复构建与冲突的时序铁律（双仓联动推送）**：
  - **双仓均有修改时**：
    1. **第 1 步（内容仓带 `[skip ci]`）**：先暂存、提交并推送到**内容仓**（`lengxiqwq-site-content`），**Commit 消息必须包含 `[skip ci]`**（例如：`git commit -m "docs: 更新内容配置 [skip ci]"`）。
       - *核心原理*：阻止内容仓自带的 GitHub Actions 发送 dispatch 触发多余的第一重构建。
    2. **第 2 步（代码仓正常推送触发）**：间隔 2~3 秒后，再暂存、提交并推送到**主代码仓**（`lengxiqwq-site`），正常触发代码仓的部署流水线。
       - *核心原理*：主代码仓构建步骤会自动拉取内容仓的最新 `main` 分支。因为第 1 步已推送到内容仓，拉取到的必定是最新完整内容，最终**只跑单次全量构建**，杜绝并发冲突和重复构建。
  - **仅内容仓有修改时**：
    - 正常提交并推送内容仓，**不要**加 `[skip ci]`，以便其自动触发主站部署流水线。
  - **仅主代码仓有修改时**：
    - 正常提交并推送主代码仓即可。
- **提交前自检**：主仓 `git status` 里通常有大量 `src/config/`、`src/content/`、`public/` 的“已修改/已删除/未跟踪”条目——那是 dev 同步出来的影子，**不要整目录 `git add .`**。只提交本次真正改动的源码文件，并逐文件看 `git diff`。

---

## 3. 本地开发服务器保护与免冲突规则（Local Dev Server Protection）

- **严禁终止本地开发服务**：绝对严禁执行 `Stop-Process`、`kill`、`taskkill` 等命令杀死本地正在运行的 `node`、`astro`、`vite`、`pnpm dev` 等开发服务进程！
- **保障 Localhost 持续可用（先检测再避让）**：用户不一定时刻开着本地 `dev` 服务。执行写盘类检查（如 `pnpm check`、`pnpm content:sync`）前，应**先只读检测**本地 `4321` 端口（如 `Get-NetTCPConnection -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue`）或 `astro dev` 进程是否在运行——**确认正在运行时才避让**；未运行时可正常执行 `pnpm check` 等校验。
- **职责彻底分离（动静分离原则）**：
  - **用户专享**：用户负责在本地终端运行 `pnpm dev`，拥有对本地 `localhost` 开发服务器的唯一控制权。
  - **Agent 纯写码**：Agent 专职进行源码与文本编辑（`edit` / `write`）。
  - **dev 运行时严禁在本地执行全量构建或清理脚本**：当检测到本地 `dev` 服务正在运行时，Agent 严禁执行 `pnpm build`、`astro build`、`pnpm check`、`scripts/sync-content.ts`、`scripts/reset-content.ts`。Windows 下运行中的 dev server 会持有文件句柄，清理或并发构建会直接触发 `EPERM` 文件锁定报错，并打烂本地开发缓存与热重载。
  - **静态与编译检查方式**：
    - `pnpm exec biome check ./src ./scripts`（代码与样式只读检查）
    - **全量 `.ts` + `.svelte` + `.astro` 编译与类型校验**：
      - 若本地 `dev` **未运行**：执行 `pnpm check`（含 `precheck` 内容同步 + `astro check`）；
      - 若本地 `dev` **正在运行**：`predev` 已同步好内容，直接执行 `pnpm check:only`（即跳过 `precheck` 的纯只读 `astro check`，不写盘、不碰文件锁）——也可先用纯内存 `svelte/compiler` 做单文件秒级预检。
    - `pnpm type-check`（`tsc --noEmit --isolatedDeclarations`，只读纯内存）仅覆盖 `.ts`，不能替代 `astro check` 对 `.svelte`/`.astro` 的校验。
    - ⚠️ 注意：`pnpm lint` 实际是 `biome check --write`，会**写盘自动修复**；`pnpm format` 也会写盘。需要“只读”时不要用这两个。

---

## 4. 轻量与数值级修改免编译规则（No Full Build for Minor/Style/Value Changes）

- **充分利用 HMR 实时热更新**：调整样式（Tailwind CSS 类名）、数值、间距（margin / padding）、组件排版布局、纯文案修改等轻量改动，本地 `astro dev` / `vite` 具备毫秒级 HMR 热更新能力，保存即生效，**绝对不要重新跑整个项目的编译或打包流程**。
- **严禁擅自执行全量构建**：严禁在简单数值、排版或样式调整后执行 `pnpm build` 等笨重耗时的全量编译命令，这不仅白白浪费 1~2 分钟时间，还会因并发占用本地资源和产生临时文件锁破坏本地开发环境。
- **构建命令触发条件**：仅在用户明确下达“测试构建”、“跑一下打包看有没有错”，或进行了大规模核心依赖升级/底层架构重构且需要校验类型时，方可按需执行构建。
- **内容类改动**：不需要任何构建，dev server 会自动重建内容集合；改完刷新页面即可。

---

## 5. 常用命令与“读/写”属性（Development Commands）

> 工作目录：主代码仓。所有命令都通过 pnpm 执行。

| 命令 | 实际行为 | 是否写盘 | 使用建议 |
| --- | --- | --- | --- |
| `pnpm dev` | `predev` 同步内容 → `astro dev --host`（4321） | 是 | **用户自己跑**，Agent 不启动 |
| `pnpm start` | 同 `dev` | 是 | 同上 |
| `pnpm build` | 同步内容 + 生成 Steam/GitHub 卡片/LQIP/VNDB + `astro build` + 字体子集 + Pagefind + `postbuild` 还原 | 是（大量） | **仅用户明确要求时** |
| `pnpm preview` | 预览 `dist` | 否 | 需已有构建产物 |
| `pnpm type-check` | `tsc --noEmit --isolatedDeclarations` | 否 | ✅ Agent 首选静态检查 |
| `pnpm exec biome check ./src ./scripts` | Biome 只读检查 | 否 | ✅ 代码/样式只读检查 |
| `pnpm lint` | `biome check --write ./src ./scripts` | 是 | 会**自动改文件**，慎用 |
| `pnpm format` | `biome format --write ./src ./scripts` | 是 | 会**自动改文件**，慎用 |
| `pnpm check` | `precheck` 同步 → `astro check` | 是 | 先查 `4321` 端口：未运行 `dev` 时可执行；运行中避免 |
| `pnpm check:only` | 仅运行 `astro check`（跳过 `precheck`） | 否 | ✅ `dev` 运行时替代 `pnpm check`，全量校验 `.ts`/`.svelte`/`.astro` |
| `pnpm content:sync` | 从内容仓物化 `content/config/public` | 是 | dev 运行时避免 |
| `pnpm content:reset` | 还原纯净模板 | 是（删文件） | **严禁**在 dev 运行时执行 |
| `pnpm new-post` | 在**内容仓** `content/posts/` 新建文章 | 是 | 内容创作首选 |
| `pnpm new-dynamic <文本>` | 在**内容仓** `content/dynamic/` 新建说说 | 是 | 内容创作首选 |
| `pnpm add-friend` / `add-sub` / `add-sponsor` | 维护友链 / 订阅 / 赞助名单 | 是 | 按脚本提示操作 |
| `pnpm check:friends` | 友链双向巡检（全量或 `--site <url>`） | 是（更新审计 JSON） | 见 `docs/friends-management.md` |
| `pnpm check:friends-health` | 友链健康检查 | 是（更新健康 JSON） | 同上 |
| `pnpm update:steam` | 生成 Steam 数据（需私密配置） | 是 | 一般由 CI 做 |
| `pnpm lqips` / `github-cards` | 生成 LQIP / GitHub 卡片数据 | 是 | 构建辅助 |
| `pnpm upload:covers` / `upload:img` | 上传封面 / 正文图片 | 是（远端） | 按脚本提示操作 |

> **原则**：凡是会写盘、会清理、会联网上传的命令，默认都不由 Agent 自行发起；需要时先征得用户同意。

---

## 6. 提交信息规范（Commit Message Guidelines）

统一遵循 Conventional Commits 规范，所有 commit 描述必须使用中文：

- `feat: ...`：新功能、新组件
- `fix: ...`：缺陷修复、样式异常修正
- `style: ...`：纯样式、排版或数值调整（不影响业务逻辑）
- `chore: ...`：工作流、规则、配置文件或构建依赖维护
- `docs: ...`：文档修改
- `refactor: ...`：不改变外部行为的重构
- `perf: ...`：性能优化

示例：`feat: 新增聊天室点歌台`、`fix: 修复移动端导航栏遮挡`、`docs: 更新项目规则 [skip ci]`。

---

## 自定义 Tooltip 使用原则

- **按实际需要添加，不要默认给每个按钮加提示**：按钮已有清楚的文字时，通常不再用 tooltip 重复按钮文案；纯图标按钮也要结合图标是否易懂、所在场景和提示是否提供额外信息来判断。
- **避免列表中的重复提示**：歌单等重复列表中，每行都有相同的收藏等常见操作时，不要给每个重复按钮添加完全相同的 tooltip；确有必要时再针对具体情境设计。
- **只在有帮助时使用**：对不易理解的图标、需要解释的状态或有价值的补充信息，可使用简短的自定义 tooltip；优先使用项目现有组件，避免同时出现重复的浏览器原生 `title` 提示。
- **保留无障碍信息**：不用 tooltip 不等于删除无障碍名称；纯图标按钮仍应提供准确的 `aria-label`，键盘焦点提示也应保留。

---

## 交互响应优先原则

- 用户点击、触摸或通过键盘触发操作后，应尽快显示明确的响应，不要让用户等待数据或组件加载完成才看到结果。
- 打开个人资料等弹窗、抽屉或面板时，优先立即显示窗口框架；内容尚未准备好时，在内部展示适当的加载状态，加载完成后更新内容。例如点击“个人资料”后先弹出窗口，再加载资料。
- 加载失败时应在合适位置明确提示并提供可行的重试或关闭方式；加载期间仍应允许用户取消或关闭，避免用户误以为点击没有生效。
- 结合操作性质选择反馈方式：已具备的数据直接展示，无需为了形式人为增加加载动画；不要以装饰性动画代替真实响应。
- **加载反馈避免挤动内容**：筛选、排序、切换标签或刷新已有列表时，优先在触发控件旁或控件内用小型加载指示，并预留空间；不要在已有内容上方临时插入加载行或文字，导致列表上下跳动。首次空列表加载、追加分页及错误状态可按场景提供清晰反馈，不必机械套用。

## 点歌台操作铁律

- 点歌、切歌、搜索和切换歌单是正常操作。用户发起操作后立即给出反馈，由后端处理并发、去重、过期请求、取链、换线和恢复。避免用额外确认、冷却、红色警报或反复要求重试来弥补后端问题；多人房间已有的操作权限和投票规则照常执行。
- 按用户选定的录音取音源，优先复用已验证的结果，临时失败先在后台恢复。仅在确实需要用户决定时，在操作位置简短说明发生了什么、歌曲是否已入队、下一步能做什么。把线路故障和初始化细节留在诊断中，避免笼统提示「不可用」「等待一下」，也不要把未成功的操作显示为成功。

## 7. 友情链接与智能爬虫系统维护规则（Friend Links Management SOP）

- **单一事实源原则**：全站所有友链双向探测、连通性检查与 WAF 穿透逻辑统一收敛于 [`scripts/check-friends-reciprocal.ts`](scripts/check-friends-reciprocal.ts)（支持全量批量巡检与 `--site <url>` 单站现场重测）。
- **严禁重复编写抓取代码**：`scripts/process-friend-apply.ts`（GitHub Issues 申请自动化机器人）与 `astro.config.mjs`（本地审查面板重测 API）均直接调度复用该核心引擎，**改动 1 处自动确保 3 处同时生效**。
- **详细架构与排查手册**：遇到反爬阻断、SPA 动态 API 嗅探或维护需求时，请务必首先查阅项目专用指南文档 [`docs/friends-management.md`](docs/friends-management.md)。

---

## 7.5. 表情贴纸与评论邮件通知联动维护规则（Stickers & Mailer SOP）

- **资产归属**：全站评论与聊天室表情存放于 `public/assets/stickers/`（含 `qq/`、`miku/`、`bmoji/`）。
- **杜绝 404 问号裂图**：邮件客户端（尤其是 Gmail 的 Google Image Proxy）在加载不存在的图片时会直接显示蓝白色问号图标 `[?]`。因此，**凡新增、重命名或扩充表情，严禁仅往文件夹丢图片**，必须同步完成以下闭环：
  1. **资产与元数据**：在 `public/assets/stickers/<pack>/` 放入图片，并在对应目录的 `info.json` 的 `items` 列表中登记；
  2. **邮件白名单与别名库**：打开邮件服务核心 `D:\Projects\waline-comment-system\src\utils\mailer.ts`，将新增表情加入已知白名单集合（`KNOWN_*`），并在对应的别名映射字典（`*_NAME_ALIAS`）中配置常见口语别名（例如将口语 `:miku_给心:` 映射为真实的 `抱爱心`，将中文 `:qq_鼓掌:` 映射为 `clap`）；
  3. **安全降级保障**：系统已对未命中表情开启安全文本徽章回退，绝不允许向邮件客户端输出 404 图片地址。
- **参考指南**：详见 [`public/assets/stickers/README.md`](public/assets/stickers/README.md)。
- **聊天室 Lottie 动图预览**：Matrix 贴纸只能携带一张图片，所以动态表情需要一份由 Lottie JSON 离线渲染的 `public/assets/stickers/lottie/<name>.gif`（内容仓，192×192 / 15fps，与互联大厅其他站点一致）。它由主仓 `pnpm lottie:render`（`scripts/render-lottie-stickers.mjs`）生成，产物直接提交，**构建流程不渲染**；`LOTTIE_SPRITE_KEYS` 变动后必须重跑。网关取图顺序与兜底见 `chat-server/README.md`。

---

## 7.8. 全站视觉风格宪法与多主题统一架构铁律（马卡龙二次元手账 × 原版流萤单底座融合）

- **正式风格命名**：**马卡龙二次元手账 × 日系杂货铺风（Macaron Anime Zakka Journal）**，全站内置 5 套主题（`macaron-journal` 默认手账、`macaron-v01` 草莓糖纸、`theme-ocean-soda` 海盐汽水、`theme-cyber-vapor` 霓虹音像店、`classic-firefly` 原版流萤）。
- **完整设计规范、公共原语清单、多主题扩展与排障 SOP**：[`docs/design-macaron-zakka-journal.md`](docs/design-macaron-zakka-journal.md)。**凡涉及主页、任意子页面样式、聊天室顶栏融合、新增皮肤/异构主题或切页交互，动手前必须先查阅该文档**。
- **视觉速记（红线忌讳）**：
  1. **材质与底纸**：燕麦奶油 **20×20 纯点阵手账纸**（禁 `background-attachment: fixed`）+ 扁平哑光纸品插画 + 全局 `#mj-paper-edge` 手工毛边纸（常态浅影、悬停深影）+ 统一 `1.85px` 圆角线性 SVG 图标。
  2. **拒绝脏毛玻璃、3D 拟物、渐变与厚重深纯色**：严禁 Hero 脏灰毛玻璃、球形高光 3D 图钉、拟物塑料/金属渐变、按钮 3D 厚底硬影，以及点击/激活后变丑深纯色块（统一用柔彩底 + 清晰边框 + 强调墨色字）。
  3. **端正摆放、形状克制**：大卡片与所有**长方形按钮一律端正 `0deg`**；仅导航栏/Hero 附近的正方形小图标键可用 2px 虚线微弧框微倾并在悬停回正；顶栏宽幅招牌 Logo 右侧不放赘述风格文字小徽标；荧光笔（导航/Hero）居中向两侧展开，标题扫光用极淡浓度。
  4. **零 AI 味与排版细节**：严禁假实时状态绿点/英文眉标/小圆点/原生 Emoji UI 图标；公告与动态正文横线须与 `line-height` 1:1 对齐，动态条目间无虚线分隔；歌词区透明无底色；文章列表封面固定高度；小站公告不可关闭；导航栏保留全部图标。
- **多主题统一架构与工程复用铁律（高内聚、低耦合、零闪烁、零单页硬编码）**：
  1. **单一宿主骨架（Astro SSR 首帧同构直出 + Swup 4 外壳常驻热切）**：
     - 全站统一运行在 `Layout.astro` → `MainGridLayout.astro` 唯一宿主上；Swup 外 5 大常驻槽位（`ThemeChromeSlot.svelte`：`hero` / `top` / `left` / `right` / `bottom`）在 **Astro SSR 阶段由 `buildMacaronSubpageShellData()` 同步注水直出**（废除首屏异步 fetch 壳层瀑布流）；
     - 切页期间外围顶栏、Hero、左右双侧栏（音乐不断音）与页脚 **100% 常驻同一 DOM 实例不卸载**，Swup 4 仅热替换唯一 `#swup-container`（`visit.animation.wait = true` 防提前变白）；**严禁**回退为在子页面内包裹 `MacaronPageShell.svelte` 重写导航/侧栏/页脚。
  2. **全屏 Hero 仅首页展示、非首页天然 `scrollY = 0` 直出（零滚屏补丁铁律）**：
     - 由 `Layout.astro` SSR `<html data-mj-is-home>` + `HomeThemeInit.astro` + `shell-critical.css` 纯 CSS 控制：**仅首页（`/` 及分页）展示 `#theme-hero-top`（`ZakkaGrandHero`），所有非首页子页从 SSR 第 0 字节起 `display: none !important` 隐藏 Hero，天然在 `scrollY = 0` 直出顶栏 + 三栏工作区**；
     - **绝对严禁**在非首页先强行展开全屏 Hero 再用 `opacity: 0` 启动遮罩、兜底 `setTimeout` 或 `window.scrollTo(0, heroH)` 硬编码跳转！
  3. **全站 28+ 常用/冷门页通用收口 & `/chat/` 聊天室单顶栏合流**：
     - `src/components/home-themes/routes.ts` 开启 `ENABLE_ALL_NON_EXEMPT_SUBPAGES = true`，全站所有常用页与冷门页自动接入，**严禁搞单页白名单硬编码**；9 份子页结构 CSS 统一收口于首屏 `src/styles/pages-bundle.css`（禁拆回单页延迟加载导致切冷门页 FOUC）；子页统一主题质感只改 `src/styles/home-themes/subpage-skin.css`；
     - `/404/` 映射 `layout: "single"`（保留顶栏与页脚，无 Hero 与双侧栏）；`/chat/` 映射 `layout: "workspace"`（**桌面端仅保留顶部唯一常驻的主题顶栏**，隐藏 Hero、双侧栏与底部页脚面板；聊天室内部主题变量在 `src/styles/pages/chat/theme-skins.css` 映射）；
     - 公共 Token/原语只改 `tokens.css` / `primitives.css` / `kit.css`；单套皮肤只改 `src/components/home-themes/skins/<skin-id>/`；全局 `#mj-paper-edge` 滤镜仅在 `Layout.astro` 挂载唯一 1 份。
  4. **六大高频致命踩坑红线（AI 修改代码前必查）**：
     - **防 Swup 切页退回整页刷新**：任何 `{#if}` 条件渲染的下拉菜单、移动端抽屉、搜索弹窗内的 `<a href>`，**严禁在 `onclick` 中同步关闭状态销毁 `{#if}`**（会使 `<a>` 在 `click` 冒泡到 `document` 前脱离 DOM 导致 Swup 4 委托漏拦！必须用 `setTimeout(..., 0)` 延后一拍收起并配合 `swup:content:replace` 兜底）。
     - **防 Vite 多模块副本水合退化与 Dev SSR `ssr_context` 分裂**：保留皮肤元数据必须在 `macaronSkinRegistry.svelte.ts` 源头纯静态定义（**严禁在 `.svelte.ts` 注册表或 `$state` 代理中导入、缓存 `.svelte` 组件构造函数**——会导致 HMR 后子组件闭包绑定旧 `svelte/internal/server` 实例报 `Cannot read properties of null (reading 'function')`，皮肤专属子组件一律在父 `.svelte` 组件内直接静态 `import`）；跨岛共享状态单例（`shellDataStore` / `themeRuntime` / `musicBridge`）在浏览器端挂载到 `globalThis[Symbol.for(...)]`。
     - **防万字长文换肤卡顿**：全站 CSS **严禁使用 `[class*="..."]` 子串属性选择器**或 `html.is-theme-switching *` 通配规则（会触发 Blink `WholeSubtreeInvalid` 造成 1.4s 主线程冻结），一律写具体类名或转义类名（如 `.bg-\(--primary\)`），并保持长文离屏代码块 `content-visibility: auto`。
     - **防顶栏上缝与右侧滚槽空隙**：吸顶哨兵 `.mj-nav-sentinel` 必须 `position: absolute; height: 0` 脱离文档流（禁占 1px 挤出顶栏上缝）；`html` 保持 `scrollbar-gutter: auto`（禁设 `scrollbar-gutter: stable` 在右侧抠出空白槽缝）。
     - **保双侧栏底边智能吸附与三端网格顺序**：双侧栏通过 `stickyBottomRail.ts`（`ResizeObserver` 动态计算 `--mj-rail-sticky-top` + 原生 `position: sticky`）实现滚完侧栏自动锁底、随页脚升起同步上推；修改 `isolation.css` 的 `#main-grid` 时**严禁写 `grid-column/row: auto !important` 覆盖 `grid-area: rail-start | main | rail-end !important`**（否则会打坏平板右栏跨列与手机端“正文在最上、侧栏在下”的顺序），且内层 `.mj-left-rail` / `.mj-right-rail` 必须保持 `height: fit-content`（禁设 `height: 100%`）。
     - **高阶模型真机终审铁律**：凡涉及多主题架构、切页流转或响应式布局改动，独立审查子代理必须指定最高阶推理模型（如 `Gemini Neon (XHigh)`），在隔离后台 Chrome 标签页中通过真实点击（严禁偷懒调 `window.swup.navigate`）完成桌面/平板/手机三端验收。

---

## 8. 项目地图（目录职责）

```text
lengxiqwq-site/
├── src/
│   ├── components/        # Astro + Svelte 组件（布局、卡片、控件、评论、特效等）
│   ├── layouts/           # 页面骨架布局
│   ├── pages/             # 路由页面（首页、文章、归档、友链、相册、聊天室、API 等）
│   ├── content/           # 【影子】dev/build 时由内容仓物化，禁止手改
│   ├── config/            # 【影子】主题默认预设 + 内容仓覆盖，禁止提交私密值
│   ├── i18n/              # i18nKey.ts 词条键 + translation.ts 翻译字典
│   ├── styles/            # 全局 CSS、Tailwind 主题变量
│   ├── utils/             # 日期、内容、路径、性能等工具函数
│   ├── plugins/           # Markdown / 构建插件
│   ├── types/             # 配置与内容类型定义
│   ├── constants/         # 生成产物（LQIP、图标、友链审计缓存等）
│   └── content.config.ts  # 四个集合的 Zod schema（posts/dynamic/projects/spec）
├── scripts/               # 同步、构建、生成、友链巡检、发布辅助脚本
├── docs/                  # 项目级设计与排查文档
├── public/                # 【部分影子】字体、图标、静态资源；相册/壁纸/音乐由内容仓覆盖
├── worker/                # Cloudflare Worker 统一边缘网关（说说/朋友圈/媒体直传）
├── .github/workflows/     # 构建、部署、友链巡检、朋友圈抓取、赞助等自动化
├── astro.config.mjs       # Astro 主配置（集成、Markdown、代码高亮、i18n 等）
└── AGENTS.md              # 本文件
```

几个容易找错的地方：

- 站点标题、作者、头像、Bio、导航项、歌单、友链名单：**内容仓 `config/`**。
- 页面大标题、按钮、通用提示词：主仓 `src/i18n/`（改键值要两边对齐，别只改一边）。
- 文章 schema：主仓 `src/content.config.ts`；文章数据：内容仓 `content/posts/`。
- 友链抓取核心：主仓 `scripts/check-friends-reciprocal.ts`；友链名单：内容仓 `config/friendsConfig.ts`。
- 评论前端配置：内容仓 `config/commentConfig.ts`；Waline 后端：内容仓 `waline/`。

---

## 8.5. VPS 基础设施与聊天室系统运维速查（新会话指南）

> **一句话定位**：网站主体是纯静态博客（部署在 GitHub Pages），动态互动核心（实时双房间聊天室、点歌台、音频流代理、Matrix 跨站互联）部署在独立腾讯云 VPS。

### A. 怎么连接 VPS（SSH 速查）

- **IP / 端口 / 用户**：`43.134.93.105`，端口 `22`，用户 `root`
- **SSH 私钥路径**：`$HOME\.ssh\id_ed25519_antigravity`
- **连接命令模板**（Windows PowerShell 下**务必加 `-n`**，避免子进程等待标准输入挂起）：
  ```powershell
  ssh -n -i $HOME\.ssh\id_ed25519_antigravity -o BatchMode=yes -o StrictHostKeyChecking=no root@43.134.93.105 "<命令>"
  ```

### B. 项目整体是怎么运作的（架构与协作流）

1. **主代码仓** (`d:\Projects\lengxiqwq-site`)：负责页面 UI、组件交互（Astro/Svelte）、样式（Tailwind 4）与构建脚本，代码开源。
2. **私有内容仓** (`d:\Projects\lengxiqwq-site-content`)：负责文章正文、动态、相册、个人专属配置与私密数据，不对外开源。
3. **CI/CD 自动化**：用户修改内容仓或主仓推送后，GitHub Actions 自动拉取内容仓物化到主仓，全量构建静态 HTML/JS 并部署到 GitHub Pages（`https://lengxiqwq.com`）。
4. **边缘网关 Worker** (`worker/`)：Cloudflare Worker 提供说说、朋友圈抓取、媒体直传等轻量无状态 API。

### C. 聊天室系统是怎么运作的（拓扑与数据流）

```text
用户浏览器前端 (src/components/pages/chat/)
    │  WSS: wss://chat-server.lengxiqwq.com/ws
    ▼
[VPS 外部入口] Caddy (Docker 容器, 自动管理 HTTPS 证书)
    │  反向代理至 127.0.0.1:3001
    ▼
[核心网关进程] Node 22 (PM2 守护: chat-server, 入口: /opt/chat-server/server.mjs)
    ├── 房间 1: #闲聊 (chat) ── 本地纯站内私密聊天，不上 Matrix
    ├── 房间 2: #互联茶室 (interconnect) ── 接入 Matrix 跨站联邦大厅
    │       │
    │       ▼ (内部 HTTP: 127.0.0.1:6167)
    │   [Matrix 2.0 服务端] Tuwunel (Docker 容器, 域名 matrix.lengxiqwq.com)
    │       │
    │       ▼ (Matrix 联邦协议 Federation)
    │   跨站互联大厅 (#lobby:detached.online, 与听雨茶室、GBK、Detached 同步)
    │
    ├── [点歌台与音频流] (/opt/chat-server/src/music/)
    │       QQ 音乐 320k 直链解析 + /api/music/stream 签名流代理 (支持 HTTP 206 断点续传)
    │       外部歌单曲目（如网易云来源）通过 resolvePlaylistTrack 自动同名同歌手跨平台匹配
    │
    └── [数据持久化] (/opt/chat-server/data/)
            ├── messages_chat.json & messages_interconnect.json (消息库，原子写入)
            ├── members.json (成员名录与自定义头像/资料持久化)
            ├── music_history.json & music_request_logs.json (点歌历史榜单与流水)
            └── playlists.json & playlist_details.json (歌单与曲目缓存)
```

### D. VPS 常用运维与自检命令

| 操作需求 | 对应执行命令 |
| :--- | :--- |
| 查看聊天网关状态与内存 | `ssh -n ... "pm2 status chat-server"` |
| 查看最新实时日志 | `ssh -n ... "pm2 logs chat-server --lines 50 --nostream"` |
| 重启聊天服务（热更新代码后） | `ssh -n ... "pm2 restart chat-server"` |
| 查看 Docker 容器（Caddy/Tuwunel） | `ssh -n ... "docker ps"` |
| 查看持久化数据目录 | `ssh -n ... "ls -la /opt/chat-server/data"` |

### E. Matrix 规范与聊天室协议铁律（Matrix Client-Server API SOP）

> **官方标准参考**：[Matrix Client-Server API 规范（latest）](https://spec.matrix.org/latest/client-server-api/)。
> 全站聊天室前端组件（`src/components/pages/chat/`）与 VPS 独立聊天网关（`/opt/chat-server/`）的交互设计、数据建模与协议通信，**必须无条件严格遵照 Matrix 官方规范**，严禁臆造非标准私有字段或流程。

1. **唯一权威基准**：
   - 消息体模型、事件类型（`m.room.message`、`m.reaction`、`m.sticker`、`m.room.member`、`m.room.redaction`、`m.read` 等）、媒体资源（`mxc://` URI）、在线状态与 MSC3440 单层线程（`m.thread`）等，全流程遵循 Matrix 规范。
2. **房间入群与邀请机制（Membership & Room Joining）**：
   - **严禁假设房间恒为公开（`public`）**：Matrix 互联房间可能随时由上游站点调整为 `invite`（仅限邀请加入模式）。
   - **新成员邀请直通铁律**：新访客或新注册用户（包括分配的影子 Puppet 账号）进入房间前，**必须先由站长管理员账号（`@lengxiqwq:matrix.lengxiqwq.com`，PL 100）调用 `POST /rooms/{roomId}/invite` 进行主动邀请**，然后再由用户调用 `POST /join/{roomId}` 完成加入。
   - **Membership 校验门控**：向 Matrix 发信前，必须确保用户在目标房间内的 membership 真正处于 `join` 状态；绝对严禁使用 membership 仍为 `leave` 的用户凭据直发消息，否则 Matrix 服务端会直接抛出 `403 M_FORBIDDEN (Auth check failed: sender's membership leave is not join)` 导致同步失败。
   - **平滑降级（Admin Proxy 兜底）**：若因任何外部网络抖动导致新账号入群失败，网关必须立刻平滑降级为 `Admin Proxy`（由管理员账号代发，正文前缀附带 `[ID:xxx];[URL:xxx];[KEY:xxx]`），**绝不允许丢弃任何消息**，且失败状态严禁缓存为正常凭据，确保下次发信继续自动重试升级。
3. **消息格式与富文本（Message Content & Formatting）**：
   - 文本与富文本排版遵循 HTML 格式化子集（`org.matrix.custom.html`），保持安全转义（`escapeHtml`）；
   - 表情贴纸通过 `m.sticker` 投递，统一走媒体服务器转换后的合法 `mxc://` 地址；
   - 表情回应（Reactions）遵循 `m.reaction` 及 `m.relates_to` 的 `m.annotation` 规范。
4. **已读回执与在线状态（Read Receipts & Presence）**：
   - 阅读游标通过 `/receipt/m.read/{eventId}` 与 `/read_markers` 推进，仅在窗口激活且聚焦时合规上报；
   - 在线感知通过 `/presence/{userId}/status` 维持。

---

## 9. 内容模型与写作约定（供判断“该改哪”）

四个集合定义于 `src/content.config.ts`：

### 9.1 文章 `content/posts/**/*.{md,mdx}`

常用 frontmatter：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `title` | string | 必填，文章标题 |
| `published` | date | 必填；`YYYY-MM-DD HH:mm:ss` 无时区时按 **+08:00** 解析 |
| `updated` | date | 可选，更新时间 |
| `draft` | boolean | 默认 `false`；`true` 不参与构建 |
| `description` | string | 摘要/SEO 描述 |
| `image` | string | 封面图路径（通常 `/assets/images/posts/...`） |
| `tags` | string[] | 标签 |
| `category` | string \| null | 分类 |
| `lang` | string | 语言标记 |
| `pinned` | boolean | 是否置顶 |
| `author` / `sourceLink` / `licenseName` / `licenseUrl` | string | 署名与版权 |
| `comment` | boolean | 默认 `true`，是否允许评论 |
| `password` / `passwordHint` | string | 加密文章口令与提示 |
| `series` / `seriesOrder` | string / number | 系列文章与顺序 |

- 正文图片放在 `public/assets/images/posts/<文章名>/`，引用 `/assets/images/posts/...`。
- 支持 MDX、KaTeX、Mermaid、PlantUML、代码组、Callout 等扩展语法。
- 新增文章优先用 `pnpm new-post`（写入内容仓），不要手写错目录。

### 9.2 说说 `content/dynamic/*.md`

- 文件名：`YYYY-MM-DD-HHmmss.md`。
- frontmatter：`published`（必填）、`pinned`、`location`、`tags`。
- 图片放 `public/assets/images/dynamic/`，引用 `/assets/images/dynamic/...`。

### 9.3 项目 `content/projects/**/*.{md,mdx}`

- frontmatter：`title`、`slug`、`published`、`draft`、`order`、`description`、`image`（相对路径如 `./images/x.webp`）、`tags`、`status`、`lang`、`comment`。
- `link` 为数组：`{ label, icon, value, disabled? }`，图标用 Iconify 名（如 `fa7-brands:github`）。
- 项目封面图放 `content/projects/images/`。

### 9.4 单页 `content/spec/*.{md,mdx}`

- `about.md`、`friends.mdx`、`guestbook.md` 等，无 frontmatter schema；正文即页面内容。

### 9.5 写作风格

- 用户是中文母语者，正文以中文为主，语气自然、口语化，拒绝“AI 味”和空洞排比。
- 改动用户原文时只做必要的最小编辑，不要擅自重写观点、删减段落或统一文风。
- 引用外部内容时保留原始链接；图片必须给出可访问路径。

---

## 10. 同步与部署链路（理解“为什么不能乱改”）

### 10.1 本地物化

`predev` / `precheck` / `prebuild` 会执行 `scripts/sync-content.ts`：

```text
内容仓 content/  -> 主仓 src/content/
内容仓 config/   -> 主仓 src/config/
内容仓 public/   -> 主仓 public/
```

同步时会**清理**主仓的 `src/content/{posts,dynamic,projects,spec}`、`public/{gallery,wallpapers}`、`public/assets/music`，再以内容仓为准复制。`postbuild` 再执行 `reset-content.ts` 把主仓还原为纯净模板。

因此：

- 主仓 `src/content/`、`src/config/` 里的个人内容都是**临时影子**。
- 直接改影子 = 下次同步/构建必然丢失。
- 主仓 `git status` 里影子文件的改动**不属于本次代码改动**，不要提交。

### 10.2 CI 部署

- 主仓 `.github/workflows/deploy.yml`：push `main`（忽略纯 `*.md`）、`repository_dispatch: content-updated`、每日 cron、手动触发。
- 构建时把内容仓 checkout 到 `.content-src`，以 `CONTENT_DIR=.content-src` 运行同步与构建，部署到 GitHub Pages。
- 内容仓 `.github/workflows/trigger-build.yml`：push `content/**`、`config/**`、`public/**` 时向主仓发送 `content-updated` dispatch。
- 内容仓 commit 带 `[skip ci]` 时，GitHub Actions 跳过该次 workflow，从而避免双仓同时推送时的重复构建。

### 10.3 双仓推送的标准顺序

1. 内容仓：`git add ... && git commit -m "docs: ... [skip ci]" && git push`
2. 等 2~3 秒。
3. 主仓：`git add ... && git commit -m "feat: ..." && git push`

这样主仓构建拉到的就是刚推的内容仓最新 `main`，只跑一次全量构建。

---

## 11. Windows / 本机环境注意事项

- 系统：Windows 11；终端：PowerShell 7（`pwsh`）。路径使用 `D:\...`，命令里注意引号与中文路径。
- Node `>=22.23.0`，pnpm `11.22.0`（`packageManager` 已锁定，`preinstall` 强制 pnpm）。
- dev server 端口 **4321**；`scripts/dev-process-utils.ts` 会检测已有实例并阻止重复启动（`.dev.lock`）。
- Windows 文件锁常见 `EPERM` / `errno 1224`：同步脚本已做跳过与容错，Agent 不要再叠加清理操作。
- 不要在 dev server 运行时删除 `.astro/`、`dist/`、`node_modules/.vite` 或执行 `content:reset`。
- 长路径/中文文件名在 Git 中会显示为八进制转义，这是正常的，不要因此重命名用户文件。
- 涉及密钥（Steam API Key、Waline 配置、Token）时只读不打印；不要写入日志、提交或截图。

---

## 12. 任务路由表（“我要改 X” → “去 Y”）

| 用户需求 | 目标仓库 | 主要文件 |
| --- | --- | --- |
| 写/改文章、修错别字、换封面 | 内容仓 | `content/posts/...`、`public/assets/images/posts/...` |
| 发说说、改说说 | 内容仓 | `content/dynamic/...`、`public/assets/images/dynamic/...` |
| 改项目介绍、项目链接 | 内容仓 | `content/projects/...` |
| 改 About / 友链页 / 留言板文案 | 内容仓 | `content/spec/...` |
| 改站名、作者、头像、Bio、社交链接 | 内容仓 | `config/siteConfig.ts`、`config/profileConfig.ts` |
| 改导航栏、菜单排序、站点切换 | 内容仓 | `config/navBarConfig.ts`、`config/siteConfig.ts` |
| 改歌单、播放源、歌词 | 内容仓 | `config/musicConfig.ts`、`public/assets/music/` |
| 加/改友链名单与分组 | 内容仓 | `config/friendsConfig.ts` |
| 改 Steam 展示数据 | 内容仓（密钥） | `config/steamConfig.ts` |
| 换壁纸、相册、头像资源 | 内容仓 | `public/wallpapers/`、`public/gallery/`、`public/avatar*` |
| 改组件结构、交互、动画 | 主仓 | `src/components/`、`src/layouts/` |
| 改页面布局、路由、SEO | 主仓 | `src/pages/`、`astro.config.mjs` |
| 改颜色、间距、字号、圆角 | 主仓 | `src/styles/`、组件内 Tailwind 类 |
| 改多主题公共 Token / 纸边 / 按钮原语 | 主仓 | `src/styles/home-themes/{tokens,primitives,kit}.css` |
| 改某一套主题专属配色与手工插槽（手账/草莓/汽水/霓虹） | 主仓 | `src/components/home-themes/skins/<skin-id>/`、`macaronSkinRegistry.svelte.ts` |
| 改全站 28+ 子页面通用主题表面质感 | 主仓 | `src/styles/home-themes/subpage-skin.css`、`src/styles/pages-bundle.css` |
| 改常驻顶栏 / 首页 Hero / 双侧栏底边吸附 / 红心页脚 | 主仓 | `src/components/home-themes/macaron/`、`src/styles/home-themes/{isolation,shell-critical}.css` |
| 改聊天室 `/chat/` 多主题融合与皮肤映射 | 主仓 | `src/styles/pages/chat/theme-skins.css`、`src/styles/home-themes/isolation.css` |
| 新增第 N 套常规主题或电影感异构顺序主题 | 主仓 | `src/components/home-themes/{registry,routes}.ts`、`skins/`、`isolation.css`（`--mj-grid-areas`） |
| 改通用按钮/提示文案 | 主仓 | `src/i18n/` |
| 改文章字段、校验规则 | 主仓 | `src/content.config.ts`、`src/types/` |
| 改友链抓取、巡检、WAF 穿透 | 主仓 | `scripts/check-friends-reciprocal.ts` |
| 改构建、部署、自动化 | 主仓 | `scripts/`、`.github/workflows/` |
| 改评论后端 | 内容仓 | `waline/`、`config/commentConfig.ts` |
| 改聊天室前端 / 点歌台 | 主仓 | `src/pages/chat.astro`、相关组件与配置 |
| 改说说/朋友圈 API、媒体直传 | 主仓 | `worker/`（Hono + D1/KV/R2） |
| 加/改评论与聊天室表情包/贴纸 | 双仓+邮件端 | `public/assets/stickers/`、`info.json` 与 `waline-comment-system/src/utils/mailer.ts` |

---

## 13. 新会话开工清单（Agent Checklist）

1. **读规则**：本文件 + 内容仓 `AGENTS.md`（若任务涉及内容）。
2. **看状态**：`git status --short` 两个仓库；区分“影子同步”与“真实改动”，不要误提交影子。
3. **定仓库**：按第 12 节路由表确认目标仓库；不确定时先问用户，不要猜。
4. **先读后改**：改任何文件前先 `read`，不要凭记忆重写；改动保持最小 diff。
5. **不改无关文件**：不做顺手重构、不统一格式、不升级依赖，除非用户明确要求。
6. **验证**：逻辑改动跑 `pnpm type-check`；样式/文案靠 HMR，不 build；不杀 dev server。
7. **提交**：没有“做完了/提交推送”就停在本地，并告诉用户改了哪些文件、怎么预览。
8. **汇报**：中文、说人话；涉及多文件时列清单；不要贴大段无关日志。

---

## 14. 常见误区（踩过的坑）

- ❌ 在主仓 `src/config/siteConfig.ts` 改站名 → ✅ 改内容仓 `config/siteConfig.ts`。
- ❌ 在主仓 `src/content/posts/` 新建文章 → ✅ 在内容仓 `content/posts/` 新建，或用 `pnpm new-post`。
- ❌ 改完样式跑 `pnpm build` 验证 → ✅ 保存后看 localhost:4321 的 HMR。
- ❌ 为了“干净”执行 `pnpm content:reset` → ✅ 用户没要求就不要动，重置会删掉本地物化内容。
- ❌ 双仓都改时先推主仓 → ✅ 先推内容仓（带 `[skip ci]`），再推主仓。
- ❌ 把 `src/config/` 里的个人 Steam Key、友链、歌单提交到公开仓 → ✅ 这些只属于内容仓。
- ❌ 添加新表情后只丢图片进文件夹 → ✅ 同步更新 `info.json` 与 `waline-comment-system/src/utils/mailer.ts` 白名单与别名映射，防止邮件 404 问号裂图。
- ❌ 用 `pnpm lint` 做“只读检查” → ✅ 用 `pnpm exec biome check ./src ./scripts`。
- ❌ 在下拉菜单/抽屉/搜索弹窗 `{#if}` 里的 `<a href>` 上写同步 `onclick={closeMenu}` → ✅ 用 `setTimeout(..., 0)` 延后收起，避免 `<a>` 冒泡前脱离 DOM 导致 Swup 漏拦变成整页刷新。
- ❌ 在非首页子页强塞全屏 Hero 再靠 JS `scrollTo(heroH)` 或定时器兜底跳转 → ✅ 保持 `data-mj-is-home` 纯 SSR/CSS 控制，仅首页显示 Hero，子页天然 `scrollY = 0` 直出。
- ❌ 只给几个常用子页写死样式白名单或在 CSS 里写 `[class*="..."]` → ✅ 走 `subpage-skin.css` + `pages-bundle.css` 全站通用收口，用精确类名保证万字长文换肤不卡。

---

## 15. 相关文档索引

- 项目说明与双仓架构：[`README.md`](README.md)
- 全站视觉设计规范与多主题架构 SOP：[`docs/design-macaron-zakka-journal.md`](docs/design-macaron-zakka-journal.md)
- 主题配置项说明：[`src/config/README.md`](src/config/README.md)
- 友链系统架构与排查：[`docs/friends-management.md`](docs/friends-management.md)
- 聊天室实现计划：[`docs/chat-page-implementation-plan.md`](docs/chat-page-implementation-plan.md)
- Cloudflare Workers 迁移计划：[`docs/cloudflare-workers-migration-plan.md`](docs/cloudflare-workers-migration-plan.md)
- 内容替换待办：[`docs/CONTENT_REPLACEMENT_TODO.md`](docs/CONTENT_REPLACEMENT_TODO.md)
- 私有内容仓规则：`../lengxiqwq-site-content/AGENTS.md`

---

## Codex 补充规则

Codex 的协作细节见 [`CODEX.md`](CODEX.md)。每次任务仍以本文件的仓库边界、安全要求和操作限制为准；本文件与补充规则不一致时，遵守更严格的一条。

> 规则维护：新增约定请直接追加到对应章节，并在提交信息中用 `docs:` 或 `chore:` 标注。不要删除历史铁律；确需调整时先与用户确认。
