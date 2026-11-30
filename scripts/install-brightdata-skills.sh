#!/bin/bash
set -eu

# ==============================================================================
# HolyClaude - Install Bright Data skills for every installed agent (every boot)
#
# The image ships a pinned copy of https://github.com/brightdata/skills under
# /usr/local/share/holyclaude/brightdata-skills. This script copies each skill
# into the skill directories used by the agents in the image. Existing skills
# are never overwritten, so operator edits survive upgrades.
# ==============================================================================

CLAUDE_HOME="/home/claude"
SOURCE_DIR="/usr/local/share/holyclaude/brightdata-skills/skills"
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

RUNNING_AS_ROOT=0
if [ "$(id -u)" = "0" ]; then
    RUNNING_AS_ROOT=1
fi

chown_if_root() {
    if [ "$RUNNING_AS_ROOT" = "1" ]; then
        chown "$@" 2>/dev/null || true
    fi
}

if [ ! -d "$SOURCE_DIR" ]; then
    echo "[brightdata-skills] WARNING: Bright Data skills source is missing: $SOURCE_DIR"
    exit 0
fi

case "${HOLYCLAUDE_BRIGHTDATA_SKILLS:-all}" in
    0|false|False|FALSE|no|No|NO|off|Off|OFF)
        echo "[brightdata-skills] HOLYCLAUDE_BRIGHTDATA_SKILLS is disabled - skipping per-agent copies"
        exit 0
        ;;
esac

TARGET_DIRS=()
add_target() {
    directory="$1"
    if [ -n "$directory" ]; then
        TARGET_DIRS+=("$directory")
    fi
}

add_target "$CLAUDE_HOME/.claude/skills"          # Claude Code
add_target "$CLAUDE_HOME/.agents/skills"          # Codex and Agent Skills harnesses
add_target "$CLAUDE_HOME/.gemini/skills"          # Gemini CLI
add_target "$CLAUDE_HOME/.gemini/config/skills"   # Antigravity CLI (agy)
add_target "$CLAUDE_HOME/.cursor/skills"          # Cursor Agent
add_target "$CLAUDE_HOME/.copilot/skills"         # GitHub Copilot CLI
if [ -n "${CLAUDE_CONFIG_DIR:-}" ] && [ "$CLAUDE_CONFIG_DIR" != "$CLAUDE_HOME/.claude" ]; then
    add_target "$CLAUDE_CONFIG_DIR/skills"
fi

installed=0
for directory in "${TARGET_DIRS[@]}"; do
    if [ ! -d "$directory" ]; then
        mkdir -p "$directory"
        chown_if_root "$PUID:$PGID" "$(dirname "$directory")"
        chown_if_root "$PUID:$PGID" "$directory"
    fi

    while IFS= read -r skill_md; do
        skill_dir="$(dirname "$skill_md")"
        skill_name="$(basename "$skill_dir")"
        target="$directory/$skill_name"
        if [ -e "$target" ] || [ -L "$target" ]; then
            continue
        fi
        cp -R "$skill_dir" "$target"
        chown_if_root -R "$PUID:$PGID" "$target"
        installed=$((installed + 1))
    done < <(find "$SOURCE_DIR" -mindepth 2 -maxdepth 2 -name SKILL.md -not -path '*/node_modules/*')
done

if [ "$installed" -gt 0 ]; then
    echo "[brightdata-skills] Installed $installed Bright Data skill copies"
fi

exit 0
