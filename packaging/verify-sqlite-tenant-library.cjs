// Run after npm run build --prefix server. All data and injected faults are isolated fixtures.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { setImmediate: nextTurn } = require('node:timers/promises')
const { test } = require('node:test')
const dbPath = require.resolve('../server/server/db')
const tenantPath = require.resolve('../server/server/library/tenant')
const { getDb, closeDb, withTransaction } = require(dbPath)
const tenant = require(tenantPath)
const { runScan } = require('../server/server/library/scan')
const { getDiskUsedBytes } = require('../server/server/user/quota')

const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}
const track = (id, filePath) => ({ id, filePath, relPath: path.basename(filePath), size: 16,
  mtime: 0, ext: path.extname(filePath).slice(1), name: id, singer: '', album: '',
  trackNum: null, year: null, interval: null, hasCover: false })
const fixture = (t, user = 'listener') => {
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-tenant-library-'))
  global.lx = { dataPath }
  t.after(() => {
    tenant.dropTenant(user)
    closeDb()
    fs.rmSync(dataPath, { recursive: true, force: true })
  })
  const root = path.join(dataPath, 'library', user)
  fs.mkdirSync(root, { recursive: true })
  const legacy = path.join(dataPath, 'libraries', tenant.safeUserName(user))
  return { dataPath, root, user, settingsFile: path.join(legacy, 'library-settings.json'), indexFile: path.join(legacy, 'library.json') }
}
const seed = (f, tracks, settings = { dirs: [f.root] }) => {
  write(f.settingsFile, JSON.stringify(settings))
  write(f.indexFile, JSON.stringify({ version: 1, scannedAt: 42, tracks }))
}
const row = (user) => getDb().prepare('SELECT revision, scanned_at, settings, tracks FROM tenant_libraries WHERE user_name = ?').get(user)
const ids = (user) => tenant.getTenantTracks(user).map(track => track.id)
const finish = async(user) => {
  for (let i = 0; i < 1000; i++) {
    const current = tenant.getTenantScanState(user)
    if (!current.scanning) return current
    await nextTurn()
  }
  throw new Error('scan did not finish')
}
const start = (user) => {
  const result = tenant.startTenantScan(user)
  assert.equal(result.accepted, true, result.reason)
  return result
}
const rejectUpdates = (column) => getDb().exec(`CREATE TEMP TRIGGER reject_update BEFORE UPDATE OF ${column} ON tenant_libraries
  BEGIN SELECT RAISE(ABORT, 'fixture database write failed'); END`)

function child(dataPath, body, kill = false) {
  const script = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const { setImmediate: nextTurn } = require('node:timers/promises');
    const dataPath = process.argv[1];
    global.lx = { dataPath };
    const tenant = require(${JSON.stringify(tenantPath)});
    const { closeDb } = require(${JSON.stringify(dbPath)});
    (async () => { ${body}\n closeDb(); })().catch(err => { console.error(err); process.exitCode = 1; });
  `
  const result = spawnSync(process.execPath, ['-e', script, dataPath], { encoding: 'utf8', timeout: 10_000 })
  assert.ifError(result.error)
  if (kill) {
    assert.ok(result.signal === 'SIGKILL' || result.status === 1, result.stdout + result.stderr)
    assert.match(result.stdout, /committed before kill/)
    assert.doesNotMatch(result.stderr, /AssertionError|TypeError|ReferenceError/)
  } else {
    assert.equal(result.status, 0, result.stdout + result.stderr)
  }
}

test('legacy settings and tracks import together and a fresh process reads the scan committed before a kill', t => {
  const f = fixture(t)
  const existing = path.join(f.root, 'First.wav')
  const newTrack = path.join(f.root, 'Second.wav')
  const { trackId } = require('../server/server/library/scan')
  write(existing, 'fixture audio')
  write(newTrack, 'more audio')
  seed(f, [track(trackId('First.wav'), existing)], { dirs: [f.root], coverAuto: false })
  const legacy = fs.readFileSync(f.indexFile, 'utf8')
  const settings = fs.readFileSync(f.settingsFile, 'utf8')
  child(f.dataPath, `
    const user = 'listener';
    assert.equal(tenant.getTenantScanState(user).scannedAt, 42);
    assert.equal(tenant.getTenantSettings(user).coverAuto, false);
    assert.equal(tenant.startTenantScan(user).accepted, true);
    while (tenant.getTenantScanState(user).scanning) await nextTurn();
    assert.equal(tenant.getTenantScanState(user).error, null);
    assert.equal(tenant.getTenantTracks(user).length, 2);
    fs.writeSync(1, 'committed before kill\\n');
    process.kill(process.pid, 'SIGKILL');
  `, true)
  child(f.dataPath, `
    const user = 'listener';
    assert.equal(tenant.getTenantTracks(user).length, 2);
    assert.ok(tenant.getTenantTrack(user, ${JSON.stringify(trackId('First.wav'))}));
    assert.equal(tenant.getTenantSettings(user).coverAuto, false);
    assert.ok(tenant.getTenantScanState(user).scannedAt > 42);
  `)
  assert.equal(fs.readFileSync(f.indexFile, 'utf8'), legacy)
  assert.equal(fs.readFileSync(f.settingsFile, 'utf8'), settings)
})

test('invalid legacy index leaves neither settings nor migration marker and can be retried', t => {
  const f = fixture(t)
  seed(f, [], { dirs: [f.root], coverAuto: true })
  write(f.indexFile, '{')
  assert.throws(() => tenant.getTenantSettings(f.user), /迁移未提交/)
  assert.equal(row(f.user), undefined)
  write(f.indexFile, JSON.stringify({ tracks: [] }))
  assert.equal(tenant.getTenantSettings(f.user).coverAuto, true)
  assert.deepEqual(JSON.parse(row(f.user).tracks), [])
})

test('directory traversal error leaves the old index and global scan still tolerates it', async t => {
  const f = fixture(t)
  const first = path.join(f.root, 'first.wav')
  const second = path.join(f.root, 'nested', 'second.wav')
  for (const file of [first, second]) write(file, 'fixture audio')
  seed(f, [track('first', first), track('second', second)])
  assert.deepEqual(ids(f.user), ['first', 'second'])
  const before = row(f.user)
  const original = fsp.readdir
  t.mock.method(fsp, 'readdir', async (dir, ...args) => {
    if (dir === path.dirname(second)) throw Object.assign(new Error('fixture directory EIO'), { code: 'EIO' })
    return original(dir, ...args)
  })
  start(f.user)
  const state = await finish(f.user)
  assert.match(state.error, /fixture directory EIO/)
  assert.equal(state.scannedAt, 42)
  assert.equal(state.trackCount, 2)
  assert.deepEqual(row(f.user), before)
  assert.equal((await runScan([f.root], new Map())).length, 1)
})

test('unreadable audio and an offline configured root never replace the last snapshot', async t => {
  const f = fixture(t)
  const audio = path.join(f.root, 'first.wav')
  const offline = path.join(f.root, 'offline')
  write(audio, 'fixture audio')
  fs.mkdirSync(offline)
  seed(f, [track('first', audio)], { dirs: [f.root, offline] })
  const original = fsp.open
  const mock = t.mock.method(fsp, 'open', async (file, ...args) => {
    if (file === audio) throw new Error('fixture audio read error')
    return original(file, ...args)
  })
  start(f.user)
  const before = row(f.user)
  assert.match((await finish(f.user)).error, /fixture audio read error/)
  assert.deepEqual(row(f.user), before)
  mock.mock.restore()
  fs.rmdirSync(offline)
  tenant.dropTenant(f.user)
  assert.equal(tenant.startTenantScan(f.user).accepted, false)
  assert.deepEqual(row(f.user), before)
  assert.deepEqual(JSON.parse(before.settings).dirs, [f.root, offline])
})

test('database write failure leaves scan and settings in memory and on disk unchanged', async t => {
  const f = fixture(t)
  const audio = path.join(f.root, 'first.wav')
  write(audio, 'fixture audio')
  seed(f, [track('legacy', audio)], { dirs: [f.root], coverAuto: false })
  assert.deepEqual(ids(f.user), ['legacy'])
  const before = row(f.user)
  rejectUpdates('tracks')
  start(f.user)
  assert.match((await finish(f.user)).error, /fixture database write failed/)
  assert.deepEqual(ids(f.user), ['legacy'])
  assert.deepEqual(row(f.user), before)
  getDb().exec('DROP TRIGGER reject_update')
  rejectUpdates('settings')
  assert.throws(() => tenant.saveTenantSettings(f.user, { dirs: [], coverAuto: true }), /fixture database write failed/)
  assert.deepEqual(tenant.getTenantSettings(f.user), { dirs: [f.root], coverAuto: false })
  assert.deepEqual(row(f.user), before)
})

test('an in-flight scan cannot overwrite newer settings or restore a purged snapshot', async t => {
  const f = fixture(t)
  const audio = path.join(f.root, 'first.wav')
  write(audio, 'fixture audio')
  seed(f, [track('legacy', audio)])
  start(f.user)
  assert.equal(tenant.startTenantScan(f.user).accepted, false)
  tenant.saveTenantSettings(f.user, { coverAuto: true })
  assert.match((await finish(f.user)).error, /已变更/)
  assert.deepEqual(ids(f.user), ['legacy'])
  assert.equal(JSON.parse(row(f.user).settings).coverAuto, true)
  const pending = start(f.user)
  tenant.purgeTenantLibrary(f.user)
  for (let i = 0; i < 1000 && pending.scanState.scanning; i++) await nextTurn()
  assert.equal(pending.scanState.scanning, false)
  assert.match(pending.scanState.error, /已变更/)
  assert.deepEqual(ids(f.user), [])
  assert.deepEqual(tenant.getTenantSettings(f.user).dirs, [])
  assert.ok(fs.existsSync(f.indexFile))
  tenant.dropTenant(f.user)
  assert.deepEqual(ids(f.user), [])
})

test('track moves restore their path on database failure and an empty scan can commit', async t => {
  const f = fixture(t)
  const audio = path.join(f.root, 'first.wav')
  write(audio, 'fixture audio')
  seed(f, [track('legacy', audio)])
  assert.deepEqual(ids(f.user), ['legacy'])
  const before = row(f.user)
  rejectUpdates('tracks')
  assert.throws(() => tenant.renameTenantTrack(f.user, 'legacy', 'renamed'), /fixture database write failed/)
  assert.equal(fs.readFileSync(audio, 'utf8'), 'fixture audio')
  assert.equal(fs.existsSync(path.join(f.root, 'renamed.wav')), false)
  assert.throws(() => tenant.removeTenantTracks(f.user, ['legacy']), /fixture database write failed/)
  assert.equal(fs.readFileSync(audio, 'utf8'), 'fixture audio')
  assert.deepEqual(row(f.user), before)
  getDb().exec('DROP TRIGGER reject_update')
  const renamed = tenant.renameTenantTrack(f.user, 'legacy', 'renamed')
  assert.equal(JSON.parse(row(f.user).tracks)[0].id, renamed.newId)
  const removal = tenant.removeTenantTracks(f.user, [renamed.newId])
  assert.deepEqual(removal.removedIds, [renamed.newId])
  assert.deepEqual(JSON.parse(row(f.user).tracks), [])
  start(f.user)
  assert.equal((await finish(f.user)).error, null)
  assert.ok(row(f.user).scanned_at > 42)
})

test('quota sees the committed index within download transactions and never reuses the old JSON', async t => {
  const f = fixture(t)
  const external = path.join(f.dataPath, 'shared')
  const audio = path.join(external, 'shared.wav')
  write(audio, Buffer.alloc(100))
  seed(f, [track('legacy', audio)], { dirs: [external], adminAuthorizedDirs: [external] })
  assert.throws(() => withTransaction(() => {
    assert.equal(getDiskUsedBytes(f.user), 100)
    throw new Error('rolled back quota transaction')
  }), /rolled back quota transaction/)
  assert.equal(row(f.user), undefined)
  assert.equal(withTransaction(() => getDiskUsedBytes(f.user)), 100)
  fs.unlinkSync(audio)
  start(f.user)
  assert.equal((await finish(f.user)).error, null)
  write(audio, Buffer.alloc(100))
  assert.equal(getDiskUsedBytes(f.user), 0)
})
