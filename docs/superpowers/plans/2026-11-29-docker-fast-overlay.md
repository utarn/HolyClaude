# Fast Overlay Image Build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a fast local image build that bases on the published `coderluii/holyclaude:1.7.0` / `:1.7.0-slim` images and applies only this fork's delta, for both variants.

**Architecture:** A second Dockerfile (`Dockerfile.fast`) pins the upstream manifest-list digest per variant and replays only the fork-specific build steps. A small wrapper script chooses the variant's base and tags the result under the names `docker-compose*.yaml` already use. The canonical `Dockerfile` and release CI are untouched.

**Tech Stack:** Docker/BuildKit, Bash, Node `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-29-docker-fast-overlay-design.md`

## Global Constraints

- Do **not** modify `Dockerfile`, `.github/workflows/*`, or existing tests.
- Both variants are supported: `full` and `slim`.
- Base images are pinned by manifest-list digest:
  - full: `coderluii/holyclaude:1.7.0@sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b`
  - slim: `coderluii/holyclaude:1.7.0-slim@sha256:43c92641206937a52ec5189abcf19d9869a5cf2af355ebff799997c4a03c07f4`
- Copy pinned values (Chromium, Antigravity, engineer-skills) verbatim from `Dockerfile`; never retype checksums.
- Tags: full → `utarn/holyclaude:latest`, `utarn/holyclaude:fast`; slim → `utarn/holyclaude:slim`, `utarn/holyclaude:fast-slim`.
- Tests run with `taskset -c 0-3`.
- The user has not authorized commits. Leave all changes uncommitted and report them.

## Review Focus

- Base pull failing because of stale local Docker Hub credentials → builder must get an actionable hint, not a raw `unauthorized`.
- Replaying an already-applied base step (`mv /usr/bin/mosh-server`) → would corrupt the base image's mosh setup; the overlay must skip it.
- Variant gating mistakes → antigravity CLI must be full-only; the proxy and engineer-skills must be in both.
- Netlify `sharp` upgrade destabilising `netlify-cli`'s patched tree → verify the nested module still loads and transforms images.
- Fork-only file copy drift → runtime defaults/skills/s6 services silently missing; the sync test pins every path.

---

### Task 1: Static sync test

**Files:**
- Create: `tests/fast_overlay_sync.test.mjs`
- Test: `tests/fast_overlay_sync.test.mjs`

**Interfaces:**
- Consumes: `Dockerfile`, `Dockerfile.fast`, `scripts/build-fast.sh` as text.
- Produces: failing assertions that define the exact overlay contents used by Tasks 2–3.

- [ ] **Step 1: Write the failing test**

```js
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

test('fast overlay is variant aware', () => {
  assert.match(dockerfile, /^ARG VARIANT=full$/m);
  assert.match(dockerfile, /Antigravity CLI \(full only\)[\s\S]*?if \[ "\$VARIANT" = "full" \]/);
  assert.doesNotMatch(dockerfile, /Antigravity Claude Proxy[\s\S]*?if \[ "\$VARIANT" = "full" \]/);
  assert.doesNotMatch(dockerfile, /engineer-skills \(pinned\)[\s\S]*?if \[ "\$VARIANT" = "full" \]/);
});

test('fast overlay copies every fork-only runtime artifact', () => {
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
    'config/settings.json',
    'config/claude-memory-full.md',
    'config/claude-memory-slim.md',
    's6-overlay/s6-rc.d/antigravity-proxy/run',
    's6-overlay/s6-rc.d/antigravity-proxy/type',
    's6-overlay/s6-rc.d/cloudcli/run',
    's6-overlay/s6-rc.d/persist-claude-json/run',
    's6-overlay/s6-rc.d/xvfb/run',
    's6-overlay/s6-rc.d/sshd/run',
  ]) {
    assert.ok(dockerfile.includes(`COPY ${path} `), `overlay should copy ${path}`);
  }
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
    'utarn/holyclaude:latest',
    'utarn/holyclaude:slim',
  ]) {
    assert.ok(buildScript.includes(expected), `build script should contain ${expected}`);
  }
  assert.match(buildScript, /docker logout/);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `taskset -c 0-3 node --test tests/fast_overlay_sync.test.mjs`
Expected: FAIL with `ENOENT` for `Dockerfile.fast`.

---

### Task 2: `Dockerfile.fast`

**Files:**
- Create: `Dockerfile.fast`
- Test: `tests/fast_overlay_sync.test.mjs`

**Interfaces:**
- Consumes: `BASE_IMAGE` and `VARIANT` build args from `scripts/build-fast.sh` (Task 3).
- Produces: a full/slim image that differs from the base only by the fork delta.

- [ ] **Step 1: Create the file**

Structure (copy the referenced blocks verbatim from `Dockerfile`):

```dockerfile
# HolyClaude — fast overlay build (local/dev).
# Bases on the published upstream image and applies only the fork delta.
# Build: scripts/build-fast.sh [full|slim]

ARG BASE_IMAGE=coderluii/holyclaude:1.7.0@sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b
FROM ${BASE_IMAGE}

ARG VARIANT=full
ARG TARGETARCH
ARG HOLYCLAUDE_VERSION=1.7.0

# Pinned delta inputs — keep byte-identical to Dockerfile.
ARG CHROMIUM_DEBIAN_VERSION_AMD64=...   # Dockerfile:67-74
ARG ANTIGRAVITY_CLI_VERSION=...         # Dockerfile:85-90
ARG NETLIFY_SHARP_VERSION=0.35.6

USER root

# 1. Chromium security upgrade — Dockerfile:211-231
# 2. Claude bypass wrapper — Dockerfile:339-353, but guard the move:
#    if [ ! -e /home/claude/.local/bin/claude-code ]; then mv ...; fi
#    then install the wrapper, chown, verify --version/--help, rm -f ~/.claude.json
# 3. Antigravity CLI (full only) — Dockerfile:556-572
# 4. Antigravity Claude Proxy (both) — Dockerfile:574-588
# 5. engineer-skills (both) — Dockerfile:590-605
# 6. Netlify nested sharp:
#    npm --prefix /usr/local/lib/node_modules/netlify-cli install --no-save \
#      --no-package-lock --no-audit --no-fund "sharp@${NETLIFY_SHARP_VERSION}"
#    test "$(node -p "...sharp/package.json').version")" = "$NETLIFY_SHARP_VERSION"
# 7. Store variant: echo "${VARIANT}" > /etc/holyclaude-variant
# 8. Copy config files + chmod — Dockerfile:922-943
# 9. Copy s6 units + chmod/register antigravity-proxy — Dockerfile:951-971
#    (do NOT re-run the mosh symlink move at Dockerfile:945-949)

ARG HOLYCLAUDE_VERSION=1.7.0
LABEL org.opencontainers.image.source=https://github.com/CoderLuii/HolyClaude
LABEL org.opencontainers.image.version=${HOLYCLAUDE_VERSION}
LABEL org.holyclaude.build=fast-overlay
```

- [ ] **Step 2: Run the sync test**

Run: `taskset -c 0-3 node --test tests/fast_overlay_sync.test.mjs`
Expected: still FAIL only on the build script assertions (Task 3 not done yet).

---

### Task 3: Build wrapper script

**Files:**
- Create: `scripts/build-fast.sh` (mode `0755`)
- Test: `tests/fast_overlay_sync.test.mjs`

**Interfaces:**
- Consumes: `Dockerfile.fast`.
- Produces: `scripts/build-fast.sh [full|slim]`, exit 2 on an unknown variant.

- [ ] **Step 1: Create the script**

```bash
#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

variant="${1:-full}"
case "$variant" in
  full)
    base="coderluii/holyclaude:1.7.0@sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b"
    tags=(-t utarn/holyclaude:latest -t utarn/holyclaude:fast)
    ;;
  slim)
    base="coderluii/holyclaude:1.7.0-slim@sha256:43c92641206937a52ec5189abcf19d9869a5cf2af355ebff799997c4a03c07f4"
    tags=(-t utarn/holyclaude:slim -t utarn/holyclaude:fast-slim)
    ;;
  *)
    echo "usage: $0 [full|slim]" >&2
    exit 2
    ;;
esac

if ! docker manifest inspect "$base" >/dev/null 2>&1; then
  echo "warning: cannot inspect $base with the current Docker credentials." >&2
  echo "If Docker reports 'unauthorized', run 'docker logout' (the upstream image is public) and retry." >&2
fi

echo "Building $variant from $base"
exec docker build \
  -f Dockerfile.fast \
  --build-arg BASE_IMAGE="$base" \
  --build-arg VARIANT="$variant" \
  "${tags[@]}" \
  .
```

- [ ] **Step 2: Make it executable and syntax-check**

Run: `chmod +x scripts/build-fast.sh && bash -n scripts/build-fast.sh`
Expected: no output, exit 0.

- [ ] **Step 3: Run the sync test**

Run: `taskset -c 0-3 node --test tests/fast_overlay_sync.test.mjs`
Expected: PASS.

---

### Task 4: Documentation

**Files:**
- Create: `docs/fast-build.md`

- [ ] **Step 1: Write the doc**

Cover, in this order:
1. Why: canonical build is hours; upstream 1.7.0 already contains the toolchain.
2. Usage: `scripts/build-fast.sh`, `scripts/build-fast.sh slim`; resulting tags and that
   `docker compose up -d` works unchanged.
3. First run pulls ~5.6 GB (full) / ~3.5 GB (slim); later builds are minutes.
4. Parity caveats: base is upstream 1.7.0; fork delta list; Netlify sharp upgrade.
5. Updating the base: change both digests in `scripts/build-fast.sh` and the
   `ARG BASE_IMAGE` default when upstream releases.
6. Troubleshooting: stale credentials (`docker logout`), and Chromium version
   superseded in bookworm-security (same failure as the canonical build).

- [ ] **Step 2: Verify the doc's commands match the script**

Run: `grep -n 'build-fast.sh' docs/fast-build.md scripts/build-fast.sh`
Expected: the usage line is `scripts/build-fast.sh [full|slim]`.

---

### Task 5: Build and verify the full image

**Files:**
- No new files.

- [ ] **Step 1: Build**

Run: `scripts/build-fast.sh full`
Expected: image builds and is tagged `utarn/holyclaude:latest`; first run pulls the base.

- [ ] **Step 2: Verify fork behaviour in the image**

Run:

```bash
docker run --rm --entrypoint /bin/bash utarn/holyclaude:fast -lc '
  set -e
  test -x /home/claude/.local/bin/claude-code
  /home/claude/.local/bin/claude --help >/dev/null
  /home/claude/.local/bin/claude --version
  /home/claude/.local/bin/agy --version
  antigravity-claude-proxy --help >/dev/null
  test -f /usr/local/share/holyclaude/engineer-skills/VERSION
  test "$(dpkg-query -W -f="\${Version}" chromium)" = "156.0.8078.114-1~deb12u1"
  test "$(node -p "require(\"/usr/local/lib/node_modules/netlify-cli/node_modules/sharp/package.json\").version")" = "0.35.6"
  cat /etc/holyclaude-variant
'
```

Expected: prints the Claude version, `full`, and exits 0. If the Netlify sharp
upgrade broke the tree, stop and report it; do not ship a half-upgraded module.

- [ ] **Step 3: Verify s6 starts**

Run: `docker run -d --name holyclaude-fast-check utarn/holyclaude:fast && sleep 20 && docker logs --tail 40 holyclaude-fast-check && docker rm -f holyclaude-fast-check`
Expected: s6 announces `cloudcli`, `persist-claude-json`, `xvfb`, and `antigravity-proxy`; no fatal loop.

---

### Task 6: Build and verify the slim image

**Files:**
- No new files.

- [ ] **Step 1: Build**

Run: `scripts/build-fast.sh slim`
Expected: tagged `utarn/holyclaude:slim`; no antigravity CLI.

- [ ] **Step 2: Verify variant-specific contents**

```bash
docker run --rm --entrypoint /bin/bash utarn/holyclaude:fast-slim -lc '
  set -e
  /home/claude/.local/bin/claude --help >/dev/null
  antigravity-claude-proxy --help >/dev/null
  test -f /usr/local/share/holyclaude/engineer-skills/VERSION
  test ! -e /home/claude/.local/bin/agy
  test "$(cat /etc/holyclaude-variant)" = "slim"
'
```

Expected: exits 0.

- [ ] **Step 3: Final test pass**

Run: `taskset -c 0-3 node --test tests/fast_overlay_sync.test.mjs`
Expected: PASS.

---

## Verification before completion

- `git status --short` shows only the new files (`Dockerfile.fast`, `scripts/build-fast.sh`, `docs/fast-build.md`, `tests/fast_overlay_sync.test.mjs`, the design and plan docs).
- Both images run the fork's delta checks and the base toolchain remains intact.
- Report build durations and the base pull size.
