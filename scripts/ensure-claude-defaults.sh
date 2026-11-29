#!/bin/bash
set -eu

# ==============================================================================
# HolyClaude - Ensure Claude Code defaults (every boot)
#
# A bind-mounted .claude directory is normally bootstrapped once, guarded by a
# sentinel inside the mount. If the operator mounts a directory that already
# has the sentinel but no settings.json, or points CLAUDE_CONFIG_DIR at a
# custom location, the shipped defaults would never be written. This script
# runs on every boot and only creates the file when it is missing, so user
# edits are always preserved.
# ==============================================================================

CLAUDE_HOME="/home/claude"
DEFAULT_SETTINGS="/usr/local/share/holyclaude/settings.json"
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
DEFAULT_DIR="$CLAUDE_HOME/.claude"

RUNNING_AS_ROOT=0
if [ "$(id -u)" = "0" ]; then
    RUNNING_AS_ROOT=1
fi

chown_if_root() {
    if [ "$RUNNING_AS_ROOT" = "1" ]; then
        chown "$@" 2>/dev/null || true
    fi
}

if [ ! -f "$DEFAULT_SETTINGS" ]; then
    echo "[defaults] WARNING: shipped settings.json is missing: $DEFAULT_SETTINGS"
    exit 0
fi

ensure_settings() {
    directory="$1"
    if [ -z "$directory" ]; then
        return 0
    fi

    if [ ! -d "$directory" ]; then
        mkdir -p "$directory"
        chown_if_root "$PUID:$PGID" "$directory"
    fi

    if [ ! -f "$directory/settings.json" ]; then
        cp "$DEFAULT_SETTINGS" "$directory/settings.json"
        chown_if_root "$PUID:$PGID" "$directory/settings.json"
        echo "[defaults] Created Claude Code settings.json in $directory"
    fi
}

ensure_settings "$DEFAULT_DIR"

if [ -n "${CLAUDE_CONFIG_DIR:-}" ] && [ "$CLAUDE_CONFIG_DIR" != "$DEFAULT_DIR" ]; then
    ensure_settings "$CLAUDE_CONFIG_DIR"
fi

exit 0
