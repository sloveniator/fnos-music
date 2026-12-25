// Run after npm run build --prefix server; no external requests or production data.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { findSodaShare, resolveSodaShare, previewSodaShare } = require('../server/server/online/share-link')
const root = '../server/server/'
const track = 'https://music.douyin.com/qishui/share/track?track_id=7687081087147182134'
const short = 'https://qishui.douyin.com/s/iXXkj6jR/'
const playlist = 'https://www.qishui.com/share/playlist?playlist_id=7483742879434457125'
const html = loaderData => new Response('<script>window._ROUTER_DATA = ' + JSON.stringify({ loaderData }) + ';</script>', { headers: { 'content-type': 'text/html; charset=utf-8' } })

test('Qishui short and official track page normalize to the same string ID', async () => {
  const request = async (url, opts) => {
    assert.equal(url, short)
    assert.equal(opts.redirect, 'manual')
    return new Response(null, { status: 302, headers: { location: track + '&tracking=discard' } })
  }
  const a = await resolveSodaShare(findSodaShare('分享《月下叙话》 ' + short + '。打开汽水'), request)
  const b = await resolveSodaShare(findSodaShare(track), () => assert.fail('direct reference makes no redirect request'))
  assert.deepEqual(a, b)
  assert.equal(a.id, '7687081087147182134')
  const preview = await previewSodaShare(new URL(track), async () => html({ track_page: { track_id: a.id,
    audioWithLyricsOption: { trackName: '月下叙话', artistName: '一只啄木鸟', url: 'not-public-metadata' },
  } }))
  assert.equal(preview.list[0].name, '月下叙话')
  assert.equal(preview.metadataOnly, true)
  assert.doesNotMatch(JSON.stringify(preview), /not-public-metadata/)
})

test('redirects stay on official paths and missing or oversized metadata cannot be imported', async () => {
  assert.equal(findSodaShare('https://example.invalid/?https://qishui.douyin.com/s/foo/'), null)
  assert.throws(() => findSodaShare('http://qishui.douyin.com/s/foo/'), /不支持/)
  assert.throws(() => findSodaShare(track + '&track_id=1'), /不支持/)
  let count = 0
  await assert.rejects(resolveSodaShare(new URL(short), async () => {
    count++
    return new Response(null, { status: 302, headers: { location: 'https://example.invalid/' } })
  }), /无法解析/)
  assert.equal(count, 1)
  for (const request of [async () => html({}), async () => new Response('x'.repeat(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'text/html' } })]) {
    const preview = await previewSodaShare(new URL(playlist), request)
    assert.equal(preview.unavailable, true)
    assert.deepEqual(preview.list, [])
    assert.equal(preview.officialUrl, playlist)
  }
})

const fakeTrack = (id, name) => ({ type: 'track', entity: { track: { id, name, artists: [{ name: '甲' }] } } })
const playlistFixture = () => previewSodaShare(new URL(playlist), async () => html({ playlist_page: {
  playlistInfo: { id: '7483742879434457125', title: '公开歌单', count_tracks: 4 },
  medias: [fakeTrack('20', '第二十'), fakeTrack(null, '没有 ID'), fakeTrack('10', '第十'), fakeTrack('20', '重复')],
} }))

// Mock network adapters and the user action boundary before modules capture their imports.
const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
let enabled = []
const settings = { getSettings: () => ({ onlineSources: enabled }) }
replace('library', settings)
replace('online/user-source', {})
replace('utils/log4js', { accessLog: { info() {}, warn() {}, error() {} } })
const calls = []
let mode = 'healthy'
let feedModes = true // 汽水 feed/mode 频道目录是否可用（第二十阶段：验证频道目录静态兜底）
let mixAvailable = true // discover/mix 歌单通道是否可用（第二十一阶段：验证三频道降级）
const hit = (source, name, page = 1) => ({ list: [{ source, id: source + name, name }], total: 50, size: 20, page })
const kw = { kwSearch: async q => { calls.push('kw'); return hit('kw', q) }, kwSearchPlaylists: async () => ({ list: [] }) }
const soda = {
  sodaFeedModes: async () => {
    if (!feedModes) throw new Error('feed/mode unavailable')
    return ['one', 'two'].map(key => ({ key, name: key, sceneId: key, pic: null }))
  },
  sodaSearch: async q => {
    calls.push('soda')
    if (mode === 'failure' || (mode === 'empty channel' && q !== '音乐')) throw new Error('source unavailable')
    return hit('soda', q)
  },
  sodaSearchPlaylists: async () => ({ list: [] }),
  // 第二十一阶段：三频道 discover/mix 歌单通道（mock 歌单 id 用 mix_ 前缀区分源）
  sodaDiscoverMixPlaylists: async (sub) => {
    if (!mixAvailable) throw new Error('discover/mix unavailable')
    return [1, 2, 3].map(i => ({ source: 'soda', id: 'mix_' + sub + '_' + i, name: 'mix' + i, creator: '', trackCount: 30, pic: null }))
  },
  sodaPlaylistDetail: async (id) => {
    // mix_ 前缀歌单 → soda 曲目；其余 → 按 kw 处理（保持既有 FM 测试行为）
    if (String(id).startsWith('mix_')) return { info: { source: 'soda', id, name: id, creator: '', trackCount: 30, pic: null }, list: [0, 1, 2].map(i => ({ source: 'soda', id: id + '_' + i, name: 'sodatrack' + i, singer: '甲', album: '', intervalMs: 1, pic: null })) }
    throw new Error('unknown playlist')
  },
}
replace('online/kw', kw)
replace('online/soda', soda)
replace('online/wy', { WY_BOARDS: [], wySearch: async () => ({ list: [], total: 0, size: 20 }) })
replace('online/mg', {})
replace('online/plaza', {})
const { onlineSearchAll, mergeOnlineSearch } = require(root + 'online')

test('all-source search retains successes and independently advances or retries the next page', async () => {
  enabled = ['kw', 'soda', 'wy']
  mode = 'failure'
  const result = await onlineSearchAll('song', 'test', 1, 20)
  assert.deepEqual(result.list.map(x => x.source), ['kw'])
  assert.deepEqual(result.perSource, [{ source: 'kw', next: 2, status: 'ok' }, { source: 'soda', next: 1, status: 'failed' }, { source: 'wy', next: null, status: 'empty' }])
  mode = 'healthy'
  const retry = await onlineSearchAll('song', 'test', 1, 20, { soda: 1 })
  assert.deepEqual(retry.list.map(x => x.source), ['soda'])
  assert.equal(retry.perSource[0].next, 2)
  assert.deepEqual(await mergeOnlineSearch([]), { list: [], perSource: [] })
})

test('FM is independent of online-source toggle, prefers Qishui and falls back for an empty channel pool (stage 21)', async () => {
  const { fmNext, fmEnabledSources } = require(root + 'online/fm')
  // 2026-12-20 架构修正：FM 彻底独立于 onlineSources 开关，源栈恒定汽水优先+酷我兜底
  assert.deepEqual(fmEnabledSources(), ['soda', 'kw'], 'FM source stack must be fixed regardless of onlineSources toggle')
  // 在线源全关时 FM 仍须开台（汽水探活 ok → 用汽水）
  enabled = []
  calls.length = 0
  assert.equal((await fmNext('one', [], 1)).list[0].source, 'soda')
  assert.ok(calls.every(c => c === 'soda'), 'FM must use Qishui even when onlineSources is empty')
  // 汽水探活失效（empty channel：除「音乐」外都抛错）→ 降级酷我
  mode = 'empty channel'
  assert.equal((await fmNext('two', [], 1)).list[0].source, 'kw', 'FM must fall back to kw when Qishui probe fails')
  mode = 'healthy'
  // 在线源怎么设都不影响 FM 用汽水
  enabled = ['kw']
  assert.equal((await fmNext('one', [], 1)).list[0].source, 'soda')
  enabled = ['soda', 'kw', 'wy']
  assert.equal((await fmNext('one', [], 1)).list[0].source, 'soda')
})

test('FM channel directory falls back to static list when Qishui feed/mode fails (stage 20)', async () => {
  const { fmChannels, fmNext, fmClearChannelCache, fmClearPoolCache, fmClearSourceProbe } = require(root + 'online/fm')
  // 隔离：清掉前序测试留下的频道/内容池/探活缓存，确保本测试从「无缓存」状态开始
  fmClearChannelCache()
  fmClearPoolCache()
  fmClearSourceProbe()
  // 汽水频道目录失效：fmChannels 不再抛错，回退静态频道（含 scene_mode_emo 等 RECIPES 键）
  feedModes = false
  const list = await fmChannels()
  assert.ok(Array.isArray(list) && list.length > 0, 'fallback channel directory must be non-empty')
  assert.ok(list.some(c => c.key === 'scene_mode_emo'), 'fallback must include RECIPES keys')
  assert.ok(list.every(c => typeof c.desc === 'string' && c.desc.length > 0), 'fallback channels need desc')
  // 兜底频道显示中文名（与汽水正常态对齐），不是键名派生的英文
  const emo = list.find(c => c.key === 'scene_mode_emo')
  assert.equal(emo.name, '深夜 EMO', 'fallback channel must show Chinese name')
  assert.ok(list.every(c => c.name && !/^scene_mode_/.test(c.name)), 'no fallback channel may expose raw scene_mode_ key')
  // 汽水「内容」也失效（search 全抛错）时 FM 仍能开台：降级酷我取到曲目。
  // 注意 2026-12-20 架构修正：FM 不再看 enabled 开关，降级只取决于汽水内容是否真失效。
  enabled = ['kw', 'soda']
  mode = 'failure'
  fmClearSourceProbe()
  const next = await fmNext('scene_mode_emo', [], 1)
  assert.equal(next.key, 'scene_mode_emo')
  assert.equal(next.list[0].source, 'kw', 'soda content dead → FM pool must fall back to kw')
  mode = 'healthy'
  // 汽水恢复：频道缓存 TTL 内不重拉（仍为兜底）；清缓存后重新拉取应切回汽水动态目录（one/two）
  feedModes = true
  const cached = await fmChannels()
  assert.ok(cached.some(c => c.key === 'scene_mode_emo'), 'channel cache stays within TTL')
  fmClearChannelCache()
  const recovered = await fmChannels()
  // 2026-12-20 主人拍板：FM 页不再显示顶部三频道卡，但三频道保留为隐藏频道
  // （isFmTab 仍识别、fm/next 仍可开台，兼容历史 gusi-fm-key），故目录顺序不变。
  assert.deepEqual(recovered.slice(0, 5).map(c => c.key), ['fresh', 'fm', 'familiar', 'one', 'two'],
    'recovered directory keeps hidden modes and prioritizes upstream scenes')
  assert.equal(recovered.filter(c => !c.tab).length, 48)
  assert.equal(new Set(recovered.map(c => c.key)).size, recovered.length)
})

test('FM three tabs stay hidden but resolvable (2026-12-20 UI removal)', async () => {
  const { fmChannels, fmClearChannelCache, isFmTab, fmChannel } = require(root + 'online/fm')
  fmClearChannelCache()
  feedModes = false
  let list = await fmChannels()
  // 三频道仍在目录最前（隐藏频道，前端不再渲染 tab 条）
  assert.deepEqual(list.slice(0, 3).map(c => c.key), ['fresh', 'fm', 'familiar'],
    'hidden FM tabs must still lead the directory even when feed/mode is dead')
  assert.equal(list[0].name, '新鲜模式')
  assert.equal(list[1].name, '推荐频道')
  assert.equal(list[2].name, '熟悉模式')
  assert.ok(list.slice(0, 3).every(c => c.tab), 'three tabs must carry tab marker')
  assert.ok(list.slice(3).every(c => !c.tab), 'scene channels must not carry tab marker')
  assert.equal(list.filter(c => !c.tab).length, 48, 'offline fallback must have 48 scenes')
  assert.ok(['fresh', 'fm', 'familiar'].every(isFmTab) && !isFmTab('scene_mode_emo'), 'isFmTab must recognize exactly the three tabs')
  // 隐藏频道仍可单独解析（历史 gusi-fm-key 恢复依赖）
  assert.equal((await fmChannel('familiar'))?.name, '熟悉模式')
  // 汽水恢复后三频道仍在，且场景频道跟在其后（mock feed/mode 返回 one/two）
  feedModes = true
  fmClearChannelCache()
  list = await fmChannels()
  assert.deepEqual(list.slice(0, 3).map(c => c.key), ['fresh', 'fm', 'familiar'],
    'hidden FM tabs must still lead even when feed/mode is alive')
  assert.ok(list.some(c => c.key === 'one') && list.some(c => c.key === 'two'), 'scene channels must follow the tabs')
})

test('FM three tabs pool from discover/mix and degrade through search to kw (stage 21)', async () => {
  const { fmNext, fmClearChannelCache, fmClearPoolCache, fmClearSourceProbe } = require(root + 'online/fm')
  const reset = () => { fmClearChannelCache(); fmClearPoolCache(); fmClearSourceProbe() }
  // 2026-12-20 架构修正：FM 恒有汽水+酷我两源，不再受 enabled 开关影响；降级链 = discover/mix → 汽水搜索 → 酷我
  reset()
  // ① discover/mix 可用：三频道取到 discover/mix 的 soda 曲目（独立于 enabled 开关）
  enabled = ['kw']
  mode = 'healthy'
  mixAvailable = true
  const ok = await fmNext('familiar', [], 5)
  assert.ok(ok.list.length > 0, 'tab must open')
  assert.ok(ok.list.some(x => x.source === 'soda'), 'tab pool must contain discover/mix soda tracks independent of source toggle')
  // ② discover/mix 失效但汽水搜索可用：三频道降级到汽水搜索建池，仍开台且为 soda
  mixAvailable = false
  reset()
  const searchFallback = await fmNext('fresh', [], 5)
  assert.ok(searchFallback.list.length > 0, 'tab must still open when discover/mix is dead')
  assert.ok(searchFallback.list.every(x => x.source === 'soda'), 'discover/mix dead but Qishui search alive → pool from Qishui search')
  // ③ discover/mix 与汽水搜索都失效：降级酷我兜底
  mode = 'failure'
  reset()
  const kwFallback = await fmNext('fresh', [], 5)
  assert.ok(kwFallback.list.length > 0, 'tab must open even when both discover/mix and Qishui search are dead')
  assert.ok(kwFallback.list.every(x => x.source === 'kw'), 'discover/mix + Qishui search dead → pool must fall back to kw')
  // ④ discover/mix 恢复：清池/探活缓存后重新取到 soda 曲目
  mixAvailable = true
  mode = 'healthy'
  reset()
  const recovered = await fmNext('fresh', [], 5)
  assert.ok(recovered.list.some(x => x.source === 'soda'), 'tab pool must recover soda tracks once discover/mix is back')
})

test('share save appends public IDs in original order and a repeat makes no list action', async () => {
  const state = [{ id: 'kw_0' }]
  const manager = { getListMusics: async () => state }
  const users = { getUserSpace: () => ({ listManage: { listDataManage: manager, getListData: async () => ({ userList: [{ id: 'u1' }] }) } }) }
  replace('user', users)
  replace('library/tenant', {})
  let changed = 0
  replace('modules/list/sync/handler', { handleListAction: async (user, action) => {
    assert.equal(user, 'listener')
    assert.equal(action.action, 'list_music_add')
    assert.equal(action.data.addMusicLocationType, 'bottom')
    changed++
    state.push(...action.data.musicInfos)
  } })
  const { addSharedTracks } = require(root + 'web/playlists')
  const p = await playlistFixture()
  assert.deepEqual(p.list.map(x => x.id), ['20', '10', '20'])
  await assert.rejects(addSharedTracks('listener', 'missing', p.list), /存在/)
  assert.equal(await addSharedTracks('listener', 'u1', p.list), 2)
  assert.deepEqual(state.map(x => x.id), ['kw_0', 'soda_20', 'soda_10'])
  assert.equal(state[1].meta.shareOnly, true)
  assert.equal(await addSharedTracks('listener', 'u1', p.list), 0)
  assert.equal(changed, 1)
})
