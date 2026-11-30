import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const composeFiles = [
  'docker-compose.yaml',
  'docker-compose.full.yaml',
  'docker-compose.podman-rootless.yaml',
];
const readme = readFileSync('README.md', 'utf8');
const persistenceScript = readFileSync('scripts/prepare-cli-persistence.sh', 'utf8');

// Live paths the image links into the durable .claude bind mount on every boot.
const cliAuthPaths = [
  { live: '.config/gh', durable: '.config/gh', label: 'GitHub CLI (gh)' },
  { live: '.config/glab-cli', durable: '.config/glab-cli', label: 'GitLab CLI (glab)' },
  { live: '.config/brightdata-cli', durable: '.config/brightdata-cli', label: 'Bright Data CLI (bdata)' },
  { live: '.brightdata', durable: '.brightdata', label: 'Bright Data CLI state' },
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('every shipped compose profile mounts the durable .claude state', () => {
  for (const file of composeFiles) {
    const content = readFileSync(file, 'utf8');
    assert.match(
      content,
      /-\s+\S+:\/home\/claude\/\.claude(?::[\w,]+)?\s*(?:#.*)?$/m,
      `${file} must mount /home/claude/.claude so CLI authentication survives recreation`,
    );
  }
});

test('every shipped compose profile documents the persisted CLI auth paths', () => {
  for (const file of composeFiles) {
    const content = readFileSync(file, 'utf8');
    for (const { durable, label } of cliAuthPaths) {
      assert.ok(
        content.includes(durable),
        `${file} must document ${durable} as durable ${label} state`,
      );
    }
  }
});

test('both README compose templates document the persisted CLI auth paths', () => {
  for (const { durable, label } of cliAuthPaths) {
    assert.ok(
      readme.includes(durable),
      `README compose templates must document ${durable} as durable ${label} state`,
    );
  }
});

test('the boot persistence helper links every CLI auth path into .claude', () => {
  for (const { durable, label } of cliAuthPaths) {
    assert.match(
      persistenceScript,
      new RegExp(`"\\$DURABLE_ROOT/${escapeRegExp(durable)}"`),
      `prepare-cli-persistence.sh must manage durable ${label} state at $DURABLE_ROOT/${durable}`,
    );
  }
  assert.match(persistenceScript, /DURABLE_ROOT="\$CLAUDE_HOME\/\.claude"/);
});
