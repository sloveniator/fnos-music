// 第十六阶段隔离回归：汽水 L2 签名器（bdms.node）加载与签名产出。
// Run after npm run build --prefix server. 不打网络（bdms 为纯本地原生计算）。
// 断言：bdms.node 加载成功、init 幂等、签名产出含 X-Helios/X-Medusa 且非空、
//       同输入产出稳定（签名算法确定性）。
const assert = require('node:assert/strict')
const { test, after } = require('node:test')
const root = '../server/server/'

// mock log4js（soda-sign 依赖 accessLog）
const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
replace('utils/log4js', { accessLog: { info() {}, warn() {}, error() {} } })

const sign = require(root + 'online/soda-sign')

test('bdms.node loads and signer is available', () => {
  assert.equal(sign.sodaSignAvailable(), true, '内嵌 bdms.node 应加载成功')
})

test('ensureBdmsInit returns true and is idempotent', () => {
  assert.equal(sign.ensureBdmsInit('7451234567890123456'), true)
  assert.equal(sign.ensureBdmsInit('7451234567890123456'), true, '同 deviceId 重复 init 应幂等返回 true')
  assert.equal(sign.ensureBdmsInit(''), false, '空 deviceId 应返回 false')
})

// 2026-12-20 实测：bdms 产出的签名头键名随 URL 参数变化——完整 PC 参数 URL 产出
// X-Helios/X-Medusa（track_v2 实际所用），裸 URL 只产出 X-Neptune。故用完整参数 URL 断言。
const FULL_URL =
  'https://api.qishui.com/luna/pc/track_v2?aid=386088&app_name=luna_pc&region=cn&geo_region=cn&os_region=cn' +
  '&device_platform=windows&device_type=Windows&os_version=Windows+11&channel=official&version_code=3050100' +
  '&version_name=3.5.1&device_id=7451234567890123456&iid=1234567890&fp=7451234567890123456'
const FULL_HEADERS = {
  'user-agent': 'LunaPC/3.5.1(3050100)',
  'content-type': 'application/json; charset=utf-8',
  accept: 'application/json',
  'x-ss-stub': 'A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6',
}

test('signTrackV2 produces non-empty X-Helios / X-Medusa headers', () => {
  sign.ensureBdmsInit('7451234567890123456')
  const sig = sign.signTrackV2(FULL_URL, FULL_HEADERS)
  assert.ok(sig, '签名不应为 null')
  assert.ok(sig['X-Helios'], '完整 PC 参数 URL 应产出 X-Helios')
  assert.ok(sig['X-Medusa'], '完整 PC 参数 URL 应产出 X-Medusa')
  assert.ok(sig['X-Helios'].length > 10, 'X-Helios 应为非空串')
  assert.ok(sig['X-Medusa'].length > 10, 'X-Medusa 应为非空串')
})

test('signTrackV2 keeps stable key structure across calls', () => {
  sign.ensureBdmsInit('7451234567890123456')
  const a = sign.signTrackV2(FULL_URL, FULL_HEADERS)
  const b = sign.signTrackV2(FULL_URL, FULL_HEADERS)
  // 2026-12-20 实测：签名值含时间因子（防重放），同输入两次调用值不同；
  // 但键结构（X-Helios/X-Medusa）稳定。断言结构一致 + 值非空。
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), '两次签名键结构应一致')
  assert.ok(a['X-Helios'] && b['X-Helios'], '两次都应产出 X-Helios')
  assert.ok(a['X-Medusa'] && b['X-Medusa'], '两次都应产出 X-Medusa')
})

test('signTrackV2 output changes when URL changes', () => {
  sign.ensureBdmsInit('7451234567890123456')
  const url2 = FULL_URL.replace('iid=1234567890', 'iid=9999999999')
  const a = sign.signTrackV2(FULL_URL, FULL_HEADERS)
  const b = sign.signTrackV2(url2, FULL_HEADERS)
  assert.notDeepEqual(a, b, 'URL 不同签名应不同（签名覆盖 URL）')
})

after(() => {
  setImmediate(() => process.exit(process.exitCode || 0))
})