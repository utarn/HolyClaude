#!/bin/bash
set -eu

# ==============================================================================
# HolyClaude - Install the vendored Claude Code plugin set (every boot)
#
# The image ships the host's plugins under
# /usr/local/share/holyclaude/claude-plugins. This script merges the cache and
# marketplace worktrees into the durable Claude config and enables the plugins
# without overwriting operator settings or existing plugin versions.
# ==============================================================================

CLAUDE_HOME="/home/claude"
SOURCE_DIR="/usr/local/share/holyclaude/claude-plugins"
CONFIG_DIR="${CLAUDE_CONFIG_DIR:-$CLAUDE_HOME/.claude}"
TARGET_DIR="$CONFIG_DIR/plugins"
SETTINGS_FILE="$CONFIG_DIR/settings.json"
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
    echo "[claude-plugins] WARNING: vendored plugin source is missing: $SOURCE_DIR"
    exit 0
fi

case "${HOLYCLAUDE_CLAUDE_PLUGINS:-all}" in
    0|false|False|FALSE|no|No|NO|off|Off|OFF)
        echo "[claude-plugins] HOLYCLAUDE_CLAUDE_PLUGINS is disabled - skipping plugin installation"
        exit 0
        ;;
esac

mkdir -p "$TARGET_DIR/cache" "$TARGET_DIR/marketplaces"

# Merge missing files; never replace an already installed plugin version.
cp -a -n "$SOURCE_DIR/cache/." "$TARGET_DIR/cache/" 2>/dev/null || true
cp -a -n "$SOURCE_DIR/marketplaces/." "$TARGET_DIR/marketplaces/" 2>/dev/null || true

node - "$SOURCE_DIR" "$TARGET_DIR" "$SETTINGS_FILE" <<'NODE'
const fs = require('fs');
const path = require('path');
const [sourceDir, targetDir, settingsFile] = process.argv.slice(2);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function rewritePaths(value, from, to) {
  if (typeof value === 'string') return value.replaceAll(from, to);
  if (Array.isArray(value)) return value.map((item) => rewritePaths(item, from, to));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewritePaths(item, from, to)]));
  }
  return value;
}

const DEFAULT_PLUGIN_ROOT = '/home/claude/.claude/plugins';
const sourceInstalled = readJson(path.join(sourceDir, 'installed_plugins.json'), { version: 2, plugins: {} });
const installedFile = path.join(targetDir, 'installed_plugins.json');
const targetInstalled = readJson(installedFile, { version: sourceInstalled.version || 2, plugins: {} });
targetInstalled.version = targetInstalled.version || sourceInstalled.version || 2;
targetInstalled.plugins = targetInstalled.plugins || {};
let addedPlugins = 0;
for (const [key, entries] of Object.entries(sourceInstalled.plugins || {})) {
  if (targetInstalled.plugins[key]) continue;
  targetInstalled.plugins[key] = rewritePaths(entries, DEFAULT_PLUGIN_ROOT, targetDir);
  addedPlugins += 1;
}
writeJson(installedFile, targetInstalled);

const sourceKnown = readJson(path.join(sourceDir, 'known_marketplaces.json'), {});
const knownFile = path.join(targetDir, 'known_marketplaces.json');
const targetKnown = readJson(knownFile, {});
let addedMarketplaces = 0;
for (const [name, entry] of Object.entries(sourceKnown)) {
  if (targetKnown[name]) continue;
  targetKnown[name] = rewritePaths(entry, DEFAULT_PLUGIN_ROOT, targetDir);
  addedMarketplaces += 1;
}
writeJson(knownFile, targetKnown);

const sourceEnabled = readJson(path.join(sourceDir, 'enabled_plugins.json'), {});
const sourceExtra = readJson(path.join(sourceDir, 'extra_known_marketplaces.json'), {});
const settings = readJson(settingsFile, {});
settings.enabledPlugins = settings.enabledPlugins || {};
settings.extraKnownMarketplaces = settings.extraKnownMarketplaces || {};
let addedEnabled = 0;
for (const [key, value] of Object.entries(sourceEnabled)) {
  if (Object.prototype.hasOwnProperty.call(settings.enabledPlugins, key)) continue;
  settings.enabledPlugins[key] = value;
  addedEnabled += 1;
}
for (const [key, value] of Object.entries(sourceExtra)) {
  if (Object.prototype.hasOwnProperty.call(settings.extraKnownMarketplaces, key)) continue;
  settings.extraKnownMarketplaces[key] = value;
}
writeJson(settingsFile, settings);

console.log(`[claude-plugins] merged ${addedPlugins} plugin records, ${addedMarketplaces} marketplaces, ${addedEnabled} enabled settings`);
NODE

chown_if_root -R "$PUID:$PGID" "$TARGET_DIR"
chown_if_root "$PUID:$PGID" "$SETTINGS_FILE"

echo "[claude-plugins] Vendored plugin set is available under $TARGET_DIR"
exit 0
