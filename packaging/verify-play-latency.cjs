// 播放延迟与 FM 降级根治回归（2026-12-24 第二十阶段）
//   根因1 同一 (source,rid) 每次播放都重走内置解析 + 多脚本竞速 + 5s 候选探活 → 解析缓存
//   根因2 竞速对长期失效脚本一视同仁，每个坏端点占满 5s 探活超时 → 连续失败熔断
//   根因3 FM 单次 sodaSearch 失败即缓存 30 分钟降级酷我 → 重试 + 失败态短 TTL 快速恢复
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
replace('library', { getSettings: () => ({ onlineSources: ['kw', 'soda'] }) })
replace('online/plaza', {})
replace('online/share-link', {})
replace('online/vip-resolve', { resolveVipPlayUrl: async () => null })

const probeCalls = []
const probeAccept = (url) => url.includes('good.fixture.invalid') || url.includes('builtin.fixture.invalid')
replace('online/probe', {
  probePlayableUrl: async (url) => { probeCalls.push(url); return probeAccept(url) },
})

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-latency-'))
const sourceScript = (url) => [
  "lx.on(lx.EVENT_NAMES.request, function () { return '" + url + "' })",
  "lx.send(lx.EVENT_NAMES.inited, { sources: { kw: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] } } })",
].join('\n')
const scripts = path.join(temp, 'user-sources')
fs.mkdirSync(scripts, { recursive: true })
fs.writeFileSync(path.join(scripts, 'meta.json'), JSON.stringify({ list: [
  { id: 'fixture-bad', name: 'Bad', enabled: true, capabilities: {}, bytes: 1, updatedAt: 1 },
  { id: 'fixture-good', name: 'Good', enabled: true, capabilities: {}, bytes: 1, updatedAt: 1 },
] }))
fs.writeFileSync(path.join(scripts, 'fixture-bad.js'), sourceScript('https://bad.fixture.invalid/track.mp3'))
fs.writeFileSync(path.join(scripts, 'fixture-good.js'), sourceScript('https://good.fixture.invalid/track.mp3'))
global.lx = { dataPath: temp }

const builtinCalls = []
const fmState = { sodaSearchCalls: 0, failFirst: 0 }
const sodaSearch = async (_kw, _page, size) => {
  fmState.sodaSearchCalls++
  if (fmState.sodaSearchCalls <= fmState.failFirst) throw new Error('transient soda failure')
  return {
    list: Array.from({ length: size }, (_, i) => ({ id: 's' + i, name: 'Soda ' + i, singer: 'S', source: 'soda', rid: 's' + i })),
    total: 100, size,
  }
}
const kwSearch = async (_kw, _page, size) => ({
  list: Array.from({ length: size }, (_, i) => ({ id: 'k' + i, name: 'KW ' + i, singer: 'K', source: 'kw', rid: 'k' + i })),
  total: 100, size,
})
replace('online/kw', {
  kwPlayUrl: async () => { builtinCalls.push('kw'); return 'https://builtin.fixture.invalid/track.mp3' },
  kwSearch,
  kwSearchPlaylists: async () => ({ list: [], total: 0, size: 10 }),
  kwPlaylistDetail: async () => ({ list: [] }),
})
replace('online/wy', {})
replace('online/mg', {})
replace('online/kg', {})
replace('online/soda', {
  SODA_AUDIO_EXT: 'm4a',
  sodaSearch,
  sodaSearchPlaylists: async () => ({ list: [], total: 0, size: 10 }),
  sodaPlaylistDetail: async () => ({ list: [] }),
  sodaFeedModes: async () => [],
  sodaDiscoverMixPlaylists: async () => [],
})

const { onlineResolvePlayUrl, onlineInvalidatePlayUrl, onlineClearPlayUrlCache } = require(root + 'online')
const { raceUserSourceUrls, userSourceCircuitState, clearUserSourceCircuit } = require(root + 'online/user-source')

const depsFor = (cache) => ({
  builtin: async () => { builtinCalls.push('builtin'); return 'https://builtin.fixture.invalid/track.mp3' },
  iterate: async function* () { yield { url: 'https://builtin.fixture.invalid/track.mp3', via: 'fixture', ms: 1 } },
  race: async () => null,
  vipFallback: async () => null,
  probe: async (url) => { probeCalls.push(url); return probeAccept(url) },
  referer: 'http://www.kuwo.cn/',
  cache,
})

test('same track resolves from cache on replay without re-probing', async () => {
  onlineClearPlayUrlCache()
  probeCalls.length = 0
  builtinCalls.length = 0
  const d = depsFor(true)
  const first = await onlineResolvePlayUrl('kw', 'cached-1', d)
  assert.equal(first, 'https://builtin.fixture.invalid/track.mp3')
  assert.equal(probeCalls.length, 1)
  assert.equal(builtinCalls.length, 1)
  const second = await onlineResolvePlayUrl('kw', 'cached-1', d)
  assert.equal(second, first)
  assert.equal(probeCalls.length, 1, 'cache hit must skip probe')
  assert.equal(builtinCalls.length, 1, 'cache hit must skip builtin resolve')
})

test('upstream rejection invalidates cached url and forces a fresh resolve', async () => {
  onlineClearPlayUrlCache()
  probeCalls.length = 0
  const d = depsFor(true)
  const first = await onlineResolvePlayUrl('kw', 'cached-2', d)
  assert.equal(first, 'https://builtin.fixture.invalid/track.mp3')
  assert.equal(probeCalls.length, 1)
  onlineInvalidatePlayUrl('kw', 'cached-2')
  await onlineResolvePlayUrl('kw', 'cached-2', d)
  assert.equal(probeCalls.length, 2, 'invalidated url must be re-resolved and re-probed')
})

// ---------------- FM 探活重试与快速恢复 ----------------
const { fmNext, fmClearSourceProbe, fmClearPoolCache, fmClearChannelCache } = require(root + 'online/fm')

const resetFm = (failFirst) => {
  fmState.sodaSearchCalls = 0
  fmState.failFirst = failFirst
  fmClearSourceProbe()
  fmClearPoolCache()
  fmClearChannelCache()
}

test('FM tolerates transient soda search failures via retries instead of downgrading to kw', async () => {
  resetFm(2) // 前 2 次失败，第 3 次成功
  const r = await fmNext('scene_mode_emo', [], 5)
  assert.ok(fmState.sodaSearchCalls >= 3, 'probe must have retried past the 2 transient failures')
  assert.ok(r.list.length > 0)
  assert.ok(r.list.every((x) => x.source === 'soda'), 'transient failures must not downgrade to kw')
})

test('FM falls back to kw when all retries fail, then recovers to soda after fail TTL', async () => {
  resetFm(99) // 全部失败 → 降级酷我
  const down = await fmNext('scene_mode_emo', [], 5)
  assert.equal(fmState.sodaSearchCalls, 3)
  assert.ok(down.list.every((x) => x.source === 'kw'))
  // 不手动清探活缓存，仅把上游恢复并推进时间越过 3 分钟失败态 TTL
  const realNow = Date.now
  let fakeNow = realNow()
  Date.now = () => fakeNow
  try {
    fmState.sodaSearchCalls = 0
    fmState.failFirst = 0
    fakeNow += 3 * 60 * 1000 + 1000
    const up = await fmNext('scene_mode_emo', [], 5)
    assert.ok(fmState.sodaSearchCalls >= 1, 'must re-probe soda after fail TTL')
    assert.ok(up.list.every((x) => x.source === 'soda'), 'must recover to soda automatically')
  } finally {
    Date.now = realNow
  }
})

// ---------------- 第三方脚本连续失败熔断 ----------------
test('a script whose urls repeatedly fail probing is tripped and skipped on later resolves', async () => {
  clearUserSourceCircuit()
  probeCalls.length = 0
  for (let i = 0; i < 3; i++) {
    const r = await raceUserSourceUrls('kw', 'circuit-' + i)
    assert.equal(r.via, 'fixture-good')
  }
  const badProbes = probeCalls.filter((u) => u.includes('bad.fixture.invalid')).length
  assert.equal(badProbes, 3)
  const st = userSourceCircuitState()
  assert.ok(st['fixture-bad'] && st['fixture-bad'].until > Date.now(), 'bad script must be tripped')
  probeCalls.length = 0
  const r4 = await raceUserSourceUrls('kw', 'circuit-4')
  assert.equal(r4.via, 'fixture-good')
  assert.equal(probeCalls.filter((u) => u.includes('bad.fixture.invalid')).length, 0, 'tripped script must be skipped')
  assert.equal(probeCalls.filter((u) => u.includes('good.fixture.invalid')).length, 1)
  clearUserSourceCircuit()
})

after(() => {
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ }
  setImmediate(() => process.exit(process.exitCode || 0))
})
