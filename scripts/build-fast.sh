#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

variant="${1:-full}"
case "$variant" in
  full)
    base="coderluii/holyclaude:1.7.0@sha256:f2af1afe95acd474231aa37cba2ee7efed8268ce6ca0e76544a0557cf114ff1b"
    tags=(-t registry2.zarimpun.com/ddmt/holyclaude:latest -t registry2.zarimpun.com/ddmt/holyclaude:fast)
    ;;
  slim)
    base="coderluii/holyclaude:1.7.0-slim@sha256:43c92641206937a52ec5189abcf19d9869a5cf2af355ebff799997c4a03c07f4"
    tags=(-t registry2.zarimpun.com/ddmt/holyclaude:slim -t registry2.zarimpun.com/ddmt/holyclaude:fast-slim)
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
