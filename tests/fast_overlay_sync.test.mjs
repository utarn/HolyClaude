import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dockerfile = read('Dockerfile.fast');
const canonical = read('Dockerfile');
const buildScript = read('scripts/build-fast.sh');

const FULL = 'sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b';
const SLIM = 'sha256:43c92641206937a52ec5189abcf19d9869a5cf2af355ebff799997c4a03c07f4';

test('fast overlay pins both upstream release digests', () => {
  assert.match(dockerfile, /^ARG BASE_IMAGE=coderluii\/holyclaude:1\.7\.0@sha256:[0-9a-f]{64}$/m);
  assert.ok(dockerfile.includes(FULL));
  assert.ok(buildScript.includes(`coderluii/holyclaude:1.7.0@${FULL}`));
  assert.ok(buildScript.includes(`coderluii/holyclaude:1.7.0-slim@${SLIM}`));
});

const section = (title) => {
  const start = dockerfile.indexOf(title);
  assert.notEqual(start, -1, `dockerfile should contain ${title}`);
  const end = dockerfile.indexOf('\n# ----------', start + title.length);
  return dockerfile.slice(start, end === -1 ? undefined : end);
};

test('fast overlay is variant aware', () => {
  assert.match(dockerfile, /^ARG VARIANT=full$/m);
  assert.match(dockerfile, /test "\$\(cat \/etc\/holyclaude-variant\)" = "\$VARIANT"/);
  assert.match(section('Antigravity CLI (full only)'), /if \[ "\$VARIANT" = "full" \]/);
  assert.match(section('Netlify nested sharp'), /if \[ "\$VARIANT" = "full" \]/);
  assert.doesNotMatch(section('Antigravity Claude Proxy'), /if \[ "\$VARIANT" = "full" \]/);
  assert.doesNotMatch(section('engineer-skills (pinned)'), /if \[ "\$VARIANT" = "full" \]/);
});

test('fast overlay copies every fork-only runtime artifact', () => {
  const copySources = new Set(
    dockerfile
      .split('\n')
      .filter((line) => line.startsWith('COPY '))
      .flatMap((line) => line.trim().split(/\s+/).slice(1, -1)),
  );
  for (const path of [
    'scripts/claude-bypass-wrapper.sh',
    'scripts/ensure-claude-defaults.sh',
    'scripts/install-engineer-skills.sh',
    'scripts/entrypoint.sh',
    'scripts/bootstrap.sh',
    'scripts/prepare-cli-persistence.sh',
    'scripts/persist-claude-json.mjs',
    'scripts/secure-cli-persistence.py',
    'scripts/notify.py',
    'scripts/holyclaude-mosh-server',
    'scripts/patch-antigravity-add-account.mjs',
    'scripts/install-polyglot-toolchains.sh',
    'scripts/install-brightdata-skills.sh',
    'scripts/install-claude-plugins.sh',
    'config/settings.json',
    'config/claude-memory-full.md',
    'config/claude-memory-slim.md',
  ]) {
    assert.ok(copySources.has(path), `overlay should copy ${path}`);
  }
  assert.match(
    dockerfile,
    /^COPY s6-overlay\/s6-rc\.d\/ \/etc\/s6-overlay\/s6-rc\.d\/$/m,
    'overlay should copy every s6 service definition in one layer',
  );
});

test('fast overlay ships the polyglot, CLI, and Claude plugin additions', () => {
  const proxySection = section('Polyglot toolchains, CLIs, and Linux monitoring tools');
  assert.match(proxySection, /install-polyglot-toolchains\.sh/);
  assert.match(dockerfile, /^COPY .*vendor\/claude-plugins/m);
  assert.match(section('Bright Data skills (pinned)'), /BRIGHTDATA_SKILLS_COMMIT/);
  assert.match(section('Bright Data skills (pinned)'), /brightdata-skills/);
});

test('fast overlay patches the Antigravity Add Account binding', () => {
  const proxySection = section('Antigravity Claude Proxy');
  assert.match(proxySection, /node \/usr\/local\/bin\/patch-antigravity-add-account\.mjs/);
  assert.match(proxySection, /addAccountWeb\(\)/);
  assert.match(proxySection, /! grep -Fq '@click="addAccountWeb"'/);
});

test('fast overlay replaces only the Netlify sharp module', () => {
  // A plain `npm --prefix netlify-cli install` reifies the whole tree and added
  // 240+ packages / ~84 MB; replace just sharp and its @img platform packages.
  assert.doesNotMatch(dockerfile, /npm --prefix \/usr\/local\/lib\/node_modules\/netlify-cli/);
  assert.match(
    dockerfile,
    /npm install --cache "\$sharp_build\/npm-cache" --no-audit --no-fund "sharp@\$\{NETLIFY_SHARP_VERSION\}"/,
  );
  assert.match(
    dockerfile,
    /cp -R "\$sharp_build\/node_modules\/sharp" "\$netlify_modules\/sharp"/,
  );
});

test('fast overlay stays under the overlay layer budget', () => {
  // The pinned upstream base already carries 102 layers; overlayfs rejects
  // stacks past ~128, so the overlay must add very few.
  const layers = dockerfile
    .split('\n')
    .filter((line) => /^(RUN|COPY)\s/.test(line)).length;
  assert.ok(layers <= 16, `overlay adds ${layers} layers; budget is 16`);
});

test('fast overlay does not replay the already-applied mosh move', () => {
  assert.doesNotMatch(dockerfile, /mv \/usr\/bin\/mosh-server/);
});

test('fast overlay mirrors the canonical pinned delta inputs', () => {
  for (const name of [
    'CHROMIUM_DEBIAN_VERSION_AMD64',
    'CHROMIUM_DEBIAN_VERSION_ARM64',
    'CHROMIUM_PACKAGE_SHA256_AMD64',
    'CHROMIUM_PACKAGE_SHA256_ARM64',
    'CHROMIUM_COMMON_PACKAGE_SHA256_AMD64',
    'CHROMIUM_COMMON_PACKAGE_SHA256_ARM64',
    'CHROMIUM_SANDBOX_PACKAGE_SHA256_AMD64',
    'CHROMIUM_SANDBOX_PACKAGE_SHA256_ARM64',
    'ANTIGRAVITY_CLI_VERSION',
    'ANTIGRAVITY_CLI_BUILD',
    'ANTIGRAVITY_PROXY_VERSION',
    'ENGINEER_SKILLS_REPOSITORY',
    'ENGINEER_SKILLS_COMMIT',
    'ENGINEER_SKILLS_VERSION',
    'BRIGHTDATA_SKILLS_REPOSITORY',
    'BRIGHTDATA_SKILLS_COMMIT',
    'GO_VERSION',
    'GO_SHA256_AMD64',
    'GO_SHA256_ARM64',
    'RUST_VERSION',
    'RUST_SHA256_AMD64',
    'RUST_SHA256_ARM64',
    'DOTNET_SDK_VERSION',
    'DOTNET_INSTALL_SHA256',
    'FLUTTER_VERSION',
    'FLUTTER_SHA256',
    'UV_VERSION',
    'GLAB_VERSION',
    'GLAB_SHA256_AMD64',
    'GLAB_SHA256_ARM64',
    'BRIGHTDATA_CLI_VERSION',
  ]) {
    const value = canonical.match(new RegExp(`^ARG ${name}=(.+)$`, 'm'))?.[1];
    assert.ok(value, `canonical Dockerfile should define ${name}`);
    assert.ok(dockerfile.includes(`ARG ${name}=${value}`), `overlay should pin ${name}`);
  }
  assert.match(dockerfile, /^ARG NETLIFY_SHARP_VERSION=0\.35\.6$/m);
});

test('build script is executable, selects both variants, and tags compose names', () => {
  const mode = statSync(new URL('../scripts/build-fast.sh', import.meta.url)).mode;
  assert.ok(mode & 0o111, 'build-fast.sh should be executable');
  for (const expected of [
    'full)',
    'slim)',
    '--build-arg BASE_IMAGE="$base"',
    '--build-arg VARIANT="$variant"',
    'registry2.zarimpun.com/ddmt/holyclaude:latest',
    'registry2.zarimpun.com/ddmt/holyclaude:slim',
  ]) {
    assert.ok(buildScript.includes(expected), `build script should contain ${expected}`);
  }
  assert.match(buildScript, /docker logout/);
});
