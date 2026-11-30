# AI 富文本回复：联调与验收说明

更新日期：2026-12-01。release15 已部署；两条真实网页线程验收与最终 `m.replace` 定向核对完成。390px页面层通过，线程容器自身宽度仍待单独复核。

## 目标与格式约定

同一条AI答案有两种显示通路：本站继续把消息 `body` 当作Markdown交给既有 `ChatMarkdownContent`；原生Matrix客户端读取 `format: "org.matrix.custom.html"` 与 `formatted_body`。Matrix规定 `body` 是纯文本正文，`formatted_body` 是该正文的格式版本；本项目需要确保两者表达相同答案，而不是把HTML标签塞进Markdown正文。参考 [Matrix Client-Server API：`m.text`](https://spec.matrix.org/latest/client-server-api/#mtext) 与[富文本回复回退说明](https://spec.matrix.org/latest/client-server-api/#fallbacks-for-rich-replies)。

编辑消息时，`m.new_content` 需要包含本次编辑后的 `body`、`format`、`formatted_body` 和关系字段。Matrix的外层 `m.replace` 事件不应让网关改读旧答案。

当前网站渲染链路是 `ChatThreadModal -> ChatMessage -> ChatMarkdownContent`。`ChatMarkdownContent` 按本站GFM选项解析粗体、斜体、行内/围栏代码、列表、链接和表格；raw HTML token 以文本方式输出。链接只允许HTTP、HTTPS、mailto或本站根相对路径，外链带 `noopener noreferrer`。代码块初始以转义文本显示，再用 highlight.js 输出高亮HTML。不要把 Matrix `formatted_body` 原文直接送入 Svelte `{@html}`。

网关 `chat-server/src/matrix/sync.mjs` 当前保留了现有Matrix消息转换规则。本轮增加了窄范围的本站AI分支：必须同时满足发送者精确等于配置 `AI_BOT_USER_ID`、`format` 为 `org.matrix.custom.html`、`m.mentions.user_ids` 明确为空数组、`m.mentions.room` 不为 `true`，才把 `body` 原样放进本站消息内容。其他账号、提及字段缺失或非空、房间提及仍走既有格式转换。网关收到编辑时对 `m.new_content` 再走同一个解析函数。

## 验收分层

### A. 本地隔离回归

以下检查只运行固定样例，不访问Matrix、聊天房间或模型：

- `lengxiqwq-site-content/chat-server/test/matrix-ai-markdown.test.mjs` 覆盖：AI答案同时含矩阵账号链接和Markdown结构；AI答案不含成员链接；`m.replace` 的 `m.new_content`；同一AI发送者缺省提及字段；非AI的显式空提及字段；房间提及继续走旧路径。
- 本轮命令 `node --test test/matrix-ai-markdown.test.mjs` 在私有 `chat-server` 仓库通过：4项通过。该结果只证明网关选择并保留正确正文，不证明AI出站、部署或浏览器显示已经联通。
- AI出站代码候选应另用受控事件验证：`strong`、`em`、行内 `code`、围栏 `pre`、普通安全链接、无序/有序列表、两列表格；在 `m.new_content` 中同样验证。
- 安全样例检查 `javascript:`/`data:`链接、script/event handler及HTML注入文本不会执行；本站不得新增对原始Matrix HTML的直接执行渲染。

### B. 候选部署核对

release15 已由主代理确认部署。部署核对结果：AI `ok`、`synced`、`pending=0`，gateway HTTP 200，Matrix 正常。分别记录AI服务版本、聊天网关版本和本地前端源码状态；健康状态本身不证明最终编辑事件包含正确的富文本字段。检查不输出访问令牌、API密钥、完整环境变量或公共聊天内容。

### C. 真实网页验收

主代理通知开始后，用新的后台浏览器标签打开本地聊天页面，不操作用户已打开的标签或开发服务。仅在自己新建的AI测试线程里测试，不浏览、复制或截图无关的公共聊天室消息。

最多发起两次真实Groq请求：

1. 新开一个AI测试线程，请它给一条短Markdown示例，包含少量粗体重点、斜体、行内代码、两行代码块、一个本站链接；可以自然附一个很小的两列表格。观察实际输出，不要求模型在一次回答中一定生成每种元素。受控回归负责穷举协议结构。
2. 另开一个全新的AI测试线程，再写入两三个安全的虚构讨论点，例如活动地点已定、时间和预算未定，然后只问“帮我总结这段聊天”。不额外要求固定段落、禁止列表或统一模板；观察回答是否自然表达已知事实与未定信息，按内容自然分层即可，不强制段落数量。

对每条AI回复，只检查该测试消息自身的DOM。优先从自建消息行的 `data-msg-uid` 取得精确事件ID；只有DOM没有事件ID时才考虑源码面板。再在开发者工具中按需查询：

```js
const message = document.querySelector('[data-msg-uid="<自己的AI消息msgUid>"]');
({
  strong: message?.querySelectorAll(".chat-md-body strong").length,
  em: message?.querySelectorAll(".chat-md-body em").length,
  inlineCode: message?.querySelectorAll(".chat-md-body code.chat-md-code").length,
  codeBlocks: message?.querySelectorAll(".chat-md-body pre.chat-md-pre").length,
  links: [...(message?.querySelectorAll(".chat-md-body a.chat-md-link") ?? [])].map((a) => ({ href: a.href, target: a.target, rel: a.rel })),
  listItems: message?.querySelectorAll(".chat-md-body .chat-md-li").length,
  tables: message?.querySelectorAll(".chat-md-body table.chat-md-table").length,
  quoteCards: message?.querySelectorAll(".chat-reply-quote").length,
});
```

`<strong>`、`<em>`、代码、列表、表格只有在模型这次实际生成对应内容时才计入显示检查；安全样例负责保证它们的固定覆盖。链接应能点击且协议有效。`quoteCards` 应为 `0`，同时线程回复仍属于测试线程。

AI 会先发送处理中消息，再通过 `m.replace` 编辑成最终答复。消息“查看消息源码”面板可能只读取最初的 progress event；若其中只有“已接收，正在处理”正文，不可把它当作最终富文本证据。只有确认查看到最终编辑事件后，才核对 `content.m.new_content.body`、`format`、`formatted_body`。若源码面板无法取得这条最终编辑事件，部署代理B可按本次测试 bot 消息 Event ID/线程 root 定向读取对应 `m.replace`，并且只反馈 `format` 是否正确、标签计数及正文与格式HTML的摘要；不输出token、完整回复或其他房间正文。若无法进行该定向核对，DOM结果只证明本站显示，Matrix标准HTML通路仍标记待验。

最后在约390px视口确认测试线程和该回复无页面级横向溢出；仅记录 `document.documentElement.scrollWidth <= window.innerWidth` 与线程容器的横向状态，不导出页面文本或整页截图。

### 本轮真实验收结果（2026-12-01）

- release15 部署与健康检查通过：AI `ok` / `synced` / `pending=0`，gateway 200，Matrix 正常。
- 两次独立的真实网页 `@汐铃` 请求均在各自线程收到回复，没有重发。第一条线程DOM合计 `strong=1`、`em=1`、`code=2`、`pre=1`、`a=2`（其中一条链接来自用户测试提示）；AI最终 `formatted_body` 元数据为 `strong=1`、`em=1`、`code=2`、`pre=1`、`a=1`。本次没有表格；线程 quote-like 元素为0。
- 第二条仅要求总结虚构活动讨论。回复用两个自然段区分已定地点与未定时间/预算；DOM为 `p=2`、`ul=0`、`ol=0`、`li=0`，线程 quote-like 元素为0。
- 390px检查时 `window.innerWidth=390`、`document.documentElement.clientWidth=390`、`document.documentElement.scrollWidth=390`、`document.body.scrollWidth=390`，页面层横向溢出为否。线程打开状态下的容器自身横向宽度未单独记录，保留待验。
- 部署代理B按两条自建事件定向检查最终编辑：各有1条 `m.replace`，`m.new_content.format=org.matrix.custom.html`，线程关系存在，正文可见文本摘要hash匹配；第一条HTML含 `a=1`、`code=2`、`em=1`、`p=3`、`pre=1`、`strong=1`，第二条含 `p=2`。没有读取其他房间正文或输出token。

## 当前状态

- [x] 本地网关Markdown保留条件及4项隔离回归通过。
- [ ] AI出站 `body`/`formatted_body` 及编辑候选通过受控结构验证。
- [x] 主代理确认 release15 候选部署版本及服务健康状态。
- [x] 真实网页富文本与自然摘要验收（两次真实模型请求；DOM只查自己的测试回复）。
- [x] 确认两条最终 `m.replace` / `m.new_content` 而非处理中消息带有对应的Matrix格式字段及线程关系；取证仅限本次测试bot事件。
- [x] 390px手机视口页面层无整页横向溢出。
- [ ] 390px线程打开状态下容器自身无横向溢出。

上述未完成项代表受控出站样例覆盖与打开线程时的容器宽度检查；不能由健康检查或页面层宽度替代。
