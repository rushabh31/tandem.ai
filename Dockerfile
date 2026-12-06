# syntax=docker/dockerfile:1
# Tandem: one container serving the API, the static frontend, calendar sync and the scheduler.

# ---- build: install production dependencies (better-sqlite3 is native; build tools only live here) ----
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---- runtime ----
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    SECRETS_DIR=/secrets \
    WEB_DIR=/app/web \
    TZ=UTC
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY server/package.json server/package-lock.json ./
COPY server/src ./src
COPY server/scripts ./scripts
COPY web ./web
# uid/gid 1000 is the "node" user of the base image.
# Files copied from a network share can arrive owner-only; make the app readable by uid 1000.
RUN chmod -R a+rX /app && mkdir -p /data /secrets && chown 1000:1000 /data /secrets
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "src/index.js"]
