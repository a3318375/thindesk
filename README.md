# YoyoDesk

YoyoDesk 是一个自托管的 Codex 和 Pi 网页工作台。你可以在电脑上发起任务，换到手机查看执行日志、回答提问，再回到原会话继续做。CLI 在服务器上运行，浏览器关掉后，已经交给服务器的任务仍会继续。

**适合个人使用。** YoyoDesk 没有登录和多用户隔离。能访问工作台的人可以查看会话，并在你授予的权限内让 CLI 操作服务器文件。默认只监听本机，请勿直接暴露到公网。

[快速开始](#快速开始) · [项目与个人助手](#项目与个人助手) · [运行与配置](#运行与配置) · [开发与测试](#开发与测试)

![终末地风格的个人助手。左侧是项目导航，中间按 Codex 和 Pi 筛选会话，右侧查看备份报告。](docs/screenshots/personal-assistant.png)

截图来自本地演示环境，项目、对话、模型列表和用量数据均为示例。

## 快速开始

准备好 Node.js 24 和 npm。在运行 YoyoDesk 的系统用户下，先安装并配置好 Codex CLI 或 Pi CLI，确认至少一个能在终端正常对话。

```bash
git clone https://github.com/a3318375/yoyodesk.git
cd yoyodesk
npm ci
npm run build
npm start
```

打开 [http://127.0.0.1:3781/](http://127.0.0.1:3781/)。

1. 在「设置 → 模型 → 添加模型」选择运行器和供应商，勾选常用模型。
2. 点「项目」旁的 **＋**，填写名称和服务器上的绝对目录路径。目录不存在时，工作台会尝试创建它。日常问答也可以直接打开「个人助手」。
3. 在输入框左下角确认权限，右下角选择运行器和模型，按 Enter 发送。第一次试用可以先选「仅可查看」，让助手介绍项目结构。

## 项目与个人助手

**项目会话**按工作目录分组。可以拖动项目和同一项目里的会话，也可以通过「…」置顶、置底或上下移动。暂时不用的项目可以归档，在「设置 → 项目管理」重新打开。归档保留聊天和队列，删除项目也不会删除磁盘上的目录。

![经典风格的项目会话，展示游记目录的修改结果和桌面、手机两种阅读方式。](docs/screenshots/conversation.png)

**个人助手**把每条会话显示为一张卡片。点中栏的 **＋** 新建，按 Codex 或 Pi 筛选，或搜索标题、最近消息摘要和模型名。手机点顶栏的双气泡图标切换会话。

- 每张卡片单独保存聊天历史和队列，输入草稿按会话保存在当前浏览器标签页。新建的助手会话共用一个工作目录。
- 项目会话可以通过「… → 移入个人助手」转到卡片列表，保留原目录、原生线程和历史。需要时可从聊天右上角移回。
- 带 **IM** 标记的会话与 QQ、微信 iLink、Telegram 共用。回复只返回该轮提问的原聊天。网页提问不会广播，其他助手卡片也不会自动接收 IM 消息。

<details>
<summary>查看手机会话列表和八张可选头像</summary>

<p>
  <img src="docs/screenshots/assistant-mobile.png" alt="手机上的助手会话列表和筛选栏" width="235">
  <img src="docs/screenshots/assistant-avatars.png" alt="新建会话时选择运行器，头像可以跟随模型或手动指定" width="395">
</p>

头像默认跟随模型，GPT 使用白龙娘，DeepSeek 使用鲸娘。点「… → 编辑助手会话」可改名或固定头像。

</details>

## 消息与执行过程

| 想做什么 | 怎么操作 |
| --- | --- |
| 追加任务 | 运行中按 Enter 会排队。可以修改、取消或调整顺序。发送失败时点消息旁的感叹号重试。 |
| 补充当前任务 | 选择「补充到本轮」，或按 Ctrl / ⌘ + Shift + Enter。若运行器无法接收，消息保留在队列里。 |
| 切换 Codex 和 Pi | 在输入框选择下一条消息使用的运行器。切换时用已保存的对话文字建立新线程，工具状态和旧附件不会完整转移。 |
| 查看具体改动 | 展开执行步骤核对命令、退出码和输出。文件差异来自运行器上报的修改，部分终端命令不会产生可展示的差异。 |
| 回答提问和审批 | 在会话内选择答案、填写补充说明或处理授权。刷新后可以继续处理待答请求。 |
| 查看图片和文档 | 点击图片放大，在多张图片间切换或下载原图。点击消息中的服务器文本文件链接，在右侧预览。 |
| 查看用量 | 打开「上下文洞察」查看项目统计，或在个人助手里点「会话统计」。额度和速度取决于实际回执，费用按手动配置的价格估算。 |

执行日志会把常见命令概括成「查看 Git 状态」「读取文件」「运行测试」等步骤。可以搜索、按状态筛选，或展开某一步查看原始输出。

![展开运行测试这一步，核对 npm test 的输出、退出码与耗时。](docs/screenshots/run-log.png)

## 运行与配置

| 环境变量 | 默认值或用途 |
| --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `3781` |
| `YOYODESK_DATA` | 默认使用 `~/.local/share/yoyodesk/`，保存 SQLite 数据库、附件和运行记录 |
| `YOYODESK_PERSONAL_DIR` | 默认使用数据目录下的 `personal-assistant/` |
| `YOYODESK_CODEX` / `YOYODESK_PI` | 可显式指定对应 CLI 的可执行文件路径 |
| `CODEX_HOME` / `PI_CODING_AGENT_DIR` | 对应 CLI 的配置目录，默认分别为 `~/.codex` 和 `~/.pi/agent` |

**从 ThinDesk 升级**　原有的 `THINDESK_*` 配置继续生效，同名的 `YOYODESK_*` 配置优先。未指定数据目录时，若新目录没有数据库，工作台会继续读取旧目录中的 `workspace.sqlite`。迁移时请先停服并备份整个数据目录。保留原访问地址，可继续使用浏览器里的草稿和待发消息。

**模型与额度**　要使用 OpenCode Go，先在 Pi 中配置该供应商。YoyoDesk 通过 Pi 读取凭据，再获取可用的聊天模型。调整供应商设置后，在「添加模型」窗口点刷新。支持快速模式的 Codex 模型会在输入框显示闪电按钮，启用后可能消耗更多额度。

<details>
<summary>查看模型选择示例</summary>

<img src="docs/screenshots/model-settings.png" alt="为 Codex 添加 OpenCode Go 的 DeepSeek 模型" width="440">

</details>

**会话与进程**　每个 Codex 会话独占一个进程。任务结束后默认空闲驻留 10 分钟，释放后可以续接原线程。可在「设置 → 通用设置」修改驻留时间。Pi 按轮启动 RPC 进程。

**界面与字体**　默认使用经典风格。「设置 → 通用设置」可切换终末地、终末地 II，选择浅色、深色或跟随系统。字体可随风格切换，也可固定为 Geist、Saira 或系统字体。

**数据与备份**　升级前备份数据目录。浏览器端尚未送达的消息保存在 IndexedDB，服务端接收后写入持久队列。项目源码、CLI 凭据和运行数据应分开保管。当前自动化页面仅保存任务配置，尚未提供定时执行器。

## 开发与测试

前端使用 React、Vite、[beUI](packages/ui/) 和 assistant-ui。Node 服务通过 HTTP 和 SSE 与浏览器通信，使用 SQLite 保存会话和消息。独立 worker 调用 Codex app-server 或 Pi RPC，Web 服务重载后可以重新接管运行中的任务。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite，默认代理本地 3781 端口的后端。另开终端运行 `npm start` |
| `npm run dev:beui` | 单独运行仓库中的 beUI 示例 |
| `npm run build` | 检查 TypeScript 类型并构建前端 |
| `npm test` | 使用临时数据库、CLI 和 IM 协议替身运行回归测试，浏览器用例需要 Playwright 对应的 Chromium |
| `npm run test:visual` | 访问运行中的实例并截图。用 `YOYODESK_URL` 指向演示实例，用 `VISUAL_OUTPUT` 指定输出目录 |

开发前请阅读 [AGENTS.md](AGENTS.md)。另见[架构与代码地图](docs/architecture.md)、[界面规范](docs/ui.md)、[接手与部署说明](docs/handoff.md)和[审查记录](docs/review.md)。

### 组件与资源

- [beUI 组件许可](packages/ui/LICENSE) · [assistant-ui Elements 许可](web/src/components/assistant-ui/elements/LICENSE) · [执行日志组件许可](web/src/features/conversation/RunLog.LICENSE)
- [Endfield UI](https://github.com/icaruszezen/endfield-ui) 与[许可](web/public/licenses/endfield-ui.txt) · [Saira 字体许可](web/public/fonts/saira/OFL.txt) · [渠道图标来源](web/src/assets/channels/brands/LICENSE.md)
- 白龙娘和鲸娘头像是参考社区拟人形象创作的 AI 插画。
