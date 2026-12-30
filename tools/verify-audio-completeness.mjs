// 本地 HTTP 夹具回归：验证网页端直链探活能区分试听/截断片段与整曲，并优先选择完整源。
// 不依赖外网，不下载第三方音频；夹具为脚本生成的固定频率 PCM WAV。
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.env.TS_NODE_PROJECT = path.join(root, 'server/tsconfig.json')
require(path.join(root, 'server/node_modules/ts-node/register/transpile-only'))
require(path.join(root, 'server/node_modules/tsconfig-paths/register'))
const { probePlayableUrlDetail, pickBestAudioCandidate } = require(path.join(root, 'server/src/online/probe.ts'))

/** 生成固定时长（秒）的单声道 8kHz 8bit PCM WAV 夹具。 */
function wav(seconds) {
  const rate = 8000
  const samples = Math.round(rate * seconds)
  const buf = Buffer.alloc(44 + samples)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + samples, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate, 28)
  buf.writeUInt16LE(1, 32)
  buf.writeUInt16LE(8, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(samples, 40)
  for (let i = 0; i < samples; i++) buf[44 + i] = 128 + Math.round(40 * Math.sin(i / 20))
  return buf
}

const expectedSec = 12
const shortClip = wav(4)   // ≈32KB，4s 试听片段
const wholeTrack = wav(12) // ≈96KB，12s 整曲；12s * 6000B/s = 72KB < 96KB
const server = http.createServer((req, res) => {
  const body = req.url === '/preview.wav' ? shortClip : wholeTrack
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '')
  if (range) {
    const start = Number(range[1])
    const end = Math.min(Number(range[2]), body.length - 1)
    const part = body.subarray(start, end + 1)
    res.writeHead(206, {
      'Content-Type': 'audio/wav',
      'Content-Range': `bytes ${start}-${end}/${body.length}`,
      'Content-Length': String(part.length),
    })
    res.end(part)
  } else {
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': String(body.length) })
    res.end(body)
  }
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const base = `http://127.0.0.1:${port}`
const expectedDurationMs = expectedSec * 1000

try {
  const preview = await probePlayableUrlDetail(`${base}/preview.wav`, '', 2000, '', expectedDurationMs)
  const whole = await probePlayableUrlDetail(`${base}/whole.wav`, '', 2000, '', expectedDurationMs)
  const best = pickBestAudioCandidate(
    [{ url: `${base}/preview.wav`, ...preview }, { url: `${base}/whole.wav`, ...whole }],
    (c) => c.totalBytes,
    (c) => c.state,
  )

  const checks = [
    ['片段可播', preview.ok === true],
    ['片段总字节来自 Content-Range', preview.totalBytes === shortClip.length],
    ['片段判定为 incomplete', preview.state === 'incomplete' && preview.complete === false],
    ['整曲可播', whole.ok === true],
    ['整曲总字节正确', whole.totalBytes === wholeTrack.length],
    ['整曲判定为 complete', whole.state === 'complete' && whole.complete === true],
    ['候选择优选中整曲', best?.url === `${base}/whole.wav`],
  ]
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
  console.log(`DETAIL preview=${preview.state}/${preview.totalBytes}B whole=${whole.state}/${whole.totalBytes}B`)
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1
} finally {
  server.close()
}
