# syntax=docker/dockerfile:1
# bun has no `pnpm fetch` equivalent: installing needs every workspace manifest.
# Extract them so the dependency layer changes only with dependency configuration
# and adding an app needs no COPY list.
FROM oven/bun:1.5.0-slim AS manifests
WORKDIR /source
COPY . .
RUN mkdir /manifests && cp package.json bun.lock bunfig.toml /manifests/ \
  && for f in apps/*/package.json server/package.json shared/package.json; do \
       mkdir -p "/manifests/$(dirname "$f")" && cp "$f" "/manifests/$f"; done

FROM oven/bun:1.5.0-slim AS development
WORKDIR /workspace
RUN mkdir -p /data /bun/cache && chown bun:bun /workspace /data /bun /bun/cache
USER bun
COPY --from=manifests --chown=bun:bun /manifests/ ./
# Hardlinks stay inside this layer, so the cache adds no second copy.
RUN bun install --frozen-lockfile --cache-dir /bun/cache --backend=hardlink
COPY --chown=bun:bun . .

FROM development AS build
ARG BROWSER_COVERAGE=0
# Lint, formatting and tests run as separate jobs in CI.
RUN bun run typecheck && BROWSER_COVERAGE=$BROWSER_COVERAGE bun run build && mkdir -p /tmp/data

# The executable links only glibc; Bun bundles its CA certificates and ICU time
# zones, so the image needs no shell, OpenSSL or tzdata. Distroless has no shell to
# create /data, so it is copied empty. uid 1000 matches earlier images' data volumes.
FROM gcr.io/distroless/base-nossl-debian13:nonroot@sha256:a6d287ece9070d33e24682f426e24c95f3ee30ca5a5ffc0826d6be87aba0441b AS production
ENV NODE_ENV=production
WORKDIR /workspace
COPY --from=build --chown=1000:1000 /workspace/dist ./dist
COPY --from=build --chown=1000:1000 /workspace/migrations ./migrations
COPY --from=build --chown=1000:1000 /tmp/data /data
USER 1000:1000
EXPOSE 3000
CMD ["dist/server/server"]
