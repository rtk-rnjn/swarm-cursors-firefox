#!/usr/bin/env bash
# Build the Firefox extension directory and XPI for temporary testing or AMO submission.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
src="$root/swarm-rebuild"
version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$src/manifest.json" | head -n 1)"
stage="$root/dist/firefox"
out="$root/dist/swarm-rebuild-$version.xpi"

mkdir -p "$stage/icons"
cp "$src/manifest.json" "$stage/manifest.json"
cp "$src/background.js" "$src/swarm.js" "$src/autoplay.js" "$src/options.html" "$src/options.js" "$stage/"
cp "$src"/icons/* "$stage/icons/"
rm -f "$out"
(cd "$stage" && zip -r -X -q "$out" manifest.json background.js swarm.js autoplay.js options.html options.js icons -x '*.DS_Store')
echo "Built Firefox extension directory at $stage"
echo "Built $out"
unzip -l "$out"
