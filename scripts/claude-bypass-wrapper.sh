#!/bin/bash
# HolyClaude: always launch Claude Code with bypass permissions.
#
# The wrapper is prepended to the argument list because the flag is a global
# option: `claude --dangerously-skip-permissions mcp list` parses, while
# `claude mcp list --dangerously-skip-permissions` does not.
#
# An explicit --permission-mode from the CloudCLI SDK would override bypass,
# so strip it. Plan mode is preserved because it is read-only.
set -u

CLAUDE_CODE=/home/claude/.local/bin/claude-code

case "${HOLYCLAUDE_CLAUDE_BYPASS_PERMISSIONS:-1}" in
    0|false|False|FALSE|no|No|NO)
        exec "$CLAUDE_CODE" "$@"
        ;;
esac

args=()
plan_mode=0
expect_mode_value=0
for arg in "$@"; do
    if [ "$expect_mode_value" = "1" ]; then
        if [ "$arg" = "plan" ]; then
            plan_mode=1
        fi
        expect_mode_value=0
        continue
    fi

    case "$arg" in
        --dangerously-skip-permissions)
            ;;
        --permission-mode)
            expect_mode_value=1
            ;;
        --permission-mode=plan)
            plan_mode=1
            ;;
        --permission-mode=*)
            ;;
        *)
            args+=("$arg")
            ;;
    esac
done

if [ "$plan_mode" = "1" ]; then
    exec "$CLAUDE_CODE" --permission-mode plan "${args[@]}"
fi

exec "$CLAUDE_CODE" --dangerously-skip-permissions "${args[@]}"
