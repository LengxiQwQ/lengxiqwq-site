# 仓库、检查与交付

按当前任务查对应章节。权限以[协作入口](../AGENTS.md)和本次用户指令为准。代码版本、脚本和工作流从当前仓核实。

## 1. 先找正确的数据源

| 任务 | 权威位置 |
| --- | --- |
| 页面、组件、国际化、样式、插件、数据模型 | 主仓 `src/pages/`、`src/layouts/`、`src/components/`、`src/i18n/`、`src/styles/`、`src/plugins/`、`src/content.config.ts` |
| 构建、内容物化、CI、动态接口 | 主仓 `astro.config.mjs`、`scripts/`、`.github/workflows/`、`worker/` |
| 文章、动态、项目、About 等单页 | 内容仓 `content/{posts,dynamic,projects,spec}/`。字段与写作规则查内容仓 `AGENTS.md`，实际集合约束查[主仓 schema](../src/content.config.ts) |
| 站名、导航排序、歌单、友链、评论配置、壁纸映射 | 内容仓 `config/` 下对应模块。主仓只维护开源模板、类型、消费逻辑与[配置说明](../src/config/README.md) |
| 个人头像、图片、壁纸、相册、音频、贴纸源文件 | 内容仓 `public/`。增加贴纸还要核对[元数据、邮件白名单、别名与动态预览](../public/assets/stickers/README.md) |
| 聊天网关、站内 AI 服务、评论后端 | 内容仓 `chat-server/`、`ai-assistant/`、`waline/`。别把主仓的历史脚本当线上源码。邮件端另核实实际部署项目 |

两仓同时改时先改授权范围内的源数据，再改消费逻辑。保留用户原文、观点、段落、链接和媒体路径，按要求做最小编辑。不要为改配置运行同步。内容仓 `content/`、`config/`、`public/` 分别物化到主仓 `src/content/`、`src/config/`、`public/`。同步会清理部分集合、相册、壁纸、展示图、音乐等目录，构建结束还会还原模板。详见[同步脚本](../scripts/sync-content.ts)。

### 贴纸跨仓检查

新增或更名需核对资源、对应 `info.json`、邮件端 `KNOWN_*` 白名单和 `*_NAME_ALIAS` 别名，未知项回退为安全文本，避免给邮件写入不存在的图片。旧资料提到独立的 `waline-comment-system`，私有内容仓也有 `waline/`。先确认实际发送邮件的实现与允许修改的仓，不能盲改两份。`LOTTIE_SPRITE_KEYS` 变化后按[网关约定](../chat-server/README.md)核对离线预览生成和资源同步，构建不会代做渲染。

## 2. 验证与命令副作用

Windows 使用 PowerShell，项目命令在主仓通过 pnpm 执行。运行项目前先只读检测 `Get-NetTCPConnection -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue` 或实际 Astro 进程。不要仅凭旧记录认定服务在运行，端口空闲也不代表有启动或构建授权。不要为规避文件锁删除 `.astro/`、`dist/`、`node_modules/.vite/`。Git 路径转义不需要重命名。

| 目的 | 处理方式 |
| --- | --- |
| 文档 | 核对引用和术语，查新文件及 `git diff --check`。不执行项目编译 |
| 小样式、文案、数值 | 用已运行的 HMR 验证实际页面。无可用环境则记录未验。多主题、切页、响应式代码另按根规则实测 |
| 逻辑与类型 | `pnpm type-check` 检查 TS。`pnpm exec biome check ./src ./scripts` 不带自动修复。涉及 Astro 或 Svelte 且环境就绪时用 `pnpm check:only` 跳过 precheck，同步状态不明时不补跑同步 |
| 会同步或清理 | `dev`、`start`、`check`、`build` 有前置同步，`build` 还有生成和还原步骤。`content:sync` 与 `content:reset` 会改工作区。dev 运行时禁止并发执行。内容仓任务遵守其更严的禁构建、禁同步、禁重置规则 |
| 其他写入 | `lint`、`format` 会改文件。`new-post`、`new-dynamic`、`add-*` 写内容仓。友链检查可能联网并写审计数据。生成卡片、LQIP、贴纸或上传资源前核实[实际脚本](../package.json)及本次权限 |

本轮全站重构不授权构建、同步、自动格式化、远端操作或发布。普通主仓任务也仅在用户明确要求、相关仓规则允许且开发服务未运行时才可构建。不能用 `pnpm check` 绕过同步限制。不要用类型检查代替浏览器验收。

## 3. 提交和双仓推送

仅在用户本次明确委托对应操作时执行。沿用“做完了”作为明确交付口令的约定，需结合上下文判断。陈述他人已完成、请求复核、历史批准均不算发布指令。只要求提交时不附带推送。用户指定单仓就限定该仓。

1. 核对两仓状态、目标分支及将交付的实际变更。逐个文件查差异和暂存内容。禁止 `git add .`、夹带影子、用户未授权改动或秘密。按功能拆分，使用 Conventional Commits，描述用中文。
2. 仅推主仓时正常提交。仅推内容仓时正常提交，不加 `[skip ci]`。双仓联动时先推内容仓，提交消息带 `[skip ci]`，确认成功后间隔 2–3 秒再正常推主仓。前一步失败不要继续假设远端已有数据。
3. 发布前核对[部署工作流](../.github/workflows/deploy.yml)与实际触发条件。主仓对部分 Markdown 路径有忽略规则。若本次主仓不会触发构建，先说明与双仓跳过规则的冲突，不能承诺已部署或自行补触发。单独报告已提交、已推送、已部署各自的证据。

内容仓的提交可能触发主仓 `content-updated` 事件。主仓工作流拉取内容后构建静态站点。不要把旧清单中的成功记录当作当前部署状态。
