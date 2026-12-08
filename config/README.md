# 配置目录

首次配置可运行 `npm run setup`，按提示设置 AI 接口、密钥、触发规则及群聊转发。`npm run setup -- --section ai` 或 `--section forwarding` 可只改一个栏目；也可双击根目录的 `首次配置.command`。确认前不写文件，密钥不回显，已有文件自动创建 `.setup-backup-时间戳` 私密备份。详细步骤见主 README 的“首次创建配置”。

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

`app.json` 和非 example 的 provider JSON 已被 `.gitignore` 忽略。
它们可能包含联系人、群聊 GUID 或 API 密钥，不要对外发布。

## 创建新的本地配置

```bash
cp config/app.example.json config/app.json
cp config/providers/nvidia.example.json config/providers/nvidia.json
chmod 600 config/app.json config/providers/nvidia.json
```

可将 `nvidia` 替换为 `ollama`、`hermes`、`openai`、
`openai-compatible` 或 `qianfan`。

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

## 消息触发、进度和调试

`config/app.json` 中：

- `messages.trigger.default` 定义默认触发行为。
- `messages.trigger.routes` 可按群组 `chat_guid` 单独覆盖关键词。
- `messages.native_group_reply` 控制群聊原生引用回复。它要求目标 Mac 的 SIP 已关闭，
  并且已运行 `imsg launch`。
- `forwarding` 配置群聊消息转发。每条规则需要 `source_chat_guids` 和
  `target_chat_guids`，并默认只转发其他成员发出的消息。
- `debug_database` 控制按发送者分表的 SQLite 调试记录。
- `logging.verbose` 为 `true` 时在终端日志中输出完整消息与模型返回 JSON（含聊天原文）；默认只输出摘要。

直接修改这些文件后需要重启 Bridge；在配置中心保存时，运行中的 Bridge 会自动重启。

## 可选多模型分流

`model.routing.enabled` 默认为 `false`，不会改变当前 `.env` 选择的模型。也可以在网页 “Developer mode → Model → Switch models by message content”中配置。

```json
"routing": {
  "enabled": false,
  "default_route": "local",
  "sticky_minutes": 90,
  "local_max_chars": 120,
  "routes": {
    "local": { "provider": "hermes-ollama", "fallbacks": ["nvidia", "openai"] },
    "nvidia": { "provider": "hermes-nvidia", "fallbacks": ["openai"] },
    "openai": { "provider": "hermes", "fallbacks": [] }
  }
}
```

此对象放在 `model` 下。三个分类分别对应简单聊天、复杂非技术请求和技术请求；`provider` 是 `config/providers/` 中实际 `.json` 文件的名称，不含扩展名。它们可以都使用内网接口，分类名称不代表必须访问本地 Ollama、NVIDIA 或 OpenAI。只支持 `openai-compatible` 类型，需配置 `model`、`api_key` 及正确的 `base_url`。未启用时不加载备用方案。

`hermes-ollama.example.json`、`hermes-nvidia.example.json` 是 worker 模板；模板地址和占位密钥必须替换为实际配置。Bridge 不会自动安装、创建或启动 Hermes worker。

显式前缀 `/local`、`/nvidia`、`/openai`（中文别名 `/本地`、`/技术`）优先于分类，发送给模型前会移除。短追问在 `sticky_minutes` 内沿用最近成功的分类。分类依赖关键词和消息长度，并非模型推理。备用尝试按照该分类的 `fallbacks` 数组顺序，失败会记录日志；消息已被新请求打断时不会继续切换模型。

群组触发示例：

```json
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
      "chat_guids": ["iMessage;+;工程群GUID"],
      "is_group_chat": true,
      "keywords": ["@工程助手", "@EE"]
    },
    {
      "name": "生活群",
      "chat_guids": ["iMessage;+;生活群GUID"],
      "is_group_chat": true,
      "enabled": false
    }
  ]
}
```

规则从上往下匹配，第一条命中后停止；规则中省略的字段继承 `default`。

群聊转发示例：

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
