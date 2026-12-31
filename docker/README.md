# 古四音乐 Web 版 Docker 部署（群晖 DSM）

替代飞牛 fnOS 的 FPK 交付：标准 `Dockerfile` 多阶段构建，Node 22（>=22.5，内置 `node:sqlite`），
同一套服务端 + Web 消费者端（`ui/app`）+ 管理后台（`ui/dist`）+ 分享页（`ui/share`），
沿用服务端已有的 `GS_*` 环境变量，无需飞牛 `TRIM_*` 与 `app.sock` 网关。

## 构建与运行

```bash
# 本地构建镜像
docker build -t gusi-music:1.0.44 .

# 群晖上：把项目目录放到 /volume1/docker/music，准备持久化与音乐库目录
mkdir -p /volume1/docker/music/{data,logs}
echo "GS_ADMIN_PASSWORD=$(openssl rand -hex 12)" > /volume1/docker/music/.env
chmod 600 /volume1/docker/music/.env

cd /volume1/docker/music
docker compose up -d
```

## 端口与目录

| 项目 | 值 |
|---|---|
| HTTP 端口 | `43000`（同步 TCP 与 Web 同端口） |
| Web 消费者端 | `http://<群晖IP>:43000/` |
| 管理后台 | `http://<群晖IP>:43000/admin/` |
| 持久化数据 | `/volume1/docker/music` → `/data`（`data/data` 数据库、`data/logs` 日志、`accessible-paths.env` 授权快照） |
| 音乐库 | `/volume5/music` → `/media:ro` |
| 安卓客户端包 | `release/gusi-music-latest.apk` + `release/latest.json` → `/app/apk`（由 `GS_APP_RELEASE_DIR` 指定） |

## 安卓客户端分发

镜像内置最新签名 APK 与版本清单，提供两个免登录接口，网页端下载按钮与 APP 自动更新共用同一来源：

| 接口 | 说明 |
| --- | --- |
| `GET /api/app/latest` | 版本清单：`versionCode`、`versionName`、`size`、`sha256`、`notes`、`apkUrl` |
| `GET /api/app/download` | APK 流式下载（支持 `Range` 与 ETag，`Content-Type: application/vnd.android.package-archive`） |

每次发布新版 APK 后运行 `android-native/tools/build-release-signed.bat` 自动更新 `release/` 两个文件，再重建镜像。

## 与飞牛 FPK 的差异

- 不再需要 `server/offline/node-linux-x64.tar.gz` 捆绑运行时；由 `node:22-alpine` 镜像提供。
- 不再依赖 `GS_HTTP_UNIX_SOCKET` / `GS_PUBLIC_BASE_PATH`（`GS_PUBLIC_BASE_PATH` 留空，页面绝对 URL 不带网关前缀）。
- `GS_ACCESSIBLE_PATHS_FILE` 由 `docker/entrypoint.sh` 根据 `GS_ACCESSIBLE_PATHS` 自动生成，曲库扫描的「系统授权目录」实时可读。
- 飞牛 FPK 打包器 `packaging/build-fpk.js` 保留不动，方便已有飞牛安装继续维护。

## 验收

```bash
curl -fsS -o /dev/null -w "HOME=%{http_code}\n" http://127.0.0.1:43000/
curl -fsS -o /dev/null -w "ADMIN=%{http_code}\n" http://127.0.0.1:43000/admin/
curl -fsS -o /dev/null -w "ASSET=%{http_code}\n" http://127.0.0.1:43000/assets/gushi-motion.js
```
