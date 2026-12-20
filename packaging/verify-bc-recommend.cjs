// C2 负反馈过滤与探索比例回归（隔离 fixture）。Run after npm run build --prefix server.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { closeDb } = require('../server/server/db')

let fy
function setup(t) {
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-c2-rec-'))
  const userPath = path.join(dataPath, 'users')
  fs.mkdirSync(userPath, { recursive: true })
  global.lx = { dataPath, userPath, config: { users: [] } }
  t.after(() => { closeDb(); fs.rmSync(dataPath, { recursive: true, force: true }) })
  if (!fy) fy = require('../server/server/library/for-you.js')
  return dataPath
}

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, '')

const track = (id, name, singer, album) => ({
  id, name, singer, album, trackNum: null, year: null, interval: null, hasCover: false,
  filePath: '', relPath: id + '.mp3', ext: 'mp3', size: 1, mtime: 1,
})

test('C2 root cause: parseDislikeSet + isDisliked recognize name@singer rules', async(t) => {
  setup(t)
  const set = fy.parseDislikeSet('夜曲@周杰伦\n告白气球@周杰伦\n孤勇者@陈奕迅\n\n纯歌名')
  assert.equal(set.tracks.has(norm('夜曲') + '|' + norm('周杰伦')), true)
  assert.equal(set.singers.has(norm('周杰伦')), true)
  assert.equal(fy.isDisliked('夜曲', '周杰伦', set), true)
  assert.equal(fy.isDisliked('晴天', '周杰伦', set), true, '歌手级否定命中同歌手其他曲目')
  assert.equal(fy.isDisliked('孤勇者', '陈奕迅', set), true)
  assert.equal(fy.isDisliked('纯歌名', '任意歌手', set), true, '仅歌名否定匹配任意歌手')
  assert.equal(fy.isDisliked('晴天', '林俊杰', set), false, '无关曲目不命中')
  // '#' 是内容里 @ 的转义，不是分隔符：含 # 的歌名不应被误切
  const esc = fy.parseDislikeSet('Rock#Roll@某歌手')
  assert.equal(fy.isDisliked('Rock#Roll', '某歌手', esc), true)
  assert.equal(esc.tracks.has(norm('Rock') + '|'), false, '不应把 # 当分隔符误切成仅歌名')
})

test('C2 negative feedback: disliked tracks and singers are excluded from local picks', async(t) => {
  setup(t)
  const tracks = [
    track('1', '夜曲', '周杰伦', '十一月的萧邦'),
    track('2', '晴天', '周杰伦', '叶惠美'),
    track('3', '稻香', '周杰伦', '魔杰座'),
    track('4', '演员', '周杰伦', '说好不哭'),
    track('5', '平凡之路', '朴树', '猎户星座'),
    track('6', '突然的自我', '伍佰', '泪桥'),
  ]
  // 画像强烈偏爱周杰伦，但仍要过滤掉被否定的曲目/歌手
  const prof = {
    pub: { singers: [], albums: [], signals: { played: 5, playedOnline: 0, loved: 0, playlists: 0, downloaded: 0 }, cold: false },
    singerW: new Map([[norm('周杰伦'), 1]]),
    albumW: new Map(),
  }
  const dislike = fy.parseDislikeSet('夜曲@周杰伦\n平凡之路@朴树')
  const picked = fy.pickLocal(tracks, prof, { limit: 6, seed: 123, perSingerMax: 6, dislike, explore: 0 })
  const ids = picked.map(p => p.id)
  assert.ok(!ids.includes('1'), '被否定的整曲「夜曲」不进推荐')
  assert.ok(!ids.includes('2'), '被否定歌手周杰伦的所有曲目都不进推荐（晴天/稻香/演员）')
  assert.ok(!ids.includes('3') && !ids.includes('4'))
  assert.ok(!ids.includes('5'), '被否定的「平凡之路」不进推荐')
  assert.ok(ids.includes('6'), '未否定的曲目仍可进推荐')
})

test('C2 exploration: a share of slots go to out-of-profile (weight=0) tracks, deterministically', async(t) => {
  setup(t)
  // 4 首头部歌手（weight=1）+ 4 首画像外歌手（weight=0）
  const tracks = []
  for (let i = 0; i < 4; i++) tracks.push(track('hot' + i, '歌' + i, '明星', '专辑'))
  for (let i = 0; i < 4; i++) tracks.push(track('cold' + i, '新歌' + i, '新歌手' + i, '新专辑' + i))
  const prof = {
    pub: { singers: [], albums: [], signals: { played: 9, playedOnline: 0, loved: 0, playlists: 0, downloaded: 0 }, cold: false },
    singerW: new Map([[norm('明星'), 1]]),
    albumW: new Map(),
  }
  const emptyDislike = fy.parseDislikeSet('')
  // limit=4：无探索时 4 个名额全给头部；探索 0.5 时留 2 个给画像外
  const opts = { limit: 4, seed: 42, perSingerMax: 8, dislike: emptyDislike, explore: 0.5 }
  const a = fy.pickLocal(tracks, prof, opts).map(p => p.id)
  const b = fy.pickLocal(tracks, prof, opts).map(p => p.id)
  assert.deepEqual(a, b, '同一 seed 探索结果稳定')
  const coldCount = a.filter(id => id.startsWith('cold')).length
  assert.equal(coldCount, 2, '探索比例 0.5 → 4 个名额中 2 个给画像外曲目（实测 ' + coldCount + '/4）')

  // 探索比例 0 时 4 个名额全按权重给头部歌手，画像外曲目不刻意入选
  const noExplore = fy.pickLocal(tracks, prof, { ...opts, explore: 0 }).map(p => p.id)
  assert.equal(noExplore.filter(id => id.startsWith('cold')).length, 0)
  assert.equal(noExplore.filter(id => id.startsWith('hot')).length, 4)
})
