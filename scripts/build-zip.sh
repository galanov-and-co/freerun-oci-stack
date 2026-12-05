#!/bin/sh
# Builds the stack's release asset: dist/gco-runners-oci-stack.zip, the files Resource Manager applies, and
# dist/gco-runners-oci-stack.zip.sha256 beside it (cicd.md §4). Every release uses this one asset name, so gco runners'
# deploy link can name the newest release through `releases/latest/download/gco-runners-oci-stack.zip`.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
dist="$root/dist"
name=gco-runners-oci-stack.zip
mkdir -p "$dist"
tmp="$dist/$name.tmp"
[ ! -e "$tmp" ] || mv "$tmp" "$dist/.stale-$$"
cd "$root"
zip -X -D -q "$tmp" main.tf variables.tf outputs.tf schema.yaml modules/report/main.tf modules/report/variables.tf \
  modules/report/outputs.tf
mv "$tmp" "$dist/$name"
(cd "$dist" && sha256sum "$name" 2>/dev/null || shasum -a 256 "$name") >"$dist/$name.sha256"
echo "built $dist/$name"
cat "$dist/$name.sha256"
