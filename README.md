# ThinDesk

运行在个人服务器上的 Agent Web 工作台：浏览器通过同源 HTTP API 和 SSE 连接 Node 服务，由独立运行器调用 Codex app-server 或 Pi RPC，Web 服务可重新接管运行中的任务。界面使用 React 19、beUI Chat App、assistant-ui 会话运行时、Radix 和 Lucide；构建使用 Vite，数据按会话和消息分别保存到 SQLite。

## 界面预览

以下截图使用虚构的「山野手记」和「周末书架」项目，以及专门编写的演示对话。

![项目会话。左侧按项目组织聊天，右侧展示游记目录的修改结果，下方输入框可切换权限和模型。](docs/screenshots/conversation.png)

**执行日志**把工具调用显示为「查看 Git 状态」「读取文件」「运行测试」等步骤。点开「运行测试」可以核对命令、退出码和输出。

![执行日志中展开了运行测试这一步，显示 npm test 的输出和三项通过的测试。](docs/screenshots/run-log.png)

**模型设置**支持按运行器和供应商挑选模型。图中正在给 Codex 添加 OpenCode Go 的 DeepSeek，确认后即可在输入框选择。

<img src="docs/screenshots/model-settings.png" alt="添加模型窗口中已选择 Codex 和 OpenCode Go，并勾选 deepseek-v4.1-flash。" width="440">

## 新会话从这里开始

1. [AGENTS.md](AGENTS.md)：产品边界、开发要求和重载注意事项。
2. [架构与代码地图](docs/architecture.md)：请求、队列、运行器、存储和界面的关系。
3. [接手状态与验证方法](docs/handoff.md)：真实能力、未完成项、运行和排障。
4. [代码审查记录](docs/review.md)：此次修复、验证依据与结构性风险。

使用 `npm run dev:beui` 可以独立打开仓库内的完整 beUI Chat App 示例。正式聊天页的组件、产品适配和验收方法见[界面规范](docs/ui.md)。

ThinDesk 面向个人内网，没有登录或租户划分。本地默认入口为 `http://127.0.0.1:3781/`。

## 本地开发

要求 Node.js 24。首次安装：

```bash
npm ci
npm run build
npm start
```

默认监听 `127.0.0.1:3781`，数据目录为 `~/.local/share/thindesk/`。用 `HOST`、`PORT`、`THINDESK_DATA` 修改。开发用 `npm run dev` 启动 Vite；Vite 默认代理 `127.0.0.1:3781`，生产只绑定 LAN 地址时需另启本地后端。测试会启动独立临时后端，不需要生产 CLI 或真实机器人凭据。

```bash
npm test
npm run test:visual
```

视觉检查访问当前运行实例，支持 `THINDESK_URL`、`VISUAL_OUTPUT`。不要为测试重置生产数据库。不要在当前 Agent 属于生产服务 cgroup 时直接重启服务，详见 AGENTS.md。

## 能力概览

- Codex／Pi 实际发送、原生会话续聊、异步模型目录、停止、重试、继续、持久化追加问题队列。
- Codex 会话支持原生子代理委托，按子线程展示任务、状态和结果。网页和 IM 会话按创建来源显示图标。
- beUI ApprovalCard 展示 Agent 的单题和多步提问，ToolApproval 展示授权操作。可以选择选项、填写多行答案、返回上一题和提交。重新加载后可继续处理待答请求，已提交的答案以服务端回执为准。
- 在「设置 → 模型 → 添加模型」选 Codex 和 OpenCode Go，即可添加 Pi 已配置的 Go 模型。回到输入框选择模型后，由 Codex 执行本轮对话。
- 输入框显示会话模型和思考强度，新聊天沿用上一次运行配置。分段按钮按模型实际支持的档位排列，配置随消息入队。
- 项目名称＋目录、最近会话、折叠分组、重命名、复制、归档、删除和跨标签页更新。
- Markdown、公式、代码、图片和文件附件；历史分页、日志与 diff 按需读取。
- 点击聊天中的网页链接会打开新标签页。服务器文件在右侧抽屉阅读，支持 Markdown 文档相对链接、返回和代码预览。
- 聊天内的中文执行日志支持搜索、状态筛选和单步展开。工具详情显示终端输出或原生差异，TodoList 展示执行计划。
- 每轮原生文件差异汇总：Codex fileChange、Pi edit patch；多次修改按记录累计，不承诺覆盖 shell／write 改动，不提供撤销。
- 实际 Token 与缓存统计、逐日用量恢复、完整洞察页面；费用须手工配置价格，属于估算。
- 个人助手在「新聊天」和「设置」之间。QQ、微信 iLink、Telegram 和网页共享同一会话；网页显示全部，最终回答只投递到该轮提问的原聊天。

定时任务执行、真实项目文件浏览和 Git 操作尚未接通，当前不扩展 IDE 能力。右侧文件面板当前浏览上传附件。具体测试边界见接手文档。

## 目录

| 目录 | 用途 |
| --- | --- |
| `web/src/app/` | 应用装配、页面状态、语言 |
| `web/src/features/` | 项目、输入、对话、设置、面板与洞察 |
| `packages/ui/` | 仓库内的聊天组件库，基于固定版本的 beUI 源码 |
| `web/src/components/` | 共享控件、assistant-ui Elements、附件适配 |
| `server/` | HTTP／SSE、SQLite、持久队列和 CLI 适配 |
| `server/im/` | 官方消息渠道、扫码、去重和投递 |
| `shared/` | 浏览器／服务端模型和纯函数 |
| `tests/` | 本地协议替身、浏览器回归和视觉检查 |
| `docs/` | 架构、接手信息和审查结果 |
| `dist/`、`node_modules/` | 可重新生成的构建产物和依赖 |

渠道 SVG 来自 Simple Icons（CC0），许可在 `web/src/assets/channels/brands/LICENSE.md`；assistant-ui Elements 保留上游 MIT 许可。beUI 副本的许可见 [packages/ui/LICENSE](packages/ui/LICENSE)，集成约定见 [界面规范](docs/ui.md)。项目没有 DSH 或 Lobe UI 运行依赖。
