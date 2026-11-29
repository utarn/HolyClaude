import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const composeFiles = [
  'docker-compose.yaml',
  'docker-compose.full.yaml',
  'docker-compose.podman-rootless.yaml',
];
const readme = readFileSync('README.md', 'utf8');
const configuration = readFileSync('docs/configuration.md', 'utf8');

function activeVolumeMounts(content) {
  return content
    .split('\n')
    .filter((line) => /^\s*-\s+\S+:\/home\/claude\/\.cloudcli(?::[\w,]+)?\s*(?:#.*)?$/.test(line));
}

test('every shipped compose profile persists the CloudCLI account database', () => {
  for (const file of composeFiles) {
    const content = readFileSync(file, 'utf8');
    assert.ok(
      activeVolumeMounts(content).length > 0,
      `${file} must mount /home/claude/.cloudcli so the web account survives recreation`,
    );
  }
});

test('the full compose profile exposes a host path override for CloudCLI state', () => {
  const full = readFileSync('docker-compose.full.yaml', 'utf8');
  assert.match(
    full,
    /\$\{HOLYCLAUDE_HOST_CLOUDCLI_DIR:-\.\/data\/cloudcli\}:\/home\/claude\/\.cloudcli/,
  );
});

test('both README compose templates persist the CloudCLI account database', () => {
  const mounts = activeVolumeMounts(readme);
  assert.ok(
    mounts.length >= 2,
    'README quick and full templates must mount /home/claude/.cloudcli',
  );
});

test('persistence docs describe CloudCLI state as persistent by default', () => {
  assert.match(
    configuration,
    /^\| `\/home\/claude\/\.cloudcli` \| `\.\/data\/cloudcli` \|/m,
    'configuration.md must list ./data/cloudcli as the durable CloudCLI location',
  );
  assert.doesNotMatch(readme, /container only by default/i);
  assert.doesNotMatch(readme, /gets wiped on rebuild/i);
});
