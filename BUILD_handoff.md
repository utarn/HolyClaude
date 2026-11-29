# Handoff — HolyClaude image build / publish

**Date:** 2026-11-29
**Repo:** `/Users/utarn/projects/HolyClaude` (GitHub `utarn/HolyClaude`, public)
**Branch:** `master`, HEAD `c3d9b6c` at handoff time; this file is committed on top of it.
**Goal:** publish a working `utarn/holyclaude` Docker Hub image, built on a self-hosted GitHub runner on this machine, x64 (linux/amd64) only, then refresh tools/libraries to latest where safe.

## Current status

**Not yet published.** No image exists at `utarn/holyclaude` (Docker Hub API returned 404 at last check).

### Done
- **`6f764a2`** — declared the Antigravity proxy tarball download site in `tests/checksum_download_retry.test.mjs`; fixed the original source-validation CI failure.
- **`14d4a17`** — merged PR #1: added `.github/workflows/dockerhub-publish.yml` (publishes `utarn/holyclaude`), retargeted the compose files, retired the upstream `coderluii` release train from push triggers.
- **`f825f4b`** — bumped the pinned Debian Chromium package `156.0.8078.79` → `156.0.8078.114` (Debian bookworm-security superseded it) with real SHA-256s for amd64+arm64. Updated: `Dockerfile`, `security/immutable-inputs.yml`, `contracts/product-facts.json`, `README.md`, `docs/CHANGELOG.md`, `tests/{chromium_154_upgrade,release_input_integrity,v1_6_8_dependency_refresh,binary_input_upgrades,browser_packaging_invariants,browser_runtime_container_checks}`. All 931 local tests return to the 5 known macOS-only failures (see Gotchas); verifiers `verify-product-facts.mjs` and `verify-immutable-inputs.mjs` pass.
- **`c3d9b6c`** — reworked `.github/workflows/dockerhub-publish.yml`: `runs-on: self-hosted`, matrix reduced to `full/amd64` + `slim/amd64`, removed the hosted-only disk-cleanup step (it ran `docker system prune`), replaced it with an amd64-emulation probe, publish job and manifest verification are amd64-only.

### Self-hosted runner (installed this session)
- Location: `~/actions-runner-holyclaude` (runner v2.338.2, macOS arm64).
- Name: `holyclaude-mac`; labels: `self-hosted`, `macOS`, `ARM64`, `holyclaude`.
- Persistent LaunchAgent service: `~/Library/LaunchAgents/actions.runner.utarn-HolyClaude.holyclaude-mac.plist`; listener PID verified running.
- `.env` in the runner root sets `PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin` so launchd jobs find `docker`, `git`, `jq`.
- **Validated:** the `prepare` job of run `46219723754` succeeded on this runner. The run was then canceled before the long builds started.
- Removal: `cd ~/actions-runner-holyclaude && ./svc.sh stop && ./svc.sh uninstall`.
- Quirk: `gh api repos/utarn/HolyClaude/actions/runners` may report `status: offline` even while the listener is connected and picking up jobs. Verify by job pickup, not by that field.

### Secrets
- `DOCKERHUB_TOKEN` is set as a repo secret (token value deliberately omitted here). It was pasted in plain text in the earlier chat — **rotate it in Docker Hub, then re-set the secret**. `DOCKERHUB_USERNAME` is unset; the workflow defaults to `utarn`.
- Docker Hub registry auth check confirmed `pull` + `push` scope on `utarn/holyclaude`; repo auto-creation on first push is expected but unverified (Hub API repo creation returned 403 insufficient scope).

## Blocking decision (asked, not yet answered)

This Mac is an **Apple M1 Max (arm64)**. linux/amd64 builds run under QEMU:
- Measured: Node container startup ~18× slower; CPU-bound loop ~40× slower than native.
- `docs/release-workflow-timings.json` records ~36 min native per image → roughly **10–24 h per variant emulated**, beyond GitHub's 6-hour job timeout.
- Docker Desktop: 5.9 GB RAM, `UseVirtualizationFramework=false`, Rosetta disabled. Enabling Rosetta needs the Virtualization framework, which can reset the Docker VM (risk to the 56 volumes / ~11 GB on this machine) — do not change without explicit user consent.

Options presented to the user:
- **A (recommended):** run build jobs on GitHub-hosted `ubuntu-24.04` (native amd64, ~35–60 min/image, free for public repos); keep the self-hosted runner for other work.
- **B:** keep self-hosted QEMU; expect timeouts (slim-only might fit).
- **C:** enable Docker Desktop Rosetta + more RAM (Docker restart; possible VM data loss; back up volumes first).
- **D:** register a runner on a native x64 Linux machine.

Second question: run the "update everything to latest" refresh now or after the first successful image (recommend after).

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
- Upstream release train (not used for this fork): `.github/workflows/docker-publish.yml` → `coderluii/holyclaude`
- Source validation CI: `.github/workflows/source-security.yml` (still GitHub-hosted `ubuntu-24.04`, intentionally)
- Release process: `docs/local-release.md`
- Dependency policy: `docs/official-dependency-updates.md`
- Evidence/inventory: `security/immutable-inputs.yml`, `security/advisory-reviews.json`
- Product facts: `contracts/product-facts.json`
- Failed hosted run (Chromium): https://github.com/utarn/HolyClaude/actions/runs/46218549853
- Canceled self-hosted run: https://github.com/utarn/HolyClaude/actions/runs/46219723754

## Gotchas learned

- The repo's minimal YAML evidence parser (`scripts/verify-immutable-inputs.mjs`) rejects inline flow collections. Use `runs-on: self-hosted`, not `runs-on: [self-hosted, macos, arm64]`; actionlint also flags unknown custom labels.
- Never run `docker system prune`/disk-cleanup steps on this self-hosted Mac — they would destroy local images/volumes.
- Do not mass-replace across the repo: `.claude/worktrees/{antigravity-proxy,dockerhub-utarn,persist-cloudcli-account}` are separate git worktrees. A recursive replace touched them once and was reverted with `git checkout --`; verify with `git worktree list` first.
- Local-only test failures (pass on Linux CI): #49 needs Python's `yaml` module; #733–736 assume a non-symlink `/tmp`.
- Debian security package versions rotate. Verify current versions/hashes by fetching `http://deb.debian.org/debian-security/dists/bookworm-security/main/binary-<arch>/Packages.xz` (the `apt-get download` error is `Version '…' was not found`, exit 100).
- Image verification helper expects `jq`; present at `/opt/homebrew/bin/jq`.

## Suggested skills for the next session

- `superpowers:brainstorming` — decide the build-option path and the scope of the "latest" refresh before implementing.
- `superpowers:writing-plans` / `superpowers:executing-plans` — for the dependency-refresh pass (multi-file, evidence-coupled).
- `superpowers:systematic-debugging` — if the build fails again (start from the Dockerfile step and apt/npm error, not guesses).
- `superpowers:verification-before-completion` — before claiming the image is published or the refresh is done.
- `utarn-skills:find-mismatch` + `utarn-skills:code-review` — after the refresh, before commit/merge.
- `utarn-skills:tdd` — for verifier/test changes; the repo's guards are test-first by design.
- `brightdata-cli` — for upstream release/version research if GitHub/npm APIs are not enough.

## Sensitive-data note

The Docker Hub PAT shared earlier is not reproduced here. Rotate it and update the repository secret before further publishing.
