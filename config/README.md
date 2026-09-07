# 配置目录

`.env` 只用于选择模型配置：

```dotenv
AI_PROVIDER=nvidia
```

程序会加载 `config/app.json`，再加载
`config/providers/<AI_PROVIDER>.json`。

## 文件布局

```text
config/
├── app.json                         # 当前机器的 iMessage 公共配置
├── app.example.json                 # 安全模板
└── providers/
    ├── ollama.json                  # Ollama 本地模型
    ├── hermes.json                  # Hermes Agent Gateway
    ├── nvidia.json                  # NVIDIA NIM
    ├── openai.json                  # OpenAI API
    ├── openai-compatible.json       # 其他兼容 API
    ├── qianfan.json                 # 百度千帆
    └── *.example.json               # 不含密钥的模板
```

`app.json`、非 example 的 provider JSON、根目录的 `.env` 和
`prompt-routes.json` 已被 `.gitignore` 忽略。它们可能包含联系人、群聊 GUID
或 API 密钥，不要对外发布。

## 创建新的本地配置

推荐让安装器安全创建配置（已有文件不会被覆盖）：

```bash
./install.sh --provider nvidia
```

也可以手动创建：

```bash
cp config/app.example.json config/app.json
cp config/providers/nvidia.example.json config/providers/nvidia.json
cp prompt-routes.example.json prompt-routes.json
chmod 600 config/app.json config/providers/nvidia.json prompt-routes.json
```

可将 `nvidia` 替换为 `ollama`、`hermes`、`openai`、
`openai-compatible` 或 `qianfan`。

Hermes 用户可直接导入本机 Gateway Key、启用 API Server 的网页/浏览器工具并
重启验证：

```bash
npm run hermes:setup
```

设置脚本使用 Hermes 的受限内置浏览器，不会为 API Server 开放终端或任意
Python 执行。

代理/VPN 使用 `198.18.0.0/15` 或 `100.64.0.0/10` 作为 DNS 映射时：

```bash
npm run hermes:setup -- --proxy-dns
```

此兼容模式会放宽 Hermes 对本机和局域网 URL 的拦截，请只对可信消息范围启用。

## 添加自定义配置

复制通用模板：

```bash
cp config/providers/openai-compatible.example.json \
  config/providers/my-provider.json
```

编辑 `my-provider.json` 后选择：

```dotenv
AI_PROVIDER=my-provider
```

配置名只允许小写字母、数字、连字符和下划线。
