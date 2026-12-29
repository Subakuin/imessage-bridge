# iMessage AI Bridge

## 当前版本与安装

当前仓库包含可视化配置中心（中英文）、群聊触发与转发、提示词规则及提示词库、运行日志、后台启停、离线打包器，以及可选的 Hermes MCP 管理接口。普通消息收发不需要关闭 SIP；只有原生引用回复依赖非公开接口与额外设置。

源码安装（macOS 14+、Node.js 22.5+）：

```bash
git clone https://github.com/Subakuin/imessage-bridge.git
cd imessage-bridge
brew install steipete/tap/imsg
npm ci
npm run setup
npm run config:ui
```

首次配置不会自动开启 AI 回复、群聊转发或安装常驻服务。需要常驻时，完成配置后双击 `启动.command`，或运行 `npm run service:install`；查看日志并确认 Messages 权限后再启用接收范围和回复。网页仅监听本机，使用启动时给出的含令牌地址。

已有 `install.sh` 在线安装入口保留。Hermes 用户还可选用 `npm run hermes:setup`：这是旧版集成脚本，会修改 Hermes 配置并可能重启 Gateway，应先阅读 `scripts/setup-hermes.js`；单纯配置 Bridge 不需要运行它。新的 `hermes/` 则是独立的 Bridge 管理技能和 MCP 接口，不包含 Hermes Agent 主程序。

公开源码不携带第三方 `imsg` 二进制、个人提示词、真实 provider 配置、消息数据库或离线成品包。空的 `imsg.command` 会优先选用已备好的 `vendor/imsg/imsg`，否则使用 PATH 中的 `imsg`。下面文档里的 `./vendor/imsg/imsg` 命令适用于完整离线包；源码安装时请改用 `imsg`。

离线打包前，需在 macOS 构建机运行 `npm ci` 和 `npm ci --prefix hermes/mcp --omit=dev`，并自行准备完整的 `vendor/imsg/` 运行目录（含可执行程序、原生回复 helper 和资源 bundles，遵守上游许可证）。然后运行 `npm run pack:offline`。离线包包含双架构 Node 和浏览器，不包含 Hermes 主程序或模型权重；旧的已下载离线包不会随 GitHub 源码更新。

已知限制：RPC 接收仍使用 Node 按行读取，正文含 Unicode 特殊换行符 U+2028 / U+2029 时可能被错误拆帧。可暂时改用单行消息；本次源码同步没有包含该问题的修复。imsg 发送成功返回也不等于收件端已确认送达。

---

这是一个运行在 macOS 上的 iMessage AI 桥接程序。它用 `imsg rpc`
监听 Messages.app，将收到的文本交给选定的 AI 后端，再把答案发回原单聊或群聊。

项目不依赖 BlueBubbles，支持：

- Ollama 本地模型。
- Hermes Agent Gateway。
- NVIDIA NIM。
- OpenAI API。
- 其他 OpenAI Chat Completions 兼容 API。
- 百度千帆 AppBuilder Agent。

## 1. 工作流程

```text
iMessage / SMS
      │
      ▼
Messages.app → ~/Library/Messages/chat.db
      │
      ▼
imsg rpc 长连接
      │
      ▼
bridge.js：范围过滤 → @AI 触发 → 合并消息 → 会话历史 → 提示词
      │
      ▼
Ollama / Hermes / NVIDIA / OpenAI / 兼容 API / 千帆
      │
      ▼
整理模型输出 → imsg rpc → Messages.app
```

程序会忽略自己发送的 AI 消息，防止自动回复循环。同一会话的消息按顺序处理，
运行事件会写入按发送者分表的 SQLite 调试数据库。

## 2. 新配置结构

`.env` **只选择模型配置**：

```dotenv
AI_PROVIDER=nvidia
```

其他设置都放在 `config/` 中：

```text
config/
├── app.json
├── app.example.json
├── README.md
└── providers/
    ├── ollama.json
    ├── hermes.json
    ├── nvidia.json
    ├── openai.json
    ├── openai-compatible.json
    ├── qianfan.json
    └── *.example.json
```

加载规则：

```text
.env 中 AI_PROVIDER=hermes
                 │
                 └──→ config/providers/hermes.json

公共设置 ──────────────→ config/app.json
```

`app.json` 和实际 provider JSON 会包含私密配置，已被 `.gitignore` 忽略。
`.example.json` 是不含密钥的安全模板。更多说明见 [`config/README.md`](config/README.md)。

### 可选：按消息内容选择模型

多模型分流默认关闭，仍使用 `.env` 中选择的方案。开启顶部 “Developer mode” 后，在 “Model” 页可分别选择简单聊天、复杂非技术问题、代码与技术问题使用的方案，并开启分流。只支持配置完整的 `openai-compatible` 方案（可指向不同 Hermes worker）；保存时会检查方案存在、模型和密钥完整。内网部署请将所有方案指向实际可达的内网接口。

默认使用关键词和长度规则分类，不会另行调用模型分类。`/local`、`/nvidia`、`/openai` 可手动指定分类；短追问沿用近期方案。默认备用顺序为简单聊天 → 复杂问题 → 技术问题。分类名不强制绑定特定厂商。备用顺序、追问保持时长和前缀可在 `config/app.json` 的 `model.routing` 中调整，详见 [`config/README.md`](config/README.md)。切换 worker 时使用共享历史建立新会话；关闭分流时仍兼容旧 Hermes 会话键和 ID。

## 3. 依赖

离线部署可使用项目自带打包器：`npm run pack:offline`。它在联网构建机下载并按官方 SHA-256 校验 Node.js，生成 Apple Silicon / Intel 通用的 macOS 14+ `.zip` 包，内含 Node.js、npm 依赖和网页搜索用的 Chromium（`--no-browser` 不带浏览器，`--tar` 输出 `.tar.gz`）。目标机无需 npm install。部署步骤见 [offline/DEPLOYMENT.md](offline/DEPLOYMENT.md)；输出位于 `dist/`，不会包含本机密钥和聊天数据。

构建临时目录位于系统临时目录，成功或失败后自动清理，不再堆积在项目内；已校验的 Node 下载缓存在 `~/Library/Caches/imessage-bridge/node/`，可重复使用。`dist/` 只用于保存成品压缩包、SHA-256 和必要的源码恢复备份。

完整离线包内置 `vendor/imsg/`；GitHub 源码需单独安装 imsg，npm 模块通过 `npm ci` 安装。调试数据库使用
Node.js 内置 SQLite，因此要求 Node.js 22.5 或更高版本。

仍需部署机器提供：

- macOS 14 或更高版本、Messages.app 和已登录的 Apple ID。
- Node.js 22.5 或更高版本。
- 完全磁盘访问权限和 Messages 自动化权限。
- Ollama 程序和本地模型权重（如果选择 Ollama）。
- Hermes Agent 程序（如果选择 Hermes）。
- NVIDIA、OpenAI 或千帆的 API 密钥和网络（如果选择云端服务）。

## 4. 部署

### 4.1 检查 Node.js 和依赖

```bash
cd /path/to/imessage-bridge
node --version
npm --version
npm ls --all
```

要求 Node.js 22.5 或更高版本。

联网重装 npm 依赖：

```bash
npm ci
```

### 4.2 检查 imsg

```bash
./vendor/imsg/imsg --version
./vendor/imsg/imsg chats --limit 3 --json
```

也可使用 Homebrew 版：

```bash
brew install steipete/tap/imsg
```

### 4.3 授予 macOS 权限

给实际启动项目的 Terminal、iTerm、VS Code 或进程宿主授权：

```text
系统设置 → 隐私与安全性 → 完全磁盘访问权限
```

发送消息还需：

```text
系统设置 → 隐私与安全性 → 自动化 → Messages
```

### 4.4 首次创建配置

推荐使用命令行向导，无需先复制或手改 JSON：

```bash
npm run setup
```

也可双击项目根目录的 `首次配置.command`，或运行 `imessage-hermes-bridge setup`。离线包中可运行 `./setup.command`；双击 `install.command` 时，交互式终端会先检查环境再进入此向导。

普通向导依次设置：

- 连接 AI：选择 Hermes、Ollama、OpenAI 兼容接口或千帆，填写地址、**一次模型 ID**及密钥。配置方案名和界面显示名自动生成或沿用，不再反复填写；想自定义时使用 `--advanced`。Hermes 此处填写 Gateway 对外暴露的模型 ID（默认 `hermes-agent`），而非 Hermes 内部使用的 Qwen 等底层模型名。
- 回复范围：先决定是否将 AI 回答发回 iMessage。不开启则跳过接收与触发问题，已有规则保留；开启后按群名称勾选（终端中输入编号）、设置关键词和单聊白名单。默认触发词同时适用于群聊和单聊，专属规则优先。
- 群聊转发：默认回车跳过，不会强制读取 Messages 或新增规则；需要时选择“添加”，按编号多选来源和目标，例如 `1,3` 或 `1-3`。转发独立于 AI，启用后不需要 @AI；我方消息、默认模板等细节放入高级模式。
- 保存前确认：展示一次配置摘要，模型不再重填；网页自动读取这份配置，无需再次输入模型 ID。摘要不显示密钥。确认后只保存配置，不启动后台。

已有完整连接默认沿用，不再询问地址、模型或密钥；也可选“修改 / 补齐当前连接”。离线初始化产生的空密钥模板或示例占位符不视为已完成配置，会进入补齐流程。修改现有自定义连接时保留配置文件标识、显示名及其他未编辑字段。密钥不回显，回车保留已配置的值；保存前显示摘要并再次确认，默认不保存。确认前不会创建真实配置文件，Ctrl+C 或拒绝确认可退出；不自动调用 AI、发送消息、安装或重启服务。读取群聊可能触发 macOS Messages 授权，AppleScript 不可用时自动尝试数据库；仍失败时可重试、跳过或手动填写 GUID。

想先体验流程而不碰真实配置：

```bash
npm run setup:demo
# 或 node scripts/setup.js --demo
```

演示使用独立临时目录和三个模拟群聊，只复制安全示例模板；不访问真实配置、Messages、模型或系统服务。请不要填真实密钥，输入 `demo-key` 即可。可实际点击确认保存，文件也只写在临时目录，正常退出 / Ctrl+C 后自动清理；强行结束进程可能留下临时目录，演示密钥同样不应使用真实凭据。演示不是连接测试；真实部署仍需验证目标机授权及接口连通性。

可以只修改一个栏目：

```bash
npm run setup -- --section ai
npm run setup -- --section forwarding
npm run setup -- --advanced
npm run setup -- --help
```

单独修改转发需要已有有效的 AI 配置（Bridge 启动时会校验模型方案）。只修改指定栏目不会清空另一栏、提示词、历史或数据库。写入前检测配置是否被网页等其他进程修改；原文件以 `.setup-backup-时间戳` 备份并设为 `0600`，写入失败会尝试恢复已替换文件。备份也含密钥，请妥善保管。向导只适用于交互式终端，不支持通过管道传入密钥。

保存后运行 `npm run config:check`，再运行 `npm run service:restart`；首次需要后台常驻时使用 `npm run service:install`。网页也可继续编辑同一套配置。

仍可选择手动创建配置：

如果没有本地配置：

```bash
cp .env.example .env
cp config/app.example.json config/app.json
cp config/providers/ollama.example.json config/providers/ollama.json
chmod 600 .env config/app.json config/providers/ollama.json
```

当前工作区已完成从旧 `.env` 到新结构的迁移。如果从旧版项目升级，可执行：

```bash
npm run migrate:config
```

命令会备份旧 `.env`，迁移公共配置和当前模型配置，最后使 `.env` 只保留
`AI_PROVIDER`。

## 5. 公共 iMessage 配置

编辑 `config/app.json`：

```json
{
  "imsg": {
    "command": "./vendor/imsg/imsg",
    "rpc_timeout_ms": 30000,
    "watch_debounce_ms": 500,
    "watch_buffer_limit": 256,
    "reconnect_delay_ms": 5000
  },
  "messages": {
    "target_chat_guid": "",
    "enable_direct_messages": false,
    "allowed_direct_users": [],
    "auto_reply": false,
    "reply_prefix": "[AI助手]",
    "plain_text": true,
    "split_code_blocks": false,
    "include_own_messages": true,
    "interrupt_on_new_message": true,
    "merge_window_ms": 1500,
    "native_group_reply": {
      "enabled": false,
      "fallback_to_plain_message": true
    },
    "trigger": {
      "default": {
        "enabled": true,
        "keywords": ["@AI"],
        "case_sensitive": false,
        "strip_keyword": true
      },
      "routes": [
        {
          "name": "工程群",
          "chat_guids": ["iMessage;+;替换为真实群组GUID"],
          "is_group_chat": true,
          "keywords": ["@工程助手"]
        }
      ]
    }
  },
  "history": { "max_turns": 6 },
  "model": {
    "timezone": "Asia/Shanghai",
    "system_prompt": ""
  },
  "prompts": { "routes_path": "prompt-routes.json" },
  "debug_database": {
    "enabled": true,
    "path": "data/debug.sqlite3"
  },
  "web_search": {
    "enabled": false,
    "engine": "bing",
    "timeout_ms": 30000,
    "top_n": 5,
    "fetch_pages": true
  }
}
```

安全建议：

- 首次启动保持 `auto_reply: false`。
- 启用单聊时填写 `allowed_direct_users`；空数组表示允许所有单聊。
- 启用群聊回复时填写明确的 `target_chat_guid`；留空表示不限制群聊。

`split_code_blocks: true` 时，回答中用 ``` 围栏包裹的代码会单独发成一条消息：去掉围栏，保留缩进和空行，不带
`reply_prefix`，方便整条复制。代码前总会先发一条带前缀的说明。提示词需要让模型用围栏包裹代码。

查找会话 GUID：

```bash
./vendor/imsg/imsg chats --limit 50 --json
```

## 6. 选择模型

只需改 `.env` 的一行，然后重启 `npm start`。

### 6.1 Ollama

`.env`：

```dotenv
AI_PROVIDER=ollama
```

`config/providers/ollama.json`：

```json
{
  "label": "Ollama 本地模型",
  "type": "ollama",
  "url": "http://127.0.0.1:11434",
  "model": "gpt-oss:20b-64k",
  "keep_alive": "10m",
  "think": "low",
  "num_ctx": 65536,
  "temperature": 0.7,
  "timeout_ms": 300000,
  "max_tool_rounds": 3
}
```

启动和检查 Ollama：

```bash
ollama serve
ollama list
curl http://127.0.0.1:11434/api/tags
```

`model` 必须与 `ollama list` 的完整名称一致。没有模型时执行：

```bash
ollama pull <model-name>
```

Ollama 和 `imsg` 的分工：

```text
imsg 收到 iMessage
  → bridge.js 组装 messages 和历史
  → POST http://127.0.0.1:11434/api/chat
  → Ollama 本地推理
  → bridge.js 提取 message.content
  → imsg 发回 Messages.app
```

### 6.2 Hermes Agent Gateway

Hermes 配置为本地 OpenAI-compatible Gateway。安装 Hermes Agent 后启动：

```bash
hermes gateway
```

官方默认 Gateway 地址为 `http://127.0.0.1:8642/v1`，提供
`POST /v1/chat/completions`。

`.env`：

```dotenv
AI_PROVIDER=hermes
```

`config/providers/hermes.json`：

```json
{
  "label": "Hermes Agent Gateway",
  "type": "openai-compatible",
  "base_url": "http://127.0.0.1:8642/v1",
  "api_key": "填写Hermes的API_SERVER_KEY",
  "model": "hermes-agent",
  "temperature": 0.7,
  "top_p": 1,
  "max_tokens": 4096,
  "timeout_ms": 300000,
  "max_tool_rounds": 3,
  "tools_enabled": false,
  "hermes_session_continuity": true
}
```

测试 Hermes：

```bash
curl http://127.0.0.1:8642/health
```

Hermes Agent 本身可以管理工具，因此此配置默认 `tools_enabled: false`，避免同时启用两层工具调用。
`hermes_session_continuity: true` 会为每个 iMessage 对话发送稳定的
`X-Hermes-Session-Key`，并保存 Hermes 返回的 `X-Hermes-Session-Id`。
首次请求使用 Bridge 历史建立会话，后续请求由 Hermes 从自身会话库读取历史。

### 6.3 NVIDIA NIM

`.env`：

```dotenv
AI_PROVIDER=nvidia
```

`config/providers/nvidia.json`：

```json
{
  "label": "NVIDIA NIM",
  "type": "openai-compatible",
  "base_url": "https://integrate.api.nvidia.com/v1",
  "api_key": "填写新的NVIDIA密钥",
  "model": "openai/gpt-oss-120b",
  "temperature": 1,
  "top_p": 1,
  "max_tokens": 4096,
  "timeout_ms": 300000,
  "max_tool_rounds": 3,
  "tools_enabled": false
}
```

### 6.4 OpenAI API

`.env`：

```dotenv
AI_PROVIDER=openai
```

`config/providers/openai.json`：

```json
{
  "label": "OpenAI API",
  "type": "openai-compatible",
  "base_url": "https://api.openai.com/v1",
  "api_key": "填写OpenAI API密钥",
  "model": "填写账户可用的模型ID",
  "temperature": 0.7,
  "top_p": 1,
  "max_tokens": 4096,
  "timeout_ms": 300000,
  "max_tool_rounds": 3,
  "tools_enabled": false
}
```

项目使用 `POST <base_url>/chat/completions` 和 `messages` 数组，对应
[OpenAI Chat Completions API](https://developers.openai.com/api/reference/cli/resources/chat/subresources/completions)。

### 6.5 其他 OpenAI-compatible API

`.env`：

```dotenv
AI_PROVIDER=openai-compatible
```

编辑 `config/providers/openai-compatible.json`：

```json
{
  "label": "通用 OpenAI-compatible API",
  "type": "openai-compatible",
  "base_url": "https://your-provider.example.com/v1",
  "api_key": "填写服务密钥",
  "model": "provider/model-name",
  "temperature": 0.7,
  "top_p": 1,
  "max_tokens": 4096,
  "timeout_ms": 300000,
  "max_tool_rounds": 3,
  "tools_enabled": false
}
```

### 6.6 百度千帆

`.env`：

```dotenv
AI_PROVIDER=qianfan
```

`config/providers/qianfan.json`：

```json
{
  "label": "百度千帆 AppBuilder",
  "type": "qianfan",
  "app_id": "填写AppBuilder应用ID",
  "api_key": "填写千帆API密钥"
}
```

## 7. 网页搜索、历史和提示词

网页搜索位于 `config/app.json` 的 `web_search`。Ollama 还需模型支持工具调用；
OpenAI-compatible provider 还需将该 provider 的 `tools_enabled` 设为 `true`。

```json
"web_search": {
  "enabled": true,
  "engine": "bing",
  "timeout_ms": 30000,
  "top_n": 5,
  "fetch_pages": true
}
```

- `conversations.json` 保存最近会话历史。
- `history.max_turns` 控制保留轮数。
- `messages.include_own_messages` 会把我方手动发出的消息纳入下一次 Hermes 回复的上下文；带 `reply_prefix` 的 Bridge 回复会被排除。
- `messages.interrupt_on_new_message` 允许新消息中断正在生成的 Hermes 回答。
- `messages.merge_window_ms` 设置连续消息的安静合并窗口；窗口内的多条消息只生成一条回复。
- `messages.trigger.default` 是未匹配群组和单聊使用的默认触发规则。
- `messages.trigger.routes` 按 `chat_guids` 覆盖不同群组的关键词；规则从上到下匹配，
  第一条命中后停止。未触发的消息仍会暂存为上下文。
- `messages.native_group_reply.enabled` 可让群聊回答原生引用触发它的消息；此功能要求
  目标 Mac 已关闭 SIP 且执行过 `imsg launch`。`fallback_to_plain_message: true` 时，
  原生接口不可用会改为普通群消息。
- `forwarding` 可将一个群聊的消息转发到一个或多个目标群聊；该功能独立于 AI 回复范围，
  默认不转发我方或 Bridge 自己发送的消息，以避免转发循环。
- `debug_database` 将消息、触发结果、提示词路由、Session、模型结果和错误写入 SQLite。
- iMessage 发送 `/reset` 可重置当前会话。
- `model.timezone` 用于注入可信当前时间。
- `prompt-routes.json` 可按联系人或群聊切换 `prompts/` 中的提示词。

## 8. 启动与使用

先确保 `config/app.json` 中：

```json
"auto_reply": false
```

运行：

```bash
npm test
npm run config:check
npm start
```

看到下列日志表示监听已连接：

```text
模型配置：nvidia（NVIDIA NIM）
imsg RPC 已连接：version=...，database=.../Library/Messages/chat.db
```

`auto_reply: false` 会调用模型并打印答案，但不发送。确认范围后改为：

```json
"auto_reply": true
```

停止使用 `Ctrl+C`。

### 8.1 群聊消息转发

在 `config/app.json` 中配置源群与目标群的 GUID：

```json
"forwarding": {
  "enabled": true,
  "template": "[转发自 {source_group}]\n发送者：{sender}\n消息：{message}",
  "routes": [
    {
      "name": "K2 制造群组 → 汇总群",
      "source_chat_guids": ["iMessage;+;K2制造群GUID"],
      "target_chat_guids": ["iMessage;+;汇总群GUID"],
      "source_group_name": "K2 制造群组"
    }
  ]
}
```

支持一个源群转发到多个目标群。模板可使用 `{source_group}`、`{source_chat_guid}`、
`{sender}` 和 `{message}`。如需连同你手动发出的消息也转发，在单条规则中加入：

```json
"include_own_messages": true
```

群组 GUID 可用以下命令查询：

```bash
./vendor/imsg/imsg chats --limit 50 --json
```

### 8.2 群聊原生引用回复（仅 SIP 已关闭的 Mac）

在目标 Mac 上确认：

```bash
csrutil status
```

输出应为 `disabled`。然后启动带 IMCore 注入的 Messages：

```bash
./vendor/imsg/imsg launch
```

确认输出中的 `advanced_features` 为 `true`：

```bash
./vendor/imsg/imsg status --json
```

在 `config/app.json` 启用：

```json
"native_group_reply": {
  "enabled": true,
  "fallback_to_plain_message": true
}
```

Bridge 会对群聊中触发它的 `@AI` 消息使用原生“回复”气泡。该机制使用非公开的
Messages 接口；macOS 更新可能影响兼容性。若 `imsg launch` 未生效，默认自动退回普通回复。
若退出或重启 Messages.app，需要再次运行 `imsg launch` 后才能继续使用原生引用回复。

### 8.3 安装为后台服务

项目附带与 Hermes 类似的服务管理命令。先停止当前终端中的旧 Bridge，然后运行：

```bash
npm run service:install
```

如果希望使用独立命令名，可以先在项目目录执行一次 `npm link`，之后使用：

```bash
imessage-hermes-bridge install
imessage-hermes-bridge status
imessage-hermes-bridge restart
```

之后可以使用：

```bash
npm run service:status
npm run service:restart
npm run service:stop
npm run service:start
npm run service:uninstall
```

它会创建当前用户的 macOS LaunchAgent，登录后自动启动并在异常退出后重新拉起。
配置和项目仍保留在当前目录，日志写入
`~/Library/Logs/imessage-hermes-bridge/`。后台 Node 进程需要单独获得完全磁盘访问权限。

### 8.4 使用本机配置中心

不想直接编辑 JSON 时，可以启动仅监听 `127.0.0.1` 的配置中心：

```bash
npm run config:ui
```

也可以双击项目根目录的 `启动配置中心.command`，确认后台 HTTP 服务就绪后自动打开浏览器并退出启动器；关闭终端后网页仍可使用。双击 `关闭配置中心.command` 关闭页面服务。脚本优先使用离线包自带的 Node，源码目录则使用本机 Node，无需手动进入目录。

双击启动成功后，会尝试自动关闭本次启动的 macOS Terminal 窗口。仅定位启动脚本的 TTY，并只关闭没有其他标签页、没有新命令或其他任务的窗口，不退出整个 Terminal 应用。首次可能需要允许控制 Terminal 的自动化权限；权限未允许、多标签窗口、iTerm 等情况会保留窗口，可手动关闭，后台服务不受影响。启动失败保留错误并等待回车，不会关闭窗口。希望保留终端时使用 `BRIDGE_KEEP_TERMINAL=1`，不想自动打开浏览器时使用 `BRIDGE_CONFIG_UI_OPEN=0`。启动日志保存在 `~/Library/Logs/imessage-hermes-bridge/config-ui.log`，含本机访问令牌，仅当前用户可读。

双击根目录的 `启动.command` 可启动 launchd 管理的 Bridge（首次安装，之后复用或恢复已安装服务），并在成功后尝试关窗。首次后台安装也会启用登录自动运行。启动入口不会自动覆盖其他项目的后台服务；关闭启动终端不等于关闭 Bridge；如需停止，关闭网页顶部的 Bridge 开关或运行 `npm run service:stop`。

`npm run config:ui` 是前台调试入口，关闭对应终端可能停止配置中心。离线包的 `config-ui.command` 与中文双击入口使用相同的后台启动逻辑；`start.command` 与 `启动.command` 相同。`foreground.command` 保留前台 Bridge 调试入口，后台可用 `./service.command stop` 停止。

每次启动会检查端口并替换当前项目的旧配置中心，通过启动锁防止并发启动；端口被其他程序占用时会报错，不会结束无关程序。关闭配置中心不影响 Bridge 后台消息服务。命令行也可运行 `npm run config:ui:stop`。

终端会输出一个包含临时访问令牌的本机 URL。配置中心支持：

- 编辑回复行为、单聊白名单、群聊触发规则和转发规则。
- 通过项目内置 `imsg chats` 自动读取群聊名称与 GUID。
- 编辑当前模型提供方，密钥字段只显示占位符并在保存时保留原值。
- 打开顶部 “Developer mode”，在 “Developer settings” 页编辑完整的应用配置和模型 JSON。

配置保存时会生成同目录 `.bak` 备份，并将配置文件权限设为 `0600`。

“Model” 页普通模式只展示 “AI service” 和 “Model ID”：前者选择已配置的连接方案，使用友好名称显示；后者是提交给 API 的模型标识，两者不是同一个设置。“Display name” 只是显示别名，放在开发者模式中，修改不会重命名配置文件。

API 地址在网页中固定为只读，每个方案使用其本地配置里的地址；即使打开开发者模式、修改原始 JSON 或直接提交保存请求，服务端也拒绝新增、删除或更改 `base_url` / `url`。切换已配置的服务可以使用另一个方案自己的固定地址。如需修改部署地址，运行 `npm run setup -- --section ai`，或直接维护本地 provider JSON；网页刷新后读取新地址。

顶部的 “EN / 中文” 按钮可随时切换界面语言，立即生效且不丢失未保存的修改；选择只保存在当前浏览器，不写入 Bridge 配置。下文的界面名称以英文为准，中文界面使用对应译名。界面文字的中文对照集中在 `config-ui/i18n.js`，新增界面文字时在该文件补充译文，缺少译文时显示英文。

语言按钮左侧的三个图标用于切换外观：跟随系统、白天、夜间。默认跟随 macOS 的外观设置；选择立即生效，同样只保存在当前浏览器，不影响未保存的修改。两套颜色集中在 `config-ui/styles.css` 顶部。

顶部的 “Save” 按钮只在有未保存修改时出现。保存时如果 Bridge 正在运行，会自动重启以载入新配置；Bridge 已关闭时只写入配置，下次打开开关时载入。

配置中心提供后台服务状态与开关、默认关键词设置、多群触发/转发、模型方案切换、密钥更换、可视化提示词规则、匹配检查和提示词文件编辑器。连接参数、搜索选项、调试数据库参数在开发者模式的 “Developer settings” 页可直接编辑，其余参数仍可通过完整 JSON 修改。模型方案切换保存后会更新 `.env` 中的 `AI_PROVIDER`。

“Prompts” 页按以下顺序配置，无需编辑 JSON：

1. **默认提示词**：明确显示当前来源，可直接填写、选择 `prompts/` 文件，或沿用 Bridge 默认。选择其他来源会移除冲突的默认覆盖字段；不会静默改写原有文件。旧配置保持原来的优先级：`default_prompt_file` → `default_system_prompt` → `model.system_prompt` → 内置默认。因此以前填写 `model.system_prompt` 却没有效果时，应先检查是否选用了默认文件。
2. **专属规则**：按群聊名称勾选，或填写发送者手机号/邮箱，并指定消息类型。列表内多个发送者/群聊任选一个匹配，不同条件之间必须同时满足，标识匹配忽略大小写。规则从上到下，只使用首个命中规则的完整提示词，替换默认内容，不追加叠加。可以上移、下移、暂停或删除；暂停保留正文与其他配置。更具体的规则放前面，否则可能被通用规则挡住。仅关闭 `enabled` 会跳过该提示词规则，不会关闭 AI 回复。
3. **检查匹配**：选择群聊/单聊、输入发送者，查看命中的规则、来源和正文。使用当前未保存的表单和已保存的文件，和 Bridge 共用匹配逻辑；只做本地检查，不调用模型、发送消息或写入配置。修改后需重新检查。它不检查接收范围、触发词，也不代表 Hermes 后端自身的系统提示词已改变。

提示词来源是替换关系：旧专属规则同时存在 `system_prompt` 与 `prompt_file` 时，以非空正文为准；编辑正文或切换来源后清理冲突字段。默认来源与每条规则都能在普通模式查看，开发者模式只保留原始 JSON；原始 JSON 修改后需应用，未应用时暂时锁定可视化规则，避免覆盖。启用但缺少匹配条件、正文/文件的规则不能保存；暂停规则可作为草稿保留。服务端保存前还检查引用文件是否位于项目内、存在且非空。历史配置中任意有效引用文件读取失败时，Bridge 仍沿用旧行为：整套规则回退到 Bridge 默认，匹配检查会显示相应警告。

“File contents” 位于 Prompts 页，可从默认来源或专属规则一键打开引用文件。文件可共用，修改会影响所有引用处；“Save file” 和顶部 “Save” 是独立操作，页面明确标注未保存状态，避免切换文件丢失编辑。文件编辑器仅编辑 `prompts/` 内已有的 `.txt` / `.md` 文件；旧版项目内其他路径仍保留引用并可检查，但应在开发者模式调整路径。保存后，正在运行的 Bridge 会自动重启载入；已关闭的 Bridge 不会被自动启动。
“提示词库”（Prompts 页中部）用于保存常用指令：新建、编辑、删除后存入 `data/prompt-library.json`。点击“应用到…”后，可勾选群聊或填写单聊发送者，系统会为每个对象新增或更新一条专属规则，并通过“应用并保存”立即生效。同一群聊或发送者已有规则时原地更新；否则新规则加在底部，规则仍从上往下匹配。规则保存的是指令正文副本，修改或删除库中的提示词不会改动已应用的规则，需要重新应用才会更新。

“Forwarding” 页使用规则卡片：在 “From these groups” 和 “Forward to these groups”直接搜索并勾选群名称，支持多选，不必输入 GUID。同名群显示编号和成员数；暂时未读取到的旧选择会保留并提示，不会因刷新失败而清空。来源和接收群不能选为同一个群。页面提供转发格式预览、总开关和单条规则开关；未选来源或接收群时，会提示补全。新增规则不会自动开启转发总开关。

顶部 “Developer mode” 默认关闭，只在当前浏览器记住开关状态，不写入 Bridge 配置，也不影响运行。开启后显示原始 GUID、转发模板、是否包含我方消息、提示词路由 JSON、模型细节和运行参数。关闭仅隐藏界面，不删除参数或旧规则；未保存的完整 JSON 必须格式正确才可切回简洁模式。群聊触发规则也支持直接按名称多选。

顶部 Bridge 开关显示后台服务的实际状态（“Bridge on” / “Bridge off”）。打开开关或保存触发的重启会先核对后台服务的项目目录，再等待旧 PID 更新为稳定的新 PID；仅命令返回成功不会显示成功。概览页显示实际 PID。CLI 的 `npm run service:restart` 使用同一验证逻辑。进程已启动不等于 Messages 已连接；若错误日志提示数据库无法打开，需要为服务使用的 Node 和 imsg 授予完全磁盘访问权限。

关闭顶部 Bridge 开关会先弹出确认，再卸载当前项目的后台任务以防 KeepAlive 自动拉起，并等待原进程退出后才显示成功。关闭后停止后台接收、AI 回复和转发，页面与未保存的编辑保留；再次打开开关即可启动已安装的服务。有未保存修改时不能打开开关，需先保存。命令行 `npm run service:stop` 使用相同的核验逻辑。不会删除配置、数据库或服务安装文件；再次登录时服务仍可能按系统登录项配置自启。终端直接运行的 `npm start` 实例需在对应终端 Ctrl+C 退出。

概览显示后台运行状态、配置摘要、AI 接收范围与触发词、单聊访问范围和转发规则。后台关闭时会明确标注暂不回复/暂停转发，不把配置开启误当成正在工作；进程运行也不代表 Messages 或模型 API 已连接。摘要反映当前页面配置，未保存编辑有单独标记。缺少模型密钥、未开放接收范围或未启用转发规则时显示可点击的检查入口。仅在概览可见时每 10 秒刷新服务状态，不自动启动服务、保存配置或调用模型。

“Logs” 页可以切换运行日志 `bridge.log` / 错误日志 `bridge.error.log`，查看最近 100、300 或 1000 行，并筛选关键词、暂停自动刷新、关闭跟随滚动。每两秒刷新，仅在日志页打开且页面可见时轮询。读取固定目录 `~/Library/Logs/imessage-hermes-bridge/` 下的后台服务日志；前台终端输出不在此目录内。接口限制单次读取末尾 512 KiB，并遮蔽已配置密钥、Bearer 凭据和常见密钥字段。日志文件不存在时会显示提示，不会创建、清空或改写原日志。该页面沿用配置中心的本机令牌认证。

“Which groups & default trigger” 会在打开页面后通过 AppleScript 自动查询群聊，直接按名称搜索并勾选即可，不用输入 UID。支持多选，已配置但当前未查询到的群聊仍保留在列表中。关闭 “Allow all group chats” 时，仅勾选的群聊进入 AI 处理；没有勾选表示不处理群聊 AI 请求。转发规则和单聊白名单独立生效。保存后即生效（Bridge 运行中会自动重启）。

新配置使用 `messages.group_scope: selected | all` 和 `messages.target_chat_guids: []`；旧版单值 `target_chat_guid` 仍可读取，UI 保存时自动迁移。

在 “Groups & triggers” 点击 “Load from Messages”，会运行内置的只读 AppleScript，读取 Messages 中的群聊名称、会话标识和成员数。列表会同步用于转发规则和触发词的群聊选择；自动读取失败或未返回群聊时，会尝试数据库查询，也可点击 “Try another method”。开启开发者模式后可查看和复制 GUID，或手动输入多个逗号分隔的 GUID。首次运行可能需要在 macOS 的“系统设置 → 隐私与安全性 → 自动化”允许启动配置中心的终端或 Node 控制 Messages；此查询本身不要求关闭 SIP。数据库查询仍需要完全磁盘访问权限。

也可独立运行脚本（输出为 UID、群名、成员数，以制表符分隔）：

```bash
npm run chats:applescript
```

提示词文件独立保存，配置中心保存和提示词文件保存都会生成 `.bak` 备份。编辑过程中关闭页面会提示未保存。配置中心不依赖 CDN，内网或离线环境也可使用。

重复运行 `npm run config:ui` 或双击启动文件会自动替换旧配置中心。每次启动的访问令牌不同，请使用新打开的页面或新输出的完整地址。端口被其他程序占用时可临时使用 `BRIDGE_CONFIG_UI_PORT=4579 npm run config:ui`。

### 8.5 查看按发送者分表的调试数据库

列出所有发送者及其表名：

```bash
npm run debug:senders
```

查看某位发送者最近 50 条事件：

```bash
npm run debug:show -- "person@example.com" 50
```

数据库默认位于 `data/debug.sqlite3`。`senders` 是索引表，每个发送者另有一张
`sender_<哈希>` 事件表，避免邮箱和电话号码直接成为 SQL 表名。数据库包含完整聊天
内容，文件权限会设为仅当前用户可读写；不需要时可将 `debug_database.enabled` 设为
`false`。

## 9. 常见问题

### 配置文件不存在

例如 `AI_PROVIDER=hermes` 时，必须存在 `config/providers/hermes.json`：

```bash
cp config/providers/hermes.example.json config/providers/hermes.json
chmod 600 config/providers/hermes.json
```

### `spawn imsg ENOENT`

确认 `config/app.json` 中：

```json
"command": "./vendor/imsg/imsg"
```

也可以把 `command` 留空：Bridge 会使用自带的 `vendor/imsg/imsg`；该文件不存在时才从 `PATH` 查找 `imsg`。

### 无法读取 `chat.db`

日志反复出现“将在 5000 ms 后重连 imsg RPC”时，先看 `bridge.error.log`。
若提示需要 Full Disk Access，按启动方式授予完全磁盘访问权限：

- **后台服务（包括双击 `启动.command`）**：授权实际运行的 Node，通常是 `runtime/node-darwin-<架构>/bin/node`。只授权终端无效。错误日志会给出完整路径。
- **在终端运行 `npm start`**：授权当前终端应用，然后完全退出并重新打开。

后台服务和 `npm start` 不要同时运行，否则同一条消息可能回复两次。

### 可以接收但不能发送

检查是否允许当前终端控制 Messages.app，以及 `messages.auto_reply` 是否为 `true`。

### Ollama 连接失败

```bash
ollama serve
curl http://127.0.0.1:11434/api/tags
```

### Hermes 连接失败

日志提示“无法连接 Hermes … ECONNREFUSED”时，说明消息已收到，但 Hermes 网关没有运行，所以不会回复。

```bash
hermes gateway run
curl http://127.0.0.1:8642/health
```

由其他 Hermes 程序临时拉起的网关空闲 10 分钟后会自动退出。需要长期自动回复时，运行 `hermes gateway install` 安装为后台服务。

检查 `hermes.json` 的 `api_key` 是否与 Hermes `API_SERVER_KEY` 一致。

### API 返回 401/403

检查当前 `.env` 选中的 provider JSON，确认 `api_key`、`base_url` 和 `model` 都属于同一服务。

## 10. 文件说明

| 路径 | 用途 |
| --- | --- |
| `.env` | 只选择 `AI_PROVIDER` |
| `config/app.json` | iMessage、历史、提示词和搜索公共配置 |
| `config/providers/*.json` | 每个模型服务的独立私密配置 |
| `config/**/*.example.json` | 不含密钥的模板 |
| `config-loader.js` | 安全加载选中的 JSON 配置 |
| `bridge.js` | 消息过滤、模型调用和回复主逻辑 |
| `imsg-rpc.js` | `imsg rpc` JSON-RPC 封装 |
| `connection-diagnostics.js` | 权限与模型服务连接失败的排查提示 |
| `reply-parts.js` | 拆分说明与代码、识别 Bridge 自己发出的内容 |
| `local-web-search.js` | Playwright 本地搜索 |
| `scripts/migrate-env-config.js` | 从旧 `.env` 迁移到新配置结构 |
| `vendor/imsg/` | 项目内置 `imsg` |
| `config-ui/` | 本机配置中心网页 |
| `offline/DEPLOYMENT.md` | 离线包部署说明（打包时随包附带） |

## 11. 安全提醒

- 不要发布 `.env.provider-migration-backup`、`config/app.json` 或非 example 的 provider JSON。
- 不要把密钥写入 `.example.json`、README 或源码。
- 曾在聊天、截图或仓库中公开的密钥应立即撤销。
- 先用 `auto_reply: false` 验证单聊白名单和群聊 GUID。
- 不要把 Ollama 或 Hermes Gateway 无认证地暴露到公网。
