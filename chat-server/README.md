# Chat Server 后端源码已迁移

聊天室后端网关（含点歌台、音频流代理、Matrix 跨站互联、Web Push、撤回存档、测试套件与运维脚本）已统一迁移至私有内容仓维护：

- **权威后端仓库目录**：`d:\Projects\lengxiqwq-site-content\chat-server\`（私有仓 `LengxiQwQ/lengxiqwq-site-content`）
- **VPS 生产运行路径**：`/opt/chat-server/`（由 PM2 守护进程 `chat-server` 运行）
- **历史说明**：本目录早期的 28 份增量 `.patch` 补丁文件与旧版后端代码副本均已过时并清理，**请勿在本仓库新建或修改后端源码与补丁**。

## 与主仓前端的联动约定

- **聊天室前端源码**：位于主仓 `src/components/pages/chat/` 与 `src/styles/pages/chat/`。
- **Lottie 动图预览（Matrix 出站贴纸兜底顺序）**：
  1. 首选离线渲染的 GIF 动图（内容仓 `public/assets/stickers/lottie/<name>.gif`，192×192 / 15fps，由主仓 `pnpm lottie:render` 生成）；
  2. 过渡期兼容同目录 `<name>.webp`；
  3. 以上均不可用时回退网关 `GET /api/lottie/:name.webp`（按 `LOTTIE_SPRITE_KEYS` 顺序从精灵图裁切）。
  - 调整 `LOTTIE_SPRITE_KEYS` 时，需同步更新主仓 `src/components/pages/chat/stickerLoader.ts` 与私有仓后端，并重新运行 `pnpm lottie:render`。
- 完整后端架构、回归测试与 VPS 发布运维手册请查阅 `lengxiqwq-site-content/chat-server/README.md`。

## 仅限网关与 Matrix 任务

站点前端按[工作区指南](../docs/chat-page-implementation-plan.md)执行。以下是项目的互联约定。实际协议查 [Matrix Client-Server API](https://spec.matrix.org/latest/client-server-api/)，项目入群策略和兼容回退由私有网关实现。禁止从旧审计或补丁推断当前线上版本。

- 站内闲聊与 Matrix 联邦互联分开。按规范处理消息、贴纸、回应、成员、撤回、已读与 `m.thread` 单层线程。富文本按允许的 HTML 子集转义，贴纸走 `m.sticker` 和合法 `mxc://` 地址，回应使用 `m.reaction` 与 `m.annotation`。
- 房间可能仅限邀请。现有新成员及影子账号流程由具备权限的管理员邀请，再由目标用户加入。发信前确认 membership 已为 `join`。网络失败按既有 Admin Proxy 代发和身份前缀约定处理，不丢消息，不把失败凭据缓存为成功，后续重试。不得绕过房间权限。
- 阅读回执与阅读标记仅在窗口激活聚焦时推进，保留 presence 状态同步。站点换肤不能改变这些语义。

## 运维入口

获准处理服务时先查内容仓 `chat-server/README.md` 的配置、发版与回滚说明，核对实际 Caddy、PM2、Matrix 容器及持久化数据位置。Windows 非交互 SSH 使用 `-n`，连接信息与凭据从授权的本机或私有环境读取，不写入公共文档。只读诊断与重启、部署、数据更改分开授权。禁止用历史脚本直接覆盖线上网关或数据。
