FROM rust:1.89.0-slim-bookworm AS engines
WORKDIR /source
COPY experiments/semiotic-4/ ./
RUN cargo build --release --locked -p semiotic4-static -p semiotic4-scatter -p semiotic4-network \
    && strip target/release/semiotic4-static target/release/semiotic4-scatter target/release/semiotic4-network

FROM node:22-bookworm-slim AS node-build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev --no-audit --no-fund
COPY src ./src
COPY experiments/semiotic-4/packages/browser/src/worker-policy.ts ./experiments/semiotic-4/packages/browser/src/
COPY experiments/semiotic-4/packages/communication/answer.mjs experiments/semiotic-4/packages/communication/answer-scene.mjs experiments/semiotic-4/packages/communication/bar-sum.mjs experiments/semiotic-4/packages/communication/grounding.mjs experiments/semiotic-4/packages/communication/window-threshold.mjs experiments/semiotic-4/packages/communication/field-views.mjs experiments/semiotic-4/packages/communication/interop-profile.mjs ./experiments/semiotic-4/packages/communication/
COPY experiments/semiotic-4/packages/communication/capabilities.mjs experiments/semiotic-4/packages/communication/frame-vocabulary.json experiments/semiotic-4/packages/communication/intent-vocabulary.json ./experiments/semiotic-4/packages/communication/
COPY ai ./ai
COPY spec ./spec
COPY scripts/build.mjs scripts/build-mcp.mjs scripts/check-entry-graph-size.mjs scripts/generate-ai-surface-manifest.mjs ./scripts/
COPY scripts/lib ./scripts/lib
COPY tsconfig.json tsconfig.declarations.json ./
COPY deploy/cloud-run-nightly/prepare-runtime-manifest.mjs ./deploy/cloud-run-nightly/
RUN npm run check:ai-surface-manifest && NODE_OPTIONS=--max-old-space-size=3072 npm run dist:prod && npm run build:mcp
FROM node-build AS production-deps
RUN node deploy/cloud-run-nightly/prepare-runtime-manifest.mjs \
    && npm prune --omit=dev --offline --ignore-scripts --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /app
ARG SEMIOTIC_GIT_SHA
ENV NODE_ENV=production SEMIOTIC_DEPLOYMENT_CHANNEL=v4-native SEMIOTIC_GIT_SHA=${SEMIOTIC_GIT_SHA} SEMIOTIC_STATIC_BINARY=/usr/local/bin/semiotic4-static SEMIOTIC_SCATTER_BINARY=/usr/local/bin/semiotic4-scatter SEMIOTIC_NETWORK_BINARY=/usr/local/bin/semiotic4-network
LABEL org.opencontainers.image.source="https://github.com/nteract/semiotic" org.opencontainers.image.revision="${SEMIOTIC_GIT_SHA}" org.opencontainers.image.title="Semiotic native MCP renderer"
COPY --from=engines /source/target/release/semiotic4-static /source/target/release/semiotic4-scatter /source/target/release/semiotic4-network /usr/local/bin/
COPY --from=node-build /app/package.json ./
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=node-build /app/dist ./dist
COPY --from=node-build /app/ai ./ai
COPY --from=node-build /app/spec ./spec
COPY server ./server
COPY LICENSE ./
USER node
EXPOSE 8080
CMD ["node","ai/dist/mcp-server.js","--http","--host","0.0.0.0","--port","8080","--profile","developer"]
