# 汐铃站长管理接口与历史分工

> 本文记录 2026-11-30 的站内 AI 助手专项。下文的角色、模型、文件范围和授权仅属于当时任务，不适用于当前开发代理。新的站点任务按 [AGENTS.md](../AGENTS.md) 分流。

后端release14及网关已部署，localhost已完成真实资料/头像与模型网页验收；正式静态前端未提交发布。当前验证、限制和部署边界见[使用与验收记录](./ai-assistant-admin-testing.md)。本文件保留共享接口约定，正式前端发布仍单独记录。

## 入口与约束

入口仅位于**对应AI账号的ChatUserDetailModal资料面板内的站长专属区域**。不是站长自己的个人中心；不增加AI徽章/标签。保持文章关闭、免费服务、按线程隔离。普通成员不能访问管理数据。密钥不返回前端或模型，不自动启用付费。

主仓只改组件、工具与文档；私有内容仓ai-assistant负责配置、状态和模型工具，chat-server负责复用Waline站长鉴权转发。禁止主站构建、同步、操作dev或提交推送。子代理不部署、不启动子代理；主代理负责接线与总审。

## HTTP约定

现有聊天网关提供以下接口，浏览器使用已有Waline Bearer token。除identity外均验证站长和目标botId；网关只转发预定义路径到固定回环AI服务，服务端以AI_ADMIN_TOKEN鉴权，不转发浏览器任意URL、密钥或管理身份。

- GET /api/ai/identity → `{ok:true, botId:string, available:boolean}`，公开，仅用于匹配当前资料是否为可管理的AI账号。
- GET /api/ai/admin?botId=... → `{ok:true, dashboard:AdminDashboard}`。
- POST /api/ai/admin/settings → `{botId, expectedRevision, settings:AssistantSettings}` →同上。
- POST /api/ai/admin/restore → `{botId, expectedRevision}` →同上。
- POST /api/ai/admin/avatar → `{botId,avatarUrl}` → `{ok:true,mxcUrl}`；仅接受本站已有头像上传路径，先更新草稿，保存才同步资料。
- POST /api/ai/admin/preview → `{botId, text, settings?:AssistantSettings}` → `{ok:true, answer, usage:{inputTokens?:number,outputTokens?:number}, elapsedMs:number}`。不向Matrix发消息，须记录测试消耗。
- POST /api/ai/admin/tasks/{uuid}/cancel → `{botId}` → `{ok:true}`。
- 错误 `{ok:false,error:string,code?:string}`，401/403未授权、409配置版本冲突、503服务未配置/不可用；错误不返回内部响应原文或密钥。

AI服务内部路径对应/internal/admin、/internal/admin/settings、/internal/admin/restore、/internal/admin/preview、/internal/admin/tasks/{uuid}/cancel。可由内部模块实现统一handler供runtime/main.ts调用。AI_ADMIN_TOKEN未配置时管理接口关闭，原有聊天仍可运行。public identity的botId从网关配置AI_BOT_USER_ID读取，未配置则available=false，不按昵称猜账号。

## 数据形状

所有时间使用ISO字符串，未知值用null，不把未知余额算成0。

```ts
interface AssistantSettings {
  profile: { nickname: string; avatarUrl: string; bio: string };
  aliases: string[];
  persona: {
    instructions: string;
    responseStyle: 'concise' | 'balanced' | 'detailed';
    playfulness: 'low' | 'normal' | 'high';
    emoticons: boolean;
  };
  behavior: {
    paused: boolean;
    allowAllMembers: boolean;
    allowedUsers: string[];
    roomIds: string[];
    articlesEnabled: boolean;
    chatSummaryEnabled: boolean;
    memberLookupEnabled: boolean;
    historyTurns: number;
    historyCharacters: number;
    maxOutputTokens: number;
    defaultHistoryMessages: number;
    maxHistoryMessages: number;
  };
}
interface SettingsSnapshot {
  revision: number;
  updatedAt: string;
  settings: AssistantSettings;
  profileSync: { state: 'synced' | 'pending' | 'failed' | 'unknown'; error: string | null };
}
interface UsageMetric {
  used: number | null;
  limit: number | null;
  remaining: number | null;
  percent: number | null;
}
interface QuotaSnapshot {
  source: 'provider' | 'local' | 'unknown';
  observedAt: string | null;
  periodStart: string;
  periodEnd: string;
  timeZone: 'UTC';
  complete: boolean;
  dailyTokens: UsageMetric;
  dailyRequests: UsageMetric;
  minuteTokens: UsageMetric;
  inputTokensPerMinute: number | null;
  outputTokensPerMinute: number | null;
  warnings: string[];
}
interface AssistantRuntimeSnapshot {
  botId: string;
  name: string;
  provider: string;
  modelId: string;
  deploymentMode: 'cloud_api' | 'self_hosted';
  observedAt: string;
  healthy: boolean;
  synced: boolean;
  paused: boolean;
  queue: { queued: number; running: number };
  capabilities: { chat: boolean; chatSummary: boolean; memberLookup: boolean; articles: boolean };
  context: { scope: 'thread'; historyTurns: number; historyCharacters: number; maxOutputTokens: number };
  quota: QuotaSnapshot;
}
interface AdminTaskSummary {
  id: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  operation: string;
  createdAt: string;
  updatedAt: string;
  elapsedMs: number;
  phase: string | null;
  error: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null };
}
interface AdminDashboard {
  botId: string;
  configuration: SettingsSnapshot;
  runtime: AssistantRuntimeSnapshot;
  tasks: AdminTaskSummary[];
}
```

配置校验建议：昵称1–80、简介至多1000、人设至多6000字符；别名最多10个且非空；historyTurns 0–10、historyCharacters 0–4000、maxOutputTokens 64–1024、默认/最大消息1–100且默认不大于最大。配置不包含服务密钥、供应商地址编辑或站长账号改权。资料同步失败须保留实际状态，不能假称Matrix已修改。预览用草稿，不自动保存配置。

## 2026-11-30 的三个工作包（仅供追溯）

1. 管理后端代理：新增私有ai-assistant管理契约/配置存储/资料同步/内部handler与chat-server鉴权代理路由，含配置版本、恢复与预览接口。**不修改runtime/main.ts、assistant-service.ts、ai-sdk-model.ts或sqlite-task-store.ts**，需要接线以清单交给主代理。
2. 状态与工具代理：新增用量观察/持久记录、任务摘要、额度和自身状态工具；可修改assistant-service.ts、ports.ts、contracts.ts、prompt.ts、ai-sdk-model.ts、sqlite-task-store.ts。**不修改runtime/main.ts、管理配置/handler、chat-server或前端**。通过可注入回调接收当前设置/健康状态；管理handler所需dashboard数据由主代理适配。无法获得官方统计时明确本地/部分，不能捏造。
3. 界面代理：仅修改主仓ChatUserDetailModal和新建AI管理组件/客户端/类型，按上述HTTP与DTO。**不修改ChatProfileModal或后端**。只有站长且identity.botId精确匹配被查看账号时显示管理区。沿用现有设计，区分加载/错误/未知。模型设置只读，密钥不进浏览器。

主代理负责runtime/main.ts动态配置接线、跨模块契约审查、实现遗漏、集成验证及最终文档。先实现并核对，再讨论或执行必要部署；未获Git提交推送指令，不提交。所有新增模块应少耦合、职责清楚，严格类型，适当测试。
