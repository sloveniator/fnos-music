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

test('probe accepts MP4-container audio for m4a-declared sources, rejects it for others', async () => {
  // 根因回归：汽水纯音频流走 v5-*.douyinvod.com，上游标 video/mp4 且路径无扩展名。
  // 未声明容器时拒绝（避免视频误判）；按源声明 audioExt='m4a' 时放行（与中转层修正对称）。
  const original = global.fetch
  const cases = [
    // [url, init, audioExt, expected]
    ['https://v5-luna.douyinvod.com/6980237991172933634', { status: 200, headers: { 'content-type': 'video/mp4' } }, undefined, false],
    ['https://v5-luna.douyinvod.com/6980237991172933634', { status: 200, headers: { 'content-type': 'video/mp4' } }, 'm4a', true],
    ['https://v5-ex-luna.douyinvod.com/6939533147440744484', { status: 206, headers: { 'content-type': 'video/mp4' } }, 'm4a', true],
    ['https://v5-luna.douyinvod.com/123456', { status: 200, headers: { 'content-type': 'application/mp4' } }, 'm4a', true],
    // 非 m4a 源即便声明也不放行 video/mp4（防止其它源误判）
    ['https://cdn.fixture.invalid/clip', { status: 200, headers: { 'content-type': 'video/mp4' } }, 'mp3', false],
    // 错误载荷即便声明 m4a 也必须拒绝（HTML/JSON 假音频）
    ['https://v5-luna.douyinvod.com/698', { status: 200, headers: { 'content-type': 'text/html' } }, 'm4a', false],
    ['https://v5-luna.douyinvod.com/698', { status: 200, headers: { 'content-type': 'application/json' } }, 'm4a', false],
    ['https://v5-luna.douyinvod.com/698', { status: 404, headers: { 'content-type': 'video/mp4' } }, 'm4a', false],
  ]
  try {
    for (const [url, init, audioExt, expected] of cases) {
      global.fetch = async (input) => {
        assert.equal(String(input), url)
        return new Response(null, init)
      }
      assert.equal(await probePlayableUrl(url, undefined, 5000, audioExt), expected, `${url} audioExt=${audioExt}`)
    }
  } finally {
    global.fetch = original
  }
})

test('probe skips an exhausted budget and aborts a stalled fetch', async (t) => {
  const fetch = t.mock.method(global, 'fetch', async (_url, { signal }) => {
    const hold = setTimeout(() => {}, 1000)
    try {
      return await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    } finally { clearTimeout(hold) }
  })
  assert.equal(await probePlayableUrl('https://stall.fixture.invalid/track.mp3', undefined, 0), false)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(await probePlayableUrl('https://stall.fixture.invalid/track.mp3', undefined, 25), false)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true)
})

test('a failed track does not suppress a playable track on the same host', async (t) => {
  const fetch = t.mock.method(global, 'fetch', async (input) => {
    return String(input).endsWith('/missing.mp3')
      ? new Response(null, { status: 404 })
      : new Response(null, { status: 206, headers: { 'content-type': 'audio/mpeg' } })
  })
  assert.equal(await probePlayableUrl('https://shared.fixture.invalid/missing.mp3'), false)
  assert.equal(await probePlayableUrl('https://shared.fixture.invalid/available.mp3'), true)
  assert.equal(fetch.mock.callCount(), 2)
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

let enabledSources = ['kw']
replace('library', { getSettings: () => ({ onlineSources: enabledSources }) })
const builtin = []
replace('online/kw', {
  kwPlayUrl: async () => { builtin.push('built-in'); return 'https://builtin.fixture.invalid/track.mp3' },
})
replace('online/wy', {})
replace('online/mg', {})
replace('online/soda', { SODA_AUDIO_EXT: 'm4a' }) // 保留真实常量，否则 REGISTRY 的 audioExt 变 undefined
replace('online/plaza', {})
replace('online/share-link', {})
const probed = []
const probedExt = []
let accept = (url) => url.includes('b.fixture.invalid')
replace('online/probe', { probePlayableUrl: async (url, _ref, _budget, audioExt) => { probed.push(url); probedExt.push(audioExt ?? null); return accept(url) } })
const { onlineResolvePlayUrl } = require(root + 'online')

test('a rejected third-party candidate does not block the next enabled source', async () => {
  probed.length = 0
  builtin.length = 0
  accept = (url) => url.includes('b.fixture.invalid')
  // 显式注入 iterate（无 race）→ 走兼容串行路径，验证"第 2 个候选救场"的语义。
  // 生产默认走并发竞速（race），该语义由 verify-source-race.cjs 覆盖。
  const deps = {
    builtin: async () => { builtin.push('built-in'); return 'https://builtin.fixture.invalid/track.mp3' },
    iterate: async function* () {
      yield { url: 'https://a.fixture.invalid/track.mp3', via: 'fixture-a', ms: 1 }
      yield { url: 'https://b.fixture.invalid/track.mp3', via: 'fixture-b', ms: 1 }
    },
    probe: async (url, _ref, _budget, audioExt) => { probed.push(url); probedExt.push(audioExt ?? null); return accept(url) },
    referer: 'http://www.kuwo.cn/',
  }
  assert.equal(await onlineResolvePlayUrl('kw', '123', deps), 'https://b.fixture.invalid/track.mp3')
  const thirdPartyProbes = probed.filter((url) => !url.includes('builtin.fixture.invalid'))
  assert.deepEqual(thirdPartyProbes, ['https://a.fixture.invalid/track.mp3', 'https://b.fixture.invalid/track.mp3'])
  assert.deepEqual(builtin, ['built-in'])
  assert.ok(logs.some((line) => line.includes('尝试下一个源') && line.includes('fixture-a')))
})

test('built-in adapter wins when every third-party candidate fails', async () => {
  probed.length = 0
  builtin.length = 0
  accept = (url) => url.includes('builtin.fixture.invalid')
  assert.equal(await onlineResolvePlayUrl('kw', '456'), 'https://builtin.fixture.invalid/track.mp3')
  assert.deepEqual(builtin, ['built-in'])
})

test('onlineResolvePlayUrl passes the source-declared audioExt into every probe', async () => {
  // 集成回归：汽水源必须把 m4a 传给探活层，否则 video/mp4 会被误判→ FM 跳过。
  const prevSources = enabledSources
  enabledSources = ['kw', 'soda'] // 该测试环境用在线源开关；FM 运行时源栈独立，此处仅为覆盖 soda 路径
  try {
    probed.length = 0
    probedExt.length = 0
    accept = (url) => url.includes('builtin.fixture.invalid')
    // 显式 deps：只验证 source 声明的 audioExt 被传进 probe，避免依赖 REGISTRY 的 builtin/iterate
    const deps = {
      builtin: async () => 'https://builtin.fixture.invalid/track.mp3',
      iterate: async function* () { /* 无第三方候选 */ },
      probe: async (url, _ref, _budget, audioExt) => { probed.push(url); probedExt.push(audioExt ?? null); return accept(url) },
    }
    assert.equal(await onlineResolvePlayUrl('soda', '6980237991172933634', deps), 'https://builtin.fixture.invalid/track.mp3')
    assert.ok(probed.length >= 1, '探活至少被调用一次')
    assert.ok(probedExt.every((x) => x === 'm4a'), `汽水源每次探活都应带 m4a，实得 ${JSON.stringify(probedExt)}`)
    // 非 m4a 源（kw）不应携带 m4a
    probedExt.length = 0
    await onlineResolvePlayUrl('kw', '999', deps)
    assert.ok(probedExt.every((x) => x !== 'm4a'), `kw 源不应带 m4a，实得 ${JSON.stringify(probedExt)}`)
  } finally {
    enabledSources = prevSources
  }
})

const delay = (ms) => new Promise((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.() })

test('a stalled third-party source does not delay a playable built-in track', async () => {
  const started = Date.now()
  const url = await onlineResolvePlayUrl('kw', 'race-builtin', {
    builtin: async () => { await delay(40); return 'https://builtin.race/track.mp3' },
    iterate: async function* () {
      await delay(1200)
      yield { url: 'https://third.race/track.mp3', via: 'slow', ms: 0 }
    },
    probe: async (u) => u.includes('builtin.race'),
    referer: '',
    budgetMs: 5000,
    log: () => {},
  })
  const elapsed = Date.now() - started
  assert.equal(url, 'https://builtin.race/track.mp3')
  assert.ok(elapsed < 600, `built-in should win quickly, took ${elapsed}ms`)
})

test('a fast third-party candidate still wins over a slow built-in adapter', async () => {
  const started = Date.now()
  const url = await onlineResolvePlayUrl('kw', 'race-third', {
    builtin: async () => { await delay(1200); return 'https://builtin.race/track.mp3' },
    iterate: async function* () { yield { url: 'https://third.race/track.mp3', via: 'fast', ms: 10 } },
    probe: async (u) => u.includes('third.race'),
    referer: '',
    budgetMs: 5000,
    log: () => {},
  })
  const elapsed = Date.now() - started
  assert.equal(url, 'https://third.race/track.mp3')
  assert.ok(elapsed < 600, `third-party should still win when fast, took ${elapsed}ms`)
})

test('resolution fails only after both lanes are exhausted', async () => {
  await assert.rejects(() => onlineResolvePlayUrl('kw', 'race-fail', {
    builtin: async () => 'https://builtin.race/track.mp3',
    iterate: async function* () { yield { url: 'https://third.race/track.mp3', via: 'bad', ms: 1 } },
    probe: async () => false,
    referer: '',
    budgetMs: 5000,
    log: () => {},
  }), /没有可用播放直链/)
})

after(() => {
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ }
  setImmediate(() => process.exit(process.exitCode || 0))
})
