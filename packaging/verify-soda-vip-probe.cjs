// 汽水会员有效性探测状态机隔离回归（第十七阶段）。构建后运行，只用 mock fetch，不访问真实网络。
//
// 覆盖：未探测保守可见 / 探测到会员可见 / 探测到非会员隐藏 / 网络异常保守保留 /
//       Cookie 变更自动重探 / 业务拒绝隐藏 / 后台状态暴露 isVip+checkedAt。
// 手法：单一 mock fetch 分发器，按 URL 路由 /me；用可变 handler 在测试内切换响应。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const root = '../server/server/'

const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
replace('utils/log4js', { accessLog: { info() {}, warn() {}, error() {} } })

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-vip-probe-'))
global.lx = { dataPath: temp }

const auth = require(root + 'online/soda-auth')

// ---- 响应夹具 ----
const meVip = () => ({
  status_code: 0,
  status_info: { status_msg: 'success' },
  data: { my_info: { id: 'u1', nickname: '会员', is_vip: true, vip_stage: 'annual' } },
})
const meFree = () => ({
  status_code: 0,
  status_info: { status_msg: 'success' },
  data: { my_info: { id: 'u1', nickname: '普通', is_vip: false, vip_stage: '' } },
})
const meReject = () => ({ status_code: 1000016, status_info: { status_msg: '登录状态已失效' } })

let meHandler = async () => meVip()
const origFetch = global.fetch
global.fetch = async (url, opts) => {
  if (String(url).includes('/luna/pc/me')) {
    const j = await meHandler()
    return { status: 200, json: async () => j }
  }
  return origFetch(url, opts)
}

const save = (cookie) => auth.saveSodaCookie(cookie)

// 1. 无 Cookie → 不可见，探测不触发
test('no cookie -> vipActive false, probe no-op', async () => {
  auth.clearSodaCookie()
  assert.equal(auth.vipActive(), false)
  const r = await auth.probeSodaVip()
  assert.equal(r.isVip, false)
  assert.equal(r.probed, false)
})

// 2. 有 Cookie 但未探测 → 保守可见（避免首屏误隐藏）
test('cookie present but never probed -> conservative visible', async () => {
  auth.clearSodaCookie()
  save('sessionid=COOKIE_A')
  // 新模块实例无法重置模块级 vipState，但上一条测试无 Cookie 时 probe 已把 vipState 置 null
  assert.equal(auth.vipActive(), true, '未探测前应保守可见')
})

// 3. 探测到会员 → 可见
test('probe detects VIP -> visible', async () => {
  meHandler = async () => meVip()
  const r = await auth.probeSodaVip()
  assert.equal(r.probed, true)
  assert.equal(r.isVip, true)
  assert.equal(auth.vipActive(), true)
  assert.ok(r.checkedAt > 0, 'checkedAt 应被记录')
})

// 4. 会员到期：探测到非会员 → 隐藏
test('probe detects non-VIP -> hidden', async () => {
  meHandler = async () => meFree()
  const r = await auth.probeSodaVip()
  // TTL 内会被跳过（上一条刚探测），需绕过 TTL：换 Cookie 触发重探
  if (!r.probed) {
    save('sessionid=COOKIE_B')
    const r2 = await auth.probeSodaVip()
    assert.equal(r2.probed, true)
    assert.equal(r2.isVip, false)
    assert.equal(auth.vipActive(), false)
  } else {
    assert.equal(r.isVip, false)
    assert.equal(auth.vipActive(), false)
  }
})

// 5. 业务明确拒绝（登录态失效）→ 隐藏
test('business rejection -> hidden', async () => {
  save('sessionid=COOKIE_REJECT')
  meHandler = async () => meReject()
  const r = await auth.probeSodaVip()
  assert.equal(r.probed, true)
  assert.equal(r.isVip, false, '业务拒绝应视为会员失效')
  assert.equal(auth.vipActive(), false)
})

// 6. 网络异常 → 保守保留上次结论（用最新有效 Cookie 先建立会员态，再制造网络异常）
test('network error -> keep last conclusion', async () => {
  save('sessionid=COOKIE_NET')
  meHandler = async () => meVip()
  let r = await auth.probeSodaVip()
  assert.equal(r.isVip, true)
  meHandler = async () => { throw new Error('ECONNRESET') }
  // TTL 内跳过，用「换 Cookie」触发强制重探，但网络失败应保留上次结论
  save('sessionid=COOKIE_NET_2')
  r = await auth.probeSodaVip()
  assert.equal(r.probed, true)
  assert.equal(r.isVip, true, '网络异常应保留上次会员态，不误隐藏')
  assert.equal(auth.vipActive(), true)
})

// 7. Cookie 变更 → 自动重探（缓存指纹变化）
test('cookie change -> reprobe', async () => {
  save('sessionid=COOKIE_C1')
  meHandler = async () => meVip()
  await auth.probeSodaVip()
  assert.equal(auth.vipActive(), true)
  save('sessionid=COOKIE_C2')
  meHandler = async () => meFree()
  const r = await auth.probeSodaVip()
  assert.equal(r.probed, true, 'Cookie 变更应绕过 TTL 重探')
  assert.equal(r.isVip, false)
})

// 8. 后台状态暴露 isVip + checkedAt
test('sodaAuthStatus exposes isVip and checkedAt', async () => {
  const st = auth.sodaAuthStatus()
  assert.equal(typeof st.isVip, 'boolean')
  assert.equal(typeof st.checkedAt, 'number')
  assert.equal(st.saved, true)
})

test.after(() => global.fetch = origFetch)
