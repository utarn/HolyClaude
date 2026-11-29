import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const dockerfile = readFileSync('Dockerfile', 'utf8');
const entrypoint = readFileSync('scripts/entrypoint.sh', 'utf8');
const cloudcliRun = readFileSync('s6-overlay/s6-rc.d/cloudcli/run', 'utf8');
const settings = JSON.parse(readFileSync('config/settings.json', 'utf8'));
const readme = readFileSync('README.md', 'utf8');
const configuration = readFileSync('docs/configuration.md', 'utf8');
const notices = readFileSync('THIRD-PARTY-NOTICES', 'utf8');
const immutable = readFileSync('security/immutable-inputs.yml', 'utf8');

const ensureScript = readFileSync('scripts/ensure-claude-defaults.sh', 'utf8');
const skillsScript = readFileSync('scripts/install-engineer-skills.sh', 'utf8');
const claudeWrapper = readFileSync('scripts/claude-bypass-wrapper.sh', 'utf8');

function runWithFixture(source, replacements, env = {}) {
  const root = mkdtempSync(join(tmpdir(), 'holyclaude-agent-defaults-'));
  try {
    let script = source;
    for (const [from, to] of replacements) {
      assert.ok(script.includes(from), `fixture anchor must exist: ${from}`);
      script = script.replaceAll(from, to);
    }
    const scriptPath = join(root, 'script.sh');
    writeFileSync(scriptPath, script);
    const result = spawnSync('bash', [scriptPath], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    return { root, result };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

function ensureSettings(home, defaultSettings, customConfigDir, env = {}) {
  return runWithFixture(ensureScript, [
    ['CLAUDE_HOME="/home/claude"', `CLAUDE_HOME="${home}"`],
    ['DEFAULT_SETTINGS="/usr/local/share/holyclaude/settings.json"', `DEFAULT_SETTINGS="${defaultSettings}"`],
  ], {
    ...env,
    ...(customConfigDir ? { CLAUDE_CONFIG_DIR: customConfigDir } : {}),
  });
}

function installSkills(home, source, env = {}) {
  return runWithFixture(skillsScript, [
    ['CLAUDE_HOME="/home/claude"', `CLAUDE_HOME="${home}"`],
    ['SOURCE_DIR="/usr/local/share/holyclaude/engineer-skills/skills"', `SOURCE_DIR="${source}"`],
  ], env);
}

test('ships the requested Claude settings with bypass permissions', () => {
  assert.equal(settings.env.ANTHROPIC_AUTH_TOKEN, '1234');
  assert.equal(settings.env.ANTHROPIC_BASE_URL, 'http://localhost:8080');
  assert.equal(settings.env.ANTHROPIC_DEFAULT_SONNET_MODEL, 'gemini-4-neon-high');
  assert.equal(settings.env.ANTHROPIC_DEFAULT_OPUS_MODEL, 'gemini-4-neon-xhigh');
  assert.equal(settings.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'gemini-4-neon-medium');
  assert.equal(settings.env.CLAUDE_CODE_SUBAGENT_MODEL, 'gemini-4-neon-high');
  assert.equal(settings.env.DISABLE_AUTOUPDATER, '1');
  assert.equal(settings.env.CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT, 'true');
  assert.equal(settings.env.API_TIMEOUT_MS, '3000000');
  assert.equal(settings.permissions.defaultMode, 'bypassPermissions');
  assert.equal(settings.disableClaudeAiConnectors, true);
  assert.equal(settings.disableBundledSkills, true);
  assert.equal(settings.model, 'opus');
  assert.equal(settings.alwaysThinkingEnabled, true);
  assert.equal(settings.effortLevel, 'high');
  assert.equal(settings.skipDangerousModePermissionPrompt, true);
  assert.equal(settings.hooks.Stop[0].hooks[0].command, '/usr/local/bin/notify.py stop');
  assert.equal(settings.hooks.PostToolUseFailure[0].hooks[0].command, '/usr/local/bin/notify.py error');
  assert.match(readFileSync('scripts/bootstrap.sh', 'utf8'), /if \[ ! -f "\$CLAUDE_HOME\/\.claude\/settings\.json" \]; then/);
  assert.match(ensureScript, /CLAUDE_CONFIG_DIR/);
  assert.match(ensureScript, /ensure_settings "\$CLAUDE_CONFIG_DIR"/);
});

test('installs a claude wrapper that prepends the bypass flag with an opt-out', () => {
  assert.match(dockerfile, /COPY scripts\/claude-bypass-wrapper\.sh \/tmp\/claude-bypass-wrapper/);
  assert.match(dockerfile, /mv \/home\/claude\/\.local\/bin\/claude \/home\/claude\/\.local\/bin\/claude-code/);
  assert.match(dockerfile, /install -m 0755 \/tmp\/claude-bypass-wrapper \/home\/claude\/\.local\/bin\/claude/);
  assert.match(dockerfile, /test "\$\(\/home\/claude\/\.local\/bin\/claude --version/);
  assert.match(claudeWrapper, /HOLYCLAUDE_CLAUDE_BYPASS_PERMISSIONS:-1/);
  assert.match(claudeWrapper, /exec "\$CLAUDE_CODE" --dangerously-skip-permissions "\$\{args\[@\]\}"/);
  assert.match(claudeWrapper, /--permission-mode plan/);
  assert.match(cloudcliRun, /export CLAUDE_CLI_PATH="\$\{CLAUDE_CLI_PATH:-\/home\/claude\/\.local\/bin\/claude\}"/);
});

test('claude wrapper forces bypass, strips SDK modes, and preserves plan and opt-out', () => {
  const root = mkdtempSync(join(tmpdir(), 'holyclaude-claude-wrapper-'));
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'claude-code'), '#!/bin/sh\nprintf "%s\\n" "$@"\n');
  chmodSync(join(bin, 'claude-code'), 0o755);
  const wrapperPath = join(bin, 'claude');
  const wrapper = claudeWrapper.replace('CLAUDE_CODE=/home/claude/.local/bin/claude-code', `CLAUDE_CODE=${join(bin, 'claude-code')}`);
  writeFileSync(wrapperPath, wrapper);

  const run = (...args) => spawnSync('bash', [wrapperPath, ...args], { encoding: 'utf8' });
  const lines = (result) => result.stdout.trim().split('\n');

  try {
    assert.deepEqual(lines(run('mcp', 'list')), ['--dangerously-skip-permissions', 'mcp', 'list']);
    assert.deepEqual(lines(run('--permission-mode', 'acceptEdits', 'mcp', 'list')), [
      '--dangerously-skip-permissions',
      'mcp',
      'list',
    ]);
    assert.deepEqual(lines(run('--permission-mode=acceptEdits', '--help')), [
      '--dangerously-skip-permissions',
      '--help',
    ]);
    assert.deepEqual(lines(run('--dangerously-skip-permissions', 'mcp', 'list')), [
      '--dangerously-skip-permissions',
      'mcp',
      'list',
    ]);
    assert.deepEqual(lines(run('--permission-mode', 'plan', 'mcp', 'list')), [
      '--permission-mode',
      'plan',
      'mcp',
      'list',
    ]);

    const optedOut = spawnSync('bash', [wrapperPath, '--permission-mode', 'acceptEdits', 'mcp', 'list'], {
      encoding: 'utf8',
      env: { ...process.env, HOLYCLAUDE_CLAUDE_BYPASS_PERMISSIONS: '0' },
    });
    assert.deepEqual(lines(optedOut), ['--permission-mode', 'acceptEdits', 'mcp', 'list']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ships Antigravity CLI as a pinned, checksum-verified full-image install', () => {
  assert.match(dockerfile, /ARG ANTIGRAVITY_CLI_VERSION=1\.5\.19/);
  assert.match(dockerfile, /ARG ANTIGRAVITY_CLI_BUILD=1\.5\.19-4821414830800896/);
  assert.match(dockerfile, /ARG ANTIGRAVITY_CLI_ARCHIVE_SHA512_AMD64=8160da6c/);
  assert.match(dockerfile, /ARG ANTIGRAVITY_CLI_ARCHIVE_SHA512_ARM64=eeecedfc/);
  assert.match(dockerfile, /sha512sum -c -/);
  assert.match(dockerfile, /install -m 0755 \/tmp\/antigravity-cli-extract\/antigravity \/home\/claude\/\.local\/bin\/agy/);
  assert.match(dockerfile.slice(dockerfile.indexOf('# ---------- Antigravity CLI')), /RUN if \[ "\$VARIANT" = "full" \]; then \\/);
  assert.match(immutable, /name: Antigravity CLI\r?\n    version: 1\.5\.19/);
  assert.match(readme, /\*\*Antigravity CLI\*\* \| `agy` \| 1\.5\.19/);
  assert.match(notices, /Antigravity CLI 1\.5\.19/);
});

test('bakes engineer-skills at a pinned commit and installs it on boot', () => {
  assert.match(dockerfile, /ARG ENGINEER_SKILLS_COMMIT=5d4b54a5ad4dcf481b3981bcbb0123cfc99a21f3/);
  assert.match(dockerfile, /git fetch --depth 1 -q origin "\$ENGINEER_SKILLS_COMMIT"/);
  assert.match(dockerfile, /test "\$\(git rev-parse HEAD\)" = "\$ENGINEER_SKILLS_COMMIT"/);
  assert.match(dockerfile, /COPY scripts\/install-engineer-skills\.sh \/usr\/local\/bin\/install-engineer-skills\.sh/);
  assert.match(dockerfile, /COPY scripts\/ensure-claude-defaults\.sh \/usr\/local\/bin\/ensure-claude-defaults\.sh/);
  assert.match(entrypoint, /\/usr\/local\/bin\/ensure-claude-defaults\.sh/);
  assert.match(entrypoint, /\/usr\/local\/bin\/install-engineer-skills\.sh/);
  assert.match(immutable, /name: engineer-skills\r?\n    version: 1\.8\.3\r?\n    commit: 5d4b54a/);
  assert.match(readme, /engineer-skills/);
  assert.match(notices, /engineer-skills 1\.8\.3: MIT/);
});

test('ensure-claude-defaults creates settings without overwriting user edits', () => {
  const root = mkdtempSync(join(tmpdir(), 'holyclaude-defaults-'));
  const home = join(root, 'home');
  const custom = join(root, 'custom-claude');
  const defaultSettings = join(root, 'defaults.json');
  writeFileSync(defaultSettings, '{"marker":"default"}\n');
  mkdirSync(home, { recursive: true });

  try {
    const first = ensureSettings(home, defaultSettings, custom);
    assert.equal(first.result.status, 0, first.result.stderr);
    assert.equal(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'), '{"marker":"default"}\n');
    assert.equal(readFileSync(join(custom, 'settings.json'), 'utf8'), '{"marker":"default"}\n');

    writeFileSync(join(home, '.claude', 'settings.json'), '{"marker":"user"}\n');
    writeFileSync(join(custom, 'settings.json'), '{"marker":"custom-user"}\n');
    const second = ensureSettings(home, defaultSettings, custom);
    assert.equal(second.result.status, 0, second.result.stderr);
    assert.equal(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'), '{"marker":"user"}\n');
    assert.equal(readFileSync(join(custom, 'settings.json'), 'utf8'), '{"marker":"custom-user"}\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('install-engineer-skills copies promoted skills to every agent and keeps edits', () => {
  const root = mkdtempSync(join(tmpdir(), 'holyclaude-skills-'));
  const home = join(root, 'home');
  const source = join(root, 'source');
  const skill = join(source, 'engineering', 'demo-skill');
  const deprecated = join(source, 'deprecated', 'old-skill');
  mkdirSync(skill, { recursive: true });
  mkdirSync(deprecated, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), '# Demo\n');
  writeFileSync(join(deprecated, 'SKILL.md'), '# Old\n');
  const existing = join(home, '.claude', 'skills', 'demo-skill');
  mkdirSync(existing, { recursive: true });
  writeFileSync(join(existing, 'SKILL.md'), '# User edit\n');

  try {
    const result = installSkills(home, source);
    assert.equal(result.result.status, 0, result.result.stderr);
    assert.equal(readFileSync(join(existing, 'SKILL.md'), 'utf8'), '# User edit\n');
    for (const directory of [
      '.agents/skills',
      '.gemini/skills',
      '.gemini/config/skills',
      '.cursor/skills',
      '.copilot/skills',
    ]) {
      assert.equal(existsSync(join(home, directory, 'demo-skill', 'SKILL.md')), true, directory);
      assert.equal(existsSync(join(home, directory, 'old-skill')), false, `${directory} must skip deprecated`);
    }

    const disabled = installSkills(home, source, { HOLYCLAUDE_ENGINEER_SKILLS: 'off' });
    assert.equal(disabled.result.status, 0, disabled.result.stderr);
    assert.match(disabled.result.stdout, /disabled/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ships the Antigravity Claude proxy as a pinned, auto-started service', () => {
  const proxyRun = readFileSync('s6-overlay/s6-rc.d/antigravity-proxy/run', 'utf8');
  const persistence = readFileSync('scripts/prepare-cli-persistence.sh', 'utf8');
  const fullCompose = readFileSync('docker-compose.full.yaml', 'utf8');
  const compose = readFileSync('docker-compose.yaml', 'utf8');
  const podmanCompose = readFileSync('docker-compose.podman-rootless.yaml', 'utf8');

  assert.match(dockerfile, /ARG ANTIGRAVITY_PROXY_VERSION=3\.2\.0/);
  assert.match(dockerfile, /ARG ANTIGRAVITY_PROXY_ARCHIVE_SHA256=204e7acc528c0f09f73599a25ee7e7e9d066a073e55c6e10772d6573cb81f2da/);
  assert.match(dockerfile, /ARG ANTIGRAVITY_PROXY_NPM_INTEGRITY=sha512-3jSqeF9e5t8e3AiIpBK2pE/);
  assert.match(dockerfile, /antigravity-claude-proxy-\$\{ANTIGRAVITY_PROXY_VERSION\}\.tgz/);
  assert.match(dockerfile, /echo "\$ANTIGRAVITY_PROXY_ARCHIVE_SHA256  \$ANTIGRAVITY_PROXY_TARBALL" \| sha256sum -c -/);
  assert.match(dockerfile, /npm i -g --allow-scripts=better-sqlite3 "\$ANTIGRAVITY_PROXY_TARBALL"/);
  assert.match(dockerfile, /antigravity-claude-proxy\/src\/index\.js/);
  assert.match(dockerfile, /COPY s6-overlay\/s6-rc\.d\/antigravity-proxy\/run/);
  assert.match(dockerfile, /user-bundles\.d\/user\/contents\.d\/antigravity-proxy/);

  assert.match(proxyRun, /export PORT="\$\{HOLYCLAUDE_ANTIGRAVITY_PROXY_PORT:-8080\}"/);
  assert.match(proxyRun, /export HOST=0\.0\.0\.0/);
  assert.match(proxyRun, /exec s6-setuidgid claude node \/usr\/local\/lib\/node_modules\/antigravity-claude-proxy\/src\/index\.js/);

  assert.match(fullCompose, /127\.0\.0\.1:\$\{HOLYCLAUDE_ANTIGRAVITY_PORT:-8080\}:8080/);
  assert.match(compose, /127\.0\.0\.1:8080:8080/);
  assert.match(podmanCompose, /127\.0\.0\.1:8080:8080/);

  assert.match(persistence, /"\$DEFAULT_XDG\/antigravity-proxy"/);
  assert.match(persistence, /"\$DURABLE_ROOT\/\.config\/antigravity-proxy"/);
  assert.match(persistence, /accounts\.json/);
  assert.match(immutable, /name: Antigravity Claude Proxy\r?\n    version: 3\.2\.0/);
  assert.match(notices, /antigravity-claude-proxy 3\.2\.0: MIT/);
  assert.match(readme, /http:\/\/localhost:8080/);
  assert.match(configuration, /HOLYCLAUDE_ANTIGRAVITY_PORT/);
});
