# 项目文档索引

从 [AGENTS.md](../AGENTS.md) 按任务选读。需要查环境、命令副作用、双仓和提交顺序时看[仓库流程](repository-workflow.md)。下表是导航，只有执行全站重构时才按[实施手册第 1 节](site-refactor.md)分配阅读范围。

## 全站重构

| 需要解决的问题 | 打开哪份文档 |
| --- | --- |
| 让另一个 AI 统筹并发架构审计，独立判断代码和标准是否合理 | [审计总负责人提示词与子代理派单说明](site-audit-prompt.md) |
| 已明确授权修改代码，要把整轮重构交给另一个 AI | [重构实施总负责人提示词](site-refactor-prompt.md) |
| 核心、家族、页面、皮肤如何分工，壁纸和偏好如何处理 | [全站架构与改动归属](site-architecture.md) |
| 三端断点、网格、字体、控件、浮层与皮肤怎样统一，先做哪一批 | [全站三端样式与响应式架构标准](site-responsive-architecture.md) · [多端体检原始依据](site-style-responsive-audit.md) |
| 第二轮整改后还有哪些架构缺口 | [main 源码复审与后续任务](site-refactor-main-review.md) · [上一轮独立审查](site-refactor-independent-review.md) |
| 按什么顺序重构，谁可以改哪些文件，如何独立复验 | [全站重构实施手册](site-refactor.md) |
| 哪些阶段已完成，找谁交接，证据和未验项在哪 | [实施记录与审查流水](site-refactor-status.md) |
| 手账家族的纸张、颜色、控件、三端布局有哪些约束 | [手账家族视觉与交互规范](design-macaron-zakka-journal.md) |
| 聊天室如何融入全站并保护输入、消息和连接 | [工作区指南](chat-page-implementation-plan.md) · [聊天室任务提示词](chat-page-prompt.md) |
| 查现有组件与配置的归属 | [组件目录](../src/components/README.md) · [配置说明](../src/config/README.md) |

[项目大纲](../README.md)介绍站点，架构文档规定职责，实施手册规定流程，实施记录只描述当前事实。下方旧任务里的模型、授权、命令与验收结果不继承到新任务。

## 专项资料

- 内容与运营　[内容替换清单](CONTENT_REPLACEMENT_TODO.md) · [友链管理](friends-management.md) · [表情资产](../public/assets/stickers/README.md)
- 站内 AI 助手产品　[规划](ai-assistant-plan.md) · [路线图](ai-assistant-roadmap.md) · [管理契约](ai-assistant-admin-contract.md) · [后台测试](ai-assistant-admin-testing.md) · [富文本测试](ai-assistant-richtext-testing.md)
- 聊天服务与历史审计　[网关说明](../chat-server/README.md) · [迁移审计](chat-gateway-migration-audit.md) · [音乐同步审计](chat-music-sync-audit-2026-11-18.md) · [音乐后端审计](chat-music-backend-audit-2026-11-23.md)
- 独立服务　[Worker 说明](../worker/README.md) · [后台迁移规划](cloudflare-workers-migration-plan.md) · [音乐同步脚本](../scripts/chat-music-sync/README.md) · [队列投票脚本](../scripts/chat-queue-vote-candidate/README.md)

专项资料只适用于对应功能。前端重构不授权修改远端服务、私有内容、后台协议或发布流程。
