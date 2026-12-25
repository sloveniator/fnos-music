// Run after building the server. Starts an isolated local server with a self-generated WAV fixture.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const { once } = require('node:events')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { test, before, after } = require('node:test')

const repo = path.resolve(__dirname, '..')
const user = 'range-fixture'
const password = 'local-fixture-password'
const sampleRate = 8000
const seconds = 2
const dataBytes = sampleRate * seconds * 2
const fixture = Buffer.alloc(44 + dataBytes)
fixture.write('RIFF', 0, 'ascii')
fixture.writeUInt32LE(36 + dataBytes, 4)
fixture.write('WAVEfmt ', 8, 'ascii')
fixture.writeUInt32LE(16, 16)
fixture.writeUInt16LE(1, 20)
fixture.writeUInt16LE(1, 22)
fixture.writeUInt32LE(sampleRate, 24)
fixture.writeUInt32LE(sampleRate * 2, 28)
fixture.writeUInt16LE(2, 32)
fixture.writeUInt16LE(16, 34)
fixture.write('data', 36, 'ascii')
fixture.writeUInt32LE(dataBytes, 40)
for (let i = 0; i < sampleRate * seconds; i++) {
  fixture.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / sampleRate) * 12000), 44 + i * 2)
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const getFreePort = () => new Promise((resolve, reject) => {
  const server = net.createServer()
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const value = server.address().port
    server.close(() => resolve(value))
  })
})

let temp = ''
let port = 0
let child
let token = ''
let trackId = ''
let streamUrl = ''
let serverOutput = ''

const baseUrl = () => `http://127.0.0.1:${port}`
const api = (pathname, { method = 'GET', body } = {}) => fetch(baseUrl() + pathname, {
  method,
  headers: {
    ...(token ? { 'x-web-token': token } : {}),
    ...(body ? { 'content-type': 'application/json' } : {}),
  },
  body: body ? JSON.stringify(body) : undefined,
})
const media = (range) => fetch(streamUrl, { headers: { 'x-web-token': token, ...(range ? { Range: range } : {}) } })

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-media-range-'))
  const dataDir = path.join(temp, 'data')
  const libraryDir = path.join(dataDir, 'library', user)
  const logDir = path.join(temp, 'logs')
  const configPath = path.join(temp, 'config.json')
  fs.mkdirSync(libraryDir, { recursive: true })
  fs.mkdirSync(logDir, { recursive: true })
  fs.writeFileSync(path.join(libraryDir, 'p2-fixture.wav'), fixture)
  fs.writeFileSync(configPath, JSON.stringify({ users: [{ name: user, password }] }))

  port = await getFreePort()
  const env = {
    ...process.env,
    PORT: String(port), BIND_IP: '127.0.0.1',
    DATA_PATH: dataDir, LOG_PATH: logDir, CONFIG_PATH: configPath,
    GS_ADMIN_PASSWORD: 'fixture-admin-password',
    GS_WEB_STATIC_DIR: path.join(repo, 'ui', 'dist'),
    GS_APP_STATIC_DIR: path.join(repo, 'ui', 'app'),
    NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
  }
  for (const key of Object.keys(env)) if (key.startsWith('LX_USER_')) delete env[key]
  child = spawn(process.execPath, [path.join(repo, 'server', 'server', 'index.js')], {
    cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const capture = (chunk) => { serverOutput = (serverOutput + chunk.toString()).slice(-20000) }
  child.stdout.on('data', capture)
  child.stderr.on('data', capture)

  let ready = false
  for (let i = 0; i < 150; i++) {
    if (child.exitCode != null) throw new Error('server exited early: ' + serverOutput)
    try {
      const r = await fetch(baseUrl() + '/web/login-state', { signal: AbortSignal.timeout(1000) })
      if (r.ok) { ready = true; break }
    } catch { /* not ready */ }
    await sleep(100)
  }
  assert.ok(ready, 'server did not become ready: ' + serverOutput)

  const login = await fetch(baseUrl() + '/web/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: user, password }),
  })
  if (login.status != 200) throw new Error(`login failed: ${login.status} ${await login.text()}`)
  token = (await login.json()).data.token
  assert.ok(token, 'login returned no token')

  const setDir = await api('/web/api/downloads/dir', { method: 'POST', body: { dir: libraryDir } })
  if (setDir.status != 200) throw new Error(`set directory failed: ${setDir.status} ${await setDir.text()}`)

  let stats
  for (let i = 0; i < 150; i++) {
    const r = await api('/web/api/stats')
    assert.equal(r.status, 200)
    const payload = await r.json()
    assert.equal(payload.code, 0, payload.msg || 'stats failed')
    stats = payload.data
    if (stats.tracks > 0 && stats.scan && !stats.scan.scanning) break
    await sleep(100)
  }
  assert.ok(stats && stats.tracks > 0, 'fixture was not indexed: ' + JSON.stringify(stats))

  const tracksRes = await api('/web/api/tracks?q=' + encodeURIComponent('p2-fixture'))
  assert.equal(tracksRes.status, 200)
  const tracks = (await tracksRes.json()).data.tracks
  assert.equal(tracks.length, 1, 'fixture track missing')
  trackId = tracks[0].id
  streamUrl = baseUrl() + '/web/media/stream/' + encodeURIComponent(trackId)
})

after(async () => {
  if (child && child.exitCode == null) {
    child.kill('SIGTERM')
    await Promise.race([new Promise(resolve => child.once('exit', resolve)), sleep(2000)])
    if (child.exitCode == null) child.kill('SIGKILL')
  }
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ }
})

test('admin entry serves a visible login and accepts a local admin session', async () => {
  const landing = await fetch(baseUrl() + '/admin/')
  assert.equal(landing.status, 200)
  const html = await landing.text()
  assert.match(html, /<div id="login" class="login">/)
  assert.match(html, /<div id="shell" class="shell" hidden>/)
  for (const asset of ['admin.js', 'admin.css']) {
    const response = await fetch(new URL('assets/' + asset, landing.url))
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /javascript|text\/css/)
    await response.arrayBuffer()
  }
  const status = (token) => fetch(baseUrl() + '/admin/api/status', { headers: { 'x-admin-token': token } })
  assert.equal((await status('expired-fixture')).status, 401)
  const login = await fetch(baseUrl() + '/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'fixture-admin-password' }),
  })
  assert.equal(login.status, 200)
  const auth = await login.json()
  assert.ok(auth.token)
  const response = await status(auth.token)
  assert.equal(response.status, 200)
  assert.equal(typeof (await response.json()).serverName, 'string')
})

test('online relay returns chunked audio and keeps upstream Range responses', async (t) => {
  const { pipeHttpStream } = require('../server/server/utils/httpPipe')
  const start = async (handler) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { server.close(); server.closeAllConnections() })
    return `http://127.0.0.1:${server.address().port}`
  }
  const upstream = await start((req, res) => {
    if (req.url === '/audio-with-length') {
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': String(fixture.length) })
      res.end(fixture)
    } else if (req.url === '/no-destination') {
      res.writeHead(302)
      res.end()
    } else if (req.headers.range === 'bytes=999999-') {
      res.writeHead(416, { 'content-range': `bytes */${fixture.length}` })
      res.end()
    } else if (req.headers.range === 'bytes=0-43') {
      res.writeHead(206, { 'content-type': 'audio/wav', 'content-range': `bytes 0-43/${fixture.length}`, 'content-length': '44' })
      res.end(fixture.subarray(0, 44))
    } else {
      res.setHeader('content-type', 'audio/wav')
      res.write(fixture.subarray(0, 44))
      res.end(fixture.subarray(44))
    }
  })
  const relay = await start((req, res) => pipeHttpStream(req, res, upstream + req.url))
  await t.test('out-of-range online audio keeps the upper-bound header', async () => {
    const response = await fetch(relay, { headers: { range: 'bytes=999999-' } })
    assert.equal(response.status, 416)
    assert.equal((await response.arrayBuffer()).byteLength, 0)
    assert.equal(response.headers.get('content-range'), `bytes */${fixture.length}`)
  })
  await t.test('valid HEAD keeps audio metadata without a body', async () => {
    const response = await fetch(relay + '/audio-with-length', { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'audio/wav')
    assert.equal(response.headers.get('content-length'), String(fixture.length))
    assert.equal((await response.arrayBuffer()).byteLength, 0)
  })
  await t.test('HEAD and GET agree on an unresolved upstream redirect', async () => {
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(relay + '/no-destination', { method, redirect: 'manual' })
      const body = await response.text()
      assert.equal(response.status, 502, method)
      if (method === 'HEAD') assert.equal(body, '')
    }
  })
  const whole = await fetch(relay)
  assert.equal(whole.status, 200)
  assert.equal(whole.headers.get('content-length'), null)
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), fixture)
  const part = await fetch(relay, { headers: { range: 'bytes=0-43' } })
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), `bytes 0-43/${fixture.length}`)
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), fixture.subarray(0, 44))
})

test('full media request returns the generated WAV unchanged', async () => {
  const res = await media()
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'audio/wav')
  assert.equal(res.headers.get('accept-ranges'), 'bytes')
  assert.equal(res.headers.get('content-length'), String(fixture.length))
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), fixture)
})

test('bounded and suffix ranges return 206 with matching bytes', async () => {
  const bounded = await media('bytes=1000-1999')
  assert.equal(bounded.status, 206)
  assert.equal(bounded.headers.get('accept-ranges'), 'bytes')
  assert.equal(bounded.headers.get('content-range'), `bytes 1000-1999/${fixture.length}`)
  assert.equal(bounded.headers.get('content-length'), '1000')
  assert.deepEqual(Buffer.from(await bounded.arrayBuffer()), fixture.subarray(1000, 2000))

  const suffix = await media('bytes=-500')
  assert.equal(suffix.status, 206)
  assert.equal(suffix.headers.get('content-range'), `bytes ${fixture.length - 500}-${fixture.length - 1}/${fixture.length}`)
  assert.equal(suffix.headers.get('content-length'), '500')
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), fixture.subarray(fixture.length - 500))
})

test('out-of-bounds range returns 416 without a body', async () => {
  const res = await media('bytes=999999-1000000')
  assert.equal(res.status, 416)
  assert.equal(res.headers.get('content-range'), `bytes */${fixture.length}`)
  assert.equal((await res.arrayBuffer()).byteLength, 0)
})
