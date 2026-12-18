// Run after the server build. Uses temporary directories; no real user data.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-tenant-dirs-'))
process.once('exit', () => {
  require('../server/server/db').closeDb()
  fs.rmSync(root, { recursive: true, force: true })
})
const dataPath = path.join(root, 'data')
const privateDir = path.join(dataPath, 'library', 'amy')
const sharedDir = path.join(root, 'shared')
const foreignDir = path.join(root, 'foreign')
fs.mkdirSync(privateDir, { recursive: true })
fs.mkdirSync(sharedDir, { recursive: true })
fs.mkdirSync(foreignDir, { recursive: true })
global.lx = { dataPath }
process.env.GS_ACCESSIBLE_PATHS = sharedDir
const tenant = require('../server/server/library/tenant')
const put = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}

test('tenant may use its dedicated library and fnOS authorized shared roots', () => {
  assert.deepEqual(tenant.validateTenantDirs('amy', [privateDir]), [privateDir])
  assert.deepEqual(tenant.validateTenantDirs('amy', [sharedDir]), [sharedDir])
})

test('tenant cannot configure a path outside its own and system-authorized roots', () => {
  assert.throws(() => tenant.validateTenantDirs('amy', [foreignDir]), /未获授权/)
})

test('administrator can explicitly grant a shared root to a tenant', () => {
  const saved = tenant.saveAdminTenantDirs('amy', [foreignDir])
  assert.deepEqual(saved.dirs, [foreignDir])
  assert.deepEqual(saved.adminAuthorizedDirs, [foreignDir])
  assert.equal(tenant.isTenantPathAuthorized('amy', foreignDir), true)
})

test('storage key mapping preserves ordinary names and uniquely encodes lossy cases', () => {
  const longA = 'tenant-' + 'x'.repeat(70) + 'A'
  const longB = 'tenant-' + 'x'.repeat(70) + 'B'
  const replacedA = 'a/b'
  const replacedB = 'a\\\\b'
  assert.equal(tenant.safeUserName('amy_01'), 'amy_01')
  assert.notEqual(tenant.safeUserName(longA), tenant.safeUserName(longB))
  assert.notEqual(tenant.safeUserName(replacedA), tenant.safeUserName(replacedB))
  assert.match(tenant.safeUserName(longA), /^~u~[0-9a-f]+$/)
  tenant.getTenantSettings(longA)
  tenant.getTenantSettings(longB)
  const tenantA = path.join(dataPath, 'libraries', tenant.safeUserName(longA))
  const tenantB = path.join(dataPath, 'libraries', tenant.safeUserName(longB))
  assert.notEqual(tenantA, tenantB)
  assert.ok(fs.existsSync(tenantA) && fs.existsSync(tenantB))
})

test('legacy index entries outside authorized roots are not exposed', () => {
  const libDir = path.join(dataPath, 'libraries', 'ben')
  const trackFile = path.join(foreignDir, 'secret.mp3')
  fs.mkdirSync(libDir, { recursive: true })
  put(trackFile, 'audio')
  put(path.join(libDir, 'library-settings.json'), JSON.stringify({ dirs: [foreignDir] }))
  put(path.join(libDir, 'library.json'), JSON.stringify({ version: 1, scannedAt: 1, tracks: [{
    id: 'secret-track', filePath: trackFile, relPath: 'secret.mp3', name: 'secret', singer: '', album: '',
    ext: 'mp3', size: 5, mtime: fs.statSync(trackFile).mtimeMs,
  }] }))
  assert.equal(tenant.getTenantTrack('ben', 'secret-track'), undefined)
  assert.equal(tenant.listTenantTracks('ben', {}).total, 0)
  assert.equal(tenant.getTenantSettings('ben').dirs.length, 0)
})
