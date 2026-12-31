#!/bin/sh
# 古四音乐 Docker 入口：把挂载的音乐库路径写成服务端可读的授权快照，再拉起 Node 服务。
set -eu

DATA_DIR="${DATA_PATH:-/data/data}"
LOG_DIR="${LOG_PATH:-/data/logs}"
mkdir -p "$DATA_DIR" "$LOG_DIR"

SNAPSHOT="${GS_ACCESSIBLE_PATHS_FILE:-/data/accessible-paths.env}"
# 服务端 server/src/library/tenant.ts 与 admin/library.ts 读取该格式（冒号分隔，热生效）
printf "TRIM_DATA_ACCESSIBLE_PATHS='%s'\n" "${GS_ACCESSIBLE_PATHS:-/media}" > "$SNAPSHOT"

if [ -z "${GS_ADMIN_PASSWORD:-}" ]; then
  echo "[gusi] WARN: GS_ADMIN_PASSWORD 未设置，管理后台登录将返回 503" >&2
fi

echo "[gusi] PORT=${PORT:-43000} BIND_IP=${BIND_IP:-0.0.0.0} ACCESSIBLE=${GS_ACCESSIBLE_PATHS:-/media}"
exec node ./index.js
