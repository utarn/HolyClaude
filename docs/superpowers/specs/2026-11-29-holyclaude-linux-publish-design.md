# HolyClaude publish on the native linux/amd64 workstation — design

**Date:** 2026-11-29
**Status:** approved by the user

## Intent and why

Get a working `utarn/holyclaude` image onto Docker Hub, built natively for
linux/amd64 on the user's Linux workstation instead of cross-building
linux/amd64 under QEMU on the arm64 Mac. The image is the prerequisite for
later compose use and for a separate dependency-refresh pass.

## Goals

- A registered self-hosted GitHub Actions runner for `utarn/HolyClaude` on
  this Linux box, verified by picking up a real job.
- `.github/workflows/dockerhub-publish.yml` builds and publishes only
  linux/amd64 (full + slim), with no stale arm64/QEMU assumptions.
- First publish tags: `sha-<commit>`, `latest`, and `slim`. No version tag.
- Both published manifests verified as linux/amd64 and the image pulled and
  smoke-tested after publish.

## Non-goals

- No `v1.7.1` release metadata pass (Dockerfile version, product facts,
  CHANGELOG, release guards).
- No dependency/tool "latest" refresh in this pass.
- No ARM64 image.
- No removal or reconfiguration of the existing eight runners on this host.
- No `docker system prune` or any destructive Docker cleanup.

## Anti-goals

- Publishing with the Docker Hub PAT that was pasted in plain text; the token
  must be rotated first.
- Building under emulation on the Mac.
- Editing `docs/` or tests beyond what the workflow fix needs.

## Constraints

- The repo's minimal YAML evidence parser rejects inline flow collections, so
  `runs-on` stays `self-hosted`.
- Docker root is `/var/lib/docker` with ~139 GB free; 77 GB of images and 46
  volumes already exist. Space is monitored, never reclaimed.
- Test/lint/build commands run with at most 4 vCPUs.
- GitHub-hosted `source-security.yml` stays where it is.

## Approaches considered

1. **Self-hosted runner on this Linux box (chosen).** Reuses the existing
   `add-runner.sh`/systemd pattern, gives a repeatable publish path, and the
   build runs natively. Cost: runner setup and a workflow fix.
2. **Build locally and `docker push` by hand.** Fastest first image, but
   manual, non-repeatable, and still needs Docker Hub credentials on the host.
   Rejected because the handoff explicitly wanted a self-hosted build path.
3. **GitHub-hosted `ubuntu-24.04` (the handoff's recommended fallback).**
   Native amd64 and no runner maintenance, but the user directed the work to
   this workstation. Rejected by the user's instruction.

## Decisions made

- Reuse the existing runner helper and systemd pattern; runner name/labels
  follow the established `ooh-zen2-*` convention plus a HolyClaude-specific
  label.
- Keep `runs-on: self-hosted`; the offline Mac runner will not receive jobs.
- Fix the publish job's digest loop to amd64-only and correct the stale
  mac/QEMU comments and step name.
- Publish `latest`/`slim` without a version tag for this first image.
- Write the design doc as this file and commit it with the workflow fix.

## What's left to the builder

- Exact runner directory/name, and whether to unregister the stale Mac runner.
- How to run the repo verifiers and test suite within the 4-vCPU cap.
- Verification commands for the published manifest and container smoke test.
