# Fast local image build

The canonical `Dockerfile` rebuilds the entire toolchain (Debian packages, browsers,
agent CLIs, npm globals, CloudCLI patches, esbuild, FFmpeg) and takes hours on this
machine. Upstream publishes a complete `coderluii/holyclaude:1.7.0` image, and this
fork's Dockerfile is upstream 1.7.0 plus a small delta. `Dockerfile.fast` uses that
published image as its base and applies only the fork delta.

## Usage

```bash
scripts/build-fast.sh          # full, tags registry2.zarimpun.com/ddmt/holyclaude:latest and :fast
scripts/build-fast.sh slim     # slim, tags registry2.zarimpun.com/ddmt/holyclaude:slim and :fast-slim
```

The compose files already reference `registry2.zarimpun.com/ddmt/holyclaude:latest` / `:slim`, so after a
build `docker compose up -d` uses the freshly built image with no further changes.

## First run

The first full build pulls roughly 5.6 GB from Docker Hub (slim: ~3.5 GB). Later builds
reuse those layers and take minutes: the overlay only re-downloads the Chromium security
packages, the version-pinned Antigravity packages, the engineer-skills commit, and the
fork scripts/config.

## What the overlay applies

- Chromium `156.0.8078.129-1~deb12u1` (pinned SHA-256s)
- Claude Code bypass-permission wrapper
- Antigravity CLI (full only) and Antigravity Claude proxy (both)
- engineer-skills pinned commit (both)
- Netlify nested `sharp` 0.35.6
- Fork versions of `entrypoint.sh`, `bootstrap.sh`, `prepare-cli-persistence.sh`,
  config files, and s6 service definitions

Everything else comes from the upstream 1.7.0 image.

## Updating the base

When upstream releases a new version, update both pinned manifest-list digests in
`scripts/build-fast.sh`, the `ARG BASE_IMAGE` default in `Dockerfile.fast`, and the
`base_image` entries in the build matrix of `.github/workflows/dockerhub-publish.yml`.
The sync test (`tests/fast_overlay_sync.test.mjs`) also pins the Chromium, Antigravity,
and engineer-skills values to the canonical `Dockerfile`; update those in both files
together.

## Troubleshooting

- **`unauthorized: incorrect username or password`** — the local Docker Hub credential
  is stale. The upstream image is public: run `docker logout` and retry, or build with
  a clean config (`DOCKER_CONFIG=$(mktemp -d) scripts/build-fast.sh full`).
- **`Version '…' was not found`** for Chromium — Debian rotated the security package
  version. Bump `CHROMIUM_*` in both `Dockerfile` and `Dockerfile.fast` (the canonical
  release build fails the same way).
- **`sharp` assertion fails** — the Netlify upgrade step changed the tree. Drop that
  step and note the one-patch difference, or pin a compatible `sharp` version.
- **`max depth exceeded`** — the upstream base image already has 102 layers, and
  overlayfs rejects stacks past roughly 128. Keep the overlay to at most 16 `RUN`/`COPY`
  instructions (the sync test enforces this); combine `COPY` sources instead of adding
  one layer per file.

## Scope

This is the recipe GitHub uses to publish `registry2.zarimpun.com/ddmt/holyclaude` images
(`.github/workflows/dockerhub-publish.yml` builds `Dockerfile.fast` with the pinned
per-variant base). The canonical `Dockerfile` remains in the repo for a from-scratch,
fully reproducible build, but it is no longer part of the publish path.
