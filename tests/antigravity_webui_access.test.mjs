import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const proxyRun = readFileSync('s6-overlay/s6-rc.d/antigravity-proxy/run', 'utf8');
const quickCompose = readFileSync('docker-compose.yaml', 'utf8');
const fullCompose = readFileSync('docker-compose.full.yaml', 'utf8');
const podmanCompose = readFileSync('docker-compose.podman-rootless.yaml', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const configuration = readFileSync('docs/configuration.md', 'utf8');
const troubleshooting = readFileSync('docs/troubleshooting.md', 'utf8');
const facts = JSON.parse(readFileSync('contracts/product-facts.json', 'utf8'));

function activePortLines(content) {
  return content
    .split('\n')
    .filter((line) => /^\s*-\s+"127\.0\.0\.1:[^"]+"/.test(line));
}

test('proxy defaults to the known WebUI password and persists it', () => {
  assert.match(proxyRun, /HOLYCLAUDE_ANTIGRAVITY_WEBUI_PASSWORD/);
  assert.match(proxyRun, /elif \[ -n "\$\{WEBUI_PASSWORD:-\}" \]; then/);
  assert.match(proxyRun, /CONFIG_FILE="\$CONFIG_DIR\/config\.json"/);
  assert.match(proxyRun, /PASSWORD_FILE="\$CONFIG_DIR\/webui-password"/);
  assert.match(proxyRun, /config\.webuiPassword = "holyclaude"/);
  assert.match(proxyRun, /fs\.chmodSync\(passwordFile, 0o600\)/);
  assert.match(proxyRun, /unset WEBUI_PASSWORD/);
  assert.doesNotMatch(proxyRun, /randomBytes\(24\)/);
});

test('every compose profile documents the default password and host allow-list', () => {
  for (const [name, content] of [
    ['docker-compose.yaml', quickCompose],
    ['docker-compose.full.yaml', fullCompose],
    ['docker-compose.podman-rootless.yaml', podmanCompose],
  ]) {
    assert.match(content, /holyclaude/, `${name} must document the default WebUI password`);
    assert.match(content, /ALLOWED_HOSTS/, `${name} must document hostname access`);
    assert.match(content, /webui-password/, `${name} must document the password file`);
  }
});

test('every compose profile publishes the Antigravity OAuth callback on loopback', () => {
  for (const [name, content] of [
    ['docker-compose.yaml', quickCompose],
    ['docker-compose.full.yaml', fullCompose],
    ['docker-compose.podman-rootless.yaml', podmanCompose],
  ]) {
    const ports = activePortLines(content);
    assert.ok(
      ports.some((line) => /:51121:51121"/.test(line)),
      `${name} must publish 127.0.0.1:51121:51121 for the Google OAuth callback`,
    );
  }
});

test('product facts declare the OAuth callback port', () => {
  const oauthPort = facts.ports.find((port) => port.id === 'antigravity-oauth-callback');
  assert.deepEqual(oauthPort, {
    id: 'antigravity-oauth-callback',
    label: 'Antigravity Google OAuth callback',
    protocol: 'tcp',
    start: 51121,
    end: 51121,
    publishedByDefault: true,
    defaultBinding: '127.0.0.1',
  });
});

test('documentation explains the default password, host allow-list, and OAuth callback', () => {
  for (const documentation of [readme, configuration]) {
    assert.match(documentation, /WEBUI_PASSWORD/);
    assert.match(documentation, /holyclaude/);
    assert.match(documentation, /ALLOWED_HOSTS/);
    assert.match(documentation, /webui-password/);
    assert.match(documentation, /51121/);
  }
  assert.match(troubleshooting, /Unauthorized: Password required/);
  assert.match(troubleshooting, /untrusted Host header/);
  assert.match(troubleshooting, /ALLOWED_HOSTS/);
  assert.match(troubleshooting, /webui-password/);
  assert.match(troubleshooting, /51121/);
});
