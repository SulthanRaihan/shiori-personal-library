# Shiori: satu container berisi web (hasil vite build) + API (Node 24, SQLite bawaan).
# Base image dan baris pertama sama dengan Arise, jadi di server lapisan ini sudah ter-cache.
FROM node:24-bookworm-slim AS base
ENV CI=1 NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.23.0 && apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm exec vite build

FROM base AS run
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY server ./server
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown -R node:node /data
USER node
ENV DATA_DIR=/data PORT=8080 NODE_ENV=production
EXPOSE 8080
ENTRYPOINT ["tini", "--"]
CMD ["node", "server/index.ts"]
