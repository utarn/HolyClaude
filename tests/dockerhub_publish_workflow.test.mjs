import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflow = readFileSync('.github/workflows/dockerhub-publish.yml', 'utf8');
const buildJob = workflow.slice(workflow.indexOf('\n  build:'), workflow.indexOf('\n  publish:'));
const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

test('the build matrix targets linux/amd64 only', () => {
  assert.equal((buildJob.match(/arch: amd64/g) ?? []).length, 2);
  assert.doesNotMatch(buildJob, /arch: arm64/);
});

test('the publish job creates manifests from amd64 digests only', () => {
  assert.match(publishJob, /for arch in amd64; do/);
  assert.doesNotMatch(publishJob, /amd64 arm64/);
});

test('the workflow describes the native self-hosted linux/amd64 runner', () => {
  assert.match(workflow, /self-hosted linux\/amd64 runner/);
  assert.doesNotMatch(workflow, /QEMU/);
  assert.doesNotMatch(workflow, /macOS arm64 runner/);
});

test('the workflow targets the Linux-only runner label', () => {
  assert.equal((workflow.match(/runs-on: holyclaude-linux/g) ?? []).length, 3);
  assert.doesNotMatch(workflow, /runs-on: self-hosted/);
});

test('the architecture check uses the host without a registry pull', () => {
  assert.match(workflow, /run: test "\$\(uname -m\)" = x86_64/);
  assert.doesNotMatch(workflow, /docker run --rm alpine/);
});

test('build and publish jobs isolate Docker credentials per job', () => {
  assert.equal(
    (workflow.match(/DOCKER_CONFIG=\$\{RUNNER_TEMP\}\/docker-config/g) ?? []).length,
    2,
  );
});
