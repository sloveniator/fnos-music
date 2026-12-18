// Repro + regression for concurrent download over-quota. Run after server build.
// Uses temporary dirs and mocked online sources; no real network or user data.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-reservation-'))
process.once('exit', () => {
  try { require('../server/server/db').closeDb() } catch {}
  fs.rmSync(dataPath, { recursive: true, force: true })
})
global.lx = {
  dataPath,
  config: { users: [{ name: 'quota-user' }] },
}

// Registered user with a tiny quota (~1.07 MB) so the test stays fast.
fs.writeFileSync(path.join(dataPath, 'users.json'), JSON.stringify({ users: [{
  name: 'quota-user', passwordHash: 'x', salt: 'x', email: 'q@example.com',
  createdAt: Date.now(), registrationYear: new Date().getFullYear(), maxGb: 0.001,
}] }))

// Stub online source: never resolves a play URL, so no real download happens.
const providers = require.resolve('../server/server/online')
require.cache[providers] = { id: providers, filename: providers, loaded: true, exports: {
  onlineAudioExt: () => 'mp3',
  onlineResolvePlayUrl: () => new Promise(() => {}),
  onlineSearch: async() => ({ list: [] }),
} }
const tenantPath = require.resolve('../server/server/library/tenant')
const realTenant = require(tenantPath)
require.cache[tenantPath].exports = { ...realTenant, startTenantScan: () => ({ accepted: false }) }

const queue = require('../server/server/downloads/queue')
// 10s * 320kbps / 8 = 400KB estimated each; 5 tasks = ~2MB > 1.07MB quota.
const song = id => ({ source: 'kw', id, name: 'song-' + id, singer: 'A', intervalMs: 10000, pic: '' })

test('concurrent enqueues cannot exceed quota', async() => {
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) => queue.enqueue('quota-user', song('c' + i))))
  const accepted = results.filter(r => r.accepted).length
  const quota = require('../server/server/user/quota').getQuota('quota-user')
  assert.ok(accepted <= 2, `expected at most 2 accepted under ~1MB quota, got ${accepted}`)
  assert.ok(quota.remainingBytes >= 0, 'remaining quota must never go negative')
})

test('releasing a task frees its reservation', async() => {
  const reservation = require('../server/server/db/reservation')
  const before = reservation.usedReserved('quota-user')
  assert.ok(before > 0, 'concurrent test should have left active reservations')
  const task = require('../server/server/downloads/queue').listTasks('quota-user')[0]
  reservation.releaseReservation(task.id)
  assert.ok(reservation.usedReserved('quota-user') < before, 'release must reduce reserved bytes')
})

test('reconcile drops orphan reservations after restart', () => {
  const reservation = require('../server/server/db/reservation')
  // 显式构造「一个活跃 + 一个孤儿」两条预占，验证 reconcile 只保留活跃项
  reservation.reserveBytes('alive-task', 'quota-user', 100_000)
  reservation.reserveBytes('orphan-task', 'quota-user', 500_000)
  assert.equal(reservation.hasReservation('alive-task'), true)
  assert.equal(reservation.hasReservation('orphan-task'), true)
  const removed = reservation.reconcile(new Set(['alive-task']))
  assert.ok(removed >= 1, 'orphan reservation should be removed')
  assert.equal(reservation.hasReservation('orphan-task'), false)
  assert.equal(reservation.hasReservation('alive-task'), true)
})
