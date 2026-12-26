#!/usr/bin/env bash
# Runs in an isolated archive of the commit on a fresh Linux runner.
set -euo pipefail
out=${1:?A fresh output directory is required}
[[ "$out" = /* && ! -e "$out" ]]
if [[ "${DEPS_HIT:-}" != true || ! -x node_modules/.bin/next ]]; then
  npm ci --no-fund --no-audit
else
  # The postinstall outputs live outside the cached dependency directory.
  node scripts/copy-dice-assets.mjs
fi

node scripts/fetch-content-pack.mjs
npm run fetch-model
npm run fetch-model -- --language chinese

# Use Next's native incremental compiler and retain its type checks.
npm run build -- --turbopack

# Shared native files are traced once for the entire standalone image.
runtime=.next/standalone/node_modules
test -f "$runtime/better-sqlite3-multiple-ciphers/build/Release/better_sqlite3.node"
test -x "$runtime/mediasoup/worker/out/Release/mediasoup-worker"
test -f "$runtime/onnxruntime-node/bin/napi-v6/linux/x64/onnxruntime_binding.node"
test -d "$runtime/@jsquash"
test -d "$runtime/wasm-feature-detect"

# Keep the runner's caches, git checkout metadata and any runtime state out
# of the image. These are the inputs read by the shared trim and runner stages.
mkdir -p "$out"/{.next/standalone,node_modules,models,data/content}
(
  cd .next/standalone
  # Tracing can pick up the whole checkout. Keep only the standalone runtime
  # and leave the other OSes' native bindings out of the Docker transfer.
  # Next has already copied the traced files. The per-route inventories
  # themselves are build metadata and can repeat hundreds of MB of paths.
  tar -cf - --exclude='.next/cache' --exclude='*.nft.json' \
    --exclude='node_modules/onnxruntime-node/bin/napi-v6/darwin' \
    --exclude='node_modules/onnxruntime-node/bin/napi-v6/win32' \
    --exclude='node_modules/onnxruntime-node/bin/napi-v6/linux/arm64' \
    --exclude='libonnxruntime_providers_cuda.so' \
    --exclude='libonnxruntime_providers_tensorrt.so' \
    .next node_modules server.js package.json |
    tar -xf - -C "$out/.next/standalone"
)
cp LICENSE "$out/.next/standalone/"
cp -a .next/static "$out/.next/"
cp -a node_modules/zod "$out/node_modules/"
cp -a models/embeddings "$out/models/"
cp -a data/content/open5e.sqlite "$out/data/content/"
cp -a public src scripts tsconfig.json "$out/"

# The server chunks alone can exceed a GiB. Move them on the same filesystem
# into four independent layers so Docker can compress and push them in parallel.
# Keep paths relative to chunks/ and verify the reassembled files in the image.
parts="$out-chunks"
mkdir "$parts"
mkdir "$parts"/{0,1,2,3}
(
  cd "$out/.next/standalone/.next/server/chunks"
  find . -type f -print0 | sort -z | xargs -0 -r sha256sum --binary > "$parts/SHA256SUMS"
  test -s "$parts/SHA256SUMS"
  node --input-type=module - "$parts" <<'JS'
import { mkdirSync, readFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
const parts = process.argv[2]
for (const line of readFileSync(join(parts, 'SHA256SUMS'), 'utf8').trimEnd().split('\n')) {
  if (!/^[0-9a-f]{64} \*\.\//.test(line)) throw new Error('Unexpected chunk path')
  const relative = line.slice(66)
  const bucket = parseInt(line[0], 16) % 4
  const target = join(parts, String(bucket), relative)
  mkdirSync(dirname(target), { recursive: true })
  renameSync(relative, target)
}
JS
)

# GHCR identifies layers by bytes including timestamps. Preserve the previous
# timestamp only when the whole payload is identical, including file modes.
# Changed public assets must get a fresh Last-Modified time.
stamps="$PWD/.next/cache/altare-layers"
mkdir -p "$stamps"
for layer in public models/embeddings data/content src scripts; do
  state="$stamps/${layer//\//-}"
  digest=$(tar -C "$out" --sort=name --mtime=@0 --owner=0 --group=0 -cf - "$layer" | sha256sum | cut -d' ' -f1)
  if [[ -f "$state" ]] && read -r previous stamp < "$state" && [[ "$digest" == "$previous" && "$stamp" =~ ^[0-9]+$ ]]; then
    echo "Reusing timestamps for $layer"
  else
    stamp=$(date +%s)
    echo "$digest $stamp" > "$state"
  fi
  find "$out/$layer" -exec touch -h -d "@$stamp" {} +
done
du -sh "$out/.next/standalone/.next/server" .next/cache
du -sh "$out" "$parts"/[0-3]
