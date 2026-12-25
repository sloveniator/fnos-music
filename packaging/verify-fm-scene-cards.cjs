// Verify the FM grid renders all channels, including the three top modes.
// Regression: routes.fm used to filter out c.tab channels (fresh/fm/familiar),
// so the "delete top pinned cards" change accidentally removed the three modes
// from the scene grid. The modes must render as ordinary cards; only the
// pinned/tab strip stays removed.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const appJs = fs.readFileSync(path.join(__dirname, '../ui/app/assets/app.js'), 'utf8')

// Extract the routes.fm body up to the next route so assertions stay scoped.
const fmStart = appJs.indexOf('routes.fm = async () =>')
assert.ok(fmStart >= 0, 'routes.fm must exist')
const fmEnd = appJs.indexOf('routes.settings = async () =>', fmStart)
const fmBody = appJs.slice(fmStart, fmEnd > 0 ? fmEnd : fmStart + 4000)

test('routes.fm renders the full channel list without filtering the three tab modes', () => {
  assert.doesNotMatch(fmBody, /filter\s*\(\s*c\s*=>\s*!c\.tab/,
    'routes.fm must not filter out tab-marked channels')
  assert.match(fmBody, /for\s*\(\s*const\s+ch\s+of\s+list\s*\)/,
    'routes.fm must iterate the full list')
})

test('reproduces the bug: tab filter drops 3 modes, full render keeps all 51', () => {
  // Channel shape mirrors server/src/online/fm.ts FM_TABS + 48 scenes.
  const tabs = [
    { key: 'fresh', name: '新鲜模式', tab: 'fresh' },
    { key: 'fm', name: '推荐频道', tab: 'fm' },
    { key: 'familiar', name: '熟悉模式', tab: 'familiar' },
  ]
  const scenes = Array.from({ length: 48 }, (_, i) => ({ key: 'scene_mode_' + i, name: '场景' + i }))
  const list = [...tabs, ...scenes]
  assert.equal(list.length, 51)

  const before = list.filter(c => !c.tab) // old buggy expression
  assert.equal(before.length, 48)
  assert.ok(!before.some(c => c.key === 'fresh' || c.key === 'fm' || c.key === 'familiar'),
    'old filter removed exactly the three modes')

  const after = list.slice() // new: iterate full list
  assert.equal(after.length, 51)
  assert.deepEqual(after.slice(0, 3).map(c => c.name), ['新鲜模式', '推荐频道', '熟悉模式'])
})

// ---- 2026-12-23 第十三阶段：播不了的在线曲直接跳下一首，不原地重试同一首 ----
const errStart = appJs.indexOf('onPlayError() {')
const errEnd = appJs.indexOf('onPlayOk() {', errStart)
const errBody = appJs.slice(errStart, errEnd > 0 ? errEnd : errStart + 2500)

test('onPlayError no longer retries the same online track in place', () => {
  assert.ok(errStart >= 0, 'onPlayError must exist')
  assert.doesNotMatch(errBody, /this\.audio\.load\(\)/,
    'onPlayError must not reload the same src (would double the server timeout)')
  assert.doesNotMatch(errBody, /!this\._errRetry/,
    'onPlayError must not gate on the removed retry flag')
  assert.match(errBody, /修复③/, 'the fast-skip fix comment must be present')
})

test('onPlayError keeps skip-to-next and FM refill resilience', () => {
  assert.match(errBody, /this\.index\s*=\s*\(this\.index \+ 1\) % this\.queue\.length/,
    'must advance to next track on failure')
  assert.match(errBody, /this\.fmRefill\(\)/,
    'FM must request a fresh batch when the queue is exhausted')
  assert.match(errBody, /this\._skips\.push\(t\.name\)/,
    'failed tracks must be recorded for the skip summary')
})
