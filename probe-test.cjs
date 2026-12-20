const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { test } = require('node:test')
const root = '../server/server/'
const id = require.resolve(root + 'utils/log4js')
require.cache[id] = { id, filename: id, loaded: true, exports: { accessLog: { info(){}, warn(){}, error(){} } } }
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-test-'))
global.lx = { dataPath: temp }
const { verifySodaCookie } = require(root + 'online/soda-auth')
const meOk = (nickname, isVip) => ({ status_code: 0, status_info: { status_msg: 'success' }, data: { my_info: { id: 'u1', nickname, is_vip: isVip, vip_stage: isVip ? 'annual' : '' } } })
let meHandler = async () => meOk('汽水用户', false)
global.fetch = async (input) => {
  const u = String(input)
  if (u.includes('/luna/pc/me')) return new Response(JSON.stringify(meHandler()), { status: 200, headers: { 'content-type': 'application/json' } })
  throw new Error('unexpected ' + u)
}
test('t1', async () => {
  meHandler = () => meOk('阿汽水', true)
  const r = await verifySodaCookie('sessionid=abc')
  console.log('R =', JSON.stringify(r))
  assert.equal(r.ok, true)
})
