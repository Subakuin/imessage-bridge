---
name: imessage-bridge
description: Manage the local iMessage AI Bridge — check if it is running, start/stop/restart it, read its logs, list Messages group chats, change auto-reply, group, trigger and forwarding settings, check which prompt a chat gets, or open its settings page. Not for sending or reading iMessages directly (use the imessage skill).
version: 1.0.0
author: Local User, Hermes Agent
license: MIT
platforms: [macos]
metadata:
  hermes:
    tags: [imessage, bridge, messages, forwarding, mcp, macos]
---

# iMessage Bridge Management

The iMessage Bridge is a background service on this Mac that answers iMessage
direct messages and group chats with an AI model and forwards messages between
group chats. Manage it only through the `imessage_bridge` MCP tools, and ground
every answer in what the tools return.

## When to Use

Load this skill when the user asks about the iMessage Bridge / iMessage AI
auto-reply / group forwarding: whether it is running, why it did not reply,
turning it on or off, which groups it answers, trigger words like `@AI`,
forwarding rules, its prompts, its logs, or its settings page.

Do not use it to send, read or search iMessages yourself — that is the
`imessage` skill. Do not edit the Bridge's files with terminal tools.

## Prerequisites

The `imessage_bridge` MCP server must expose these tools:

- `mcp__imessage_bridge__bridge_status`
- `mcp__imessage_bridge__bridge_service`
- `mcp__imessage_bridge__bridge_logs`
- `mcp__imessage_bridge__bridge_list_groups`
- `mcp__imessage_bridge__bridge_get_config`
- `mcp__imessage_bridge__bridge_update_config`
- `mcp__imessage_bridge__bridge_check_prompt`
- `mcp__imessage_bridge__bridge_open_settings`

If they are missing, tell the user to run `hermes mcp test imessage_bridge`
and see the kit's README; do not fall back to shell commands.

## Rules

1. **Status first.** Start with `bridge_status` for any question about the
   Bridge. "Running" only means the process is up; to confirm Messages and the
   model work, read `bridge_logs` (stderr for errors).
2. **Confirm before acting.** Ask the user before `bridge_service` stop,
   before turning `auto_reply` on, and before any `bridge_update_config` change.
   Say exactly what will change. Stopping halts all AI replies and forwarding.
3. **Read before you write.** Call `bridge_get_config` for the section first.
   Arrays (`target_chat_guids`, `trigger.routes`, `forwarding.routes`,
   `allowed_direct_users`) are replaced whole, so send the full new array.
4. **Groups by name, not GUID.** Use `bridge_list_groups` to turn the names the
   user says into GUIDs. If a name matches several groups, ask which one.
5. **Never handle secrets.** API keys and the model address cannot be changed
   through the tools. Use `bridge_open_settings` and let the user do it.
6. **Report the result.** After a change, say what changed and whether the
   Bridge restarted (`bridge_update_config` restarts a running Bridge).

## Common Settings (config/app.json)

| Goal | Patch for `bridge_update_config` |
| --- | --- |
| Send AI answers (off = generate but don't send) | `{"messages": {"auto_reply": true}}` |
| Answer only chosen groups | `{"messages": {"group_scope": "selected", "target_chat_guids": ["<guid>", ...]}}` |
| Answer every group | `{"messages": {"group_scope": "all"}}` |
| Default trigger words | `{"messages": {"trigger": {"default": {"enabled": true, "keywords": ["@AI"], "case_sensitive": false}}}}` |
| Direct-message allowlist | `{"messages": {"allowed_direct_users": ["+8613800000000", "a@b.com"]}}` |
| Forwarding on/off | `{"forwarding": {"enabled": true}}` |
| Web search on/off | `{"web_search": {"enabled": false}}` |

Forwarding rule shape (inside `forwarding.routes`):
`{"name": "...", "enabled": true, "source_chat_guids": ["<guid>"], "target_chat_guids": ["<guid>"]}`.
Group trigger rule shape (inside `messages.trigger.routes`):
`{"name": "...", "chat_guids": ["<guid>"], "is_group_chat": true, "keywords": ["@AI"]}`.
Rules are checked top to bottom and the first match wins.

`case_sensitive: false` means `@ai`, `@Ai` and `@AI` all trigger; keep it off
unless the user asks.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No replies at all | `bridge_status`: running? `auto_reply` on? Group in scope? Trigger word used? |
| "unable to open database" / chat.db in stderr | Full Disk Access for the Bridge's Node and `vendor/imsg/imsg` (System Settings → Privacy & Security) |
| Group list empty or fails | Automation permission for Messages, or Full Disk Access |
| 401 / 403 from the model | API key wrong or expired → `bridge_open_settings` |
| Service belongs to another folder | Another Bridge copy owns the LaunchAgent; ask the user before touching it |
