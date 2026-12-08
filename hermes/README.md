# iMessage Bridge for Hermes Agent

This kit lets Hermes Agent manage the iMessage AI Bridge on this Mac. It has
three parts:

| Part | Where | What it does |
| --- | --- | --- |
| MCP server | `mcp/` | 8 tools Hermes can call (below). Runs locally over stdio, with no network access and no external services. |
| Skill | `skills/imessage-bridge/SKILL.md` | Tells Hermes when to use the tools, what to confirm first, and common setting patches. |
| Installer | `install.sh`, `uninstall.sh` | Copies the skill and registers the MCP server in Hermes. |

Everything it needs is included: the MCP SDK and its packages are already in
`mcp/node_modules`, so nothing is downloaded. It uses the Node.js that comes
with the offline Bridge package (or Node 22.5+ already on the Mac).

## Tools

| Tool | Changes anything? | Purpose |
| --- | --- | --- |
| `bridge_status` | No | Is the Bridge running (PID, folder) + settings summary |
| `bridge_logs` | No | Tail of the run log or error log, with keys masked, optional filter |
| `bridge_list_groups` | No | Messages group chats: name, GUID, members, whether AI/forwarding uses them |
| `bridge_get_config` | No | `config/app.json` and active model, keys shown as `***` |
| `bridge_check_prompt` | No | Which system prompt a sender or group would get |
| `bridge_service` | Yes | `start` / `stop` / `restart` the background service, confirmed by PID |
| `bridge_update_config` | Yes | JSON merge patch to `config/app.json`, validated like the config center, backed up to `app.json.bak`, applied by restarting a running Bridge |
| `bridge_open_settings` | Yes | Starts the local config center and returns its URL |

Hermes can never read or change API keys or the model address through these
tools. Use the config center (`bridge_open_settings`) for those.

## Install

Requirements: macOS 14+, Hermes Agent installed (`hermes` command works), and
the iMessage Bridge already set up (it has `config/app.json`).

**Option A: the kit is inside the Bridge folder** (`<bridge>/hermes/`, as in
the offline Bridge package):

```bash
cd /path/to/imessage-bridge/hermes
./install.sh
```

**Option B: you unzipped the kit somewhere else**:

```bash
cd /path/to/imessage-bridge-hermes-kit
./install.sh --bridge-root /path/to/imessage-bridge
```

Keep the kit folder where it is afterwards. Hermes runs the server from there.

The installer:

1. Runs `mcp/start_mcp_stdio.sh --check`, a read-only self-test.
2. Copies the skill to `~/.hermes/skills/imessage-bridge/SKILL.md`. If you
   edited an earlier copy, it is kept as `SKILL.md.bak-<time>`.
3. Adds the server to `~/.hermes/config.yaml` as `imessage_bridge` with
   `trust: untrusted`.
4. Runs `hermes mcp test imessage_bridge`.

Then restart Hermes so it loads the tools:

```bash
hermes gateway restart
```

If you only use the `hermes` chat in a terminal, quit it and open it again
instead.

### Approvals (`trust`)

With the default `trust: untrusted`, Hermes runs the read-only tools freely
and **asks you first** before `bridge_service`, `bridge_update_config` and
`bridge_open_settings`. Those can stop replies or change who the AI answers.
To let Hermes act without asking:

```bash
./install.sh --trust full
```

## Add it by hand instead

If you would rather not run the installer, do these steps yourself:

```bash
# 1. Self-test (set IMESSAGE_BRIDGE_ROOT in mcp/.env if the kit is not inside the Bridge folder)
/path/to/kit/mcp/start_mcp_stdio.sh --check

# 2. Skill
mkdir -p ~/.hermes/skills/imessage-bridge
cp /path/to/kit/skills/imessage-bridge/SKILL.md ~/.hermes/skills/imessage-bridge/

# 3. MCP server
hermes config set mcp_servers.imessage_bridge.command /path/to/kit/mcp/start_mcp_stdio.sh
hermes config set mcp_servers.imessage_bridge.timeout 120
hermes config set mcp_servers.imessage_bridge.connect_timeout 60
hermes config set mcp_servers.imessage_bridge.trust untrusted

# 4. Check, then restart Hermes
hermes mcp test imessage_bridge
hermes gateway restart
```

Alternatively, run `hermes mcp add imessage_bridge --command /path/to/kit/mcp/start_mcp_stdio.sh`,
which connects and lets you pick tools interactively. Or paste this into
`~/.hermes/config.yaml` under `mcp_servers:`:

```yaml
  imessage_bridge:
    command: /path/to/kit/mcp/start_mcp_stdio.sh
    args: []
    timeout: 120
    connect_timeout: 60
    trust: untrusted
```

## Check it works

```bash
hermes mcp list                 # imessage_bridge … ✓ enabled
hermes mcp test imessage_bridge # ✓ Tools discovered: 8
hermes skills list | grep imessage-bridge
```

Then ask Hermes things like:

- "Is my iMessage bridge running? Any errors in its log?"
- "Which groups does the bridge answer? Add the group named 'Project X'."
- "Change the trigger word to @bot."
- "Forward messages from group A to group B."
- "Which prompt does +8613800000000 get?"
- "Restart the bridge." / "Open the bridge settings page."

To turn tools off without uninstalling, run `hermes mcp configure imessage_bridge`.

## Settings for the kit (`mcp/.env`)

Only needed when the defaults are wrong. Copy `mcp/env.example` to `mcp/.env`:

- `IMESSAGE_BRIDGE_ROOT`: the Bridge folder. Default: two folders above
  `mcp/`.
- `IMESSAGE_BRIDGE_NODE`: Node.js 22.5+. Default: the Bridge's bundled
  `runtime/node-darwin-<arch>/bin/node`, then `node` on PATH.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `hermes mcp test` fails to connect | Run `mcp/start_mcp_stdio.sh --check` and read the error. Usually the Bridge folder or Node is wrong; set them in `mcp/.env`. |
| Hermes doesn't use the tools | Restart Hermes after installing; check `hermes skills list` shows `imessage-bridge`. |
| `bridge_list_groups` fails | Allow Automation → Messages for the app that runs Hermes, or give it Full Disk Access. |
| "belongs to another folder" | The running Bridge LaunchAgent is a different copy. The tools won't restart or stop it. |
| Running `start_mcp_stdio.sh` in a terminal says it has no prompt | Expected: it is a stdio server for Hermes. Use `--check`. |

## Uninstall

```bash
./uninstall.sh
```

This removes the `imessage_bridge` server from Hermes and moves the skill to
the Trash. The Bridge itself and its settings are not touched.
