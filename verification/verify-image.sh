#!/usr/bin/env bash
set -euo pipefail
sha="${1:?source commit required}"
repo=YusufKenanTurak/limak-cekilis-verification
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$GITHUB_REPOSITORY" == "$repo" ]]
for file in image.oci.tar manifest.json; do
  gh attestation verify "$file" --repo "$repo" --signer-workflow "$repo/.github/workflows/publish.yml" --source-digest "$sha" --source-ref refs/heads/main --deny-self-hosted-runners
done
skopeo inspect --raw oci-archive:image.oci.tar > checked-manifest
cmp checked-manifest manifest.json
skopeo copy oci-archive:image.oci.tar docker-daemon:limak-verified:run

