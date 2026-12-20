// B1 元数据锁定回归（隔离 fixture，无真实网络/服务）。Run after npm run build --prefix server.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createRequire } = require('node:module')
const { test } = require('node:test')

const { closeDb } = require('../server/server/db')
const trackMeta = require('../server/server/db/track-meta')

const serverDir = path.join(__dirname, '..', 'server')
const req = createRequire(path.join(serverDir, 'package.json'))
const ID3 = req('node-id3')
const metadata = require(path.join(serverDir, 'server', 'library', 'metadata.js'))

const fresh = (t) => {
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-b1-meta-'))
  global.lx = {
    dataPath,
    userPath: path.join(dataPath, 'users'),
    config: { users: [], 'list.addMusicLocationType': 'top' },
  }
  t.after(() => {
    closeDb()
    fs.rmSync(dataPath, { recursive: true, force: true })
  })
  return dataPath
}

const TRACK = (id, over = {}) => ({
  id, name: '路径标题', singer: '路径歌手', album: '路径专辑',
  trackNum: 1, year: null, interval: null, hasCover: false,
  filePath: '', relPath: id + '.mp3', ext: 'mp3', size: 100, mtime: 1, ...over,
})

test('B1 root cause: re-scan merge does not overwrite human-confirmed locked fields', async(t) => {
  fresh(t)
  trackMeta.setOverride('alice', 't1', { name: '人工确认标题', singer: '人工歌手' })
  // 模拟重扫得到全新的解析值（路径标题），与 A4/A3 探针一致的故障输入
  const freshlyScanned = [TRACK('t1', { name: '路径标题', singer: '路径歌手' })]
  const merged = trackMeta.applyOverrides(freshlyScanned, trackMeta.listOverrides('alice'))
  assert.equal(merged[0].name, '人工确认标题', '锁定 name 覆盖重扫解析值')
  assert.equal(merged[0].singer, '人工歌手', '锁定 singer 覆盖重扫解析值')
  assert.equal(merged[0].album, '路径专辑', '未锁定字段沿用重扫解析值')
  assert.equal(freshlyScanned[0].name, '路径标题', 'applyOverrides 不改入参')
})

test('B1 setOverride is merge-style: later patch keeps previously locked fields', async(t) => {
  fresh(t)
  trackMeta.setOverride('bob', 't2', { name: '标题A', singer: '歌手A', album: '专辑A' })
  trackMeta.setOverride('bob', 't2', { name: '标题B' })
  const ov = trackMeta.getOverride('bob', 't2')
  assert.equal(ov.name, '标题B')
  assert.equal(ov.singer, '歌手A', '未提交的锁定字段保留')
  assert.equal(ov.album, '专辑A')
})

test('B1 removeOverride clears lock; applyOverrides then keeps parsed values', async(t) => {
  fresh(t)
  trackMeta.setOverride('carol', 't3', { name: '锁定名' })
  assert.equal(trackMeta.removeOverride('carol', 't3'), true)
  assert.equal(trackMeta.getOverride('carol', 't3'), undefined)
  const parsed = [TRACK('t3')]
  const merged = trackMeta.applyOverrides(parsed, trackMeta.listOverrides('carol'))
  assert.equal(merged[0].name, '路径标题')
})

test('B1 overrides are tenant-isolated', async(t) => {
  fresh(t)
  trackMeta.setOverride('u1', 'shared', { name: '甲的名称' })
  trackMeta.setOverride('u2', 'shared', { name: '乙的名称' })
  assert.equal(trackMeta.getOverride('u1', 'shared').name, '甲的名称')
  assert.equal(trackMeta.getOverride('u2', 'shared').name, '乙的名称')
  const parsed = [TRACK('shared')]
  assert.equal(trackMeta.applyOverrides(parsed, trackMeta.listOverrides('u1'))[0].name, '甲的名称')
  assert.equal(trackMeta.applyOverrides(parsed, trackMeta.listOverrides('u2'))[0].name, '乙的名称')
})

test('B1 candidate preview is read-only and surfaces dir/filename/tag sources', async(t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-b1-cand-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, '01 - 文件名标题.mp3')
  fs.writeFileSync(file, Buffer.alloc(2048))
  assert.equal(ID3.write({ title: '标签标题', artist: '标签歌手', album: '标签专辑' }, file), true)

  const before = fs.readFileSync(file)
  const rel = '艺人A/专辑B/01 - 文件名标题.mp3'
  const cands = await metadata.buildMetaCandidates(file, rel)
  const after = fs.readFileSync(file)
  assert.deepEqual(before, after, '候选预览不改文件')

  const sources = new Set(cands.map(c => c.source))
  assert.ok(sources.has('dir'), '含目录来源')
  assert.ok(sources.has('filename'), '含文件名来源')
  assert.ok(sources.has('tag'), '含内嵌标签来源')
  const tag = cands.find(c => c.source === 'tag')
  assert.equal(tag.name, '标签标题')
  assert.equal(tag.singer, '标签歌手')
})

test('B1 writeTrackTags writes mp3 ID3 and reports non-mp3 as unsupported', async(t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-b1-write-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const mp3 = path.join(dir, 'a.mp3')
  fs.writeFileSync(mp3, Buffer.alloc(2048))
  const ok = metadata.writeTrackTags(mp3, { title: '写回标题', artist: '写回歌手' })
  assert.equal(ok.ok, true)
  const parsed = metadata.parseId3v2(fs.readFileSync(mp3)).tags
  assert.equal(parsed.title, '写回标题')
  assert.equal(parsed.artist, '写回歌手')

  const flac = path.join(dir, 'a.flac')
  fs.writeFileSync(flac, Buffer.alloc(64))
  const no = metadata.writeTrackTags(flac, { title: 'x' })
  assert.equal(no.ok, false)
  assert.match(no.reason, /仅 mp3/)
})
