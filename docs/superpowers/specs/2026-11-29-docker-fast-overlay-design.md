# Fast overlay image build — design

**Date:** 2026-11-29
**Status:** Approved. Revised the same day: the user directed the GitHub publish workflow
to use this overlay too (it builds `Dockerfile.fast` with the pinned per-variant base).
**Scope:** Local/dev image builds. Release CI is unchanged.

## Intent

The canonical `Dockerfile` rebuilds the whole toolchain (Debian packages, browsers,
CLIs, npm globals, CloudCLI patches, esbuild, FFmpeg) and takes hours here. Upstream
publishes `coderluii/holyclaude:1.7.0` and `:1.7.0-slim`, and this fork's `Dockerfile`
is upstream 1.7.0 plus ~110 changed lines. Base the local build on the upstream image
and apply only the fork delta.

## Goals

- Build a usable `utarn/holyclaude:latest` (full) and `:slim` locally in minutes after a
  one-time ~5.6 GB base pull.
- Preserve every fork-specific behaviour: Chromium security bump, Claude bypass wrapper,
  Antigravity CLI + proxy, engineer-skills, fork runtime scripts/config/s6 units.
- Leave `Dockerfile`, the publish workflow, and all existing tests untouched.

## Non-goals

- Changing what the GitHub publish workflow builds or publishes.
- Replacing the canonical from-scratch build (kept for reproducibility/release).
- Auto-updating the upstream base tag.

## Anti-goals

- A "fast" image that silently lacks fork features or ships different runtime defaults.
- A second recipe that drifts because nobody notices.

## Approaches

- **A (chosen): parallel `Dockerfile.fast` overlay.** `FROM` the pinned upstream image,
  apply the delta, tag into the names compose already uses. Minimal blast radius.
- **B: replace the canonical `Dockerfile`.** Fast default command, but breaks ~27
  Dockerfile-parsing tests, the release verifiers, and provenance expectations.
  Rejected.
- **C: gate the canonical build behind a build arg.** Docker cannot skip whole RUN
  blocks cleanly; rejected as unmaintainable.

## Design

**New files**

- `Dockerfile.fast` — `ARG BASE_IMAGE`, `FROM ${BASE_IMAGE}`, `ARG VARIANT=full`,
  `ARG TARGETARCH`. `scripts/build-fast.sh` selects the variant's pinned digest:
  - full: `coderluii/holyclaude:1.7.0@sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b`
  - slim: `coderluii/holyclaude:1.7.0-slim@sha256:43c92641206937a52ec5189abcf19d9869a5cf2af355ebff799997c4a03c07f4`
  Both are amd64/arm64 manifest lists.
- `scripts/build-fast.sh` — usage: `scripts/build-fast.sh [full|slim]`. Builds
  `Dockerfile.fast`, tags full as `utarn/holyclaude:latest` + `:fast`, slim as
  `utarn/holyclaude:slim` + `:fast-slim`. Warns with a `docker logout` hint if the
  stored registry credential is stale (the image is public; anonymous pull works).
- `docs/fast-build.md` — usage, one-time pull size, parity caveats, how to bump the
  base digest when upstream releases.
- `tests/fast_overlay_sync.test.mjs` — static guard: pinned digests, variant gating,
  and a COPY of every fork-only artifact (`claude-bypass-wrapper.sh`,
  `ensure-claude-defaults.sh`, `install-engineer-skills.sh`, antigravity s6 unit,
  fork `cloudcli` run, `config/settings.json`). Prevents recipe drift.

**Delta applied by `Dockerfile.fast`**

1. Chromium `156.0.8078.114-1~deb12u1` upgrade with the fork's pinned SHA-256s.
2. Claude bypass wrapper: move the installed binary to `claude-code`, install
   `claude-bypass-wrapper.sh`, verify delegation and `--help`.
3. Antigravity CLI (full only) and Antigravity Claude proxy (both), version-pinned.
4. engineer-skills pinned clone into `/usr/local/share/holyclaude/engineer-skills`.
5. Netlify nested `sharp` 0.35.5 → 0.35.6, asserted at the path the runtime checks use.
6. Re-COPY fork versions of `entrypoint.sh`, `bootstrap.sh`, `prepare-cli-persistence.sh`,
   `persist-claude-json.mjs`, `secure-cli-persistence.py`, `notify.py`,
   `holyclaude-mosh-server`, config files, and s6 units; chmod + register the
   `antigravity-proxy` service. The already-applied mosh symlink move is skipped
   (base image already did it).

Everything else — Debian packages, s6, Node/Python/Azure/GitHub CLIs, all agent CLIs,
npm globals, CloudCLI and its patches, esbuild, FFmpeg — comes from the base image.

**Verification**

- `docker run --rm <img> /usr/local/bin/claude --help`, `agy --version` (full),
  `antigravity-claude-proxy --help`, and the injected `~/.claude` defaults.
- Run the repo's container smoke checks against the fast full image where practical.
- `node --test tests/fast_overlay_sync.test.mjs` (under `taskset -c 0-3`).

## Left to the builder

- Confirm the `npm --prefix … sharp@0.35.6` upgrade keeps netlify-cli's tree intact
  after the first base pull; if it destabilises the install, drop that step and
  document the one-patch difference.
- Confirm the Chromium version is still present in bookworm-security when built;
  fail loudly if Debian has superseded it (same as the canonical build).
