# iMessage Bridge 离线部署

本包适用于 macOS 14+，同时内置 Apple Silicon（arm64）和 Intel（x64）Node.js 运行时。包含项目源码、npm 依赖、通用 imsg、可视化配置页、AppleScript，以及两种架构的 Chromium（网页搜索用）；目标机不用安装 Homebrew、Node.js、npm 或下载依赖。

## 首次部署

1. 将 `.zip` 和配套 `.sha256` 文件拷贝到目标 Mac，终端运行 `shasum -a 256 -c <压缩包名>.zip.sha256` 校验。
2. 在 Finder 双击 `.zip`，或运行 `ditto -x -k <压缩包名>.zip .` 完整解压（不要用会丢失符号链接的第三方解压工具）。把文件夹放到长期保留的位置，不要直接在移动盘、只读目录或下载临时目录运行。
3. 双击 `install.command`，或打开终端进入解压目录运行 `./install.command`：检查环境后进入首次配置向导。选择 AI 服务后只填写地址、一次模型 ID 和密钥；方案名与显示名自动沿用或生成。是否自动回复、接收哪些群聊和群聊转发按需配置，转发默认回车跳过；最后确认才保存。完整连接再次运行可以直接沿用；空密钥模板会提示补齐。非交互运行只初始化安全模板，不进入向导。
4. 运行 `./doctor.command` 检查内置 Node、SQLite、依赖及 imsg。
5. 后续可双击 `首次配置.command` / 运行 `./setup.command` 重新配置，或双击 `启动配置中心.command`（运行 `./config-ui.command`）打开本机网页继续编辑。配置中心会脱离终端后台运行，确认就绪后再打开浏览器。双击 `关闭配置中心.command`（运行 `./stop-config-ui.command`）只关闭页面，不停止 Bridge 后台服务。重复启动会替换当前项目的旧配置中心，不会停止占用端口的其他程序。
6. 双击 `start.command` 启动常驻 Bridge：首次安装当前用户的 launchd 服务（登录后自动运行），之后复用已运行服务或恢复已关闭服务，关闭终端不影响接收、AI 回复和转发。只确认后台进程稳定，不代表 Messages 或模型 API 已连接；请继续查看网页日志。不会覆盖其他项目已安装的同名 Bridge 服务。
7. 启动成功后会尝试自动关闭本次启动的 macOS Terminal 单标签窗口；首次可能需要允许控制 Terminal 的自动化权限。没有授权、存在其他标签页/任务或使用其他终端时保留窗口，可直接手动关闭。启动失败则保留窗口查看错误。`BRIDGE_KEEP_TERMINAL=1 ./start.command` 可禁用自动关闭。后台服务用 `./service.command status`、`restart`、`stop`、`uninstall` 管理；关闭终端不会停止后台服务。
8. 需要前台排错时改用 `./foreground.command`，完成后 Ctrl+C 停止。先通过 `./service.command stop` 关闭后台实例，不要同时运行两份 Bridge。

macOS 可能要求通过 Finder“右键 → 打开”确认脚本。不要关闭 Gatekeeper、SIP 或批量移除隔离属性来绕过系统提示。

## 权限

目标 Mac 必须登录 Messages，且发送/接收 iMessage 正常。群聊 GUID、联系人、系统授权不能从其他 Mac 直接继承。

- 数据库查询和接收消息：给运行程序的终端及 `vendor/imsg/imsg` 授予“完全磁盘访问权限”；后台运行时可能还需要为 `runtime/node-darwin-<架构>/bin/node` 授权。
- AppleScript 查询/发送：首次弹出授权时允许终端或 Node 控制 Messages；可在“隐私与安全性 → 自动化”中检查。
- 普通消息和群聊查询不需要关闭 SIP。原生引用回复依赖目标机另行启用 imsg 的高级功能；离线模板默认关闭。
- 后台服务为当前用户 LaunchAgent，在用户登录后启动，不是未登录时的系统守护进程。移动部署文件夹后需重新安装服务。

## 模型与网络边界

离线包只包含 Bridge 的运行环境，不包含 Hermes Python 环境、Hermes 本体、Ollama、模型权重或企业 CA。需要它们时，应在目标机预先部署，或连接可访问的内网服务器。

- Hermes：同机 `http://127.0.0.1:8642/v1`；将配置页中的密钥设为目标机 Gateway 的 API_SERVER_KEY。
- 直接连接内网兼容 API：选择 openai-compatible，填写内网 Base URL、模型名和密钥。
- 本机 Ollama：选择 ollama，填写目标机已部署的模型名。
- iMessage 本身需要连通 Apple 服务。若机器与互联网完全隔离，配置页和本地 AI 仍可启动，但无法正常收发 iMessage；需要内网的出口策略允许 Apple 服务。
- 外网搜索在离线配置中默认关闭。包内已含 Playwright 及 `browsers/darwin-<架构>` 下的 Chromium，Bridge 会自动使用，不需要也不要在离线机运行 `npx playwright install`。搜索仍需访问 Bing / 百度 / DuckDuckGo；完全无外网时保持关闭，能访问这些站点时可在配置页开启。
- 可视化配置页不加载 CDN，可离线运行；访问地址仅为 `127.0.0.1`。
- 配置页的 “Logs” 栏目读取当前用户 `~/Library/Logs/imessage-hermes-bridge/` 中的后台运行日志和错误日志，支持自动刷新、暂停及筛选；不需要外网。先安装后台服务才会生成对应日志文件。

## 配置与数据

关闭网页顶部的 Bridge 开关可以停止后台收发、AI 回复和群聊转发，确认进程退出后显示 “Bridge off”；配置网页和未保存编辑保留。再次打开开关即可恢复。保存设置时，运行中的 Bridge 会自动重启载入。该开关不删除配置或卸载服务；终端前台运行的实例仍需 Ctrl+C 退出。

初始化模板为 Hermes、自动回复关闭、单聊关闭、仅选中群聊模式且未选任何群、外网搜索关闭。请通过命令行向导或 UI 保存有效设置后再启动 Bridge。命令行向导不调用模型、不发送消息、不启动服务；密钥不回显，Ctrl+C 或拒绝保存确认不会写入本次配置。

本包不带原机器 `.env`、API 密钥、联系人、群聊配置、私有提示词、会话历史、调试数据库或日志。只带干净模板和通用默认提示词。配置页支持编辑提示词和切换模型方案。

更换电脑时只在可信渠道迁移自己需要的配置；不要直接覆盖目标电脑的会话或数据库。保存配置产生的 `.bak` 和 `.setup-backup-时间戳` 可能包含密钥，备份时一并妥善保管。

## 常用命令

```bash
./install.command
./doctor.command
./setup.command
./setup.command --section ai
./setup.command --section forwarding
./setup.command --advanced
./setup.command --demo
./config-ui.command
./start.command
./foreground.command
./service.command install
./service.command restart
./service.command status
./chats.command
```

手动运行 JS 时使用 `./runtime/node-darwin-arm64/bin/node`（Apple Silicon）或 `./runtime/node-darwin-x64/bin/node`（Intel），不要依赖目标机全局 Node。UI 端口冲突时：`BRIDGE_CONFIG_UI_PORT=4579 ./config-ui.command`。

配置中心后台日志：`~/Library/Logs/imessage-hermes-bridge/config-ui.log`（含本机访问地址和令牌，权限为 `0600`）。`npm run config:ui` 或直接运行 `scripts/config-ui.js` 仍为前台调试，不会自动关窗。

`./setup.command --demo` 使用临时配置和模拟群聊体验首次流程（密钥填 `demo-key`），不访问真实 Messages、AI 或后台服务，退出后清理演示配置。模型只在连接步骤填写一次，保存后网页直接加载同一份；`--advanced` 才询问连接文件标识与显示名。Hermes 的模型 ID 是 Gateway 对外暴露的 ID，默认 `hermes-agent`，不是 Hermes 自身配置的底层模型名称。

## 完整性

压缩包旁的 SHA-256 校验文件验证整个压缩包。包内 `CONTENTS.sha256` 列出生成时的所有文件，初始化前可以运行 `shasum -a 256 -c CONTENTS.sha256` 验证。`OFFLINE-MANIFEST.json` 记录 Node 版本、架构和内容边界。

本包在构建机的 Apple Silicon 架构上执行运行测试。Intel 运行时已按官方 SHA-256 验证，但需要在 Intel 实机上完成 Messages 权限和收发验证。
