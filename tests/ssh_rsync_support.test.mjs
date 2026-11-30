import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const composeFiles = [
  'docker-compose.yaml',
  'docker-compose.full.yaml',
  'docker-compose.podman-rootless.yaml',
];
const dockerfile = readFileSync('Dockerfile', 'utf8');
const fastDockerfile = readFileSync('Dockerfile.fast', 'utf8');
const entrypoint = readFileSync('scripts/entrypoint.sh', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const configuration = readFileSync('docs/configuration.md', 'utf8');
const productFacts = JSON.parse(readFileSync('contracts/product-facts.json', 'utf8'));

test('both image variants install and probe rsync', () => {
  assert.match(dockerfile, /openssh-client openssh-server mosh rsync/);
  assert.match(dockerfile, /command -v rsync >\/dev\/null && rsync --version >\/dev\/null/);
  assert.match(fastDockerfile, /apt-get install -y --no-install-recommends rsync/);
  assert.match(fastDockerfile, /command -v rsync >\/dev\/null/);
});

test('sshd enables TCP and agent forwarding but not VPN tunneling', () => {
  assert.match(entrypoint, /^AllowTcpForwarding yes$/m);
  assert.match(entrypoint, /^AllowAgentForwarding yes$/m);
  assert.match(entrypoint, /^PermitTunnel no$/m);
  assert.match(entrypoint, /^PasswordAuthentication no$/m);
  assert.match(entrypoint, /^PermitRootLogin no$/m);
});

test('the boot helper initializes a mounted ~/.ssh and trusts many public keys', () => {
  const initStart = entrypoint.indexOf('initialize_user_ssh_dir()');
  const configureStart = entrypoint.indexOf('configure_remote_shell()');
  assert.notEqual(initStart, -1);
  assert.ok(initStart < configureStart, 'the initializer must be defined before use');
  assert.match(entrypoint, /initialize_user_ssh_dir\n    disable_sshd_service/);
  assert.match(entrypoint, /HOLYCLAUDE_SSH_DIR:-\$CLAUDE_HOME\/\.ssh/);
  for (const file of ['authorized_keys', 'config', 'known_hosts']) {
    assert.ok(entrypoint.includes(file), `initializer must create ${file}`);
  }
  assert.match(entrypoint, /ssh-keygen -q -t ed25519/);
  assert.match(entrypoint, /-name '\*\.pub'/);
  assert.match(entrypoint, /\[ -d "\$SSH_AUTH_KEYS_SOURCE" \]/);
});

test('every compose profile publishes SSH on localhost and mounts the SSH directory twice', () => {
  for (const file of composeFiles) {
    const content = readFileSync(file, 'utf8');
    assert.match(content, /"127\.0\.0\.1:(?:\$\{HOLYCLAUDE_HOST_SSH_PORT:-2222\}|2222):22"/, `${file} must publish SSH on localhost`);
    assert.match(content, /:\/home\/claude\/\.ssh(?::[\w,]+)?\s*$/m, `${file} must mount the writable ~/.ssh directory`);
    assert.match(content, /:\/run\/holyclaude-ssh\/keys:ro(?:,[\w]+)?\s*$/m, `${file} must mount the read-only sshd key view`);
    assert.match(content, /HOLYCLAUDE_SSH_ENABLE=true/, `${file} must enable SSH`);
    assert.match(content, /HOLYCLAUDE_SSH_AUTHORIZED_KEYS=\/run\/holyclaude-ssh\/keys/, `${file} must point sshd at the directory`);
  }
});

test('product facts publish SSH by default on localhost', () => {
  const ssh = productFacts.ports.find((port) => port.id === 'ssh');
  assert.ok(ssh);
  assert.equal(ssh.publishedByDefault, true);
  assert.equal(ssh.defaultBinding, '127.0.0.1');
  assert.equal(ssh.start, 22);
});

test('public docs describe the writable SSH directory and rsync', () => {
  for (const document of [readme, configuration]) {
    assert.match(document, /\/home\/claude\/\.ssh/);
    assert.match(document, /\/run\/holyclaude-ssh\/keys/);
    assert.match(document, /rsync/);
    assert.match(document, /HOLYCLAUDE_SSH_DIR/);
  }
});
