// C1 行为事件与评估回归（隔离 fixture）。Run after npm run build --prefix server.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { closeDb } = require('../server/server/db')
const events = require('../server/server/db/listen-events')

const fresh = (t) => {
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-c1-events-'))
  global.lx = { dataPath, userPath: path.join(dataPath, 'users'), config: { users: [] } }
  t.after(() => { closeDb(); fs.rmSync(dataPath, { recursive: true, force: true }) })
  return dataPath
}

test('C1 root cause: quality fields are persisted (full listen vs 3s skip are distinguishable)', async(t) => {
  fresh(t)
  events.recordEvent('alice', { trackKey: 'full|song', eventType: 'play', recommend: true })
  events.recordEvent('alice', { trackKey: 'full|song', eventType: 'progress', positionMs: 210000, durationMs: 220000, recommend: true })
  events.recordEvent('alice', { trackKey: 'full|song', eventType: 'complete', positionMs: 220000, durationMs: 220000, recommend: true })
  // 3 秒切走：只有 play + 短 progress + skip
  events.recordEvent('alice', { trackKey: 'skip|song', eventType: 'play' })
  events.recordEvent('alice', { trackKey: 'skip|song', eventType: 'progress', positionMs: 3000, durationMs: 200000 })
  events.recordEvent('alice', { trackKey: 'skip|song', eventType: 'skip', positionMs: 3000 })

  const ev = events.getEvaluation('alice', 0)
  assert.equal(ev.counts.play, 2)
  assert.equal(ev.counts.complete, 1)
  assert.equal(ev.counts.skip, 1)
  // 有效收听只算 full|song（complete 命中；skip|song 仅 3s progress 不算）
  assert.equal(ev.counts.effective, 1, '完整收听计入有效收听，3 秒切走不计入')
  assert.equal(ev.rates.completeRate, 0.5)
  assert.equal(ev.rates.skipRate, 0.5)
  assert.equal(ev.rates.effectiveRate, 0.5)
  assert.equal(ev.totalEvents, 6)
})

test('C1 recommend conversion rate = recommend_love / recommend_play', async(t) => {
  fresh(t)
  for (let i = 0; i < 4; i++) {
    events.recordEvent('bob', { trackKey: 'r' + i, eventType: 'play', recommend: true })
  }
  events.recordEvent('bob', { trackKey: 'r0', eventType: 'recommend_love', recommend: true })
  events.recordEvent('bob', { trackKey: 'r1', eventType: 'recommend_love', recommend: true })
  // 非推荐播放不计入分母
  events.recordEvent('bob', { trackKey: 'organic', eventType: 'play', recommend: false })
  const ev = events.getEvaluation('bob', 0)
  assert.equal(ev.counts.recommendPlay, 4)
  assert.equal(ev.counts.recommendLove, 2)
  assert.equal(ev.rates.recommendLoveRate, 0.5)
})

test('C1 window filter and tenant isolation', async(t) => {
  fresh(t)
  events.recordEvent('carol', { trackKey: 'a', eventType: 'play', at: Date.now() })
  events.recordEvent('carol', { trackKey: 'b', eventType: 'complete', at: Date.now() })
  // 很久以前的事件：30 天窗口应过滤掉，全量(0)应包含
  events.recordEvent('carol', { trackKey: 'old', eventType: 'play', at: Date.now() - 60 * 24 * 60 * 60 * 1000 })
  events.recordEvent('dave', { trackKey: 'c', eventType: 'play', at: Date.now() })
  const windowed = events.getEvaluation('carol', 30)
  assert.equal(windowed.counts.play, 1, '30 天窗口排除 60 天前的事件')
  const all = events.getEvaluation('carol', 0)
  assert.equal(all.counts.play, 2, '全量包含旧事件')
  assert.equal(all.counts.complete, 1)
  // 租户隔离：dave 的事件不进 carol
  assert.equal(events.getEvaluation('carol', 30).counts.complete, 1)
})

test('C1 invalid events are ignored and clear removes all', async(t) => {
  fresh(t)
  events.recordEvent('erin', { trackKey: '', eventType: 'play' })
  events.recordEvent('erin', { trackKey: 'x', eventType: 'bogus' })
  assert.equal(events.getEvaluation('erin', 0).totalEvents, 0)
  events.recordEvent('erin', { trackKey: 'x', eventType: 'play' })
  assert.equal(events.getEvaluation('erin', 0).totalEvents, 1)
  events.clearListenEvents('erin')
  assert.equal(events.getEvaluation('erin', 0).totalEvents, 0)
})
