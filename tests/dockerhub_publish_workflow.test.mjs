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

test('the build job uses the fast overlay recipe with pinned per-variant bases', () => {
  assert.match(buildJob, /file: \.\/Dockerfile\.fast/);
  assert.match(
    buildJob,
    /base_image: coderluii\/holyclaude:1\.7\.0@sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b/,
  );
  assert.match(
    buildJob,
    /base_image: coderluii\/holyclaude:1\.7\.0-slim@sha256:43c92641206937a52ec5189abcf19d9869a5cf2af355ebff799997c4a03c07f4/,
  );
  assert.match(buildJob, /BASE_IMAGE=\$\{\{ matrix\.base_image \}\}/);
  assert.doesNotMatch(buildJob, /^\s+file: \.\/Dockerfile\s*$/m);
});

test('the workflow publishes to the internal registry', () => {
  assert.match(workflow, /^name: Publish Docker image to registry2\.zarimpun\.com\/ddmt\/holyclaude$/m);
  assert.match(workflow, /^  IMAGE_NAME: registry2\.zarimpun\.com\/ddmt\/holyclaude$/m);
  assert.equal((workflow.match(/registry: registry2\.zarimpun\.com/g) ?? []).length, 2);
  assert.match(workflow, /username: \$\{\{ secrets\.REGISTRY_USERNAME \}\}/);
  assert.match(workflow, /password: \$\{\{ secrets\.REGISTRY_PASSWORD \}\}/);
  assert.doesNotMatch(workflow, /DOCKERHUB_TOKEN|DOCKERHUB_USERNAME/);
});
