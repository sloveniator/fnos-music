// Run after building the server. Uses only fixtures and workers backed by local scripts.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test, after } = require('node:test')
const root = '../server/server/'

const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
const logs = []
replace('utils/log4js', { accessLog: { info() {}, warn(m) { logs.push(String(m)) }, error() {} } })
const { probePlayableUrl } = require(root + 'online/probe')

test('probe requires positive media evidence and rejects error payloads', async () => {
  const original = global.fetch
  const cases = [
    ['https://json.fixture.invalid/x.mp3', { status: 200, headers: { 'content-type': 'application/json' } }, false],
    ['https://html.fixture.invalid/x.mp3', { status: 200, headers: { 'content-type': 'text/html' } }, false],
    ['https://text.fixture.invalid/x.mp3', { status: 200, headers: { 'content-type': 'text/plain' } }, false],
    ['https://opaque.fixture.invalid/x.bin', { status: 200, headers: { 'content-type': 'application/octet-stream' } }, false],
    ['https://typed.fixture.invalid/x', { status: 200, headers: { 'content-type': 'audio/mpeg' } }, true],
    ['https://partial.fixture.invalid/x', { status: 206, headers: { 'content-type': 'audio/mp4' } }, true],
    ['https://named.fixture.invalid/x.mp3', { status: 200, headers: { 'content-type': 'application/octet-stream' } }, true],
    ['https://disposition.fixture.invalid/x', { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="song.m4a"' } }, true],
  ]
  try {
    for (const [url, init, expected] of cases) {
      global.fetch = async (input) => {
        assert.equal(String(input), url)
        return new Response(null, init)
      }
      assert.equal(await probePlayableUrl(url), expected, url)
    }
  } finally {
    global.fetch = original
  }
})

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-playback-'))
const sourceScript = (url) => [
  "lx.on(lx.EVENT_NAMES.request, function () { return '" + url + "' })",
  "lx.send(lx.EVENT_NAMES.inited, { sources: { kw: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] } } })",
].join('\n')
const scripts = path.join(temp, 'user-sources')
fs.mkdirSync(scripts, { recursive: true })
fs.writeFileSync(path.join(scripts, 'meta.json'), JSON.stringify({ list: [
  { id: 'fixture-a', name: 'A', enabled: true, capabilities: {}, bytes: 1, updatedAt: 1 },
  { id: 'fixture-b', name: 'B', enabled: true, capabilities: {}, bytes: 1, updatedAt: 1 },
] }))
fs.writeFileSync(path.join(scripts, 'fixture-a.js'), sourceScript('https://a.fixture.invalid/track.mp3'))
fs.writeFileSync(path.join(scripts, 'fixture-b.js'), sourceScript('https://b.fixture.invalid/track.mp3'))
global.lx = { dataPath: temp }

replace('library', { getSettings: () => ({ onlineSources: ['kw'] }) })
const builtin = []
replace('online/kw', {
  kwPlayUrl: async () => { builtin.push('built-in'); return 'https://builtin.fixture.invalid/track.mp3' },
})
replace('online/wy', {})
replace('online/mg', {})
replace('online/soda', {})
replace('online/plaza', {})
replace('online/share-link', {})
const probed = []
let accept = (url) => url.includes('b.fixture.invalid')
replace('online/probe', { probePlayableUrl: async (url) => { probed.push(url); return accept(url) } })
const { onlineResolvePlayUrl } = require(root + 'online')

test('a rejected third-party candidate does not block the next enabled source', async () => {
  probed.length = 0
  builtin.length = 0
  accept = (url) => url.includes('b.fixture.invalid')
  assert.equal(await onlineResolvePlayUrl('kw', '123'), 'https://b.fixture.invalid/track.mp3')
  assert.deepEqual(probed, ['https://a.fixture.invalid/track.mp3', 'https://b.fixture.invalid/track.mp3'])
  assert.deepEqual(builtin, [])
  assert.ok(logs.some((line) => line.includes('尝试下一个源') && line.includes('fixture-a')))
})

test('built-in adapter is used only after every third-party candidate fails', async () => {
  probed.length = 0
  builtin.length = 0
  accept = () => false
  assert.equal(await onlineResolvePlayUrl('kw', '456'), 'https://builtin.fixture.invalid/track.mp3')
  assert.deepEqual(probed, ['https://a.fixture.invalid/track.mp3', 'https://b.fixture.invalid/track.mp3'])
  assert.deepEqual(builtin, ['built-in'])
})

after(() => {
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ }
  setImmediate(() => process.exit(process.exitCode || 0))
})
