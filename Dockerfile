# syntax=docker/dockerfile:1
FROM oven/bun:1.5.0-slim AS bun

# bun has no `pnpm fetch` equivalent: installing needs every workspace manifest.
# Extract them so the dependency layer changes only with dependency configuration
# and adding an app needs no COPY list.
FROM node:24.24.0-bookworm-slim AS manifests
WORKDIR /source
COPY . .
RUN mkdir /manifests && cp package.json bun.lock bunfig.toml /manifests/ \
  && for f in apps/*/package.json server/package.json shared/package.json; do \
       mkdir -p "/manifests/$(dirname "$f")" && cp "$f" "/manifests/$f"; done

FROM node:24.24.0-bookworm-slim AS development
WORKDIR /workspace
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /data /bun/cache && chown node:node /workspace /data /bun /bun/cache
USER node
COPY --from=manifests --chown=node:node /manifests/ ./
# Hardlinks stay inside this layer, so the cache adds no second copy.
RUN bun install --frozen-lockfile --cache-dir /bun/cache --backend=hardlink
COPY --chown=node:node . .

FROM development AS build
ARG BROWSER_COVERAGE=0
# Quality checks run as separate jobs in CI. Keep the runtime build independent
# of Oxlint's JS-plugin allocator (upstream issue oxc-project/oxc#20331).
RUN bun run typecheck && BROWSER_COVERAGE=$BROWSER_COVERAGE bun run build

FROM node:24.24.0-bookworm-slim AS production
ENV NODE_ENV=production
WORKDIR /workspace
COPY --from=build --chown=node:node /workspace/dist ./dist
COPY --from=build --chown=node:node /workspace/migrations ./migrations
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "dist/server/main.mjs"]
