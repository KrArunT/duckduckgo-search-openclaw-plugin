#!/usr/bin/env bash
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_PATH="${OPENCLAW_CONFIG_PATH:-$HOME/.openclaw/openclaw.json}"
PLUGIN_ID="duckduckgo-search"
TOOL_NAME="duckduckgo_search"
ENABLE_TOOL="${ENABLE_TOOL:-1}"
RESTART_GATEWAY="${RESTART_GATEWAY:-1}"

if ! command -v openclaw >/dev/null 2>&1; then
  echo "error: openclaw CLI is required" >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "error: python3 is required" >&2
  exit 1
fi

if [ ! -f "$CONFIG_PATH" ]; then
  echo "error: OpenClaw config not found at $CONFIG_PATH" >&2
  exit 1
fi

backup_path="$CONFIG_PATH.bak.$(date +%Y%m%d%H%M%S)"
cp "$CONFIG_PATH" "$backup_path"

openclaw plugins install --link "$PLUGIN_DIR" >/dev/null

python3 - "$CONFIG_PATH" "$PLUGIN_DIR" "$PLUGIN_ID" "$TOOL_NAME" "$ENABLE_TOOL" <<'PY'
import json
import sys

config_path, plugin_dir, plugin_id, tool_name, enable_tool = sys.argv[1:]
enable_tool = enable_tool == "1"

with open(config_path, "r", encoding="utf-8") as fh:
    config = json.load(fh)

plugins = config.setdefault("plugins", {})
allow_plugins = plugins.setdefault("allow", [])
if plugin_id not in allow_plugins:
    allow_plugins.append(plugin_id)

plugins.setdefault("load", {})
paths = plugins["load"].setdefault("paths", [])
if plugin_dir not in paths:
    paths.append(plugin_dir)

entries = plugins.setdefault("entries", {})
entry = entries.setdefault(plugin_id, {})
entry["enabled"] = True

if enable_tool:
    tools = config.setdefault("tools", {})
    also_allow = tools.setdefault("alsoAllow", [])
    for item in (tool_name, plugin_id, "group:plugins"):
        if item not in also_allow:
            also_allow.append(item)
    tools.pop("allow", None)

    agents = config.setdefault("agents", {})
    agent_list = agents.setdefault("list", [])
    main_agent = None
    for item in agent_list:
        if isinstance(item, dict) and item.get("id") == "main":
            main_agent = item
            break
    if main_agent is None:
        main_agent = {"id": "main"}
        agent_list.append(main_agent)

    main_tools = main_agent.setdefault("tools", {})
    if not isinstance(main_tools.get("profile"), str):
        main_tools["profile"] = "coding"
    main_also_allow = main_tools.setdefault("alsoAllow", [])
    for item in (tool_name, plugin_id, "group:plugins"):
        if item not in main_also_allow:
            main_also_allow.append(item)
    main_tools.pop("allow", None)

with open(config_path, "w", encoding="utf-8") as fh:
    json.dump(config, fh, indent=2)
    fh.write("\n")
PY

if [ "$RESTART_GATEWAY" = "1" ] && command -v systemctl >/dev/null 2>&1; then
  if systemctl --user list-unit-files openclaw-gateway.service >/dev/null 2>&1; then
    systemctl --user restart openclaw-gateway.service
  fi
fi

echo "Updated OpenClaw config: $CONFIG_PATH"
echo "Backup written to: $backup_path"
echo "Plugin linked from: $PLUGIN_DIR"
echo "Plugin enabled: $PLUGIN_ID"
if [ "$ENABLE_TOOL" = "1" ]; then
  echo "Tool additively enabled via tools.alsoAllow: $TOOL_NAME"
fi
