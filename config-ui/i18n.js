// Language switch for the config center. English is the source text in index.html and app.js;
// this file swaps it for Chinese in the page as it renders, so app.js stays language-free.
(() => {
  const STORAGE_KEY = 'bridge.lang';

  // Exact English → Chinese. Keys must match the source text character for character.
  const ZH = {
    // Top bar and navigation
    "iMessage Bridge Settings": "iMessage Bridge 设置",
    "Language": "语言",
    "Appearance": "外观",
    "Match system": "跟随系统",
    "Light mode": "白天模式",
    "Dark mode": "夜间模式",
    "Developer mode": "开发者模式",
    "Show advanced options such as raw IDs, templates and JSON": "显示原始 ID、模板、JSON 等高级选项",
    "No changes": "无修改",
    "Saved": "已保存",
    "Unsaved changes": "有未保存的修改",
    "Save": "保存",
    "Saving…": "正在保存…",
    "Turn the Bridge background service on or off": "打开或关闭 Bridge 后台服务",
    "Bridge on": "Bridge 已开启",
    "Bridge off": "Bridge 已关闭",
    "Starting…": "正在启动…",
    "Restarting…": "正在重启…",
    "Stopping…": "正在关闭…",
    "Settings sections": "设置栏目",
    "Overview": "概览",
    "Messages & users": "消息与用户",
    "Groups & triggers": "群聊与触发",
    "Forwarding": "消息转发",
    "Model": "模型",
    "Prompts": "提示词",
    "Developer settings": "开发者设置",
    "Logs": "日志",
    "Loading local settings…": "正在读取本机设置…",

    // Overview
    "Whether the Bridge is running and what your current settings do. Nothing on this page changes a setting.": "查看 Bridge 是否在运行，以及当前设置的实际效果。本页不会修改任何设置。",
    "Checking Bridge…": "正在检查 Bridge…",
    "Working on the service…": "正在操作后台服务…",
    "Reading background service status…": "正在读取后台服务状态…",
    "Bridge is stopped": "Bridge 已关闭",
    "Bridge is running": "Bridge 正在运行",
    "Can’t read status right now": "暂时无法读取状态",
    "Background service belongs to another folder": "后台服务属于另一个目录",
    "Background service not installed": "后台服务尚未安装",
    "Background service isn’t running properly": "后台服务运行异常",
    "Loading": "读取中",
    "Stopped": "已关闭",
    "Working": "处理中",
    "Needs attention": "需要处理",
    "Not installed": "未安装",
    "Background": "后台运行",
    "Refresh status": "刷新状态",
    "View logs": "查看日志",
    "Settings summary": "设置摘要",
    "AI service": "AI 服务",
    "Default AI service (routing on)": "默认 AI 服务（已开启分流）",
    "Model ID:": "模型 ID：",
    "Not set": "未设置",
    "Qianfan app": "千帆应用",
    "Switches between configured models by message content": "按消息内容在已配置的模型之间切换",
    "Model settings": "模型设置",
    "AI auto-reply": "AI 自动回复",
    "On": "开启",
    "Off": "关闭",
    "Answers are not sent back to iMessage": "回答不会发回 iMessage",
    "Replies based on chat scope and trigger rules": "按接收范围和触发规则回复",
    "Background service is stopped, so nothing will be answered": "后台服务已关闭，暂不回复",
    "Background status not confirmed yet": "后台状态尚未确认",
    "Reply settings": "回复设置",
    "Group forwarding": "群聊转发",
    "Forwarding settings": "转发设置",
    "Turned off": "已关闭",
    "No active rules": "没有启用的规则",
    "Running": "运行中",
    "Service stopped · paused": "服务已关闭 · 暂停转发",
    "Status pending": "状态待确认",
    "This summary reflects the settings on this page. Saving restarts a running Bridge so changes take effect. A running process doesn’t guarantee Messages or the model API is connected.": "摘要反映本页当前的设置。保存时会重启正在运行的 Bridge 使修改生效。进程在运行不代表 Messages 或模型 API 已连接。",
    "Receiving & triggers": "接收范围与触发",
    "Manage groups": "管理群聊",
    "AI reply groups": "AI 回复的群聊",
    "Default trigger": "默认触发词",
    "Direct messages": "单聊",
    "Local history": "本地历史",
    "turns": "轮",
    "All group chats": "所有群聊",
    "No group chats selected": "未选择群聊",
    "No keywords set": "未设置关键词",
    "No keyword needed": "不需要关键词",
    "Direct messages off": "单聊已关闭",
    "Anyone can message": "任何人都可以发消息",
    "Forwarding rules": "转发规则",
    "Manage forwarding rules": "管理转发规则",
    "No forwarding rules yet.": "还没有转发规则。",
    "paused": "已暂停",
    "The AI service isn’t fully set up. Check the model and API key.": "AI 服务尚未配置完整，请检查模型和 API 密钥。",
    "Auto-reply is on, but no group chats or direct messages are allowed yet.": "自动回复已开启，但还没有允许任何群聊或单聊。",
    "Forwarding is on, but no forwarding rules are active.": "转发已开启，但没有启用的转发规则。",

    // Messages & users
    "How the AI replies, and who may message it one-to-one.": "设置 AI 如何回复，以及谁可以和它单聊。",
    "Reply behavior": "回复行为",
    "Applies to every chat the AI answers.": "对 AI 回复的所有会话生效。",
    "Reply prefix": "回复前缀",
    "Added to the start of every AI reply, so people (and the Bridge itself) can tell AI replies from yours. Blank adds nothing.": "加在每条 AI 回复的开头，方便大家（以及 Bridge 自己）区分 AI 回复和你本人的消息。留空则不加。",
    "Merge window for back-to-back messages (ms)": "连续消息合并窗口（毫秒）",
    "Messages that arrive within this time are answered together as one. Default 1500.": "在这段时间内连续收到的消息会合并成一次回答。默认 1500。",
    "Local history turns": "本地历史轮数",
    "How many recent question-and-answer rounds each chat keeps as context.": "每个会话保留最近多少轮问答作为上下文。",
    "Model time zone": "模型时区",
    "Tells the model the current date and time. Choose your region; daylight saving time is handled automatically.": "用于告诉模型当前日期和时间。选择所在地区即可，夏令时自动处理。",
    "Auto-reply": "自动回复",
    "On: answers are sent back to the chat. Off: answers are only written to the log, which is useful for testing.": "开启：把回答发回会话。关闭：回答只写入日志，适合测试。",
    "Allow direct messages": "允许单聊",
    "Let people message the AI one-to-one. If the allowlist below has entries, only those people get replies.": "允许别人和 AI 一对一聊天。下方白名单有内容时，只回复名单里的人。",
    "Include my messages": "纳入我发的消息",
    "Messages you send yourself are added as context for the next AI reply. They never trigger a reply.": "你自己发出的消息会作为下一次 AI 回复的上下文，但不会触发回复。",
    "Interrupt on new message": "新消息打断",
    "If a new message arrives while the AI is still answering, it stops and answers both together.": "AI 还在回答时收到新消息，会停下来把两条合并后一起回答。",
    "Plain-text cleanup": "纯文本整理",
    "Removes Markdown symbols so replies read cleanly in iMessage. Turn off to keep code indentation and formatting.": "去掉 Markdown 符号，让回复在 iMessage 里更易读。需要保留代码缩进和格式时关闭。",
    "Send code separately": "代码单独发送",
    "Each fenced code block goes out as its own message without the reply prefix, so it can be copied whole.": "每段带围栏的代码单独发成一条消息，不带回复前缀，可以整条复制。",
    "Native threaded replies": "原生引用回复",
    "In group chats, reply under the message that asked. Needs SIP off and “imsg launch”; otherwise a normal message is sent.": "在群聊中直接引用提问的那条消息来回复。需要关闭 SIP 并运行过 “imsg launch”，否则发送普通消息。",
    "Direct message allowlist": "单聊白名单",
    "Phone numbers or emails that may message the AI directly. With “Allow direct messages” on and this list empty, anyone can.": "允许和 AI 单聊的手机号或邮箱。开启“允许单聊”且名单为空时，任何人都可以单聊。",
    "Add user": "添加用户",
    "Add": "添加",
    "Blank entry": "空白条目",
    "Remove blank entry": "移除空白条目",
    "Delete": "删除",
    "No specific users added": "尚未添加指定用户",

    // Groups & triggers
    "Which group chats the AI answers in, and which words wake it up.": "设置 AI 在哪些群聊里回复，以及用什么词唤起它。",
    "Which groups & default trigger": "接收范围与默认触发",
    "Tick the group chats where the AI may reply. Other groups are ignored, even when someone uses a trigger word.": "勾选允许 AI 回复的群聊。未勾选的群会被忽略，即使有人用了触发词。",
    "Allow all group chats": "允许所有群聊",
    "Refresh group chats": "刷新群聊",
    "Looking up Messages group chats…": "正在查询 Messages 群聊…",
    "Search group names and tick the ones AI should reply in": "搜索群名称，勾选需要 AI 回复的群",
    "Search AI reply groups": "搜索 AI 回复的群聊",
    "0 selected": "已选 0 个",
    "Default keywords (comma-separated)": "默认关键词（用逗号分隔）",
    "Words that wake the AI in a group chat, e.g. @AI. Used by every group without its own rule below.": "在群聊里唤起 AI 的词，例如 @AI。下方没有单独规则的群都使用它。",
    "Require a keyword by default": "默认需要关键词",
    "On: the AI replies only to messages containing a keyword. Off: it replies to every message in the ticked groups.": "开启：只回复包含关键词的消息。关闭：已勾选群里的每条消息都会回复。",
    "Case-sensitive": "区分大小写",
    "Off (recommended): @ai, @Ai and @AI all work. On: capital and small letters must match exactly.": "关闭（推荐）：@ai、@Ai、@AI 都能触发。开启：大小写必须完全一致。",
    "Remove keyword before sending to the model": "发给模型前移除关键词",
    "The keyword is cut out of the message, so the model sees only the question.": "把关键词从消息里去掉，模型只看到问题本身。",
    "All group chats are allowed; trigger rules still apply.": "已允许所有群聊；触发规则仍然生效。",
    "No matching group chats. Refresh the list, or try the other loading method below.": "没有匹配的群聊。请刷新列表，或用下方的另一种方式读取。",
    "Saved group chat (not in current list)": "已保存的群聊（不在当前列表中）",
    "Saved group chat (name not loaded yet)": "已保存的群聊（名称尚未读取）",
    "Unnamed group chat": "未命名群聊",
    "Group chat directory": "群聊目录",
    "Loads your group chats from Messages so you can pick them by name.": "从 Messages 读取群聊，方便按名称选择。",
    "Load from Messages": "从 Messages 读取",
    "Looking up…": "正在查询…",
    "Try another method": "换一种方式读取",
    "Loading…": "正在读取…",
    "The first time, you may need to allow access to Messages. If the list is incomplete, click “Try another method”.": "首次使用可能需要允许访问 Messages。列表不完整时，点击“换一种方式读取”。",
    "AppleScript may ask for Messages automation permission the first time. Some macOS versions don’t expose every conversation; use the database lookup then.": "AppleScript 首次运行可能会请求 Messages 自动化权限。部分 macOS 版本不会返回所有会话，这时请使用数据库查询。",
    "In System Settings → Privacy & Security → Automation, allow the Terminal/Node running the config center to control Messages, or use the database lookup.": "请在“系统设置 → 隐私与安全性 → 自动化”中，允许运行配置中心的终端 / Node 控制 Messages，或改用数据库查询。",
    "Search group names or members": "搜索群名称或成员",
    "Not loaded": "尚未读取",
    "Click “Refresh group chats” to load.": "点击“刷新群聊”开始读取。",
    "No matching group chats.": "没有匹配的群聊。",
    "Use for AI replies": "用于 AI 回复",
    "Add trigger": "添加触发规则",
    "Copy GUID": "复制 GUID",
    "Group trigger rules": "群聊触发规则",
    "Give particular groups their own keywords. Rules are checked from top to bottom and the first match wins. “On” means a keyword is required; off means that group gets a reply to every message. Groups must still be ticked above.": "为个别群单独设置关键词。规则从上到下检查，第一条匹配的生效。“开启”表示需要关键词；关闭表示该群的每条消息都会回复。群聊仍需在上方勾选。",
    "Add rule": "添加规则",
    "Name": "名称",
    "Group chats": "群聊",
    "Keywords": "关键词",
    "Enter GUIDs manually": "手动输入 GUID",
    "No group-specific triggers yet": "还没有单独的群聊触发规则",
    "Click to choose group chats": "点击选择群聊",
    "Choose": "选择",
    "Search by group name…": "按群名称搜索…",
    "Search applicable group chats": "搜索适用的群聊",
    "Search source group chats": "搜索来源群聊",
    "Search destination group chats": "搜索接收群聊",
    "Saved selection kept; refresh to show its name": "已保留原选择；刷新后显示名称",
    "Chosen on the other side; can’t forward back to the same group": "已在另一侧选择；不能转发回同一个群",
    "Messages group chat": "Messages 群聊",
    "No group chats yet. Click “Refresh group chats” and allow access when macOS asks.": "还没有群聊。点击“刷新群聊”，并在 macOS 询问时允许访问。",
    "Ticked chats are added to this rule. Click the box above again to close the list.": "勾选的群聊会加入这条规则。再次点击上方的框可收起列表。",

    // Forwarding
    "Copy new messages from some group chats into others automatically. This works separately from AI replies.": "把某些群聊的新消息自动复制到其他群聊。与 AI 回复相互独立。",
    "When off, none of the rules below send anything.": "关闭时，下方所有规则都不会发送消息。",
    "On: after you save and restart, messages are forwarded by the active rules below.": "已开启：保存并重启后，按下方启用的规则转发消息。",
    "Off: rules are kept, but nothing is forwarded.": "已关闭：规则会保留，但不转发任何消息。",
    "Forwarding on": "开启转发",
    "Loading group chats…": "正在读取群聊…",
    "Loading group chats from Messages…": "正在从 Messages 读取群聊…",
    "＋ Add forwarding rule": "＋ 添加转发规则",
    "Each rule copies every new message from its source groups to its destination groups; no @AI is needed. Messages the Bridge sends are never forwarded again, which prevents loops. When you’re done, click “Save” at the top; a running Bridge restarts to apply it.": "每条规则会把来源群的每条新消息复制到接收群，不需要 @AI。Bridge 自己发出的消息不会被再次转发，避免循环。设置完成后点击顶部“保存”，正在运行的 Bridge 会重启使其生效。",
    "What recipients will see": "接收方看到的内容",
    "Preview based on the first rule. Nothing is sent.": "按第一条规则生成的预览，不会发送任何消息。",
    "Default forwarding template": "默认转发模板",
    "Variables: {source_group} group name, {sender} sender, {message} message, {source_chat_guid} group ID. Each rule can override this template.": "变量：{source_group} 群名称，{sender} 发送者，{message} 消息内容，{source_chat_guid} 群 ID。每条规则可以单独覆盖此模板。",
    "Rule name": "规则名称",
    "e.g. Sync work group messages": "例如：同步工作群消息",
    "Rule on": "启用规则",
    "From these groups": "从这些群接收",
    "Forward to these groups": "转发到这些群",
    "Choose source groups first, then destinations. You can pick several on each side.": "先选来源群，再选接收群。两边都可以多选。",
    "Includes my own messages": "包含我自己发的消息",
    "Only other members’ messages": "只转发其他成员的消息",
    "this rule is paused": "此规则已暂停",
    "Rule details": "规则详情",
    "Source group GUIDs (comma-separated)": "来源群 GUID（用逗号分隔）",
    "Destination group GUIDs (comma-separated)": "接收群 GUID（用逗号分隔）",
    "Override source group name": "自定义来源群名称",
    "Blank uses the real group name": "留空使用真实群名称",
    "Also forward my own messages": "同时转发我自己发的消息",
    "Template for this rule": "此规则的模板",
    "Blank uses the default template": "留空使用默认模板",
    "No forwarding rules yet": "还没有转发规则",
    "For example: copy messages from “Work discussion” to “Message digest”.": "例如：把“工作讨论”群的消息复制到“消息汇总”群。",
    "Click “Add forwarding rule” below to start.": "点击下方“添加转发规则”开始。",
    "Sample work group": "示例工作群",
    "Sample sender": "示例发送者",
    "Got it, meeting at 3pm.": "收到，下午三点开会。",
    "(group chat ID)": "（群聊 ID）",

    // Model
    "Which AI service writes the answers, and how the Bridge connects to it.": "选择由哪个 AI 服务回答，以及 Bridge 如何连接它。",
    "Connection": "连接",
    "Config file:": "配置文件：",
    "The saved connection that answers messages. Each service has its own address and key.": "用来回答消息的已保存连接。每个服务有各自的地址和密钥。",
    "Type": "类型",
    "Connection type from the config file. Read-only.": "配置文件中的连接类型，只读。",
    "Display name": "显示名称",
    "The name shown in this page’s lists. It doesn’t rename the config file.": "本页列表中显示的名称，不会重命名配置文件。",
    "Model ID": "模型 ID",
    "Enter once per connection. The model ID saved by setup is loaded here automatically; the service name is not another model name.": "每个连接只需填写一次。向导保存的模型 ID 会自动加载到这里；服务名称不是另一个模型名称。",
    "API address (locked)": "API 地址（已锁定）",
    "Can’t be changed here. To change it, run the command-line setup wizard.": "不能在这里修改。如需更改，请运行命令行配置向导。",
    "Max output tokens": "最大输出 token 数",
    "Upper limit on the length of one answer. Blank uses the service default.": "单次回答的长度上限。留空使用服务默认值。",
    "Timeout (ms)": "超时（毫秒）",
    "How long to wait for an answer before giving up.": "等待回答的最长时间，超过则放弃。",
    "Temperature": "温度",
    "0 gives focused, repeatable answers; higher values give more varied ones. Blank uses the service default.": "0 表示回答稳定、可重复；数值越高回答越多样。留空使用服务默认值。",
    "Hermes session continuity": "Hermes 会话延续",
    "Each iMessage conversation keeps its own Hermes session, so Hermes remembers earlier turns.": "每个 iMessage 会话保持各自的 Hermes 会话，Hermes 能记住之前的对话。",
    "Bridge tool calls": "Bridge 工具调用",
    "Lets the model call the Bridge’s own tools, such as web search. Usually off with Hermes, which has its own tools.": "允许模型调用 Bridge 自带的工具（如网页搜索）。使用 Hermes 时通常关闭，因为 Hermes 有自己的工具。",
    "Local web search": "本机网页搜索",
    "The model can search the web through a browser on this Mac. Turn off when there is no internet.": "模型可以通过本机浏览器搜索网页。没有外网时请关闭。",
    "API keys are never shown on this page; the current key is kept when you save.": "本页不会显示 API 密钥；保存时会保留当前密钥。",
    "Replace API key (blank keeps the current one)": "更换 API 密钥（留空保留当前密钥）",
    "Enter a new key": "输入新密钥",
    "Switch models by message content": "按消息内容切换模型",
    "Optional, off by default. Simple chat, complex questions and technical questions each use their own service; on failure, the fallback order is tried.": "可选，默认关闭。简单聊天、复杂问题和技术问题分别使用各自的服务；失败时按备用顺序尝试。",
    "Model routing on": "开启模型分流",
    "Simple chat uses": "简单聊天使用",
    "Complex non-technical questions use": "复杂非技术问题使用",
    "Code & technical questions use": "代码与技术问题使用",
    "Ordinary messages go to": "普通消息发往",
    "Simple chat service": "简单聊天服务",
    "Complex questions service": "复杂问题服务",
    "Technical questions service": "技术问题服务",
    "Each service must be a configured OpenAI-compatible API, and can point to different Hermes workers. Default fallback order: simple chat → complex questions → technical questions. Use /local, /nvidia or /openai to pick one manually; follow-ups stay on the recent service. Custom fallback order and prefixes can be edited in model.routing in the full config.": "每个服务都必须是已配置的 OpenAI 兼容 API，可以指向不同的 Hermes worker。默认备用顺序：简单聊天 → 复杂问题 → 技术问题。可用 /local、/nvidia 或 /openai 手动指定；追问会沿用最近使用的服务。自定义备用顺序和前缀可在完整配置的 model.routing 中修改。",

    // Prompts
    "The instructions the AI follows. Set a default, then add rules for particular groups or people.": "AI 遵循的指令。先设置默认提示词，再为特定的群或人添加规则。",
    "Default prompt": "默认提示词",
    "Used when no custom rule matches. This only sets answer instructions; it doesn’t change which chats are handled or the @AI trigger.": "没有专属规则匹配时使用。它只决定回答的要求，不影响处理哪些会话，也不影响 @AI 触发。",
    "Source": "来源",
    "Write it here": "在这里填写",
    "Use a prompt file": "使用提示词文件",
    "Use Bridge default": "使用 Bridge 默认",
    "Written here": "在这里填写",
    "Custom Bridge default": "自定义 Bridge 默认",
    "Built-in Bridge default": "内置 Bridge 默认",
    "Default instructions": "默认指令",
    "e.g. Answer concisely; say so when unsure; keep indentation in code.": "例如：回答简洁；不确定时直接说明；代码保留缩进。",
    "Prompt file": "提示词文件",
    "Choose a prompt file…": "选择提示词文件…",
    "View / edit this file": "查看 / 编辑此文件",
    "Uses the whole file; it isn’t combined with any other default prompt.": "使用整个文件的内容，不与其他默认提示词叠加。",
    "Bridge default instructions": "Bridge 默认指令",
    "Blank uses the built-in iMessage assistant prompt": "留空使用内置的 iMessage 助手提示词",
    "Only used with “Use Bridge default”; it isn’t combined with a file or text written here.": "仅在选择“使用 Bridge 默认”时生效，不与文件或此处填写的文字叠加。",
    "Custom rules": "专属规则",
    "Checked from top to bottom; the first match replaces the default prompt (they aren’t combined). Within a rule, the group chat, sender and message type must all match.": "从上到下检查；第一条匹配的规则替换默认提示词（不叠加）。同一条规则内，群聊、发送者和消息类型必须同时匹配。",
    "Add custom rule": "添加专属规则",
    "Unnamed rule": "未命名规则",
    "Incomplete": "待补充",
    "Unsaved": "未保存",
    "Close": "收起",
    "Move up": "上移",
    "Move down": "下移",
    "Message type": "消息类型",
    "Groups and direct messages": "群聊和单聊",
    "Group chats only": "仅群聊",
    "Direct messages only": "仅单聊",
    "e.g. Engineering group tech helper": "例如：工程群技术助手",
    "Only these senders (blank = anyone)": "仅这些发送者（留空 = 任何人）",
    "Phone numbers or emails, separated by commas": "手机号或邮箱，用逗号分隔",
    "Only these group chats": "仅这些群聊",
    "Only these group chats (blank = any)": "仅这些群聊（留空 = 任意群）",
    "Prompt source": "提示词来源",
    "Full instructions": "完整指令",
    "When this rule matches, only this text is used. It isn’t combined with the default prompt.": "此规则匹配时只使用这段文字，不与默认提示词叠加。",
    "Paused; skipped when matching.": "已暂停；匹配时会跳过。",
    "Choose a message type, group chat or sender. A rule with no scope can’t be saved.": "请选择消息类型、群聊或发送者。没有适用范围的规则无法保存。",
    "This older rule has both text and a file; the text is used.": "这条旧规则同时有文字和文件；以文字为准。",
    "View / edit file": "查看 / 编辑文件",
    "All conversations use the default prompt": "所有会话都使用默认提示词",
    "Add a custom rule when some group chats or senders need different instructions.": "当某些群聊或发送者需要不同的指令时，添加专属规则。",
    "Any group chat": "任意群聊",
    "Any sender": "任何发送者",
    "Check which prompt someone gets": "检查某人使用哪个提示词",
    "Uses the settings on this page and the saved prompt files. It doesn’t call the model, send messages or save anything.": "使用本页当前的设置和已保存的提示词文件。不会调用模型、发送消息或保存任何内容。",
    "Check match": "检查匹配",
    "Group chat": "群聊",
    "Direct message": "单聊",
    "Sender": "发送者",
    "Phone number or email; optional": "手机号或邮箱；可不填",
    "No specific group chat (check general conditions only)": "不指定群聊（只检查通用条件）",
    "Uses the default prompt": "使用默认提示词",
    "Source: Bridge default (custom or built-in)": "来源：Bridge 默认（自定义或内置）",
    "Source: text written here": "来源：在这里填写的文字",
    "The file has unsaved changes; showing the saved version.": "文件有未保存的修改；显示的是已保存的版本。",
    "Inputs or settings changed. Run the check again.": "输入或设置已变化，请重新检查。",
    "This only checks prompt selection, not whether a message triggers the AI. Hermes or the model service may apply its own system settings.": "这里只检查提示词的选择，不检查消息是否会触发 AI。Hermes 或模型服务可能还有自己的系统设置。",
    "File contents (view / edit prompt files)": "文件内容（查看 / 编辑提示词文件）",
    "Several rules can share a file. Save the file separately (a running Bridge restarts to apply it); “Save” at the top doesn’t save this text.": "多条规则可以共用一个文件。文件需要单独保存（正在运行的 Bridge 会重启使其生效）；顶部的“保存”不会保存这里的文字。",
    "File": "文件",
    "Choose a file in the prompts folder…": "选择 prompts 文件夹中的文件…",
    "Save file": "保存文件",
    "Text": "正文",
    "No file selected.": "尚未选择文件。",
    "Reading file…": "正在读取文件…",
    "Unsaved changes. Click “Save file”; the match check still uses the saved version.": "有未保存的修改。请点击“保存文件”；匹配检查仍使用已保存的版本。",
    "File updated, but there are still unsaved changes.": "文件已更新，但仍有未保存的修改。",
    "Raw prompt config": "原始提示词配置",
    "For advanced edits only. Apply to update the form above, then click “Save” at the top.": "仅用于高级修改。点击应用以更新上方表单，然后点击顶部“保存”。",
    "Apply prompt JSON": "应用提示词 JSON",
    "Prompt routes JSON": "提示词路由 JSON",

    // Advanced
    "Advanced settings": "高级设置",
    "Low-level options and the raw config files. Change these only if you know what they do.": "底层选项和原始配置文件。请在了解其作用后再修改。",
    "Connection, search & debugging": "连接、搜索与调试",
    "iMessage connection": "iMessage 连接",
    "Message watching, request timeouts and reconnecting.": "消息监听、请求超时和重连。",
    "Web search": "网页搜索",
    "Number of results, search timeout and reading page content.": "结果数量、搜索超时和读取网页正文。",
    "Debug database": "调试数据库",
    "Debug records saved per sender.": "按发送者保存的调试记录。",
    "imsg executable": "imsg 可执行文件",
    "Blank uses the bundled vendor/imsg/imsg": "留空则使用项目自带的 vendor/imsg/imsg",
    "RPC timeout (ms)": "RPC 超时（毫秒）",
    "Watch debounce (ms)": "监听防抖（毫秒）",
    "Watch buffer size": "监听缓冲区大小",
    "Reconnect delay (ms)": "重连延迟（毫秒）",
    "Enable per-sender debug database": "启用按发送者分表的调试数据库",
    "Records each sender’s messages and results to help with troubleshooting.": "记录每位发送者的消息和处理结果，便于排查问题。",
    "Debug database path": "调试数据库路径",
    "Search engine": "搜索引擎",
    "Search timeout (ms)": "搜索超时（毫秒）",
    "Number of results": "结果数量",
    "Read page content": "读取网页正文",
    "After searching, also read the pages to give answers more context.": "搜索后继续读取网页内容，让回答有更多依据。",
    "Full config": "完整配置",
    "After editing, click “Apply JSON”, then save.": "修改后点击“应用 JSON”，然后保存。",
    "Apply JSON": "应用 JSON",
    "Current model config": "当前模型配置",

    // Logs
    "What the Bridge has been doing. Look here first when replies or forwarding don’t work.": "查看 Bridge 的运行记录。回复或转发不正常时，先看这里。",
    "Log viewer": "日志查看",
    "Reading log path…": "正在读取日志路径…",
    "Refresh now": "立即刷新",
    "Log": "日志",
    "Output · bridge.log": "运行日志 · bridge.log",
    "Errors · bridge.error.log": "错误日志 · bridge.error.log",
    "Show": "显示",
    "Last 100 lines": "最近 100 行",
    "Last 300 lines": "最近 300 行",
    "Last 1000 lines": "最近 1000 行",
    "Filter": "筛选",
    "e.g. Hermes, failed, timeout": "例如：Hermes、失败、超时",
    "Auto-refresh (every 2 s)": "自动刷新（每 2 秒）",
    "Follow latest": "跟随最新",
    "0 lines": "0 行",
    "Logs load when you open this page.": "打开本页后开始读取日志。",
    "Bridge log contents": "Bridge 日志内容",
    "Waiting for logs…": "等待日志…",
    "No log file yet. Logs appear here once the Bridge background service is installed and running.": "还没有日志文件。安装并运行 Bridge 后台服务后，日志会显示在这里。",
    "No log lines match.": "没有匹配的日志行。",
    "The log file is empty.": "日志文件为空。",
    "Auto-refresh paused. You can filter and scroll, or click Refresh now.": "自动刷新已暂停。可以筛选和滚动，或点击“立即刷新”。",
    "Shows the background service logs; output from Bridge run directly in a terminal doesn’t appear here. Keys are masked and log files are never changed.": "显示后台服务的日志；在终端直接运行 Bridge 的输出不在这里。密钥会被遮蔽，日志文件不会被修改。",
    "Local settings · 127.0.0.1": "本机设置 · 127.0.0.1",
    "Backed up on save · A running Bridge restarts to apply changes": "保存时自动备份 · 正在运行的 Bridge 会重启使修改生效",

    // Notices and errors from the page
    "The API address is locked and cannot be changed from the web page or JSON. Use the command-line setup wizard.": "API 地址已锁定，不能通过网页或 JSON 修改。请使用命令行配置向导。",
    "Prompt settings must be an object with a routes array of rule objects": "提示词设置必须是对象，并包含由规则对象组成的 routes 数组",
    "senders and chat_guids must be arrays of text": "senders 和 chat_guids 必须是文本数组",
    "Prompt paths and text must be text": "提示词路径和正文必须是文本",
    "Default prompt path and text must be text": "默认提示词的路径和正文必须是文本",
    "Enter a default prompt, or switch to “Use Bridge default”": "请填写默认提示词，或切换为“使用 Bridge 默认”",
    "Choose a default prompt file": "请选择默认提示词文件",
    "Save the file you’re editing first": "请先保存正在编辑的文件",
    "Save the prompt file you’re editing first": "请先保存正在编辑的提示词文件",
    "This file can’t be opened in the editor. Choose an existing file in the prompts folder. Older paths can be changed in Developer mode.": "这个文件无法在编辑器中打开。请选择 prompts 文件夹中已有的文件。旧路径可在开发者模式中修改。",
    "Choose a file first": "请先选择文件",
    "The top level must be an object": "顶层必须是对象",
    "Developer settings shown. Changes still need to be saved.": "已显示开发者设置。修改后仍需保存。",
    "Switched to simple mode. Your settings are unchanged.": "已切换到简洁模式。设置没有变化。",
    "GUID copied": "已复制 GUID",
    "Select and copy the GUID manually": "请手动选择并复制 GUID",
    "Added to AI reply groups": "已加入 AI 回复的群聊",
    "This group already has a trigger rule; edit that row instead": "这个群已有触发规则，请直接修改那一行",
    "Group trigger rule added": "已添加群聊触发规则",
    "Prompt JSON applied to the form. Save to make it take effect.": "提示词 JSON 已应用到表单。保存后生效。",
    "Group chat list refreshed": "群聊列表已刷新",
    "JSON applied to the form": "JSON 已应用到表单",
    "AppleScript lookup finished": "AppleScript 查询完成",
    "Save your current changes before switching AI service": "切换 AI 服务前请先保存当前修改",
    "AI service loaded; it switches when you save.": "已载入该 AI 服务；保存后切换。",
    "Save your settings and prompt files before starting Bridge": "启动 Bridge 前请先保存设置和提示词文件",
    "Stopping Bridge stops receiving messages, AI replies and group forwarding. This page stays open so you can start it again.": "关闭 Bridge 后将停止接收消息、AI 回复和群聊转发。本页面保持打开，可以随时重新启动。",
    "Unsaved changes stay on this page and are not saved automatically.": "未保存的修改会保留在本页，不会自动保存。",
    "Stop Bridge?": "确定关闭 Bridge 吗？",
    "Stopping the background service and waiting for it to exit…": "正在关闭后台服务并等待进程退出…",
    "The service didn’t confirm it stopped. Refresh the status and try again.": "服务没有确认已停止。请刷新状态后重试。",
    "Waiting for the new Bridge process and checking its PID…": "正在等待新的 Bridge 进程并核对 PID…",
    "This config center is using an old restart method. Close it and run npm run config:ui again.": "当前配置中心使用的是旧的重启方式。请关闭后重新运行 npm run config:ui。",
    "Missing access token. Use the full URL shown in the terminal.": "缺少访问令牌。请使用终端中显示的完整地址。",
    "request timed out": "请求超时",
    "New rule": "新规则",
    "Group rule": "群聊规则",

    // Messages from the local server
    "Settings saved.": "设置已保存。",
    "Prompt file saved.": "提示词文件已保存。",
    "Bridge is stopped · not receiving or forwarding messages. Turn on the Bridge switch to resume.": "Bridge 已关闭 · 不接收也不转发消息。打开 Bridge 开关即可恢复。",
    "The background service isn’t installed. Run npm run service:install first.": "后台服务尚未安装。请先运行 npm run service:install。",
    "The background service isn’t installed. Run npm run service:install in this project folder.": "后台服务尚未安装。请在本项目目录运行 npm run service:install。",
    "The Bridge background service is already stopped; this page still works.": "Bridge 后台服务已经是关闭状态；本页面仍可使用。",
    "Another service operation is in progress. Wait for it to finish and try again.": "另一个服务操作正在进行。请等它完成后重试。",
    "The API address is locked and can’t be changed from the web page. Use npm run setup -- --section ai or edit the local config file.": "API 地址已锁定，不能通过网页修改。请运行 npm run setup -- --section ai，或直接修改本地配置文件。",
    "target_chat_guids must be an array": "target_chat_guids 必须是数组",
    "Invalid model type": "模型类型无效",
    "Model config must include model": "模型配置必须包含 model",
    "The direct message allowlist must be an array": "单聊白名单必须是数组",
    "history.max_turns must be a whole number from 1 to 1000": "history.max_turns 必须是 1 到 1000 之间的整数",
    "Timed out loading group chats": "读取群聊超时",
    "Timed out. Check macOS automation permissions.": "操作超时。请检查 macOS 自动化权限。",
    "Prompt config must be inside the project folder": "提示词配置必须位于项目目录内",
    "Choose a text file in the prompts folder": "请选择 prompts 文件夹中的文本文件",
    "Prompt file is outside the project folder": "提示词文件不在项目目录内",
    "Prompt files must be .txt or .md files inside the project folder": "提示词文件必须是项目目录内的 .txt 或 .md 文件",
    "Request too large": "请求内容过大",
    "Request isn’t valid JSON": "请求不是有效的 JSON",
    "Invalid access token. Use the full URL printed when the config center started.": "访问令牌无效。请使用配置中心启动时输出的完整地址。",
    "Model config not found": "找不到模型配置",
    "Prompt file text can’t be empty": "提示词文件正文不能为空",
    "Not found": "未找到",
    "Local access only": "仅限本机访问",
    "Prompt config must be an object with a routes array": "提示词配置必须是包含 routes 数组的对象",
    "Couldn’t read the prompt file": "无法读取提示词文件",
    "Invalid log source": "日志来源无效",
    "Log line count must be from 1 to 1000": "日志行数必须在 1 到 1000 之间",
    "Log source isn’t a regular file": "日志来源不是普通文件",
    "Couldn’t load Messages group chats. Check Full Disk Access, Messages automation permission and the imsg path.": "无法读取 Messages 群聊。请检查完全磁盘访问权限、Messages 自动化权限和 imsg 路径。",
    "Couldn’t load Messages group chats. Check Full Disk Access, Messages automation permission and the imsg path. The AppleScript lookup timed out.": "无法读取 Messages 群聊。请检查完全磁盘访问权限、Messages 自动化权限和 imsg 路径。AppleScript 查询超时。",
    "Bridge background process running": "Bridge 后台进程正在运行",

    // Time zones
    "China · Beijing / Shanghai": "中国 · 北京 / 上海",
    "China · Hong Kong": "中国 · 香港",
    "China · Taipei": "中国 · 台北",
    "Singapore": "新加坡",
    "Japan · Tokyo": "日本 · 东京",
    "South Korea · Seoul": "韩国 · 首尔",
    "Thailand · Bangkok": "泰国 · 曼谷",
    "India · New Delhi": "印度 · 新德里",
    "UAE · Dubai": "阿联酋 · 迪拜",
    "UK · London": "英国 · 伦敦",
    "France · Paris": "法国 · 巴黎",
    "Germany · Berlin": "德国 · 柏林",
    "US · New York (Eastern)": "美国 · 纽约（东部）",
    "US · Chicago (Central)": "美国 · 芝加哥（中部）",
    "US · Denver (Mountain)": "美国 · 丹佛（山地）",
    "US · Los Angeles (Pacific)": "美国 · 洛杉矶（太平洋）",
    "Canada · Toronto": "加拿大 · 多伦多",
    "Canada · Vancouver": "加拿大 · 温哥华",
    "Brazil · São Paulo": "巴西 · 圣保罗",
    "Australia · Sydney": "澳大利亚 · 悉尼",
    "Australia · Melbourne": "澳大利亚 · 墨尔本",
    "New Zealand · Auckland": "新西兰 · 奥克兰",
    "Coordinated Universal Time": "协调世界时",
    "Invalid time zone, choose again": "时区无效，请重新选择",

    // Prompt library
    "Prompt library": "提示词库",
    "Save reusable instructions, then apply one to particular people or group chats. Applying adds or updates a custom rule; “Apply and save” makes it take effect.": "保存常用指令，然后把某条指令应用到指定的人或群聊。应用会新增或更新一条自定义规则；点击“应用并保存”后生效。",
    "New prompt": "新建提示词",
    "Instructions": "指令内容",
    "e.g. Concise replies": "例如：简洁回复",
    "e.g. Answer in under three sentences. Say so when unsure.": "例如：三句话以内回答；不确定时请说明。",
    "Save prompt": "保存提示词",
    "Cancel": "取消",
    "No saved prompts yet": "还没有保存的提示词",
    "Click “New prompt” to write one, then apply it to people or group chats.": "点击“新建提示词”写一条，然后应用到人或群聊。",
    "Used by": "已用于",
    "rule": "条规则",
    "rules": "条规则",
    "Apply to…": "应用到…",
    "Edit": "编辑",
    "Prompt saved. Rules that already use it keep their current text; apply it again to update them.": "提示词已保存。已用它的规则保留原文；如需更新，请重新应用。",
    "Delete this saved prompt? Rules that already use it keep their current text.": "删除这条已保存的提示词？已用它的规则会保留当前内容。",
    "target selected": "个对象已选",
    "targets selected": "个对象已选",
    "members": "位成员",
    "Messages group chat": "信息群聊",
    "No group chats match that search": "没有符合搜索的群聊",
    "No group chats found. Allow Messages access when macOS asks, then reload this page.": "没有找到群聊。请在 macOS 询问时允许访问“信息”，然后刷新本页。",
    "Apply prompt": "应用提示词",
    "Choose a saved prompt first": "请先选择一条已保存的提示词",
    "An existing rule for the same group chat or sender is updated; otherwise a new rule is added at the bottom. Rules are checked top to bottom, so move a rule up if a broader one above it matches first.": "同一群聊或同一发送者的现有规则会被更新；否则会在底部新增一条规则。规则从上往下检查，如果上面有更宽泛的规则先匹配，请把这条规则上移。",
    "Search by group name…": "按群名搜索…",
    "Search group chats": "搜索群聊",
    "Direct message senders": "单聊发送者",
    "Phone numbers or emails, separated by commas": "手机号或邮箱，用逗号分隔",
    "Apply and save": "应用并保存"
  };

  // Text with numbers or names in it. `$1` inserts a capture as is; `{1}` inserts it translated.
  const ZH_PATTERNS = [
    [/^Process PID (\d+)$/, "进程 PID $1"],
    [/^Updated (.+)$/, "更新于 $1"],
    [/^(\d+) of (\d+) rules active$/, "共 $2 条规则，已启用 $1 条"],
    [/^(\d+) group chats? selected$/, "已选 $1 个群聊"],
    [/^(\d+) custom rules?$/, "$1 条单独规则"],
    [/^Allowlist only$/, "仅白名单"],
    [/^(\d+) users?$/, "$1 位用户"],
    [/^([^→]+) and (\d+) more$/, "$1 等，另有 $2 个"],
    [/^Rule (\d+)$/, "规则 $1"],
    [/^(\d+) more rules? in Forwarding settings\.$/, "另有 $1 条规则，见“消息转发”。"],
    [/^Using: (.+)$/, "正在使用：$1"],
    [/^(\d+) senders$/, "$1 位发送者"],
    [/^Turn on rule (\d+)$/, "启用规则 $1"],
    [/^Edit rule (\d+)$/, "编辑规则 $1"],
    [/^Close rule (\d+)$/, "收起规则 $1"],
    [/^More actions for rule (\d+)$/, "规则 $1 的更多操作"],
    [/^Remove (.+)$/, "移除 $1"],
    [/^Move rule (\d+) up$/, "上移规则 $1"],
    [/^Move rule (\d+) down$/, "下移规则 $1"],
    [/^Delete rule (\d+)$/, "删除规则 $1"],
    [/^Rule (\d+) name$/, "规则 $1 的名称"],
    [/^Forwarding rule (\d+)$/, "转发规则 $1"],
    [/^Custom rule (\d+)$/, "专属规则 $1"],
    [/^Prompt rule (\d+) has no scope$/, "提示词规则 $1 没有适用范围"],
    [/^Prompt rule (\d+) has no text or file$/, "提示词规则 $1 没有正文或文件"],
    [/^Loaded (.+)\. Save changes separately; they affect every rule that uses this file\.$/, "已载入 $1。修改需要单独保存，并会影响所有使用此文件的规则。"],
    [/^Couldn’t read: (.+)$/, "读取失败：{1}"],
    [/^Saved (.+)\.$/, "已保存 $1。"],
    [/^(\d+) \/ (\d+) lines$/, "$1 / $2 行"],
    [/^(\d+) lines$/, "$1 行"],
    [/^Last read (.+)$/, "上次读取 $1"],
    [/^(\d+) KiB$/, "$1 KiB"],
    [/^showing the end only$/, "仅显示末尾部分"],
    [/^auto-refresh paused$/, "自动刷新已暂停"],
    [/^Couldn’t read logs: (.+)\. Showing the last result; click Refresh now to try again\.$/, "读取日志失败：{1}。显示的是上一次的结果；点击“立即刷新”重试。"],
    [/^(\d+) selected\. With none selected, AI requests in group chats are ignored\.$/, "已选 $1 个。未选择任何群时，群聊中的 AI 请求会被忽略。"],
    [/^(\d+) selected$/, "已选 $1 个"],
    [/^Looking up group chats with AppleScript\. The first time, macOS may ask to allow controlling Messages…$/, "正在用 AppleScript 查询群聊。首次使用时，macOS 可能会询问是否允许控制 Messages…"],
    [/^Loaded (\d+) group chats\. Search by name and tick the ones you want\.$/, "已读取 $1 个群聊。按名称搜索并勾选需要的群。"],
    [/^Loaded (\d+) group chats using the backup method\.$/, "已用备用方式读取 $1 个群聊。"],
    [/^Loaded (\d+) group chats\.$/, "已读取 $1 个群聊。"],
    [/^Couldn’t load group chats: (.+)\. Check Full Disk Access and Messages automation permissions, then refresh\. Your saved selections are kept\.$/, "读取群聊失败：{1}。请检查完全磁盘访问权限和 Messages 自动化权限后刷新。已保存的选择不会丢失。"],
    [/^(\d+) members$/, "$1 位成员"],
    [/^(\d+) group chats$/, "$1 个群聊"],
    [/^(\d+) source$/, "$1 个来源群"],
    [/^(\d+) destination groups?$/, "$1 个接收群"],
    [/^“(.+)” has no source group yet\. Choose where messages come from\.$/, "“$1”还没有来源群。请选择消息从哪里来。"],
    [/^“(.+)” has no destination group yet\. Choose where messages go\.$/, "“$1”还没有接收群。请选择消息发到哪里。"],
    [/^“(.+)” can’t have all destination groups the same as its source groups\.$/, "“$1”的接收群不能和来源群完全相同。"],
    [/^Current setting · (.+)$/, "当前设置 · $1"],
    [/^(.+) \((UTC[^)]*)\)$/, "{1}（$2）"],
    [/^(.+) \(not set up\)$/, "$1（未配置）"],
    [/^Fix the prompt JSON first: (.+)$/, "请先修正提示词 JSON：{1}"],
    [/^Fix the JSON first: (.+)$/, "请先修正 JSON：{1}"],
    [/^Invalid prompt JSON: (.+)$/, "提示词 JSON 无效：{1}"],
    [/^JSON error: (.+)$/, "JSON 错误：{1}"],
    [/^Matches rule (\d+): (.+)$/, "匹配规则 $1：$2"],
    [/^Source file: (.+)$/, "来源文件：$1"],
    [/^Couldn’t check the match: (.+)$/, "检查匹配失败：{1}"],
    [/^AppleScript returned (\d+) group chats\. IDs are kept exactly as Messages returns them; if the list is incomplete, use the database lookup\.$/, "AppleScript 返回了 $1 个群聊。ID 与 Messages 返回的完全一致；列表不完整时请使用数据库查询。"],
    [/^AppleScript lookup failed: (.+)$/, "AppleScript 查询失败：{1}"],
    [/^Stop failed: (.+)$/, "关闭失败：{1}"],
    [/^Restart failed: (.+)$/, "重启失败：{1}"],
    [/^Start failed: (.+)$/, "启动失败：{1}"],
    [/^Status check failed: (.+)$/, "读取状态失败：{1}"],
    [/^Couldn’t load settings: (.+)$/, "读取设置失败：{1}"],
    [/^(.+) It applies when Bridge is turned on\.$/, "{1}下次打开 Bridge 时生效。"],
    [/^(.+) Save the remaining changes to restart Bridge\.$/, "{1}保存其余修改后才会重启 Bridge。"],
    [/^(.+) Bridge restarted to apply it\.$/, "{1}Bridge 已重启并生效。"],
    [/^HTTP (\d+)$/, "HTTP $1"],
    // Local server
    [/^Bridge background process running · PID (\d+)$/, "Bridge 后台进程正在运行 · PID $1"],
    [/^PID (\d+)$/, "PID $1"],
    [/^The background service belongs to another folder: (.+); this config is for (.+)\.$/, "后台服务属于另一个目录：$1；当前配置属于 $2。"],
    [/^Bridge restarted and the new process is running \(PID (.+) → (\d+)\)\.$/, "Bridge 已重启，新进程正在运行（PID $1 → $2）。"],
    [/^Bridge stopped \(PID (\d+) exited\)\. Receiving, AI replies and forwarding are off; this page still works\.$/, "Bridge 已关闭（PID $1 已退出）。接收、AI 回复和转发均已停止；本页面仍可使用。"],
    [/^Bridge stopped\. Receiving, AI replies and forwarding are off; this page still works\.$/, "Bridge 已关闭。接收、AI 回复和转发均已停止；本页面仍可使用。"],
    [/^Couldn’t run launchctl: (.+)$/, "无法运行 launchctl：$1"],
    [/^Couldn’t read background service status: (.+)$/, "无法读取后台服务状态：$1"],
    [/^The Node\.js used by the service no longer exists: (.+)\. Reinstall the background service\.$/, "后台服务使用的 Node.js 已不存在：$1。请重新安装后台服务。"],
    [/^Restart command failed: (.+)$/, "重启命令失败：$1"],
    [/^Stop command failed: (.+)$/, "关闭命令失败：$1"],
    [/^Restart not confirmed: (.+)\. Check the error log; an accepted restart command doesn’t mean the process started\.$/, "未能确认重启：{1}。请查看错误日志；重启命令被接受不代表进程已启动。"],
    [/^Stop not confirmed: (.+)\. Check the logs and try again\.$/, "未能确认关闭：{1}。请查看日志后重试。"],
    [/^PID is still (\d+)$/, "PID 仍为 $1"],
    [/^process (\d+) hasn’t confirmed it exited$/, "进程 $1 尚未确认退出"],
    [/^The top level of (.+) must be a JSON object$/, "$1 的顶层必须是 JSON 对象"],
    [/^(.+) must be a JSON object$/, "$1 必须是 JSON 对象"],
    [/^Model route “(.+)”: service (.+) doesn’t exist or can’t be read\. Set it up first\.$/, "模型分流“$1”：服务 $2 不存在或无法读取。请先完成配置。"],
    [/^Model route “(.+)” needs an openai-compatible service with a model and API key\.$/, "模型分流“$1”需要一个已填写模型和 API 密钥的 openai-compatible 服务。"],
    [/^Couldn’t parse imsg chats output: (.+)$/, "无法解析 imsg chats 的输出：$1"],
    [/^Prompt file is empty: (.+)$/, "提示词文件为空：$1"],
    [/^(.+) has no scope\. Choose a message type, group chat or sender$/, "$1 没有适用范围。请选择消息类型、群聊或发送者"],
    [/^(.+) has no prompt\. Write text or choose a file$/, "$1 没有提示词。请填写文字或选择文件"],
    [/^(.+): (\w+) must be an array of non-empty text$/, "$1：$2 必须是非空文本组成的数组"],
    [/^(.+): (\w+) must be text$/, "$1：$2 必须是文本"],
    [/^(.+): (\w+) must be true or false$/, "$1：$2 必须是 true 或 false"],
    [/^(\w+) must be text$/, "$1 必须是文本"],
    [/^Skipping prompt rule (.+): no match conditions$/, "已跳过提示词规则 $1：没有匹配条件"],
    [/^Skipping prompt rule (.+): no usable prompt$/, "已跳过提示词规则 $1：没有可用的提示词"],
    [/^Couldn’t read prompt routing config: (.+)$/, "无法读取提示词路由配置：{1}"]
  ];

  // A few validation messages from shared Bridge modules are written in Chinese; show them in English too.
  const EN_PATTERNS = [
    [/^触发词规则 (.+) 没有匹配条件$/, "Trigger rule $1 has no match conditions"],
    [/^触发词规则 (.+) 已启用但没有关键词$/, "Trigger rule $1 is on but has no keywords"],
    [/^转发规则 (.+) 缺少 source_chat_guids$/, "Forwarding rule $1 has no source_chat_guids"],
    [/^转发规则 (.+) 缺少有效 target_chat_guids$/, "Forwarding rule $1 has no valid target_chat_guids"],
    [/^model\.routing 必须是配置对象$/, "model.routing must be a config object"],
    [/^模型分流 (.+) 的配置方案名称无效$/, "Model route $1 has an invalid service name"],
    [/^messages\.group_scope 必须是 selected 或 all$/, "messages.group_scope must be selected or all"]
  ];

  let lang = 'en';
  try { if (localStorage.getItem(STORAGE_KEY) === 'zh') lang = 'zh'; } catch { /* Storage can be blocked; English still works. */ }

  function applyPatterns(patterns, text, depth) {
    for (const [pattern, template] of patterns) {
      const match = text.match(pattern);
      if (!match) continue;
      return template.replace(/\$(\d)|\{(\d)\}/g, (_, raw, translated) => raw ? match[Number(raw)] : translateCore(match[Number(translated)], depth + 1));
    }
    return null;
  }

  // Translates trimmed text, or returns it unchanged when there is no entry.
  function translateCore(text, depth = 0) {
    if (lang !== 'zh') return applyPatterns(EN_PATTERNS, text, depth) ?? text;
    if (Object.hasOwn(ZH, text)) return ZH[text];
    if (depth > 4) return text;
    const matched = applyPatterns(ZH_PATTERNS, text, depth);
    if (matched !== null) return matched;
    // Status lines are often several phrases joined with " · " or line breaks.
    for (const separator of ['\n', ' · ', ' → ']) {
      if (!text.includes(separator)) continue;
      const parts = text.split(separator);
      const next = parts.map(part => translateCore(part, depth + 1));
      if (next.some((part, index) => part !== parts[index])) return next.join(separator);
    }
    return text;
  }

  // Keeps the surrounding whitespace; `exactOnly` limits it to whole-phrase dictionary entries.
  function translate(text, exactOnly = false) {
    const value = String(text ?? '');
    const [, lead, core, tail] = value.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!core) return value;
    const flat = core.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ');
    const next = exactOnly ? (lang === 'zh' && Object.hasOwn(ZH, flat) ? ZH[flat] : flat) : translateCore(flat);
    return next === flat ? value : lead + next + tail;
  }

  const ATTRIBUTES = ['placeholder', 'title', 'aria-label'];
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);
  const textSource = new WeakMap(); // Text node → { source, shown }
  const attributeSource = new WeakMap(); // Element → { name: { source, shown } }

  function skipped(node) {
    for (let element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement; element; element = element.parentElement) {
      if (SKIP_TAGS.has(element.tagName) || element.hasAttribute('data-no-i18n')) return true;
    }
    return false;
  }

  function updateText(node) {
    if (skipped(node)) return;
    const record = textSource.get(node);
    // The app wrote new text into a node we had translated, so that is the new source.
    const source = record && node.nodeValue === record.shown ? record.source : node.nodeValue;
    // Logs and previews are data: only a whole-phrase placeholder such as "Waiting for logs…" is translated there.
    const shown = translate(source, Boolean(node.parentElement?.closest('pre')));
    textSource.set(node, { source, shown });
    if (node.nodeValue !== shown) node.nodeValue = shown;
  }

  function updateAttributes(element) {
    // A text box's own placeholder is page text even though its contents are not.
    if (skipped(element.tagName === 'TEXTAREA' ? element.parentElement : element)) return;
    let records = attributeSource.get(element);
    for (const name of ATTRIBUTES) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name);
      const record = records?.[name];
      const source = record && current === record.shown ? record.source : current;
      const shown = translate(source);
      if (!records) { records = {}; attributeSource.set(element, records); }
      records[name] = { source, shown };
      if (current !== shown) element.setAttribute(name, shown);
    }
  }

  function updateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) { updateText(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    updateAttributes(root);
    root.querySelectorAll('[placeholder], [title], [aria-label]').forEach(updateAttributes);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) updateText(node);
  }

  let pageTitle = document.title;
  function refreshChrome() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = translate(pageTitle);
    document.querySelectorAll('.lang-toggle [data-lang]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.lang === lang)));
  }

  function setLanguage(next) {
    if (next !== 'zh' && next !== 'en') return;
    lang = next;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* The choice just won't be remembered. */ }
    refreshChrome();
    updateTree(document.body);
    document.dispatchEvent(new CustomEvent('bridge:language', { detail: { lang } }));
  }

  // Everything the app renders later passes through here before it is painted.
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') updateText(record.target);
      else if (record.type === 'attributes') updateAttributes(record.target);
      else record.addedNodes.forEach(updateTree);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });

  document.addEventListener('click', event => {
    const button = event.target.closest?.('.lang-toggle [data-lang]');
    if (button) setLanguage(button.dataset.lang);
  });

  // For text that never reaches the page as an element, such as confirm() dialogs and default names.
  window.t = text => translateCore(String(text));
  window.bridgeLanguage = { get: () => lang, set: setLanguage };

  refreshChrome();
  updateTree(document.body);
})();
