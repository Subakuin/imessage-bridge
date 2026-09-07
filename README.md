# iMessage AI Bridge

[![CI](https://github.com/Subakuin/imessage-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/Subakuin/imessage-bridge/actions/workflows/ci.yml)

在 macOS 上把 iMessage / SMS 接入本地或云端 AI。项目通过 `imsg rpc` 监听
Messages.app，完成消息过滤、上下文管理、模型调用与原会话回复，不依赖
BlueBubbles。

支持 Ollama、Hermes Agent Gateway、NVIDIA NIM、OpenAI、其他
OpenAI-compatible API 和百度千帆 AppBuilder。

## Quick Start

### 一行安装

```bash
curl -fsSL --proto '=https' --tlsv1.2 https://raw.githubusercontent.com/Subakuin/imessage-bridge/main/install.sh | bash
```

安装器默认部署到 `~/.imessage-ai-bridge`，并完成以下操作：

- 检查 macOS 版本，按需安装 Homebrew、Node.js 18+ 和 `imsg`。
- 使用 `npm ci` 安装锁定依赖。
- 以 Ollama 为默认 provider 创建本机配置。
- 保留已有配置，不会覆盖密钥、联系人或聊天范围。
- 保持 `auto_reply: false`，避免未经确认自动发送消息。

从当前源码目录安装：

```bash
./install.sh
```

选择其他 provider 或安装网页搜索所需的 Chromium：

```bash
./install.sh --provider hermes
./install.sh --with-browser
./install.sh --dry-run
```

远程安装同样支持参数，例如直接初始化 Hermes Gateway 配置：

```bash
curl -fsSL --proto '=https' --tlsv1.2 https://raw.githubusercontent.com/Subakuin/imessage-bridge/main/install.sh | bash -s -- --provider hermes
```

如果 Clash、公司 VPN 等代理把公网域名解析到 `198.18.0.0/15` 或
`100.64.0.0/10`，使用：

```bash
curl -fsSL --proto '=https' --tlsv1.2 https://raw.githubusercontent.com/Subakuin/imessage-bridge/main/install.sh | bash -s -- --provider hermes --hermes-proxy-dns
```

建议在执行远程脚本前先查看内容：

```bash
curl -fsSL --proto '=https' --tlsv1.2 https://raw.githubusercontent.com/Subakuin/imessage-bridge/main/install.sh | less
```

## Requirements

- macOS 14 Sonoma 或更高版本。
- Messages.app 已登录 Apple ID。
- 启动程序的终端具有“完全磁盘访问权限”。
- 发送消息时允许该终端自动化控制 Messages.app。
- 对应的模型服务：Ollama、Hermes Gateway 或云端 API 凭据。

安装器会处理 Node.js 和 [`imsg`](https://github.com/openclaw/imsg)。如需手动安装：

```bash
brew install node
brew install steipete/tap/imsg
npm ci
```

## Configuration

私有配置不会提交到 Git：

```text
.env                              # 选择 AI_PROVIDER
config/app.json                   # iMessage、权限范围、历史和搜索设置
config/providers/<provider>.json  # 模型地址、模型名和 API 密钥
prompt-routes.json                # 联系人/群聊提示词分流
conversations.json                # 本地会话历史（运行后生成）
```

对应的安全模板均保留在仓库中：

```text
.env.example
config/app.example.json
config/providers/*.example.json
prompt-routes.example.json
```

手动初始化 Ollama 配置：

```bash
cp .env.example .env
cp config/app.example.json config/app.json
cp config/providers/ollama.example.json config/providers/ollama.json
cp prompt-routes.example.json prompt-routes.json
chmod 600 .env config/app.json config/providers/ollama.json prompt-routes.json
```

更多字段说明见 [`config/README.md`](config/README.md)。

### Provider

在 `.env` 中选择一个配置：

```dotenv
AI_PROVIDER=ollama
```

| Provider | 配置模板 | 额外要求 |
| --- | --- | --- |
| Ollama | `ollama.example.json` | 本地 Ollama 服务与已下载模型 |
| Hermes Gateway | `hermes.example.json` | `hermes gateway` 与可选 Gateway Key |
| NVIDIA NIM | `nvidia.example.json` | NVIDIA API Key |
| OpenAI | `openai.example.json` | OpenAI API Key 与模型 ID |
| OpenAI-compatible | `openai-compatible.example.json` | 服务地址、模型 ID、可选密钥 |
| 百度千帆 | `qianfan.example.json` | AppBuilder App ID 与 API Key |

修改配置后检查：

```bash
npm run config:check
```

### Hermes 网页搜索、浏览器与摘要

已安装并启动 Hermes Agent 时，可用一个命令完成桥接配置：

```bash
npm run hermes:setup
```

该命令会：

- 从 `~/.hermes/.env` 读取 `API_SERVER_KEY` 并写入被 Git 忽略的
  `config/providers/hermes.json`，过程不会显示密钥。
- 将 Hermes API Server 的工具集合并启用 `web` 和 `browser`。
- 安装或检查 Hermes 管理的 `agent-browser` 与 Chromium 浏览器运行时，并使用
  不具备任意代码执行能力的内置浏览器工具。
- 修改前备份 `~/.hermes/config.yaml`，然后重启并验证 Gateway。
- 保持 bridge provider 的 `tools_enabled: false`，由 Hermes 服务端执行工具，
  避免与项目内置 Playwright 搜索重复。

只启用网页搜索、不开放浏览器自动化：

```bash
npm run hermes:setup -- --web-only
```

检查计划但不修改：

```bash
npm run hermes:setup -- --dry-run
```

若命令检测到代理 DNS 保留地址，请显式启用兼容模式：

```bash
npm run hermes:setup -- --proxy-dns
```

该模式设置 Hermes 官方的 `security.allow_private_urls`。它适用于代理/VPN
把公网域名映射到保留地址的场景，但也会允许工具访问本机和局域网 URL；Hermes
仍会强制禁止云元数据地址。仅对可信消息来源开放，并保留默认的
`auto_reply: false` 和联系人/群聊白名单。

完成后可以直接发送“搜索今天的相关新闻并总结”。Hermes 会调用网页工具，
再由当前模型生成摘要；摘要是模型行为，不是名为 `summary` 的独立工具。

### Message scope

首次启动请保持：

```json
{
  "messages": {
    "target_chat_guid": "",
    "enable_direct_messages": false,
    "allowed_direct_users": [],
    "auto_reply": false
  }
}
```

建议先指定明确的群聊 GUID 或单聊白名单，再启用自动回复。查找会话 GUID：

```bash
imsg chats --limit 50 --json
```

## Usage

```bash
npm run config:check
npm start
```

`auto_reply: false` 时仍会接收消息并调用模型，但只在终端显示结果，不会发送。
确认消息范围和模型输出后，再将其改为 `true`。发送 `/reset` 可清除当前会话历史。

停止程序：`Ctrl+C`。

## How It Works

```text
iMessage / SMS
      ↓
Messages.app / chat.db
      ↓
imsg rpc
      ↓
范围过滤 → 去重 → 历史 → 提示词路由
      ↓
Ollama / Hermes / NVIDIA / OpenAI / 千帆
      ↓
纯文本整理 → imsg rpc → 原会话
```

程序忽略自己发送的消息以防止回复循环，并按会话顺序处理消息。

## Web Search

网页搜索使用 Playwright Chromium，默认关闭。安装浏览器：

```bash
npx playwright install chromium
```

然后在 `config/app.json` 启用 `web_search.enabled`。OpenAI-compatible provider
还需启用其 `tools_enabled`；模型本身也必须支持工具调用。

## Development

```bash
npm ci
npm test
npm audit --omit=dev
```

测试包含配置加载、防目录穿越、iMessage 文本整理、消息标准化和 `imsg rpc`
请求/通知流程，不会访问真实 Messages 数据库或发送消息。

## Troubleshooting

### `spawn imsg ENOENT`

确认 `imsg --version` 正常，并确保 `config/app.json` 中：

```json
"command": "imsg"
```

也可填写 `imsg` 二进制的绝对路径。

### 无法读取 `chat.db`

在“系统设置 → 隐私与安全性 → 完全磁盘访问权限”中授权实际启动项目的终端，
然后完全退出并重新打开终端。

### 可以接收但不能发送

检查 Messages 自动化权限，并确认 `messages.auto_reply` 已有意设为 `true`。

### API 返回 401 / 403

检查 `.env` 选中的 provider 配置，确保 API Key、服务地址和模型属于同一服务。

### Ollama 连接失败

```bash
ollama serve
curl http://127.0.0.1:11434/api/tags
```

### Hermes Gateway 连接失败

```bash
hermes gateway
curl http://127.0.0.1:8642/health
```

## Security

- 不要提交 `.env`、`config/app.json`、非 example provider、
  `prompt-routes.json` 或 `conversations.json`。
- 不要将 Ollama 或 Hermes Gateway 无认证地暴露到公网。
- 公开过的 API Key 应立即撤销并重新生成。
- 远程 `curl | bash` 安装前可先下载并审阅 `install.sh`。

## License

[ISC](LICENSE)
