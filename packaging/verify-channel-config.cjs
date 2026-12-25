// 音乐渠道基础配置与接入铺垫回归（2026-12-22 第九阶段）：
//   ① VIP 兜底从硬编码单渠道改为配置表驱动：wy 保留 gdstudio 行为，kg/kw/tx/mg 预留槽位默认关闭。
//   ② 未启用渠道 resolveVipPlayUrl 直接返回 null，不发请求（不会误用失效端点）。
//   ③ 酷狗内置适配器 kg.ts：search 映射正确、playUrl 框架位抛错交给第三方兜底。
//   ④ 注册与白名单：REGISTRY 含 kg、onlineSources 含 kg、后端两处白名单含 kg、前端 ONLINE_ALL 含 kg。
//   ⑤ 导入后按渠道归类：表格行带 data-caps、筛选控件存在且逻辑正确。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { test } = require('node:test')
const root = '../server/server/'

const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
const warns = []
replace('utils/log4js', { accessLog: { info() {}, warn(m) { warns.push(String(m)) }, error() {} } })

const src = (p) => fs.readFileSync(require('node:path').join(__dirname, p), 'utf8')

// ---------- 用例 1：配置表结构 ----------
test('VIP_CHANNELS: wy enabled with gdstudio endpoint; kg/kw/tx/mg reserved and disabled', () => {
  const { VIP_CHANNELS } = require(root + 'online/vip-resolve')
  assert.equal(VIP_CHANNELS.wy.enabled, true)
  assert.match(VIP_CHANNELS.wy.endpoint, /music-api\.gdstudio\.xyz/)
  assert.equal(VIP_CHANNELS.wy.sourceParam, 'netease')
  for (const ch of ['kg', 'kw', 'tx', 'mg']) {
    assert.ok(VIP_CHANNELS[ch], 'channel ' + ch + ' must exist as a reserved slot')
    assert.equal(VIP_CHANNELS[ch].enabled, false, ch + ' must be disabled')
    assert.equal(VIP_CHANNELS[ch].endpoint, '', ch + ' must have empty endpoint')
    assert.ok(VIP_CHANNELS[ch].note && VIP_CHANNELS[ch].note.length > 0, ch + ' should document why')
  }
  // 每个渠道都有独立 sourceParam，不能全指向 netease
  assert.equal(new Set(Object.values(VIP_CHANNELS).map(c => c.sourceParam)).size, 5)
})

// ---------- 用例 2：wy 保留原行为（mock fetch 返回直链） ----------
test('resolveVipPlayUrl(wy) still calls gdstudio and returns its url', async () => {
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  let called = ''
  global.fetch = async (url) => {
    called = String(url)
    return { ok: true, json: async () => ({ url: 'https://m701.music.126.net/xxx/wo3DlMOGwrbDjj7DisKw/abc.mp3' }) }
  }
  try {
    const url = await resolveVipPlayUrl('wy', '3379208273', '128k')
    assert.equal(url, 'https://m701.music.126.net/xxx/wo3DlMOGwrbDjj7DisKw/abc.mp3')
    assert.match(called, /source=netease/)
    assert.match(called, /id=3379208273/)
    assert.match(called, /br=128/)
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 3：未启用渠道不发请求 ----------
test('resolveVipPlayUrl(kg/kw/unknown) returns null without any fetch', async () => {
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  let calls = 0
  global.fetch = async () => { calls++; return { ok: true, json: async () => ({ url: 'https://x/y.mp3' }) } }
  try {
    for (const ch of ['kg', 'kw', 'tx', 'mg', 'unknown']) {
      assert.equal(await resolveVipPlayUrl(ch, '123', '128k'), null, ch)
    }
    assert.equal(calls, 0, 'disabled channels must not hit network')
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 4：酷狗适配器 search 映射 + playUrl 框架位 ----------
test('kg.ts search maps kugou fields; playUrl throws (framework slot)', async () => {
  const { kgSearch, kgPlayUrl } = require(root + 'online/kg')
  const original = global.fetch
  global.fetch = async () => ({
    ok: true,
    text: async () => JSON.stringify({
      data: {
        total: 1,
        info: [{
          hash: 'abc123hash', songname: '晴天', singername: '周杰伦', album_name: '叶惠美',
          duration: 269, trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/2023/cover.jpg' },
        }],
      },
    }),
  })
  try {
    const r = await kgSearch('晴天', 1, 10)
    assert.equal(r.total, 1)
    assert.equal(r.list.length, 1)
    assert.equal(r.list[0].source, 'kg')
    assert.equal(r.list[0].id, 'abc123hash')
    assert.equal(r.list[0].name, '晴天')
    assert.equal(r.list[0].singer, '周杰伦')
    assert.equal(r.list[0].intervalMs, 269000)
    assert.ok(r.list[0].pic && !r.list[0].pic.includes('{size}'), 'cover placeholder must be replaced')
  } finally {
    global.fetch = original
  }
  await assert.rejects(() => kgPlayUrl('abc123hash'), /框架位|第三方/)
})

// ---------- 用例 5：注册 / 白名单 / 前端清单（源码静态断言） ----------
test('REGISTRY and all source whitelists include kg', () => {
  const idx = src('../server/src/online/index.ts')
  assert.match(idx, /id: 'kg', name: '酷狗音乐'/)
  assert.match(idx, /import \{ kgSearch, kgPlayUrl, kgLyric \} from '\.\/kg'/)

  const adminLib = src('../server/src/admin/library.ts')
  assert.match(adminLib, /\['kw', 'wy', 'mg', 'soda', 'kg'\]/)

  const libIdx = src('../server/src/library/index.ts')
  assert.match(libIdx, /\['kw', 'wy', 'mg', 'soda', 'kg'\]/)

  const adminJs = src('../ui/dist/assets/admin.js')
  assert.match(adminJs, /const ONLINE_ALL = \['kw', 'wy', 'mg', 'soda', 'kg'\]/)
})

// ---------- 用例 6：导入后按渠道归类（源码静态断言） ----------
test('source table classifies imported sources by declared capabilities', () => {
  const adminJs = src('../ui/dist/assets/admin.js')
  assert.match(adminJs, /data-caps=/, 'row must expose capabilities for filtering')
  assert.match(adminJs, /applySrcFilter/, 'filter function must exist')
  assert.match(adminJs, /data-src-filter/, 'filter chips must exist')

  const html = src('../ui/dist/index.html')
  assert.match(html, /data-src-filter="kg"/, 'kugou filter chip must exist')
  assert.match(html, /按渠道归类/, 'filter label must exist')
})

// ---------- 用例 7：网易云旧行为守护——vip-resolve 仍接入 onlineResolvePlayUrl ----------
test('vipFallback still wired into onlineResolvePlayUrl (no regression)', () => {
  const idx = src('../server/src/online/index.ts')
  assert.match(idx, /vipFallback: \(\) => resolveVipPlayUrl/)
  assert.match(idx, /d\.vipFallback \? 3 : 2/)
})

// ---------- 用例 8（第十三阶段）：分层超时配置存在 ----------
test('vip-resolve fast-fail: layered timeouts and fallbackEndpoint configured', () => {
  const vs = src('../server/src/online/vip-resolve.ts')
  assert.match(vs, /PRIMARY_TIMEOUT = 3_000/, 'primary timeout must be 3s')
  assert.match(vs, /FALLBACK_TIMEOUT = 2_000/, 'fallback timeout must be 2s')
  assert.match(vs, /VIP_BUDGET_CAP = 5_000/, 'total budget cap must be 5s')
  const { VIP_CHANNELS } = require(root + 'online/vip-resolve')
  assert.match(VIP_CHANNELS.wy.fallbackEndpoint, /music-api\.gdstudio\.xyz\/api\.php$/)
  assert.ok(!VIP_CHANNELS.kg.fallbackEndpoint, 'reserved slots must not get fallback')
})

// ---------- 用例 9：主路成功时不走降级（只请求一次） ----------
test('resolveVipPlayUrl(wy): primary success does not call fallback', async () => {
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  const calls = []
  global.fetch = async (url) => {
    calls.push(String(url))
    return { ok: true, json: async () => ({ url: 'https://m701.music.126.net/primary.mp3' }) }
  }
  try {
    const url = await resolveVipPlayUrl('wy', '3379208273', '128k')
    assert.equal(url, 'https://m701.music.126.net/primary.mp3')
    assert.equal(calls.length, 1, 'primary success must not hit fallback')
    assert.match(calls[0], /use_xbridge3=true/, 'primary URL must carry unlock params')
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 10：主路超时 → 降级裸接口成功 ----------
test('resolveVipPlayUrl(wy): primary timeout falls back to bare endpoint', async () => {
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  const calls = []
  global.fetch = async (url) => {
    const u = String(url)
    calls.push(u)
    if (u.includes('use_xbridge3')) {
      const err = new Error('timeout'); err.name = 'TimeoutError'; throw err
    }
    return { ok: true, json: async () => ({ url: 'https://m701.music.126.net/fallback.mp3' }) }
  }
  try {
    const url = await resolveVipPlayUrl('wy', '864100348', '128k')
    assert.equal(url, 'https://m701.music.126.net/fallback.mp3')
    assert.equal(calls.length, 2, 'must try primary then fallback')
    assert.doesNotMatch(calls[1], /use_xbridge3/, 'fallback URL must be bare endpoint')
    assert.match(calls[1], /source=netease/)
    assert.match(calls[1], /id=864100348/)
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 11：主路 HTTP 521 → 降级成功 ----------
test('resolveVipPlayUrl(wy): primary HTTP 521 triggers fallback', async () => {
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  let n = 0
  global.fetch = async () => {
    n++
    if (n === 1) return { ok: false, status: 521 }
    return { ok: true, json: async () => ({ url: 'https://m701.music.126.net/after521.mp3' }) }
  }
  try {
    const url = await resolveVipPlayUrl('wy', '864100348', '128k')
    assert.equal(url, 'https://m701.music.126.net/after521.mp3')
    assert.equal(n, 2, '521 must trigger exactly one fallback attempt')
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 12：两路都失败 → null 且快速返回（不再等 12s） ----------
// 注：超时常量由用例 8 静态断言守护（3s+2s、cap 5s）；此处用立即抛错的 mock
// 验证"两路都失败即返回 null"，不依赖真实 5s 等待（AbortSignal.timeout 是
// unref 定时器，mock 永不 resolve 会让 node:test 误判事件循环空转）。
test('resolveVipPlayUrl(wy): both paths fail -> null quickly', async () => {
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  let calls = 0
  global.fetch = async () => {
    calls++
    const err = new Error('upstream 521'); err.name = 'TypeError'; throw err
  }
  const t0 = Date.now()
  try {
    const url = await resolveVipPlayUrl('wy', '864100348', '128k')
    const elapsed = Date.now() - t0
    assert.equal(url, null)
    assert.equal(calls, 2, 'both primary and fallback attempted')
    assert.ok(elapsed < 6000, `total elapsed ${elapsed}ms must be under 6000ms (was 12000ms)`)
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 13：无降级端点时只请求主路一次 ----------
test('resolveVipPlayUrl(wy): no fallbackEndpoint -> single attempt', async () => {
  const mod = require(root + 'online/vip-resolve')
  const saved = mod.VIP_CHANNELS.wy.fallbackEndpoint
  mod.VIP_CHANNELS.wy.fallbackEndpoint = undefined
  const original = global.fetch
  let calls = 0
  global.fetch = async () => { calls++; const err = new Error('timeout'); err.name = 'TimeoutError'; throw err }
  try {
    assert.equal(await mod.resolveVipPlayUrl('wy', '123', '128k'), null)
    assert.equal(calls, 1)
  } finally {
    mod.VIP_CHANNELS.wy.fallbackEndpoint = saved
    global.fetch = original
  }
})

// ---------- 用例 14（第十五阶段）：后台自动更新状态区与开关 ----------
test('admin UI exposes auto-update status and enable switch', () => {
  const adminJs = src('../ui/dist/assets/admin.js')
  const html = src('../ui/dist/index.html')
  assert.match(adminJs, /const loadAutoUpdateState = async/, 'status loader must exist')
  assert.match(adminJs, /\/admin\/api\/library\/auto-update'/, 'must call GET state API')
  assert.match(adminJs, /\/admin\/api\/library\/auto-update\/enable'/, 'must call enable API')
  assert.match(adminJs, /await loadAutoUpdateState\(\)/, 'must load status on init and after manual run')
  assert.match(html, /id="au-enabled"/, 'enable switch checkbox must exist')
  assert.match(html, /id="au-detail"/, 'status detail element must exist')
  assert.match(html, /每 4 小时/, '4-hour cadence must be stated')
  // 第十六阶段：独立状态块展示开关、运行次数、上次/下次运行与运行状态
  for (const id of ['au-running', 'au-count', 'au-last', 'au-next']) {
    assert.match(html, new RegExp(`id="${id}"`), `status element ${id} must exist`)
  }
  assert.match(adminJs, /#au-count/, 'must render run count')
  assert.match(adminJs, /#au-next/, 'must render next run time')
  assert.match(adminJs, /s\.running/, 'must render running state')
})
