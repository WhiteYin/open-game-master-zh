# syntax=docker/dockerfile:1

# Open Game Master as a single image. Everything the app needs is baked in:
# the Next.js build, the Open5e content pack, and the embedding model.
# Only the AI services stay outside (llama.cpp, ComfyUI, Kokoro TTS, STT).
#
# Built on glibc rather than Alpine: better-sqlite3-multiple-ciphers and
# onnxruntime-node both publish glibc prebuilds, and musl would force a slow
# source compile of the first and has no build of the second at all. A
# scanner that proposes an Alpine tag is proposing an image that cannot run
# this app; OS-level fixes are taken with apt-get upgrade in both stages
# instead, which pulls the patched Debian packages at build time.

# --------------------------------------------------------------- dependencies
ARG SERVER_BUILD=compiled
FROM node:22.23.5-trixie-slim AS tools
WORKDIR /app

# Toolchain for the two native modules, in case no prebuild matches the platform.
RUN apt-get update \
  && apt-get upgrade -y \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV ONNXRUNTIME_NODE_INSTALL=skip

FROM tools AS deps
COPY package.json package-lock.json ./
# The postinstall hook runs this; copy it in before the rest of the source so
# the install layer stays cached across ordinary code changes.
COPY scripts/copy-dice-assets.mjs ./scripts/
# It reads which dice textures a look can pick from here.
COPY scripts/lib/dice-textures.mjs ./scripts/lib/
# A full install, not --ignore-scripts: better-sqlite3-multiple-ciphers and
# onnxruntime-node fetch their native binaries from an install script.
# onnxruntime-node's script would also download its CUDA and TensorRT
# providers from api.nuget.org on x64, which the build stage deletes (the app
# embeds on the CPU only), and a timed-out download fails the whole install
# (seen in CI, .github/workflows/linux-smoke.yml).
# Its CPU binding ships in the package and is not affected.
RUN npm ci

# --------------------------------------------------------------------- build
FROM deps AS compiled
WORKDIR /app

COPY . .

# 3D dice textures and sounds. The postinstall hook already ran in the deps
# stage; rerunning is cheap and keeps this independent of the COPY order.
RUN node scripts/copy-dice-assets.mjs

# Bake the content pack (spells, monsters, items, feats, subclasses) and the
# embedding model, so a running container never needs the internet to
# answer a rules lookup or a semantic story recall. The pack comes from this
# version's GitHub release asset; only an unreleased build rebuilds it from
# api.open5e.com, which goes down often enough to have failed a publish.
RUN node scripts/fetch-content-pack.mjs
# The default model is always baked. A table that plays in another language
# can bake its model too with --build-arg EMBEDDING_MODEL=... (and
# EMBEDDING_DTYPE), so its containers never download it; the runtime
# EMBEDDING_MODEL setting still picks which one is used.
ARG EMBEDDING_MODEL=
ARG EMBEDDING_DTYPE=
RUN env -u EMBEDDING_MODEL -u EMBEDDING_DTYPE npm run fetch-model \
  && if [ -n "$EMBEDDING_MODEL" ]; then npm run fetch-model; fi

ENV NEXT_TELEMETRY_DISABLED=1
# The build context has no .git, so the commit this image is made from is
# passed in for the About dialog (next.config.ts). The published image gets
# it from its workflow; a local build may pass
# --build-arg ODM_BUILD_COMMIT=$(git rev-parse HEAD), and without it the
# dialog shows the release number alone.
ARG ODM_BUILD_COMMIT=
ARG ODM_BUILD_DESCRIBE=
ARG OGM_LOW_MEMORY_BUILD=0
RUN export DOCKER_BUILD=1 RAYON_NUM_THREADS=2 NODE_OPTIONS=--max-old-space-size=5120 ODM_BUILD_COMMIT ODM_BUILD_DESCRIBE OGM_LOW_MEMORY_BUILD; \
    if [ "$OGM_LOW_MEMORY_BUILD" = 1 ]; then npm run build -- --webpack; else npm run build; fi

# The Linux runner compiles with the same Node release. Only selected outputs
# enter the named context. Ordinary Compose builds use the compiled stage.
FROM node:22.23.5-trixie-slim AS prebuilt
WORKDIR /app
COPY --from=ci-output / /app/

FROM ${SERVER_BUILD} AS build
# Trim the standalone bundle here, not in the runner stage: deleting a file in a
# later layer does not reclaim the bytes the earlier COPY already wrote.
#
# onnxruntime-node ships every platform plus the CUDA and TensorRT execution
# providers (~400MB), and this app only ever embeds on CPU. Only the Linux
# binding for the CPU this image is built on stays: the one next.config.ts
# traces, chosen by process.arch here too (x64 on the published amd64 image,
# arm64 for an image built on an arm64 host, issue #39). The GPU providers
# exist only in the x64 build, so on arm64 that line finds nothing. The build
# stops here if the binding is missing, before the runner stage embeds with it.
# File tracing also copies what the server reads from the tree itself: the
# bundled world packs, which bring most of src/lib along. The runner stage
# copies src/ and public/ whole, so a traced copy would only sit a second
# time in the layer below; it goes here. Run-time state (data/, models/, the
# uploads) is kept out of the trace where its paths are built, and stays on
# this list as a guard with the docs older builds swept in; the runner
# re-adds what is needed at paths a volume cannot hide.
RUN cd .next/standalone \
  && keep="node_modules/onnxruntime-node/bin/napi-v6/linux/$(node -p process.arch)" \
  && test -f "$keep/onnxruntime_binding.node" \
     || { echo "No onnxruntime-node binding at $keep for this build platform" >&2; exit 1; } \
  && for dir in node_modules/onnxruntime-node/bin/napi-v6/*/*; do \
       [ "$dir" = "$keep" ] || rm -rf "$dir"; \
     done \
  && rm -f  "$keep/libonnxruntime_providers_cuda.so" \
            "$keep/libonnxruntime_providers_tensorrt.so" \
  && rm -rf data models docs public src package-lock.json tsconfig.tsbuildinfo \
            README.md CLAUDE.md AGENTS.md eslint.config.mjs postcss.config.mjs

# Stage each payload with its parent directories. RUN in the final image
# would also record unrelated changes to /etc from the build container.
# COPY --link below publishes only this tree, with stable directory times.
RUN set -eu; \
    for name in public models content src scripts; do \
      dest="/layers/$name/app"; \
      mkdir -p "$dest"; \
      case "$name" in \
        models) mkdir "$dest/models"; cp -a models/embeddings "$dest/models/"; \
                touch -r models/embeddings "$dest/models" ;; \
        content) mkdir "$dest/content"; cp -a data/content/open5e.sqlite "$dest/content/"; \
                 touch -r data/content/open5e.sqlite "$dest/content" ;; \
        *) cp -a "$name" "$dest/" ;; \
      esac; \
      chown -R node:node "$dest/$name"; \
      touch -r "$dest/$name" "$dest"; \
    done

# -------------------------------------------------------------------- runner
FROM node:22.23.5-trixie-slim AS runtime-base
WORKDIR /app

# The patched Debian packages, as in the deps stage, plus the system CA
# store: Node carries its own roots, so ODM never needed it, but an agent
# program installed into this image (Codex is a native binary) fails every
# HTTPS request without it, the device-code sign-in first (issue #132).
RUN apt-get update \
  && apt-get upgrade -y \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Agent programs to bake into the image, as npm package names separated by
# spaces: "@openai/codex", "@anthropic-ai/claude-code", "@opencode/cli"
# (opencode 2; "opencode-ai" is 1.x, which ODM does not drive). Empty by
# default. A program installed here is found and run by the server
# (src/lib/harness/status.ts); its sign-in lives in /home/node, which
# docker-compose.yml keeps on a volume. See docs/agent-harness.md.
ARG AGENT_PROGRAMS=""
RUN if [ -n "$AGENT_PROGRAMS" ]; then npm install -g $AGENT_PROGRAMS && npm cache clean --force; fi

FROM runtime-base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3005 \
    CONTENT_DB_PATH=/app/content/open5e.sqlite

# The key the published image signs its calls to the project's tunnel
# broker with (src/lib/broker-signature.ts), passed by the release workflow
# from a repository secret and good for the voice relay alone. An image
# built from a clone has none: its voice runs on STUN, or on the broker
# named in ODM_ICE_BROKER_URL. It is an ARG and an ENV on purpose, though
# Docker warns about both: every copy of the image has to carry it, so it
# is a label on the build, not a secret kept from whoever pulls it.
ARG ODM_BROKER_KEY=""
ENV ODM_BROKER_KEY=$ODM_BROKER_KEY

# Every COPY sets ownership inline. A trailing `chown -R /app` would rewrite
# every file into a second 250MB layer instead.
#
# The standalone bundle carries its own trimmed node_modules plus server.js.
COPY --from=build --chown=node:node /app/.next/standalone ./
# Standalone bundles Zod into the routes. Maintenance scripts instead import
# the schemas directly from src and need the package at its usual path.
COPY --from=build --chown=node:node /app/node_modules/zod ./node_modules/zod
COPY --from=build --chown=node:node /app/.next/static ./.next/static

COPY --link --from=build /layers/public/ /

# The embedding cache directory is hard-coded to <cwd>/models/embeddings in
# src/lib/embeddings.ts, so it has to live here and must not be a mount point.
COPY --link --from=build /layers/models/ /

# The content pack lives outside /app/data so the data volume cannot hide it.
COPY --link --from=build /layers/content/ /

# Source and scripts, so maintenance commands work through `docker compose exec`
# (make-admin.mjs and backfill-embeddings.mjs import TypeScript from src/).
COPY --link --from=build /layers/src/ /
COPY --link --from=build /layers/scripts/ /
COPY --from=build --chown=node:node /app/tsconfig.json ./tsconfig.json

# Runtime state. Creating these before any volume is attached is what seeds a
# fresh named volume with ownership the unprivileged user can write to.
# models/speech holds the built-in speech recognition model the admin
# downloads (src/lib/stt-builtin.ts); on a volume it survives an update.
RUN mkdir -p data public/uploads public/generated public/generated-audio logs models/speech \
  && sed -i 's/\r$//' scripts/docker-entrypoint.sh \
  && chmod +x scripts/docker-entrypoint.sh \
  && chown node:node data public/uploads public/generated public/generated-audio logs models models/speech

USER node

# Embed once with only what this image ships, as the user that runs it. The
# standalone tracer once dropped the embedding runtime's JavaScript (see
# next.config.ts) and nothing failed: every container quietly fell back to
# keyword search. A missing module now fails the build here instead. The
# default model is already baked, so nothing is downloaded.
RUN node scripts/fetch-embedding-model.mjs

EXPOSE 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3005)+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
CMD ["node", "server.js"]

# Only CI splits the large generated server chunks out of the main context.
# The resulting paths must match the standalone tree byte-for-byte.
FROM runner AS ci-runner
# Linked layers cannot look up names in the parent image's /etc/passwd.
COPY --link --from=ci-chunks --chown=1000:1000 /0/ /app/.next/server/chunks/
COPY --link --from=ci-chunks --chown=1000:1000 /1/ /app/.next/server/chunks/
COPY --link --from=ci-chunks --chown=1000:1000 /2/ /app/.next/server/chunks/
COPY --link --from=ci-chunks --chown=1000:1000 /3/ /app/.next/server/chunks/
RUN --mount=type=bind,from=ci-chunks,source=/SHA256SUMS,target=/tmp/SHA256SUMS \
    test "$(id -u):$(id -g)" = 1000:1000 \
    && cd .next/server/chunks && sha256sum --quiet -c /tmp/SHA256SUMS

# Local builds already contain every chunk in the original standalone tree.
FROM runner AS standalone
