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

# Keep type-checking on. The normal Next build uses Turbopack's disk cache.
npm run build

# Keep the runner's caches, git checkout metadata and any runtime state out
# of the image. These are the inputs read by the shared trim and runner stages.
mkdir -p /out/{.next,node_modules,models,data/content}
cp -a .next/standalone .next/static /out/.next/
cp -a node_modules/zod /out/node_modules/
cp -a models/embeddings /out/models/
cp -a data/content/open5e.sqlite /out/data/content/
cp -a public src scripts tsconfig.json /out/
