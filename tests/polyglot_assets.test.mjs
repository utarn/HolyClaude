import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(path, 'utf8');
const dockerfile = read('Dockerfile');
const fast = read('Dockerfile.fast');
const installer = read('scripts/install-polyglot-toolchains.sh');
const pluginInstaller = read('scripts/install-claude-plugins.sh');
const brightdataInstaller = read('scripts/install-brightdata-skills.sh');
const persistence = read('scripts/prepare-cli-persistence.sh');
const entrypoint = read('scripts/entrypoint.sh');
const enabled = JSON.parse(read('vendor/claude-plugins/enabled_plugins.json'));
const installed = JSON.parse(read('vendor/claude-plugins/installed_plugins.json'));
const source = JSON.parse(read('vendor/claude-plugins/SOURCE.json'));

test('polyglot toolchains are pinned and both build paths install them', () => {
  for (const pin of [
    'ARG GO_VERSION=1.27.4',
    'ARG RUST_VERSION=1.100.1',
    'ARG DOTNET_SDK_VERSION=10.0.404',
    'ARG FLUTTER_VERSION=3.50.1',
    'ARG UV_VERSION=0.13.10',
    'ARG GLAB_VERSION=1.112.0',
    'ARG BRIGHTDATA_CLI_VERSION=0.4.1',
  ]) {
    assert.ok(fast.includes(pin), `fast overlay should pin ${pin}`);
    assert.ok(dockerfile.includes(pin), `canonical Dockerfile should pin ${pin}`);
  }
  assert.match(installer, /sha256sum -c -/);
  assert.match(installer, /go\$\{GO_VERSION\}\.linux-\$\{GO_ARCH\}/);
  assert.match(installer, /rust-\$\{RUST_VERSION\}-\$\{RUST_TRIPLE\}/);
  assert.match(installer, /dotnet-install\.sh/);
  assert.match(installer, /flutter_linux_\$\{FLUTTER_VERSION\}/);
  assert.match(installer, /uv==\$\{UV_VERSION\}/);
  assert.match(installer, /glab_\$\{GLAB_VERSION\}_linux_\$\{GLAB_ARCH\}/);
  assert.match(installer, /@brightdata\/cli@\$\{BRIGHTDATA_CLI_VERSION\}/);
  assert.match(installer, /FLUTTER_SUPPORTED=0/);
  assert.match(fast, /install-polyglot-toolchains\.sh/);
  assert.match(dockerfile, /install-polyglot-toolchains\.sh/);
  assert.match(fast, /ENV PATH=.*\/usr\/local\/go\/bin.*\/opt\/flutter\/bin/);
  assert.match(fast, /DOTNET_ROOT="\/usr\/share\/dotnet"/);
});

test('Linux resource-monitoring tools are installed', () => {
  for (const tool of [
    'htop', 'btop', 'iotop', 'sysstat', 'lsof', 'strace', 'ncdu',
    'iftop', 'nethogs', 'psmisc', 'pciutils', 'usbutils', 'lm-sensors',
    'smartmontools', 'nvme-cli', 'net-tools', 'iproute2', 'iputils-ping',
    'dnsutils', 'mtr-tiny', 'tcpdump', 'linux-perf',
  ]) {
    assert.match(installer, new RegExp(`\\b${tool.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`), `missing ${tool}`);
  }
});

test('vendored Claude plugin bundle covers every enabled plugin', () => {
  assert.equal(source.enabledPlugins, 20);
  assert.equal(Object.keys(enabled).length, 20);
  assert.ok(Object.keys(installed.plugins).length >= 20);
  for (const plugin of Object.keys(enabled)) {
    assert.ok(installed.plugins[plugin]?.length, `${plugin} should have an installed record`);
    const entry = installed.plugins[plugin][0];
    assert.match(entry.installPath, /^\/home\/claude\/\.claude\/plugins\/cache\//);
    assert.ok(existsSync(entry.installPath.replace('/home/claude/.claude/plugins/', 'vendor/claude-plugins/')), `${plugin} cache is missing`);
  }
  assert.ok(existsSync('vendor/claude-plugins/marketplaces'));
  assert.match(pluginInstaller, /enabledPlugins/);
  assert.match(pluginInstaller, /extraKnownMarketplaces/);
  assert.match(entrypoint, /install-claude-plugins\.sh/);
});

test('Bright Data skills and CLI authentication are wired and persistent', () => {
  assert.match(fast, /BRIGHTDATA_SKILLS_COMMIT=103b4cf933618ffa2fc85281e45dce60421e180d/);
  assert.match(dockerfile, /BRIGHTDATA_SKILLS_COMMIT=103b4cf933618ffa2fc85281e45dce60421e180d/);
  assert.match(brightdataInstaller, /HOLYCLAUDE_BRIGHTDATA_SKILLS/);
  assert.match(brightdataInstaller, /find "\$SOURCE_DIR" -mindepth 2 -maxdepth 2 -name SKILL\.md/);
  assert.match(entrypoint, /install-brightdata-skills\.sh/);
  for (const path of ['glab-cli', 'brightdata-cli', '.brightdata']) {
    assert.ok(persistence.includes(path), `persistence should manage ${path}`);
  }
  assert.match(persistence, /credentials\.json/);
  assert.match(fast, /COPY .*vendor\/claude-plugins/);
});
