// 汽水 Cookie 登录隔离回归（第七阶段）。构建后运行，只用夹具与 mock fetch，不访问真实网络。
//
// 注意：node:test 会在「整个文件加载完成后」才开始运行测试，因此本文件用单一
// mock fetch 分发器（routeFetch），按 URL 路由到 /me / seo_track / player 三类夹具，
// 不能分段多次整体替换 global.fetch（后一次会覆盖前一次，导致前面的用例拿到错误路由）。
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
replace('utils/log4js', { accessLog: { info() {}, warn() {}, error() {} } })

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-soda-auth-'))
global.lx = { dataPath: temp }
const cookieFile = path.join(temp, 'soda-cookie.json')

const { getSodaCookie, saveSodaCookie, clearSodaCookie, verifySodaCookie, sodaAuthStatus, verifyAndSaveSodaCookie } =
  require(root + 'online/soda-auth')

// 为隔离播放重试链，提前替换 soda.ts 的依赖（与 verify-online-playback.cjs 同一手法）
replace('online/kw', {})
replace('online/wy', {})
replace('online/mg', {})
replace('online/plaza', {})
replace('online/share-link', {})
replace('online/probe', { probePlayableUrl: async () => true })
const { sodaPlayUrl } = require(root + 'online/soda')

// ---- 响应夹具 ----
const meOk = (nickname, isVip) => ({
  status_code: 0,
  status_info: { status_msg: 'success' },
  data: { my_info: { id: 'u1', nickname, is_vip: isVip, vip_stage: isVip ? 'annual' : '' } },
})
const meFail = () => ({ status_code: 1000016, status_info: { status_msg: '登录状态已失效' } })
// 真实响应结构（2026-12-19 复测）：track_player 在顶层，seo_track 内没有此字段
const seoVip = (durationMs) => ({
  status_code: 0,
  seo_track: {
    track: { id: '7000000000000000001', duration: String(durationMs), label_info: { only_vip_playable: true } },
  },
  track_player: { url_player_info: 'https://player.fixture.invalid/info' },
})
const playerInfo = (mainUrl, duration, playAuth) => ({
  Result: { Data: { PlayInfoList: [{ MainPlayUrl: mainUrl, Duration: duration, PlayAuth: playAuth || '' }] } },
})

// ---- 可变 handler（测试内按需改写）----
let meHandler = async () => meOk('汽水用户', false)
let seoHandler = async () => seoVip(240000)
let playerHandler = async () => playerInfo('https://media.fixture.invalid/full.m4a', 240)
let lastCookies = []

const origFetch = global.fetch
global.fetch = async (input, init) => {
  const u = String(input)
  const headers = (init && init.headers) || {}
  const cookie = String(headers.cookie || '')
  console.log('FETCH->', u.slice(0,80), 'cookie=', JSON.stringify(String((init&&init.headers&&init.headers.cookie)||'')))
  if (u.includes('/luna/pc/me')) {
    return new Response(JSON.stringify(meHandler()), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (u.includes('seo_track')) {
    lastCookies.push(cookie)
    return new Response(JSON.stringify(await seoHandler()), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (u.includes('player.fixture.invalid')) {
    lastCookies.push(cookie)
    return new Response(JSON.stringify(await playerHandler()), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return origFetch(input, init)
}

// ---- soda-auth 单元 ----
test('verifySodaCookie parses a valid /me response and reports VIP', async () => {
  meHandler = () => meOk('阿汽水', true)
  const r = await verifySodaCookie('sessionid=abc; uid_tt=123')
  assert.equal(r.ok, true)
  assert.equal(r.nickname, '阿汽水')
  assert.equal(r.isVip, true)
  assert.equal(r.vipStage, 'annual')
})

test('verifySodaCookie reports /me failure without saving', async () => {
  meHandler = () => meFail()
  const r = await verifySodaCookie('sessionid=expired')
  assert.equal(r.ok, false)
  assert.equal(r.error, '登录状态已失效')
  assert.equal(fs.existsSync(cookieFile), false)
})

test('verifyAndSaveSodaCookie persists only on success', async () => {
  meHandler = () => meFail()
  let st = await verifyAndSaveSodaCookie('sessionid=bad')
  assert.equal(st.saved, false)
  assert.equal(fs.existsSync(cookieFile), false)

  meHandler = () => meOk('好用户', false)
  st = await verifyAndSaveSodaCookie('sessionid=good')
  assert.equal(st.saved, true)
  assert.equal(st.verified.ok, true)
  assert.equal(st.verified.nickname, '好用户')
  assert.equal(getSodaCookie(), 'sessionid=good')
  const raw = JSON.parse(fs.readFileSync(cookieFile, 'utf8'))
  assert.equal(raw.cookie, 'sessionid=good')
  assert.ok(typeof raw.updatedAt === 'number')
})

test('clearSodaCookie removes the stored cookie', async () => {
  saveSodaCookie('sessionid=x')
  assert.equal(getSodaCookie(), 'sessionid=x')
  clearSodaCookie()
  assert.equal(getSodaCookie(), '')
  assert.equal(sodaAuthStatus().saved, false)
})

// ---- 播放重试链（soda.ts）----
// 关键：重试链由「带 Cookie 的 seo_track」驱动。resolveL1WithCookie 会跳过 isFreeFull /
// 试听片段校验直接取直链，所以带 Cookie 时 seo_track 必须返回「非 VIP」的曲目，
// 否则重试请求拿到 only_vip_playable 的响应也无济于事（L1 与重试共用同一 mock 路由）。
const seoFree = () => ({
  status_code: 0,
  seo_track: {
    track: { id: '7000000000000000001', duration: '240000', label_info: { only_vip_playable: false } },
  },
  track_player: { url_player_info: 'https://player.fixture.invalid/info' },
})

test('sodaPlayUrl without cookie fails on a VIP-only track', async () => {
  clearSodaCookie()
  lastCookies = []
  seoHandler = async () => seoVip(240000)
  await assert.rejects(() => sodaPlayUrl('7000000000000000001'), /仅 VIP 可听/)
  // 无 Cookie 时只走一次 L1，不应出现带 cookie 的重试请求
  assert.ok(lastCookies.length > 0 && lastCookies.every((c) => c === ''), 'no cookie request expected')
})

test('sodaPlayUrl retries with cookie and returns the full track', async () => {
  saveSodaCookie('sessionid=retry')
  lastCookies = []
  // L1 与重试共用 seoHandler：L1 拿到 only_vip_playable 的曲目而失败，
  // 重试（带 Cookie）仍走同一路由，但 resolveL1WithCookie 跳过 VIP 校验直接取直链。
  seoHandler = async () => seoVip(240000)
  playerHandler = async () => playerInfo('https://media.fixture.invalid/vip-full.m4a', 240)
  const url = await sodaPlayUrl('7000000000000000001')
  assert.equal(url, 'https://media.fixture.invalid/vip-full.m4a')
  // 第一次 L1 无 cookie，重试的 seo_track 与 player 都带 cookie
  assert.equal(lastCookies[0], '')
  assert.equal(lastCookies[1], 'sessionid=retry')
  assert.equal(lastCookies[2], 'sessionid=retry')
})

test('sodaPlayUrl surfaces the L1-with-cookie error when even the preview fallback fails', async () => {
  saveSodaCookie('sessionid=still-bad')
  lastCookies = []
  // 重试也失败：seo_track 返回 VIP 曲目，但 player 响应里没有可播放地址。
  // resolveL1WithCookie 抛「汽水（Cookie）未返回可播放地址」记为 l1CookieErr；
  // L2 无签名器拿不到整曲；最后 allowPreview=true 的回退仍因 PlayInfoList 为空而失败，
  // 于是 sodaPlayUrl 抛 l1CookieErr（而非原始 L1 的「仅 VIP 可听」）——这是第十六阶段
  // 引入 allowPreview 兜底后的既定行为：优先把带 Cookie 链路里最贴近真相的错误抛给用户。
  seoHandler = async () => seoVip(240000)
  playerHandler = async () => ({ Result: { Data: { PlayInfoList: [] } } })
  await assert.rejects(() => sodaPlayUrl('7000000000000000001'), /未返回可播放地址/)
  // 重试确实发生过（带 cookie 的 seo + player 请求）
  assert.ok(lastCookies.includes('sessionid=still-bad'), 'retry with cookie expected')
})

test('sodaPlayUrl falls back to the 60s preview when L2 cannot return a full track', async () => {
  saveSodaCookie('sessionid=preview')
  lastCookies = []
  // 覆盖 allowPreview 兜底成功路径（第十六阶段新增）：seo_track 给 VIP 曲 + 一个 60s 试听流，
  // L1WithCookie 默认时长校验因 60s < 240s 抛「仅提供试听片段」；L2 无签名器拿不到整曲；
  // 最后 allowPreview=true 的回退跳过时长校验，返回这个 60s 试听 URL，而不是整首解析失败。
  seoHandler = async () => seoVip(240000)
  playerHandler = async () => playerInfo('https://media.fixture.invalid/preview60.m4a', 60)
  const url = await sodaPlayUrl('7000000000000000001')
  assert.equal(url, 'https://media.fixture.invalid/preview60.m4a')
  // 带 cookie 的重试确实发生过
  assert.ok(lastCookies.includes('sessionid=preview'), 'retry with cookie expected')
})

after(() => {
  global.fetch = origFetch
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ }
  setImmediate(() => process.exit(process.exitCode || 0))
})