# HolyClaude linux/amd64 Publish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish `utarn/holyclaude:latest` and `:slim`, built natively for linux/amd64 on this workstation.

**Architecture:** Register a repo-scoped self-hosted GitHub Actions runner on this Linux host, fix the publish workflow's stale arm64 assumptions, validate the repo, then dispatch the workflow and verify the published manifests and containers.

**Tech Stack:** GitHub Actions self-hosted runner, Docker 29 / buildx, `gh` CLI, Node test runner, actionlint container.

**Spec:** `docs/superpowers/specs/2026-11-29-holyclaude-linux-publish-design.md`

## Global Constraints

- Test, lint, and build-and-test commands run with at most 4 vCPUs (`taskset -c 0-3`, `--test-concurrency=4`).
- Never run `docker system prune`, `docker volume prune`, or any destructive cleanup. The host has 46 live volumes.
- Keep `runs-on: self-hosted` (the repo's YAML evidence parser rejects inline flow collections).
- Build and publish linux/amd64 only; no arm64 image.
- First publish tags are `sha-<commit>`, `latest`, and `slim`; no `X.Y.Z` version tag.
- Do not publish until `DOCKERHUB_TOKEN` has been rotated after `2026-11-29T03:02:02Z`.
- Do not modify `source-security.yml`, the Dockerfile, or dependency pins.

## Review Focus

- Runner registration succeeds but GitHub still shows it offline, or jobs never leave the queue — verify by status, listener log, and actual job pickup.
- The Docker Hub PAT is still the leaked one — gate on the secret's update timestamp.
- Publish fails because the arm64 digest artifact is missing — pinned by the new workflow regression test.
- The Docker Hub repo does not exist and the token cannot auto-create it — first push returns an authorization error; diagnose from the run log, do not retry blindly.
- Two large builds exhaust `/var/lib/docker` — monitor free space; stop and report rather than pruning.
- A single-digest `imagetools create` manifest is inspected differently than an expected multi-arch index — verify with `--raw` and `jq`.

---

### Task 1: Register the self-hosted linux/amd64 runner

**Files:**
- Create: `/home/coding/actions-runners/HolyClaude/` (runner install, outside the repo)
- Create: `/etc/systemd/system/actions.runner.utarn-HolyClaude.ooh-zen2-HolyClaude.service` (via `svc.sh`)
- No repository files change.

**Interfaces:**
- Produces: an online runner named `ooh-zen2-HolyClaude` with labels `self-hosted,Linux,X64,ooh-zen2,holyclaude-linux`, usable by `runs-on: self-hosted`.

- [ ] **Step 1: Confirm the target directory and repo runner list**

Run:
```bash
test ! -e /home/coding/actions-runners/HolyClaude && echo "free"
gh api repos/utarn/HolyClaude/actions/runners --jq '.runners[] | "\(.name) \(.status)"'
```
Expected: `free`, then `holyclaude-mac offline`. If the directory exists, stop and ask before re-registering.

- [ ] **Step 2: Fetch a registration token**

Run:
```bash
TOKEN=$(gh api -X POST repos/utarn/HolyClaude/actions/runners/registration-token --jq .token)
test -n "$TOKEN" && echo "token acquired"
```
Expected: `token acquired`.

- [ ] **Step 3: Download and extract runner v2.338.2**

Run:
```bash
mkdir -p /home/coding/actions-runners/HolyClaude
cd /home/coding/actions-runners/HolyClaude
curl -fsSL "https://github.com/actions/runner/releases/download/v2.338.2/actions-runner-linux-x64-2.338.2.tar.gz" | tar -xz
test -x ./config.sh && echo "extracted"
```
Expected: `extracted`.

- [ ] **Step 4: Configure the runner**

Run:
```bash
cd /home/coding/actions-runners/HolyClaude
./config.sh --url https://github.com/utarn/HolyClaude \
  --token "$TOKEN" \
  --name ooh-zen2-HolyClaude \
  --labels self-hosted,Linux,X64,ooh-zen2,holyclaude-linux \
  --work _work \
  --unattended --replace
```
Expected: `Runner re configured successfully` (or `Runner configured successfully`) and no prompt.

- [ ] **Step 5: Install and start the systemd service**

Run:
```bash
cd /home/coding/actions-runners/HolyClaude
sudo -n ./svc.sh install coding
sudo -n ./svc.sh start
```
Expected: service installed and started, no password prompt.

- [ ] **Step 6: Verify the service and GitHub registration**

Run:
```bash
sudo systemctl is-active actions.runner.utarn-HolyClaude.ooh-zen2-HolyClaude.service
sudo journalctl -u actions.runner.utarn-HolyClaude.ooh-zen2-HolyClaude.service --no-pager -n 30 | grep -F "Listening for Jobs" | tail -1
gh api repos/utarn/HolyClaude/actions/runners --jq '.runners[] | select(.name=="ooh-zen2-HolyClaude") | "\(.name) \(.status) busy=\(.busy)"'
```
Expected: `active`; a `Listening for Jobs` line; `ooh-zen2-HolyClaude online busy=false`.
If GitHub reports offline, wait 30 seconds and re-check once; if still offline, read the journal before changing anything.

- [ ] **Step 7: Record cleanup instructions (no commit)**

Note for the final report: `cd /home/coding/actions-runners/HolyClaude && sudo ./svc.sh stop && sudo ./svc.sh uninstall && ./config.sh remove --token <token>`.

---

### Task 2: Fix the publish workflow to linux/amd64 only

**Files:**
- Modify: `.github/workflows/dockerhub-publish.yml:18-19`, `:155-157`, `:254`
- Create: `tests/dockerhub_publish_workflow.test.mjs`
- Add: `docs/superpowers/specs/2026-11-29-holyclaude-linux-publish-design.md` (already written)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: a workflow whose build matrix and publish digest loop are amd64-only, pinned by one new node test.

- [ ] **Step 1: Write the failing regression test**

Create `tests/dockerhub_publish_workflow.test.mjs`:
```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run:
```bash
taskset -c 0-3 node --test tests/dockerhub_publish_workflow.test.mjs
```
Expected: FAIL on `for arch in amd64; do` and on the stale macOS/QEMU text.

- [ ] **Step 3: Apply the workflow edits**

Replace:
```yaml
# Builds run on the self-hosted macOS arm64 runner and cross-build
# linux/amd64 through Docker's QEMU emulation.
```
with:
```yaml
# Builds run natively on the self-hosted linux/amd64 runner.
```

Replace:
```yaml
      - name: Verify linux/amd64 emulation
        shell: bash
        run: docker run --rm --platform linux/amd64 alpine:3.22 uname -m
```
with:
```yaml
      - name: Verify native linux/amd64
        shell: bash
        run: test "$(docker run --rm alpine:3.22 uname -m)" = x86_64
```

Replace `for arch in amd64 arm64; do` with `for arch in amd64; do`.

- [ ] **Step 4: Run the test to verify it passes**

Run:
```bash
taskset -c 0-3 node --test tests/dockerhub_publish_workflow.test.mjs
```
Expected: PASS, 3 tests.

- [ ] **Step 5: Run actionlint on the workflow**

Run:
```bash
docker run --rm -v "$PWD:/repo:ro" -w /repo \
  rhysd/actionlint@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
```
Expected: no output, exit 0.

- [ ] **Step 6: Commit**

Run:
```bash
git add .github/workflows/dockerhub-publish.yml tests/dockerhub_publish_workflow.test.mjs docs/superpowers/specs/2026-11-29-holyclaude-linux-publish-design.md
git commit -m "ci: publish linux/amd64 only from the Linux runner

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```
Expected: one commit on `master`.

---

### Task 3: Run the source validation suite locally

**Files:**
- No changes.

**Interfaces:**
- Consumes: Task 2's commit.
- Produces: evidence that the workflow fix did not break source checks.

- [ ] **Step 1: Run shell and Python syntax checks**

Run:
```bash
for file in scripts/*.sh tests/*.sh; do bash -n "$file"; done
for file in scripts/holyclaude-chromium scripts/holyclaude-mosh-server; do sh -n "$file"; done
for file in s6-overlay/s6-rc.d/*/run; do sh -n "$file"; done
PYTHONPYCACHEPREFIX=/tmp/holyclaude-pycache python3 -m py_compile scripts/secure-cli-persistence.py
```
Expected: exit 0, no output.

- [ ] **Step 2: Run product-facts and immutable-input verifiers**

Run:
```bash
taskset -c 0-3 node scripts/verify-product-facts.mjs --release v1.7.0
reviewed_at="$(awk '$1 == "reviewed-at:" { print $2; count++ } END { if (count != 1) exit 1 }' security/immutable-inputs.yml)"
expires_at="$(awk '$1 == "expires-at:" { print $2; count++ } END { if (count != 1) exit 1 }' security/immutable-inputs.yml)"
taskset -c 0-3 node scripts/verify-immutable-inputs.mjs --file security/immutable-inputs.yml --as-of "$reviewed_at" --release v1.7.0
echo "reviewed=$reviewed_at expires=$expires_at"
```
Expected: both verifiers exit 0; dates print.

- [ ] **Step 3: Run the Node test suite with 4 workers**

Run (background if it exceeds 10 minutes; allow up to 30):
```bash
taskset -c 0-3 node --test --test-concurrency=4 tests/*.test.mjs
```
Expected: all tests pass, 0 failures. If any fail, record the exact test names and compare with the 5 known macOS-only failures in `BUILD_handoff.md`; do not proceed on unexplained failures.

- [ ] **Step 4: Run the Python unit tests**

Run:
```bash
taskset -c 0-3 python3 -m unittest tests/test_notify.py tests/junie_applicability_guard_unit.py tests/libxml2_python_binding_guard_unit.py
```
Expected: all tests pass.

- [ ] **Step 5: Run the upstream dependency policy checks**

Run:
```bash
as_of="$(date -u +%F)"
for target in full-amd64 full-arm64 slim-amd64 slim-arm64; do
  taskset -c 0-3 node scripts/evaluate-upstream-dependency-report.mjs \
    --policy security/upstream-dependency-policy.json \
    --release v1.7.0 \
    --variant "${target%-*}" \
    --arch "${target#*-}" \
    --preflight true \
    --as-of "$as_of"
done
```
Expected: each invocation exits 0.

- [ ] **Step 6: Confirm the working tree is still clean**

Run:
```bash
git status --short
```
Expected: empty output.

---

### Task 4: Dispatch the publish and verify the result

**Files:**
- No repository changes.

**Interfaces:**
- Consumes: online runner from Task 1, pushed commit from Task 2, validation from Task 3.
- Produces: `utarn/holyclaude:latest`, `:slim`, and `sha-<commit>` images on Docker Hub.

- [ ] **Step 1: Gate on the rotated Docker Hub secret**

Run:
```bash
gh secret list | grep -E '^DOCKERHUB_TOKEN'
```
Expected: an `updatedAt` strictly later than `2026-11-29T03:02:02Z`.
If it still reads `2026-11-29T03:02:02Z`, STOP and ask the user to rotate the PAT in Docker Hub and run `gh secret set DOCKERHUB_TOKEN`.

- [ ] **Step 2: Confirm docker storage headroom**

Run:
```bash
df -h /var/lib/docker | tail -1
```
Expected: at least 80 GB available. If less, stop and report; do not prune.

- [ ] **Step 3: Push the workflow commit**

Run:
```bash
git push origin master
git rev-parse HEAD
```
Expected: push succeeds; save the SHA for the run check.

- [ ] **Step 4: Dispatch the publish workflow**

Run:
```bash
gh workflow run dockerhub-publish.yml --ref master -f publish_latest=true
sleep 5
gh run list --workflow=dockerhub-publish.yml --limit 1 --json databaseId,headSha,status,event \
  --jq '.[0] | "\(.databaseId) \(.headSha) \(.status) \(.event)"'
```
Expected: a new run whose `headSha` equals `git rev-parse HEAD` and `event` is `workflow_dispatch`.

- [ ] **Step 5: Watch the run to completion**

Run in the background (build budget is roughly 36 minutes per variant plus queueing; the job timeout is 6 hours):
```bash
RUN_ID=<databaseId from Step 4>
gh run watch "$RUN_ID" --exit-status
```
Expected: exit 0. If it fails, save the failing job log immediately:
```bash
gh run view "$RUN_ID" --log-failed
```
Diagnose the first failing step; do not retry a genuine assertion/registry failure without reading it.

- [ ] **Step 6: Verify both published manifests are linux/amd64**

Run:
```bash
for ref in utarn/holyclaude:latest utarn/holyclaude:slim; do
  echo "== $ref"
  docker buildx imagetools inspect "$ref" --raw \
    | jq -r '.manifests[].platform | "\(.os)/\(.architecture)"'
done
```
Expected: each prints `linux/amd64` (and nothing else).

- [ ] **Step 7: Pull and smoke-test both variants**

Run:
```bash
docker pull utarn/holyclaude:latest
docker pull utarn/holyclaude:slim
HOLYCLAUDE_LIFECYCLE_TIMEOUT=300 tests/docker_lifecycle_smoke.sh utarn/holyclaude:latest published-full
HOLYCLAUDE_LIFECYCLE_TIMEOUT=300 tests/docker_lifecycle_smoke.sh utarn/holyclaude:slim published-slim
```
Expected: both print `lifecycle: graceful-stop=ok ... exit=0`. The script removes its own containers and volumes.

- [ ] **Step 8: Report the published tags and digest**

Run:
```bash
gh run view "$RUN_ID" --json conclusion,headSha --jq '"run=\(.conclusion) sha=\(.headSha)"'
docker buildx imagetools inspect utarn/holyclaude:latest --raw | jq -r '.manifests[] | select(.platform.architecture=="amd64") | .digest'
```
Expected: `run=success` and one amd64 digest. Include both in the final report.

---

### Task 5: Refresh the handoff status

**Files:**
- Modify: `BUILD_handoff.md` (status section)

**Interfaces:**
- Consumes: Task 4's published result.
- Produces: an accurate handoff for the remaining dependency-refresh pass.

- [ ] **Step 1: Update the status section**

Replace the "Not yet published" paragraph with the publish result: the run URL, the three tags, the amd64 digest, and the fact that the runner now lives on this Linux host. Note whether the Docker Hub token was rotated. Leave the dependency inventory and suggested next steps intact.

- [ ] **Step 2: Commit and push**

Run:
```bash
git add BUILD_handoff.md
git commit -m "docs: record the first linux/amd64 publish

Co-Authored-By: Claude Code <noreply@anthropic.com>"
git push origin master
```
Expected: commit and push succeed.

---

## Self-Review

- **Spec coverage:** runner (Task 1), workflow fix (Task 2), validation (Task 3), first publish without version (Task 4), non-goals respected (no Dockerfile/dependency edits, no arm64, no prune). Design doc is committed in Task 2.
- **Step scan:** each step has one command/action and a checkable expected result. No TBDs. The only placeholder is `RUN_ID=<databaseId>`, taken from the previous step's output.
- **Type consistency:** runner name `ooh-zen2-HolyClaude` and labels are used identically in Task 1's verification; the test's expected strings match Task 2's exact edits.
- **Review Focus:** runner pickup (Task 1 Step 6 + Task 4 Step 4-5), leaked PAT (Task 4 Step 1), arm64 digest bug (Task 2 test), repo-auto-create failure (Task 4 Step 5 diagnosis), disk exhaustion (Task 4 Step 2), single-digest inspection (Task 4 Step 6).
- **Proportion:** the plan is mostly commands and expected outputs, not implementation code.
