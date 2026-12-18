// Run after the server build. Uses temporary fixture data; no real providers or server.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-tenant-downloads-'))
process.once('exit', () => {
  try { require('../server/server/db').closeDb() } catch {}
  fs.rmSync(dataPath, { recursive: true, force: true })
})
global.lx = { dataPath }
const oldTask = (id, rid, status) => ({ id, rid, status, userName: 'amy', source: 'kw' })
fs.writeFileSync(path.join(dataPath, 'downloads.json'), JSON.stringify([
  oldTask('historical', 'same', 'done'), oldTask('other-history', 'same', 'failed'),
]))
const providers = require.resolve('../server/server/online')
require.cache[providers] = { id: providers, filename: providers, loaded: true, exports: {
  onlineAudioExt: () => 'mp3',
  onlineResolvePlayUrl: () => new Promise(() => {}),
} }
const { enqueue, retryTask, getTask, removeTask } = require('../server/server/downloads/queue')
const { getQuota } = require('../server/server/user/quota')
const song = (id, intervalMs = 0) => ({ source: 'kw', id, name: id, singer: 'Artist', intervalMs, pic: '' })
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}

test('quota counts actual library files once, excluding missing files and using current size', () => {
  const nested = path.join(dataPath, 'library', 'quota-user', 'album', 'owned.mp3')
  const copy = path.join(dataPath, 'authorized-import', 'separate.mp3')
  write(nested, Buffer.alloc(100))
  write(copy, Buffer.alloc(50))
  const legacyDir = path.join(dataPath, 'libraries', 'quota-user')
  write(path.join(legacyDir, 'library-settings.json'), JSON.stringify({ dirs: [path.dirname(copy)], adminAuthorizedDirs: [path.dirname(copy)] }))
  const track = (id, filePath, size) => ({ id, filePath, size, name: id, singer: '', album: '' })
  write(path.join(legacyDir, 'library.json'), JSON.stringify({ tracks: [
    track('owned', nested, 100), track('separate', copy, 25),
    track('duplicate-path', copy, 25), track('missing', copy + '.missing', 400),
  ] }))
  assert.equal(getQuota('quota-user').usedBytes, 150)
})

test('quota rejection does not block a valid later attempt', async () => {
  const rejected = await enqueue('quota-rejected', song('retry-after-quota', 40_000_000))
  assert.match(rejected.reason, /容量不足/)
  const accepted = await enqueue('quota-rejected', song('retry-after-quota'))
  assert.equal(accepted.accepted, true)
})

test('the same online track can be queued independently by different users', async () => {
  assert.equal((await enqueue('amy', song('same'))).accepted, true)
  assert.equal((await enqueue('ben', song('same'))).accepted, true)
})

test('an active task prevents duplicate enqueue and invalid retry', async () => {
  const active = await enqueue('state-user', song('state'))
  assert.equal(active.accepted, true)
  assert.equal((await enqueue('state-user', song('state'))).accepted, false)
  const status = active.task.status
  assert.equal(retryTask(active.task.id), undefined)
  assert.equal(getTask(active.task.id).status, status)
})

test('terminal records cannot displace an active task with the same identity', async () => {
  assert.equal(retryTask('other-history'), undefined)
  assert.equal(getTask('other-history').status, 'failed')
  assert.equal(removeTask('historical'), true)
  assert.equal((await enqueue('amy', song('same'))).accepted, false)
})
