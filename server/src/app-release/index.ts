// ---------------------------------------------------------------------------
// 安卓客户端分发（免登录公开接口）
//   GET /api/app/latest    版本清单，供网页端下载按钮与 APP 自动识别新版本
//   GET /api/app/download  签名 APK 流式下载（支持 Range 与条件缓存）
//
// 文件来源：GS_APP_RELEASE_DIR（Docker 内 /app/apk），由 release/latest.json 描述。
// 文件名只接受 latest.json 白名单中的相对文件名，禁止路径穿越与任意磁盘读取。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

export interface AppReleaseInfo {
  versionCode: number
  versionName: string
  fileName: string
  downloadName: string
  size: number
  sha256: string
  notes: string
  apkUrl: string
  updatedAt: number
}

const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/i
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
}

const releaseDir = (): string => process.env.GS_APP_RELEASE_DIR || path.join(process.cwd(), 'release')

const json = (res: http.ServerResponse, status: number, body: unknown): void => {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Content-Length': Buffer.byteLength(data),
  })
  res.end(data)
}

/** 读取并校验版本清单；文件缺失或非法返回 null。 */
export const readReleaseInfo = (): AppReleaseInfo | null => {
  const dir = releaseDir()
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, 'latest.json'), 'utf8')) as Record<string, unknown>
  } catch { return null }
  const versionCode = Number(raw.versionCode)
  const versionName = String(raw.versionName ?? '').trim()
  const fileName = String(raw.fileName ?? '').trim()
  if (!Number.isSafeInteger(versionCode) || versionCode <= 0 || !versionName || !SAFE_FILE.test(fileName)) return null
  const target = path.join(dir, fileName)
  let st: fs.Stats
  try { st = fs.statSync(target) }
  catch { return null }
  if (!st.isFile()) return null
  const size = Number(raw.size) > 0 ? Number(raw.size) : st.size
  return {
    versionCode,
    versionName,
    fileName,
    downloadName: `gusi-music-local-${versionName}-release.apk`,
    size: st.size,
    sha256: String(raw.sha256 ?? '').toLowerCase(),
    notes: String(raw.notes ?? ''),
    apkUrl: '/api/app/download',
    updatedAt: Number(raw.updatedAt) || Math.floor(st.mtimeMs),
  }
}

const serveApk = (req: http.IncomingMessage, res: http.ServerResponse, info: AppReleaseInfo): void => {
  const target = path.join(releaseDir(), info.fileName)
  const etag = '"' + info.size.toString(16) + '-' + Math.floor(info.updatedAt).toString(16) + '"'
  const base: Record<string, string> = {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': `attachment; filename="${info.downloadName}"`,
    'Cache-Control': 'no-cache',
    ETag: etag,
    'Accept-Ranges': 'bytes',
    'X-App-Version-Code': String(info.versionCode),
    'X-App-Version-Name': info.versionName,
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ...SECURITY_HEADERS, ETag: etag, 'Cache-Control': 'no-cache' })
    res.end()
    return
  }
  const range = req.headers.range
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!m) {
      res.writeHead(416, { ...base, 'Content-Range': `bytes */${info.size}` })
      res.end()
      return
    }
    let start = m[1] ? Number(m[1]) : 0
    let end = m[2] ? Number(m[2]) : info.size - 1
    if (!m[1] && m[2]) start = Math.max(0, info.size - Number(m[2]))
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= info.size) {
      res.writeHead(416, { ...base, 'Content-Range': `bytes */${info.size}` })
      res.end()
      return
    }
    end = Math.min(end, info.size - 1)
    res.writeHead(206, {
      ...base,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
      'Content-Length': String(end - start + 1),
    })
    fs.createReadStream(target, { start, end }).pipe(res)
    return
  }
  res.writeHead(200, { ...base, 'Content-Length': String(info.size) })
  fs.createReadStream(target).pipe(res)
}

/** 返回 true 表示已由本处理器响应。 */
export const handleAppReleaseRequest = (req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean => {
  const p = url.pathname.replace(/\/+$/, '') || '/'
  const method = req.method ?? 'GET'
  if (p !== '/api/app/latest' && p !== '/api/app/download') return false
  if (method !== 'GET' && method !== 'HEAD') {
    json(res, 405, { error: 'method not allowed' })
    return true
  }
  const info = readReleaseInfo()
  if (!info) {
    json(res, 404, { error: '安卓客户端尚未发布' })
    return true
  }
  if (p === '/api/app/latest') {
    json(res, 200, info)
    return true
  }
  serveApk(req, res, info)
  return true
}
