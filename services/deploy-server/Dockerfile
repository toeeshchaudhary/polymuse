# polymuse-deploy: one container that builds and runs Polymuse apps.
# Build context is the repository root (it needs packages/runtime).
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY --from=oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun
COPY . .
RUN bun install --frozen-lockfile
RUN bun run --filter @polymuse/deploy-server build

FROM node:22-bookworm-slim

# Node (base), Python, and the small tools app builds reach for.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-pip python3-venv \
      git ca-certificates curl unzip \
 && rm -rf /var/lib/apt/lists/*

# Graftcode Gateway, so module-backed deploys work without a network round trip.
ARG TARGETARCH
RUN set -eux; \
    arch="$([ "$TARGETARCH" = "arm64" ] && echo arm64 || echo amd64)"; \
    mkdir -p /opt/gg; \
    curl -fsSL "https://github.com/grft-dev/graftcode-gateway/releases/latest/download/gg_linux_${arch}.tar.gz" \
      | tar -xz -C /opt/gg; \
    find /opt/gg -name gg -type f -exec chmod +x {} \;
ENV POLYMUSE_GG=/opt/gg PATH="/opt/gg:/opt/gg/bin:${PATH}"

WORKDIR /app
# esbuild is the one runtime dependency of the bundle (modules are compiled with it).
RUN npm install --no-save --no-audit --no-fund esbuild@0.28.2
COPY --from=build /repo/services/deploy-server/dist ./dist
ENV NODE_ENV=production DATA_DIR=/data PORT=8787
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "dist/index.js"]
