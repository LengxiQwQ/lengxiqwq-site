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
