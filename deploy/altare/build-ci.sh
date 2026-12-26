#!/usr/bin/env bash
# Runs inside the Dockerfile's tools stage on a fresh GitHub runner.
set -euo pipefail
cd /app
if [[ "${DEPS_HIT:-}" != true || ! -x node_modules/.bin/next ]]; then
  npm ci --no-fund --no-audit
else
  # The postinstall outputs live outside the cached dependency directory.
  node scripts/copy-dice-assets.mjs
fi

node scripts/fetch-content-pack.mjs
npm run fetch-model
npm run fetch-model -- --language chinese

# Match compose.zh.yaml's smaller server bundle. Next retains both webpack's
# filesystem cache and TypeScript's incremental state in .next/cache.
npm run build -- --webpack

# Keep the runner's caches, git checkout metadata and any runtime state out
# of the image. These are the inputs read by the shared trim and runner stages.
mkdir -p /out/{.next/standalone,node_modules,models,data/content}
(
  cd .next/standalone
  # Tracing can pick up the whole checkout. Keep only the standalone runtime
  # and leave the other OSes' native bindings out of the Docker transfer.
  tar -cf - --exclude='.next/cache' \
    --exclude='node_modules/onnxruntime-node/bin/napi-v6/darwin' \
    --exclude='node_modules/onnxruntime-node/bin/napi-v6/win32' \
    --exclude='node_modules/onnxruntime-node/bin/napi-v6/linux/arm64' \
    --exclude='libonnxruntime_providers_cuda.so' \
    --exclude='libonnxruntime_providers_tensorrt.so' \
    .next node_modules server.js package.json |
    tar -xf - -C /out/.next/standalone
)
cp LICENSE /out/.next/standalone/
cp -a .next/static /out/.next/
cp -a node_modules/zod /out/node_modules/
cp -a models/embeddings /out/models/
cp -a data/content/open5e.sqlite /out/data/content/
cp -a public src scripts tsconfig.json /out/
du -sh /out/.next/standalone/.next/server .next/cache
du -sh /out
