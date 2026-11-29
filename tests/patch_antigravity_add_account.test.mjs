import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const patchScript = path.join(repoRoot, 'scripts/patch-antigravity-add-account.mjs');
const broken = '<button @click="addAccountWeb">Connect Google</button>\n';
const fixed = '<button @click="addAccountWeb()">Connect Google</button>\n';

function fixture(source) {
  const root = mkdtempSync(path.join(tmpdir(), 'holyclaude-antigravity-patch-'));
  const indexFile = path.join(root, 'index.html');
  writeFileSync(indexFile, source);
  return { root, indexFile };
}

function runPatch(indexFile) {
  return spawnSync(process.execPath, [patchScript, indexFile], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

test('patch calls the Add Account method without the click event argument', () => {
  const { root, indexFile } = fixture(`<!doctype html>\n${broken}`);
  try {
    const first = runPatch(indexFile);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(readFileSync(indexFile, 'utf8'), `<!doctype html>\n${fixed}`);

    const second = runPatch(indexFile);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /already fixed/);
    assert.equal(readFileSync(indexFile, 'utf8'), `<!doctype html>\n${fixed}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('patch fails closed when the upstream binding drifts', () => {
  const missing = fixture('<button @click="addAccountWebV2">Connect Google</button>\n');
  try {
    const result = runPatch(missing.indexFile);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /expected exactly one/);
    assert.equal(
      readFileSync(missing.indexFile, 'utf8'),
      '<button @click="addAccountWebV2">Connect Google</button>\n',
    );
  } finally {
    rmSync(missing.root, { recursive: true, force: true });
  }
});

test('patch fails closed when the binding is duplicated', () => {
  const duplicate = fixture(`${broken}${broken}`);
  try {
    const result = runPatch(duplicate.indexFile);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /found 2/);
    assert.equal(readFileSync(duplicate.indexFile, 'utf8'), `${broken}${broken}`);
  } finally {
    rmSync(duplicate.root, { recursive: true, force: true });
  }
});
