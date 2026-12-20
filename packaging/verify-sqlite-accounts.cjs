// A4 账户回归（隔离 fixture，无真实网络/服务）。Run after npm run build --prefix server.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { closeDb } = require('../server/server/db')
const accounts = require('../server/server/db/accounts')
const registerMod = require('../server/server/user/register')

const fresh = (t) => {
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-a4-accounts-'))
  fs.mkdirSync(path.join(dataPath, 'users'), { recursive: true })
  global.lx = {
    dataPath,
    userPath: path.join(dataPath, 'users'),
    config: { users: [], maxSnapshotNum: 10, 'list.addMusicLocationType': 'top' },
  }
  t.after(() => {
    closeDb()
    fs.rmSync(dataPath, { recursive: true, force: true })
  })
  return dataPath
}

test('delete + password change interleave does not revive the deleted account', async(t) => {
  fresh(t)
  await registerMod.registerUser('alice', 'password1', 'alice@example.com')
  await registerMod.registerUser('bob', 'password2', 'bob@example.com')
  // 改密码在 scrypt 处挂起；同步删号落在窗口内；旧实现会用旧快照覆盖让 bob 复活
  const changing = registerMod.setRegisteredPassword('alice', 'newpassword')
  assert.equal(registerMod.removeRegisteredUser('bob'), true)
  await changing
  assert.deepEqual(registerMod.listRegisteredUsers().map(u => u.name), ['alice'])
  // 新密码确实生效
  const alice = registerMod.findRegisteredUser('alice')
  assert.equal(await registerMod.verifyPassword('newpassword', alice.salt, alice.passwordHash), true)
})

test('register enforces name and email uniqueness via SQLite constraints', async(t) => {
  fresh(t)
  const a = await registerMod.registerUser('carol', 'password1', 'carol@example.com')
  assert.equal(a.ok, true)
  const sameName = await registerMod.registerUser('carol', 'password2', 'other@example.com')
  assert.equal(sameName.ok, false)
  const sameEmail = await registerMod.registerUser('dave', 'password3', 'CAROL@example.com')
  assert.equal(sameEmail.ok, false)
  assert.equal(registerMod.countRegisteredUsers(), 1)
})

test('admin max-gb update is atomic and reflects in the stored account', async(t) => {
  fresh(t)
  await registerMod.registerUser('erin', 'password1', 'erin@example.com')
  assert.equal(registerMod.findRegisteredUser('erin').maxGb, undefined)
  registerMod.updateUserMaxGb('erin', 5)
  assert.equal(registerMod.findRegisteredUser('erin').maxGb, 5)
  registerMod.updateUserMaxGb('erin', undefined)
  assert.equal(registerMod.findRegisteredUser('erin').maxGb, undefined)
})

test('legacy users.json imports once and a deleted account does not revive from it', async(t) => {
  const dataPath = fresh(t)
  closeDb() // 重置单例，用预置的旧文件重新启动迁移
  fs.writeFileSync(path.join(dataPath, 'users.json'), JSON.stringify({
    version: 1,
    users: [
      { name: 'frank', passwordHash: 'h1', salt: 's1', email: 'frank@example.com', createdAt: 1000, registrationYear: 2024 },
      { name: 'grace', passwordHash: 'h2', salt: 's2', email: 'grace@example.com', createdAt: 2000, registrationYear: 2025 },
    ],
  }))
  accounts.ensureAccountsMigrated()
  assert.equal(registerMod.countRegisteredUsers(), 2)
  // 删除 grace 后再次触发导入：不应从旧 JSON 复活
  registerMod.removeRegisteredUser('grace')
  accounts.ensureAccountsMigrated()
  assert.deepEqual(registerMod.listRegisteredUsers().map(u => u.name), ['frank'])
  // 旧文件原件保留
  assert.equal(fs.existsSync(path.join(dataPath, 'users.json')), true)
})
