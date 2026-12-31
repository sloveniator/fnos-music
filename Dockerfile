# 古四音乐 Web 版标准 Docker 镜像（替代飞牛 fnOS FPK 交付）
# 前置：Node >= 22.5（内置 node:sqlite），多阶段构建不依赖宿主机安装 Node。
FROM node:22-alpine AS builder
WORKDIR /build

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=optional --no-audit --no-fund

COPY server/tsconfig.json server/index.js server/config.json ./
COPY server/src ./src
RUN npm run build \
 && npm prune --omit=dev --omit=optional --no-audit --no-fund

FROM node:22-alpine AS final
WORKDIR /app

ENV NODE_ENV=production \
    PORT=43000 \
    BIND_IP=0.0.0.0 \
    DATA_PATH=/data/data \
    LOG_PATH=/data/logs \
    GS_WEB_STATIC_DIR=/app/ui/dist \
    GS_APP_STATIC_DIR=/app/ui/app \
    GS_QUOTES_FILE=/app/data/quotes.json \
    GS_APP_RELEASE_DIR=/app/apk \
    GS_ACCESSIBLE_PATHS=/media \
    GS_ACCESSIBLE_PATHS_FILE=/data/accessible-paths.env

COPY --from=builder /build/package.json /build/index.js /build/config.json ./
COPY --from=builder /build/server ./server
COPY --from=builder /build/node_modules ./node_modules
COPY ui/app ./ui/app
COPY ui/dist ./ui/dist
COPY ui/share ./ui/share
COPY data/quotes.json ./data/quotes.json
COPY release/latest.json ./apk/latest.json
COPY release/gusi-music-latest.apk ./apk/gusi-music-latest.apk
COPY docker/entrypoint.sh /usr/local/bin/gusi-entrypoint.sh

RUN chmod +x /usr/local/bin/gusi-entrypoint.sh && mkdir -p /data/data /data/logs

VOLUME ["/data"]
EXPOSE 43000

ENTRYPOINT ["/usr/local/bin/gusi-entrypoint.sh"]
