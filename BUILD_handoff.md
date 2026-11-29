# Handoff — HolyClaude image build / publish

**Date:** 2026-11-29
**Repo:** `/home/coding/projects/HolyClaude` (GitHub `utarn/HolyClaude`, public)
**Branch:** `master`; the published image was built from `1424212`. This file is committed on top of the current worktree.
**Goal:** publish a working `utarn/holyclaude` Docker Hub image, built natively for linux/amd64 on the self-hosted Linux workstation, then refresh tools/libraries to latest where safe.

## Current status

**Published 2026-11-29** from run https://github.com/utarn/HolyClaude/actions/runs/46236485526 at commit `1424212`.

- `utarn/holyclaude:latest` — linux/amd64 — platform digest `sha256:b5bda5e30a2f57c77a26104a2b04681483b5a8945bede53c4a39d7618701281e`
- `utarn/holyclaude:slim` — linux/amd64 — platform digest `sha256:75e5c2c112810ed9d4a857e30c05037b984966362fc036d96206ad4a106e8975`
- Per-commit tags: `sha-142421290973` and `sha-142421290973-slim`

Both published images were pulled and passed `tests/docker_lifecycle_smoke.sh` (graceful stop, exit 0).

### Done
- **`1424212`** — final publish fix: Netlify CLI's floating `ipx` range resolves Sharp 0.35.6; assert the resolved patch.
- **`ed72179`** — stopped pinning Claude Code and Antigravity checksums (upstream moves daily); versions/build IDs remain pinned. Claude's installer still verifies its binary against Anthropic's manifest.
- **`715663f`** — isolated Docker credentials per job via `DOCKER_CONFIG`; the host's `~/.docker/config.json` still holds the revoked PAT.
- **`b27b0ab`** — pinned `runs-on: holyclaude-linux` and added `.github/actionlint.yaml`, so the Mac runner cannot take the jobs.
- **`1b4e9b7`** — publish workflow is amd64-only; fixed the publish job's stale arm64 digest loop and added `tests/dockerhub_publish_workflow.test.mjs`.
- Earlier: `6f764a2` (Antigravity tarball site), `14d4a17` (publish workflow + compose retarget), `f825f4b` (Chromium 156.0.8078.114), `c3d9b6c` (self-hosted, amd64 matrix).

### Validation
- Node suite: 934 pass, 3 fail. The 3 are host-only: `curl 7.76.1` lacks `--remove-on-error` (requires curl >= 7.83). GitHub's `ubuntu-24.04` source validation passes.
- `verify-product-facts.mjs`, `verify-immutable-inputs.mjs`, Python unit tests, dependency policy checks, and actionlint pass locally.

### Self-hosted runners (Linux workstation, native x86_64)
- Location: `/home/coding/actions-runners/HolyClaude` and `/home/coding/actions-runners/HolyClaude-2` (runner v2.338.2).
- Names: `ooh-zen2-HolyClaude`, `ooh-zen2-HolyClaude-2`; labels: `self-hosted,Linux,X64,ooh-zen2,holyclaude-linux`.
- systemd services `actions.runner.utarn-HolyClaude.ooh-zen2-HolyClaude{,-2}.service`, enabled and active.
- SELinux drop-in per unit sets `SELinuxContext=unconfined_u:unconfined_r:unconfined_t:s0-s0:c0.c1023`; the default `init_t` is denied access to `user_home_t` and fails action downloads.
- The workflow targets the custom `holyclaude-linux` label; the old `holyclaude-mac` runner is still registered but ineligible.
- Removal: `cd <dir> && sudo ./svc.sh stop && sudo ./svc.sh uninstall && ./config.sh remove --token <token>`.

### Secrets
- `DOCKERHUB_TOKEN` was rotated and re-set on 2026-11-29T03:44Z (token value deliberately omitted here). `DOCKERHUB_USERNAME` is unset; the workflow defaults to `utarn`.
- The host-level `~/.docker/config.json` still contains the revoked PAT, so local pulls fail until `docker logout` or an isolated `DOCKER_CONFIG` is used; the workflow never reads that file.

## Build path decision (resolved)

**Option D chosen:** build natively on this x86_64 Linux workstation with two self-hosted runners. No QEMU and no Docker Desktop changes. The hosted-`ubuntu-24.04` fallback (Option A) was not used.

## Latest-version inventory (as checked)

Pins are from v1.7.0 (2026-11-16). Pinned → latest on npm:
- `@anthropic-ai/claude-code` 2.1.325 → 2.1.332
- `@openai/codex` 0.169.0 → 0.172.0
- `@google/gemini-cli` 0.68.0 → 0.71.1
- `npm` 12.2.2 → 12.2.3
- `pnpm` 12.16.1 → 12.23.0
- `vite` 8.3.5 → 8.4.0
- `eslint` 10.14.0 → 10.16.0
- `wrangler` 4.157.0 → 4.169.0
- `netlify-cli` 27.16.2 → 27.20.1
- `opencode-ai` 1.19.5 → 1.19.6
- `pm2` 7.1.2 (current)
- `prisma` 7.10.1 → 8.0.0-rc.36 (RC; do not adopt)
- `@earendil-works/pi-coding-agent` 0.85.1 → 1.7.0 (major)
- Not yet checked: base images (node/python/golang), s6, fzf, GitHub CLI, Junie, Cursor, Antigravity CLI/proxy, Playwright, CloudCLI, syft/grype/actionlint.

**Caveat:** `docs/official-dependency-updates.md` documents deliberately deferred pins that need qualification (pnpm, Wrangler, Netlify, GitHub CLI, Junie, Playwright, CloudCLI, Cursor, FFmpeg, Vercel/EAS). A wholesale refresh is a release-sized change: every bump must be mirrored in `contracts/product-facts.json`, `security/immutable-inputs.yml`, product-facts/immutable verifiers, tests, and docs, then validated. Do it as one coherent pass.

## Relevant artifacts (reference, don't duplicate)

- Workflow: `.github/workflows/dockerhub-publish.yml`
- Successor workflow change: `.github/workflows/dockerhub-publish.yml` is amd64-only and labelled `holyclaude-linux`; `.github/actionlint.yaml` declares that label.
- Upstream release train (not used for this fork): `.github/workflows/docker-publish.yml` → `coderluii/holyclaude`
- Source validation CI: `.github/workflows/source-security.yml` (still GitHub-hosted `ubuntu-24.04`, intentionally)
- Release process: `docs/local-release.md`
- Dependency policy: `docs/official-dependency-updates.md`
- Evidence/inventory: `security/immutable-inputs.yml`, `security/advisory-reviews.json`
- Product facts: `contracts/product-facts.json`
- Published run: https://github.com/utarn/HolyClaude/actions/runs/46236485526
- Earlier failures, all fixed: 46218549853 (Chromium), 46222178924 (Claude installer checksum), 46223710641 (Netlify Sharp), 46228582445 (canceled mid-build)

## Gotchas learned

- The repo's minimal YAML evidence parser (`scripts/verify-immutable-inputs.mjs`) rejects inline flow collections. Keep `runs-on` a scalar; custom labels must be declared in `.github/actionlint.yaml`.
- Never run `docker system prune`/disk-cleanup steps on this shared Linux host — it has 47 live volumes and other services. Check `df -h /var/lib/docker` instead.
- Do not mass-replace across the repo: `.claude/worktrees/{antigravity-proxy,dockerhub-utarn,persist-cloudcli-account}` are separate git worktrees. Verify with `git worktree list` first.
- Host `curl` is 7.76.1 and lacks `--remove-on-error`; 3 `checksum_download_retry` tests fail locally for that reason only. GitHub's `ubuntu-24.04` (curl 8.x) passes.
- The host `~/.docker/config.json` holds the revoked Docker Hub PAT. Use `DOCKER_CONFIG=$(mktemp -d)` for local pulls or `docker logout`; the workflow isolates credentials per job.
- Runners started by systemd run in SELinux `init_t` and cannot read `user_home_t`; each unit needs the `SELinuxContext=unconfined_t` drop-in.
- Debian security package versions rotate. Verify current versions/hashes by fetching `http://deb.debian.org/debian-security/dists/bookworm-security/main/binary-<arch>/Packages.xz` (the `apt-get download` error is `Version '…' was not found`, exit 100).

## Suggested skills for the next session

- `superpowers:writing-plans` / `superpowers:executing-plans` — for the dependency-refresh pass (multi-file, evidence-coupled).
- `superpowers:systematic-debugging` — if a build fails again (start from the failing Dockerfile step and its raw output).
- `superpowers:verification-before-completion` — before claiming the refresh is done.
- `utarn-skills:find-mismatch` + `utarn-skills:code-review` — after the refresh, before commit/merge.
- `utarn-skills:tdd` — for verifier/test changes; the repo's guards are test-first by design.
- `brightdata-cli` — for upstream release/version research if GitHub/npm APIs are not enough.

## Sensitive-data note

The Docker Hub PAT shared earlier is not reproduced here. It was rotated and the repository secret updated on 2026-11-29T03:44Z. The host's `~/.docker/config.json` still contains the revoked token; clear or ignore it.
