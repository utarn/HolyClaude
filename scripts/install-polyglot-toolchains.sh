#!/bin/bash
# Install the polyglot compiler/toolchain set, Linux resource-monitoring tools,
# and verification for the language runtimes that already ship in the image.
#
# Every downloaded archive is pinned by version and SHA-256. Flutter's official
# Linux SDK is x86_64-only, so it is installed on amd64 and skipped on arm64.
set -euo pipefail

: "${TARGETARCH:?TARGETARCH is required}"
: "${GO_VERSION:?GO_VERSION is required}"
: "${GO_SHA256_AMD64:?GO_SHA256_AMD64 is required}"
: "${GO_SHA256_ARM64:?GO_SHA256_ARM64 is required}"
: "${RUST_VERSION:?RUST_VERSION is required}"
: "${RUST_SHA256_AMD64:?RUST_SHA256_AMD64 is required}"
: "${RUST_SHA256_ARM64:?RUST_SHA256_ARM64 is required}"
: "${DOTNET_SDK_VERSION:?DOTNET_SDK_VERSION is required}"
: "${DOTNET_INSTALL_SHA256:?DOTNET_INSTALL_SHA256 is required}"
: "${FLUTTER_VERSION:?FLUTTER_VERSION is required}"
: "${FLUTTER_SHA256:?FLUTTER_SHA256 is required}"
: "${UV_VERSION:?UV_VERSION is required}"
: "${GLAB_VERSION:?GLAB_VERSION is required}"
: "${GLAB_SHA256_AMD64:?GLAB_SHA256_AMD64 is required}"
: "${GLAB_SHA256_ARM64:?GLAB_SHA256_ARM64 is required}"
: "${BRIGHTDATA_CLI_VERSION:?BRIGHTDATA_CLI_VERSION is required}"

export DEBIAN_FRONTEND=noninteractive

case "$TARGETARCH" in
  amd64)
    GO_ARCH=amd64
    GO_SHA128="$GO_SHA256_AMD64"
    RUST_TRIPLE=x86_64-unknown-linux-gnu
    RUST_SHA128="$RUST_SHA256_AMD64"
    GLAB_ARCH=amd64
    GLAB_SHA128="$GLAB_SHA256_AMD64"
    FLUTTER_SUPPORTED=1
    ;;
  arm64)
    GO_ARCH=arm64
    GO_SHA128="$GO_SHA256_ARM64"
    RUST_TRIPLE=aarch64-unknown-linux-gnu
    RUST_SHA128="$RUST_SHA256_ARM64"
    GLAB_ARCH=arm64
    GLAB_SHA128="$GLAB_SHA256_ARM64"
    FLUTTER_SUPPORTED=0
    ;;
  *)
    echo "Unsupported TARGETARCH: $TARGETARCH" >&2
    exit 1
    ;;
esac

APT_PACKAGES="
  build-essential clang lld llvm cmake ninja-build gdb pkg-config autoconf automake libtool
  libssl-dev zlib1g-dev libffi-dev libsqlite3-dev libicu-dev liblzma-dev libbz2-dev
  libreadline-dev libncurses-dev libyaml-dev libxml2-dev libxslt1-dev libunwind8
  libgtk-3-dev libglu1-mesa-dev libgl1-mesa-dev libegl1-mesa-dev libgles2-mesa-dev
  libx11-dev libxext-dev libxrender-dev libxi-dev libxtst-dev libxcursor-dev
  libxinerama-dev libxrandr-dev libjpeg-dev libpng-dev libtiff-dev libwebp-dev
  libfreetype6-dev libfontconfig1-dev
  zip unzip xz-utils git curl wget ca-certificates file
  htop btop iotop sysstat procps lsof strace ncdu iftop nethogs psmisc pciutils
  usbutils lm-sensors smartmontools nvme-cli net-tools iproute2 iputils-ping
  dnsutils mtr-tiny tcpdump linux-perf
"

echo "[toolchains] installing apt packages"
apt-get update
# shellcheck disable=SC2086
apt-get install -y --no-install-recommends $APT_PACKAGES
rm -rf /var/lib/apt/lists/*

fetch_verify() {
  url="$1"
  sha="$2"
  out="$3"
  curl --disable --retry 8 --retry-all-errors --retry-max-time 1800 \
    --remove-on-error --connect-timeout 15 --max-time 1800 -fsSL -o "$out" "$url"
  printf '%s  %s\n' "$sha" "$out" | sha256sum -c -
}

echo "[toolchains] installing Go $GO_VERSION ($TARGETARCH)"
fetch_verify \
  "https://go.dev/dl/go${GO_VERSION}.linux-${GO_ARCH}.tar.gz" \
  "$GO_SHA128" \
  /tmp/go.tar.gz
rm -rf /usr/local/go
tar -C /usr/local -xzf /tmp/go.tar.gz
rm -f /tmp/go.tar.gz
/usr/local/go/bin/go version

echo "[toolchains] installing Rust $RUST_VERSION ($RUST_TRIPLE)"
fetch_verify \
  "https://static.rust-lang.org/dist/rust-${RUST_VERSION}-${RUST_TRIPLE}.tar.xz" \
  "$RUST_SHA128" \
  /tmp/rust.tar.xz
rm -rf /tmp/rust-install
mkdir -p /tmp/rust-install
tar -C /tmp/rust-install -xJf /tmp/rust.tar.xz
(
  cd "/tmp/rust-install/rust-${RUST_VERSION}-${RUST_TRIPLE}"
  ./install.sh --prefix=/usr/local --without=rust-docs
)
rm -rf /tmp/rust-install /tmp/rust.tar.xz
rustc --version
cargo --version

echo "[toolchains] installing .NET SDK $DOTNET_SDK_VERSION"
fetch_verify \
  "https://dot.net/v1/dotnet-install.sh" \
  "$DOTNET_INSTALL_SHA256" \
  /tmp/dotnet-install.sh
bash /tmp/dotnet-install.sh \
  --version "$DOTNET_SDK_VERSION" \
  --install-dir /usr/share/dotnet \
  --no-path
ln -sfn /usr/share/dotnet/dotnet /usr/local/bin/dotnet
DOTNET_ROOT=/usr/share/dotnet DOTNET_CLI_HOME=/tmp/dotnet-cli-home \
  DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 \
  /usr/local/bin/dotnet --version
rm -rf /tmp/dotnet-install.sh /tmp/dotnet-cli-home

if [ "$FLUTTER_SUPPORTED" = "1" ]; then
  echo "[toolchains] installing Flutter $FLUTTER_VERSION (linux x64)"
  fetch_verify \
    "https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz" \
    "$FLUTTER_SHA256" \
    /tmp/flutter.tar.xz
  rm -rf /opt/flutter
  tar -C /opt -xJf /tmp/flutter.tar.xz
  rm -f /tmp/flutter.tar.xz
  chown -R claude:claude /opt/flutter
  runuser -u claude -- env HOME=/home/claude PATH="/opt/flutter/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    /opt/flutter/bin/flutter --version
  runuser -u claude -- env HOME=/home/claude PATH="/opt/flutter/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    /opt/flutter/bin/dart --version
else
  echo "[toolchains] Flutter has no official linux arm64 SDK; skipping Flutter/Dart on $TARGETARCH"
fi

echo "[toolchains] installing uv $UV_VERSION"
python3 -m pip install --no-cache-dir --break-system-packages "uv==${UV_VERSION}"
uv --version

echo "[toolchains] installing GitLab CLI $GLAB_VERSION"
fetch_verify \
  "https://gitlab.com/gitlab-org/cli/-/releases/v${GLAB_VERSION}/downloads/glab_${GLAB_VERSION}_linux_${GLAB_ARCH}.tar.gz" \
  "$GLAB_SHA128" \
  /tmp/glab.tar.gz
rm -rf /tmp/glab-extract
mkdir -p /tmp/glab-extract
tar -C /tmp/glab-extract -xzf /tmp/glab.tar.gz bin/glab
install -m 0755 /tmp/glab-extract/bin/glab /usr/local/bin/glab
rm -rf /tmp/glab-extract /tmp/glab.tar.gz
glab --version

echo "[toolchains] installing Bright Data CLI $BRIGHTDATA_CLI_VERSION"
npm install -g --no-audit --no-fund "@brightdata/cli@${BRIGHTDATA_CLI_VERSION}"
bdata --version
brightdata --version

# Make the toolchains visible to login shells; Dockerfile ENV covers non-login processes.
cat > /etc/profile.d/90-polyglot-toolchains.sh <<'PROFILE'
export PATH="/usr/local/go/bin:/opt/flutter/bin:${PATH}"
export DOTNET_ROOT=/usr/share/dotnet
export DOTNET_CLI_TELEMETRY_OPTOUT=1
export DOTNET_NOLOGO=1
export DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
PROFILE
chmod 0644 /etc/profile.d/90-polyglot-toolchains.sh

echo "[toolchains] verifying installed tools"
export PATH="/usr/local/go/bin:/opt/flutter/bin:${PATH}"
for cmd in gcc g++ clang clang++ cmake ninja gdb make pkg-config \
  go rustc cargo dotnet tsc tsx node npm pnpm python3 pip uv \
  gh glab bdata brightdata \
  htop btop iotop iostat sar lsof strace ncdu iftop nethogs perf; do
  command -v "$cmd" >/dev/null 2>&1 || {
    echo "[toolchains] ERROR: $cmd is missing" >&2
    exit 1
  }
done
if [ "$FLUTTER_SUPPORTED" = "1" ]; then
  for cmd in flutter dart; do
    command -v "$cmd" >/dev/null 2>&1 || {
      echo "[toolchains] ERROR: $cmd is missing" >&2
      exit 1
    }
  done
fi
test -f /usr/local/include/python3.14/Python.h || {
  echo "[toolchains] ERROR: Python 3.14 development headers are missing" >&2
  exit 1
}

if [ "$FLUTTER_SUPPORTED" = "1" ]; then
  flutter_summary="Flutter $FLUTTER_VERSION"
else
  flutter_summary="Flutter skipped (no official linux/arm64 SDK)"
fi
echo "[toolchains] complete: Go $GO_VERSION, Rust $RUST_VERSION, .NET $DOTNET_SDK_VERSION, $flutter_summary, uv $UV_VERSION, glab $GLAB_VERSION, Bright Data CLI $BRIGHTDATA_CLI_VERSION"
