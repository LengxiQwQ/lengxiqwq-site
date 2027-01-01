# 友情链接管理与智能爬虫系统架构与维护指南 (Friend Links Architecture & Guide)

> **面向 AI 助手与开发者的核心备忘**：  
> 本项目拥有完整的友情链接生命周期管理体系，包括**前台分类展示**、**本地后台审查面板**、**GitHub Actions 每日全网双向巡检**以及 **GitHub Issues 申请自动审核**。  
> **核心铁律**：全站所有网络探测与反爬穿透逻辑均收敛于单一核心模块，**严禁在其他地方手写重复的抓取逻辑**！改动 1 处必须确保 3 端同时生效。

---

## 1. 架构总览：单一事实源（Single Source of Truth）

全站所有友链相关的自动化任务，底层共享同一个爬虫与连通性探测引擎：

```mermaid
flowchart TD
    Core["<b>核心探测引擎 (Single Source of Truth)</b><br>scripts/check-friends-reciprocal.ts<br><i>• probeUrl / probeWithRetry<br>• verifySiteReachable<br>• verifyAvatarReachable<br>• Cloudflare Jina 穿透<br>• Mix Space / SPA API 嗅探</i>"]

    DailyCI["<b>1. 每日定时巡检工作流</b><br>.github/workflows/check-friends.yml<br>调用: check-friends-reciprocal.ts 全量模式<br>更新: friends-audit.json / friends-health.json"]
    IssueBot["<b>2. GitHub Issues 友链申请审核</b><br>.github/workflows/friend-link.yml<br>调用: scripts/process-friend-apply.ts<br>直接 import 核心引擎函数"]
    DevAudit["<b>3. 全端管理中枢友链面板</b><br>src/pages/console.astro (FriendsManager.svelte)<br>支持手机/网页端登录管理<br>本地走 Vite 中间件，线上走 Worker + GitHub API"]

    Core --> DailyCI
    Core --> IssueBot
    Core --> DevAudit
```

### 核心模块职责分工

| 模块 / 路径 | 角色与职责 | 维护规则 |
| :--- | :--- | :--- |
| [`scripts/check-friends-reciprocal.ts`](../scripts/check-friends-reciprocal.ts) | **全局统一爬虫核心**：反爬伪装、WAF 穿透、动态 API 嗅探、分页遍历、主页/头像存活检测、单站/全量 CLI 入口。 | **核心大脑**：任何关于“怎么抓页面、怎么识别友链、怎么绕过反爬”的修改，**必须且仅在此文件修改**！ |
| [`scripts/process-friend-apply.ts`](../scripts/process-friend-apply.ts) | **GitHub Issues 申请自动化处理**：负责解析 Issue Markdown 表单、格式验证、调用核心引擎核验、向 Issue 发送反馈评论、打标签、写入内容仓 `friendsConfig.ts`（并自动记录精确到分钟的北京时间 `addedAt`）。 | **纯业务包装**：严禁在此编写网络探测代码，直接从 `check-friends-reciprocal.ts` 导入相关探测函数。 |
| [`astro.config.mjs`](../astro.config.mjs) (`friendsAuditDevApiPlugin`) | **本地开发环境审查 API**：支持管理中枢本地模式下的单站现场重测（`probe-single`）、全站自检（`run-full-check`）、友链添加与自定义友链目标地址更新。 | **精简调度层**：单站重测直接以子进程方式调度 `check-friends-reciprocal.ts --site "<siteurl>" --target "<targeturl>"`，杜绝维护重复逻辑。 |
| [`src/components/pages/console/FriendsManager.svelte`](../src/components/pages/console/FriendsManager.svelte) | **站长管理审查中枢（全端可用）**：位于 `/console`。提供友链健康状态指标、分类 Tab（双向正常 / 单向友链 / 失联隔离 / 免检白名单）、单站一键重测、裁决按钮与添加新友链。 | UI 与交互层，本地调用 Vite 中间件，线上登录后调用 Worker 后端并同步 GitHub。 |
| [`src/constants/friends-audit.json`](../src/constants/friends-audit.json) | **友链双向性与健康度状态持久化文件**：记录每个站点的 `missingCount`、`failCount`、`protectedCount`、`lastStatus`、`decision`、`targetUrl` 等。 | 由探测引擎自动读写维护，支持自愈（Auto-healing）。 |

---

## 2. 爬虫底层探测机制（它是怎么检测的？）

为了保证极高的通过率并避免误杀正常网站，爬虫引擎设计了五层渐进式穿透机制：

### 第一层：安全防护与防 SSRF
- 针对申请者提供的 URL 执行严格检验，拦截 `localhost`、私有内网 IP 段（`127.*`、`10.*`、`192.168.*`、`172.16-31.*`）以及云元数据地址，防止针对 GitHub Actions 或本地开发机的 SSRF 探测攻击。

### 第二层：现代浏览器拟真与 Cloudflare / WAF 智能穿透
1. **浏览器标头拟真**：深度模拟桌面 Chrome 133 的 Client Hints（`sec-ch-ua`、`Sec-Fetch-Dest`、`Sec-Fetch-Mode` 等），规避普通 User-Agent 检测。
2. **机房 IP 阻断智能穿透（关键机制）**：
   - **痛点**：许多博主使用 Cloudflare 并开启了 Bot Fight Mode。GitHub Actions 运行在微软 Azure 机房 IP 上，访问会被 Cloudflare 自动拦截返回 `HTTP 403 / 503` 或弹出挑战盾（但在真实用户的家用宽带浏览器中访问是正常的 200）。
   - **穿透方案**：当探测遇到 `403`、`429`、`503` 或特征极小的 Cloudflare 验证页面（`<title>Just a moment...</title>`）时，爬虫自动降级调用只读渲染代理（`https://r.jina.ai/${targetUrl}`）穿透防火墙获取已渲染正文。

### 第三层：多重关键词与全格式反混淆双向匹配
- **通用文本反混淆器（`decodeTextPayload`）**：爬虫不仅比对原始文本，还会同步执行：
  1. **Unicode 转义反解码（`\uXXXX`）**：专门应对现代前端打包器（如 Terser / Babel / Webpack 在 `ascii_only: true` 混淆模式）将汉字编码为十六进制转义符的场景（如将“冷汐的杂货铺”编码为 `\u51b7\u6c50\u7684\u6742\u8d27\u94fa`）；
  2. **URL 百分号编码反解码（`%XX`）**：兼容中文或特殊字符在属性和超链接中被转义的情况；
  3. **HTML 字符实体反解码（`&#x...;` / `&#...;`）**：兼容服务端直接转义输出的实体编码。
- 匹配词库包括全系列本站标识：`lengxiqwq.com`、`冷汐的杂货铺`、`冷曦的小窝`、`lengxiqwq`、`lengxi`、`冷汐`、`冷曦`。

### 第四层：现代 SSR / SSG 内联 Hydration 数据与 SPA 前端 Bundle 深度穿透
面对现代前端框架与静态站点生成器（VitePress、Vue 3 SPA、React、Next.js、Nuxt 3、SvelteKit 等），友链往往不直接以纯 HTML 形式呈现，爬虫执行二级前端穿透：
1. **0 额外网络开销：内联 Hydration 数据脚本快速检索**：
   - 自动扫描 HTML 内联的 `<script type="application/json">` 标签（如 Next.js 的 `__NEXT_DATA__`、Nuxt 3 的 `__NUXT_DATA__`）以及 `window.__INITIAL_STATE__` / `window.__DATA__` 全局挂载，秒级命中预取数据。
2. **同源前端 JS Bundle 静态嗅探与 API 自动反推**：
   - 从页面 `<script src="...">` 与 `<link rel="modulepreload">` 中提取同源脚本产物（全面支持 `.js`、`.mjs`、`.cjs`、`type="module"`）；
   - 自动排除底层数学库（KaTeX/MathJax）、图表库、语法高亮、polyfill、webpack runtime 与通用统计脚本；
   - 按三档相关度排序：最优先探测含 `friend`/`link`/`youlian` 的页面路由 chunk（如 Next.js `/_next/static/chunks/app/friends/page-*.js`），其次探测 `index`/`app`/`main`/`layout`/`api` 模块，并向下追踪二级 `*friend*`/`*link*` chunk；
   - 除了静态关键词匹配，还会从业务脚本源码中自动提取 API 基址（如 `"/api/v1"`、`"/api/v2"`）与相对友链调用（如 `.get("/friends")`），自动拼装高置信度动态接口地址。

### 第五层：现代博客动态 API 深度穿透与通用 JSON 解包
面对需要通过网络请求加载友链的纯客户端应用，爬虫会自动进行多级动态 API 并发穿透：
1. **高置信度嗅探优先 + 版本化 RESTful 矩阵**：
   - 优先并发探测从页面 HTML 与前端 JS Bundle 真实代码嗅探到的接口（如 `/api/v1/friends`）；
   - 同步覆盖 Mix Space / Shiro 专属接口（`mix-space.${domain}/api/v2/links`、`api.${domain}/api/v2/links`）、现代版本化接口（`/api/v1/{friends,links,friend-links,friend-link}`、`/api/v2/{friends,links,friend-links}`）、`/api/x/get_friends/?cat=0/1/2`、`/api-common/friend-link`、`/api/friends`、`/api/links`、`/friends.json`、`/youlian.json` 等；
   - 自动拦截内网 SSRF 与评论/申请/鉴权等非友链列表接口。
2. **通用 JSON 友链列表递归解包与审核门控**：
   - 支持直接数组以及 `{ items }`、`{ data }`、`{ list }`、`{ records }`、`{ rows }`、`{ results }`、`{ data: { items/list } }`、分类分组嵌套数组（`groups[].links` / `categories[].items`）；
   - 对列表型 JSON 严格通过 `isApprovedFriendItem` 过滤待审核/隐藏/拒绝条目及博主自身卡片（`is_me`）。

### 第六层：分页友链探测
- 针对一页只放少量友链、需要翻页的站点，爬虫自动识别包含 `page/2`、`下一页`、`Next` 等分页链接并深入抓取前 2 页（同样剥离评论区噪声）。

### 第七层：无头浏览器真实动态渲染兜底（终极通用 CSR / SPA 穿透）
- 若前面 1～6 层极速探测均未命中，爬虫会懒加载启动系统已安装的 Chrome / Chromium / Edge（通过 `puppeteer-core`，GitHub Actions `ubuntu-latest` 原生内置 `/usr/bin/google-chrome`）执行真实页面渲染：
  1. 拦截所有内网/私有地址请求防 SSRF，跳过图片/音视频/字体资源提速加载；
  2. 等待 `networkidle2` 并自动滚动触发懒加载；
  3. 同步采集两路数据：**渲染完成并剔除评论区/表单后的真实 DOM 文本与超链接** + **运行期拦截到的所有合法 JSON 接口响应（走同一套 `isApprovedFriendItem` 过滤）**；
  4. 全站巡检复用单个浏览器实例并在结束时自动释放；单次探测随用随关不留孤儿进程；
  5. 若运行环境无本地浏览器可用，自动降级调用 `r.jina.ai` 动态渲染代理。

### 慢速网络、冷启动与容错机制：
- **基础超时放宽至 10 秒**：国内许多个人博客部署在家用宽带 NAS、DDNS、内网穿透或海外小主机，首次握手冷启动耗时较长，10 秒超时大幅降低假超时。
- **自动退避重试**：当遭遇偶发网络超时或 502/504 错误时，系统自动等待 1.5 秒进行第 2 次重试。
- **站点主页检测（`verifySiteReachable`）**：检测主页存活性，若遇 403 同样接入 Jina 降级穿透。
- **头像链接检测（`verifyAvatarReachable`）**：对防盗链图片自动注入 `Referer: siteUrl` 进行重试；若头像位于自身域名下且遭遇机房 WAF 403 阻断，系统智能识别并包容。

---

## 3. 状态判定与自愈逻辑（Auto-healing）

持久化状态保存在 [`src/constants/friends-audit.json`](../src/constants/friends-audit.json)：

```json
{
  "https://yukihime.dev/": {
    "missingCount": 0,
    "failCount": 0,
    "protectedCount": 0,
    "lastChecked": "2026-11-06T09:26:57.447Z",
    "lastStatus": "found",
    "lastMessage": "成功匹配关键词: \"lengxiqwq.com\" (https://yukihime.dev/friends/)",
    "targetUrl": "https://yukihime.dev/friends/",
    "decision": "normal"
  }
}
```

1. **自动累计与隔离**：
   - `missingCount`（未检测到反链）：连续 ≥3 次未检测到，状态自动变为 `pending`（单向告警）。
   - `failCount`（404 或网络故障）：连续 ≥3 次失效，状态自动变为 `pending`（失联告警）。
   - 站长可在审查台将站点裁决为 `single`（降级至底部“悄悄关注”区）、`quarantined`（移至“暂时失联”区）或 `whitelisted`（永久豁免免检）。
2. **自动自愈（Auto-healing）**：
   - 只要巡检或单站重测一旦重新 `found` 匹配到友链，系统会自动将 `missingCount`、`failCount`、`protectedCount` 全部清零！
   - 若此前处于 `pending`、`single` 或 `quarantined`，系统将**自动恢复其为 `normal`（双向正常）**，无需人工干预。

---

## 4. AI 维护与排查指南（Developer SOP）

### 黄金规则：改 1 处，3 处同时生效
- **切勿** 在 `astro.config.mjs` 中添加独立的探测代码；
- **切勿** 在 `process-friend-apply.ts` 中手写独立的 fetch / 请求逻辑；
- **只修改** [`scripts/check-friends-reciprocal.ts`](../scripts/check-friends-reciprocal.ts)。

### 本地检查与现场重测

只读代码验证见[仓库流程](repository-workflow.md)。友链单站和全量检查都会访问网络，单站 `--site` 也能写审计与健康数据。先确认任务允许实际重测和更新记录。只读审查时不要运行巡检、点击重测或使用 `--write`。

获准重测时，使用 `pnpm check:friends --site "<站点地址>"`，必要时带 `--target "<友链页地址>"`。对照变更前后的审计文件，仅报告实际结果。

### 排查新站点抓取不到的四步法：
1. **测试直接抓取**：用 `probeUrl(targetUrl, DEFAULT_KEYWORDS)` 测试 HTTP 状态码与正文。
2. **排查是否为反爬 403**：确认是否触发了 Jina 穿透 fallback。
3. **排查是否为现代 SPA / CMS**：查看该站的 Network 请求或 HTML 中的 `<script>`，确认它的友链 API 叫什么（如 `/api/v2/links`、`/api/links` 等），然后将其模式补入 `check-friends-reciprocal.ts` 的 `dynamicApis` 集合中。
4. **验证三端一致**：获准重测后核对后台与脚本的实际结果和错误原因，不预设一定成功。
