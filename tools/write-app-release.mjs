// 生成网页端与 APP 自动更新共用的版本清单 release/latest.json
// 用法：node tools/write-app-release.mjs <apk路径> <versionCode> <versionName> [更新说明]
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const [apkPath, codeArg, versionName, notes] = process.argv.slice(2)
const versionCode = Number(codeArg)
if (!apkPath || !Number.isSafeInteger(versionCode) || versionCode <= 0 || !versionName) {
  console.error('usage: node write-app-release.mjs <apk> <versionCode> <versionName> [notes]')
  process.exit(1)
}
const buf = fs.readFileSync(apkPath)
const info = {
  versionCode,
  versionName,
  fileName: path.basename(apkPath),
  size: buf.length,
  sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  notes: notes || '网页端客户端下载与 APP 自动更新',
  updatedAt: Date.now(),
}
const target = path.join(path.dirname(apkPath), 'latest.json')
fs.writeFileSync(target, JSON.stringify(info, null, 2) + '\n', 'utf8')
console.log(`RELEASE_MANIFEST=${target} versionCode=${versionCode} versionName=${versionName} size=${info.size} sha256=${info.sha256}`)
