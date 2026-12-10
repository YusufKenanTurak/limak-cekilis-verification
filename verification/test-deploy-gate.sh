#!/usr/bin/env bash
# Exercise the same pre-deployment entry point with a failed attestation check.
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
cd "$scratch"
cat > gh <<'SH'
#!/bin/sh
exit 1
SH
cat > skopeo <<'SH'
#!/bin/sh
touch unexpected-image-operation
exit 0
SH
chmod +x gh skopeo
export PATH="$scratch:$PATH" GITHUB_REPOSITORY=YusufKenanTurak/limak-cekilis-verification
if bash "$root/verify-image.sh" 0000000000000000000000000000000000000000; then exit 1; fi
test ! -e unexpected-image-operation
