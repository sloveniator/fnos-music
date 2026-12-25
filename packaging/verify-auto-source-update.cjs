// 回归：音乐源自动更新调度器（确定性隔离测试）
//   被测对象：auto-update.ts 的 runAutoUpdate 调度逻辑——打分 / 筛选 / 启用 / 兜底 / 状态落盘。
//   2026-12-22 修复：原测试直接跑真实外网（拉仓库 + 19 个脚本真实探活，36s），
//   断言「至少保留 1 个可用源」实际断言的是外部源此刻恰好有可播直链——这不是调度器的
//   职责，外网/源状态一变就失败。本版用可控 mock 隔离网络依赖，只验证调度器逻辑本身。
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const root = '../server/server/'

// 与 auto-update.ts 的 PROBE_TARGETS 顺序/权重一致（6 平台，wy VIP 权重 3）
const PROBE_TARGETS = [
  ['kw', '211513640'],
  ['wy', '186719'],
  ['wy', '3379208273'], // VIP 权重 3
  ['kg', 'b3a52a7a958bf0aed0ebfba2e9a818b7'],
  ['tx', '0039MnYb0qxYhV'],
  ['mg', '3790007'],
  ['soda', '7687832534810069034'],
]

// ---------- 可复位的内存 mock（替代外网仓库 / 脚本 worker / 探活） ----------
let sources = new Map()          // id -> { id, name, enabled, bytes }
let scriptReturns = new Map()    // `${id}|${source}|${rid}` -> url
let remoteList = []              // 远端清单 key 列表
let initialEnabled = new Set()   // 模拟「用户已启用」的源
let capabilities = null          // id -> capabilities；null 表示老脚本（未声明，测全部）
let probeCalls = []              // 记录探活参数（referer / audioExt）
let invokeCalls = []             // 记录 musicInfo 参数

const resetMocks = () => {
  sources = new Map()
  scriptReturns = new Map()
  remoteList = []
  initialEnabled = new Set()
  capabilities = null
  probeCalls = []
  invokeCalls = []
}

/** 给某源配置「可解析出可播直链」的目标索引；probe mock 认 https://good/ 前缀为可播 */
const grant = (id, targetIndexes) => {
  for (const i of targetIndexes) {
    const [source, rid] = PROBE_TARGETS[i]
    scriptReturns.set(`${id}|${source}|${rid}`, `https://good/${id}-${source}-${rid}.mp3`)
  }
}

const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}

// mock 必须在 require auto-update 之前安装（它 require 时就绑定了这三个模块的引用）
replace('online/source-registry.js', {
  listRemoteSources: async () => ({
    list: remoteList.map((key) => ({ key, name: key, version: '1', bytes: 100 })),
    cached: false,
    registries: [],
  }),
  applyRemoteSources: async (keys) => keys.map((key) => {
    sources.set(key, { id: key, name: key, enabled: initialEnabled.has(key), bytes: 100 })
    return { key, action: 'install', name: key }
  }),
})

replace('online/user-source.js', {
  listUserSources: () => [...sources.values()].map((m) => ({
    ...m,
    capabilities: capabilities ? (capabilities[m.id] || {}) : undefined,
  })),
  deleteUserSource: (id) => sources.delete(id),
  setUserSourceEnabled: async (id, enabled) => {
    const m = sources.get(id)
    if (m) m.enabled = !!enabled
    return m ? { ...m } : undefined
  },
  invokeUserSource: async (id, source, _action, params) => {
    const info = params && params.musicInfo
    const rid = info && info.id
    invokeCalls.push({ id, source, info })
    const url = scriptReturns.get(`${id}|${source}|${rid}`)
    return url ? { ok: true, data: url } : { ok: false }
  },
  shutdownUserSources: () => {},
  // 与服务端 buildMusicInfo 同契约（供测评构造真实曲目 musicInfo）
  buildMusicInfo: (source, id, extra = {}) => ({
    source, id,
    hash: extra.hash || id,
    songmid: extra.songmid || id,
    songId: id, rid: id,
    albumId: extra.albumId,
    name: extra.name || '', singer: extra.singer || '', album: extra.album || '',
    interval: extra.interval || 0, pic: extra.pic || '',
    meta: { songId: id, ...(extra.meta || {}) },
  }),
})

replace('online/soda.js', {
  SODA_REFERER: 'https://www.douyin.com/',
  SODA_AUDIO_EXT: 'm4a',
})

replace('online/probe.js', {
  probePlayableUrl: async (url, referer, _budgetMs, audioExt) => {
    probeCalls.push({ url, referer, audioExt })
    return String(url).startsWith('https://good/')
  },
})

/** 每个用例独立 dataDir + 重新 require，隔离 auto-update 的模块级 state 单例 */
const loadAuto = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-autoup-'))
  global.lx = { dataPath: dir, userPath: path.join(dir, 'users') }
  const id = require.resolve(root + 'online/auto-update.js')
  delete require.cache[id]
  return require(root + 'online/auto-update.js')
}

// ---------- 用例 1：正常打分 → 选前 6 启用 → 死源删除 → 状态落盘 ----------
test('自动更新：按分数选前 6 启用、删除 0 分源、状态落盘', async () => {
  resetMocks()
  remoteList = ['src-1', 'src-2', 'src-3', 'src-4', 'src-5', 'src-6', 'src-7', 'src-8']
  grant('src-1', [0, 1, 2])  // 5 分
  grant('src-2', [2])        // 3 分
  grant('src-3', [0, 1])     // 2 分
  grant('src-4', [0])        // 1 分
  grant('src-5', [1])        // 1 分
  grant('src-6', [2])        // 3 分
  grant('src-7', [0])        // 1 分（分 > 0 但排名 6 名开外）
  // src-8 全灭（0 分）

  const auto = loadAuto()
  const r = await auto.runAutoUpdate()

  assert.equal(r.ok, true)
  assert.equal(r.result.imported, 8)
  assert.equal(r.result.kept.length, 6, '最多启用 6 个')
  assert.equal(r.result.kept[0], 'src-1', '最高分排首位')
  assert.deepEqual(r.result.removed, ['src-8'], '0 分源被删')
  assert.equal(sources.has('src-8'), false)
  assert.equal(sources.get('src-7').enabled, false, '分 > 0 但排名外：保留但禁用')
  for (const id of r.result.kept) assert.equal(sources.get(id).enabled, true, `${id} 应启用`)
  const st = auto.getAutoUpdateState()
  assert.ok(st.lastSuccessAt > 0, 'lastSuccessAt 应落盘')
  assert.equal(typeof st.enabled, 'boolean')
})

// ---------- 用例 2：全灭兜底（本次失败的真实场景） ----------
test('自动更新：探活全灭时不删源、不改动已有启用状态', async () => {
  resetMocks()
  remoteList = ['src-a', 'src-b']
  initialEnabled = new Set(['src-a']) // 模拟用户已启用的源
  // 不 grant 任何解析结果 → invokeUserSource 全失败 → 全灭

  const auto = loadAuto()
  const r = await auto.runAutoUpdate()

  assert.equal(r.ok, true, '全灭不应判为失败')
  assert.deepEqual(r.result.kept, [])
  assert.deepEqual(r.result.removed, [], '全灭不删源')
  assert.equal(sources.size, 2, '两源都保留')
  assert.equal(sources.get('src-a').enabled, true, '已有启用态不被改动')
  assert.equal(sources.get('src-b').enabled, false)
})

// ---------- 用例 3：清单为空 ----------
test('自动更新：远端清单为空时本轮跳过（ok:false）', async () => {
  resetMocks()
  remoteList = []
  const auto = loadAuto()
  const r = await auto.runAutoUpdate()
  assert.equal(r.ok, false)
  assert.match(r.error, /清单为空/)
})

// ---------- 用例 4：关停开关（保留原用例语义） ----------
test('自动更新：可关停 / 状态可读', () => {
  const auto = loadAuto()
  assert.equal(auto.setAutoUpdateEnabled(false).enabled, false)
  assert.equal(auto.setAutoUpdateEnabled(true).enabled, true)
})

// ---------- 用例 5（第十五阶段）：测评目标覆盖 6 平台且带真实元数据 ----------
test('自动更新：测评目标覆盖 kw/wy/kg/tx/mg/soda 且使用真实曲目 musicInfo', async () => {
  resetMocks()
  remoteList = ['src-real']
  grant('src-real', [0, 1, 2, 3, 4, 5, 6])

  const auto = loadAuto()
  const r = await auto.runAutoUpdate()
  assert.equal(r.ok, true)
  assert.equal(invokeCalls.length, 7, '7 个目标（6 平台 + wy VIP）都应被测评')

  const bySource = Object.fromEntries(invokeCalls.map((c) => [c.source, c.info]))
  assert.deepEqual(Object.keys(bySource).sort(), ['kg', 'kw', 'mg', 'soda', 'tx', 'wy'])
  // 酷狗必须是真实 32 位 hash，不是数字 rid；QQ 必须是真实 songmid
  assert.equal(bySource.kg.hash, 'b3a52a7a958bf0aed0ebfba2e9a818b7')
  assert.match(bySource.kg.hash, /^[0-9a-f]{32}$/)
  assert.equal(bySource.tx.songmid, '0039MnYb0qxYhV')
  assert.equal(bySource.tx.meta.qq.songid, '97773')
  assert.equal(bySource.kw.name, '晴天')
  assert.equal(bySource.soda.interval, 140616)
  // 所有目标都带真实歌名/歌手，而非旧实现的空元数据
  for (const c of invokeCalls) {
    assert.ok(c.info.name && c.info.singer, `${c.source} 必须带真实歌名/歌手`)
    assert.ok(c.info.interval > 0, `${c.source} 必须带真实时长`)
  }
})

// ---------- 用例 6：探活参数与播放侧对齐（referer / audioExt） ----------
test('自动更新：探活传与播放侧一致的 referer 与 audioExt', async () => {
  resetMocks()
  remoteList = ['src-ref']
  grant('src-ref', [0, 6])

  const auto = loadAuto()
  await auto.runAutoUpdate()
  assert.equal(probeCalls.length, 2)
  const kwCall = probeCalls.find((c) => c.referer === 'http://www.kuwo.cn/')
  const sodaCall = probeCalls.find((c) => c.audioExt === 'm4a')
  assert.ok(kwCall, '非汽水源沿用酷我 Referer（与 index.ts:onlineStreamReferer 一致）')
  assert.equal(kwCall.audioExt, 'mp3')
  assert.ok(sodaCall, '汽水源必须传 audioExt=m4a（否则 video/mp4 被误拒）')
  assert.match(sodaCall.referer, /douyin\.com/, '汽水 Referer 必须是抖音域名')
})

// ---------- 用例 7：按 capabilities 只测声明支持的平台 ----------
test('自动更新：按脚本声明的 capabilities 过滤测评目标', async () => {
  resetMocks()
  remoteList = ['wy-only', 'all-cap']
  grant('wy-only', [1, 2, 3, 4, 5, 6])
  grant('all-cap', [0, 1, 2, 3, 4, 5, 6])
  capabilities = {
    'wy-only': { wy: ['musicUrl'] },
    'all-cap': { kw: ['musicUrl'], wy: ['musicUrl'], kg: ['musicUrl'], tx: ['musicUrl'], mg: ['musicUrl'], soda: ['musicUrl'] },
  }

  const auto = loadAuto()
  const r = await auto.runAutoUpdate()
  assert.equal(r.ok, true)
  const wyOnlyCalls = invokeCalls.filter((c) => c.id === 'wy-only')
  assert.equal(wyOnlyCalls.length, 2, '只声明 wy 的脚本只测 2 个 wy 目标')
  assert.ok(wyOnlyCalls.every((c) => c.source === 'wy'))
  const allCalls = invokeCalls.filter((c) => c.id === 'all-cap')
  assert.equal(allCalls.length, 7, '声明全平台的脚本测全部 7 个目标')
})

// ---------- 用例 8（第十六阶段）：状态时间线可观测（nextRunAt / running / lastDurationMs） ----------
test('自动更新：状态暴露下次运行时间、运行中标记与单轮耗时', async () => {
  resetMocks()
  remoteList = ['src-timeline']
  grant('src-timeline', [0])

  const auto = loadAuto()
  const st0 = auto.getAutoUpdateState()
  assert.equal(st0.running, false, '未运行时 running 为 false')

  const r = await auto.runAutoUpdate()
  assert.equal(r.ok, true)
  const st1 = auto.getAutoUpdateState()
  assert.equal(st1.running, false, '一轮结束后 running 归位 false')
  assert.equal(typeof st1.lastDurationMs, 'number', '记录单轮耗时')
  assert.ok(st1.lastDurationMs >= 0)
  assert.ok(st1.runCount >= 1)

  const paused = auto.setAutoUpdateEnabled(false)
  assert.equal(paused.nextRunAt, 0, '关闭开关时下次运行时间清零')
  const resumed = auto.setAutoUpdateEnabled(true)
  assert.ok(resumed.nextRunAt > Date.now(), '重新开启时给出未来下次运行时间')
})
