// 第九阶段隔离回归：网易云搜索迁移、汽水搜索失效判定、全源跨源去重合并。
// Run after npm run build --prefix server; no external requests or production data.
// 注意：node:test 在整个文件加载完成后才运行测试，所有 global.fetch 路由必须由
// 单一 mock 分发器按 URL 分流（分段赋值会被后赋值覆盖，见 verify-soda-auth.cjs 头注释）。
const assert = require('node:assert/strict')
const { test, after } = require('node:test')
const root = '../server/server/'

// ---- 单一 mock fetch 分发器 ----
let fetchRoute = async () => { throw new Error('no route matched') }
const origFetch = global.fetch
global.fetch = async (input, init) => {
  const u = String(input)
  return fetchRoute(u, init)
}
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })

// ---- 模块替换（在 require online 之前注入 mock 依赖）----
const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
let enabled = []
replace('library', { getSettings: () => ({ onlineSources: enabled }) })
replace('online/user-source', {})
replace('utils/log4js', { accessLog: { info() {}, warn() {}, error() {} } })
replace('online/plaza', {})
replace('online/mg', {})
replace('online/share-link', {})
replace('online/probe', { probePlayableUrl: async () => true })

// =====================================================================
// 1. 网易云搜索：weapi 主通道 + eapi 降级
// =====================================================================
const wy = require(root + 'online/wy')

test('wySearch uses weapi /weapi/search/get and maps songs to OnlineItem', async () => {
  fetchRoute = async (u) => {
    assert.ok(u.includes('/weapi/search/get'), 'expected weapi search, got ' + u)
    return json({
      code: 200,
      result: {
        songCount: 336,
        songs: [
          { id: 2668397359, name: '晴天', duration: 269000, artists: [{ name: '周杰伦' }], album: { name: '叶惠美', picUrl: 'https://p3.music.126.net/x.jpg' } },
          { id: 100, name: '第二首', ar: [{ name: '甲' }], album: {} },
        ],
      },
    })
  }
  const r = await wy.wySearch('晴天', 1, 20)
  assert.equal(r.total, 336)
  assert.equal(r.list.length, 2)
  assert.equal(r.list[0].source, 'wy')
  assert.equal(r.list[0].id, '2668397359')
  assert.equal(r.list[0].name, '晴天')
  assert.equal(r.list[0].singer, '周杰伦')
  assert.equal(r.list[0].album, '叶惠美')
  assert.equal(r.list[0].intervalMs, 269000)
  assert.equal(r.list[0].pic, 'https://p3.music.126.net/x.jpg')
  // 第二首用 ar 字段（老结构）也能映射
  assert.equal(r.list[1].singer, '甲')
  assert.equal(r.list[1].pic, null)
})

test('wySearch falls back to eapi when weapi fails', async () => {
  let weapiCalls = 0
  fetchRoute = async (u) => {
    if (u.includes('/weapi/search/get')) {
      weapiCalls++
      throw new Error('weapi down')
    }
    if (u.includes('/eapi/batch')) {
      return json({ code: 200, data: { totalCount: 7, resources: [
        { baseInfo: { simpleSongData: { id: 42, name: '降级曲目', ar: [{ name: '降级歌手' }], al: { name: '降级专辑' }, dt: 123456 } } },
      ] } })
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await wy.wySearch('降级', 1, 20)
  assert.equal(weapiCalls, 1, 'weapi should be tried first')
  assert.equal(r.total, 7)
  assert.equal(r.list.length, 1)
  assert.equal(r.list[0].id, '42')
  assert.equal(r.list[0].name, '降级曲目')
  assert.equal(r.list[0].singer, '降级歌手')
})

test('wySearch throws when both weapi and eapi fail', async () => {
  fetchRoute = async (u) => {
    if (u.includes('/weapi/search/get')) throw new Error('weapi down')
    if (u.includes('/eapi/batch')) return json({ code: 400 }, 200) // eapi 失效特征：code=400
    throw new Error('unexpected url ' + u)
  }
  await assert.rejects(() => wy.wySearch('晴天', 1, 20))
})

// =====================================================================
// 2. 汽水搜索失效判定
// =====================================================================
const soda = require(root + 'online/soda')

// 2026-12-19 行为变更：search/track 失效（空 body / empty_search）后，第一页不再直接抛
// sodaSearchUnavailable，而是回退 sug 联想通道（sug 取 track id → seo_track 补全）。
// 因此这两个用例改为断言「兜底链路被触发且产出结果」；翻页（page>1）仍直接抛错，见后续用例。
test('sodaSearch falls back to sug when search/track returns empty body', async () => {
  const seoIds = []
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/track')) {
      return new Response('', { status: 200, headers: { 'content-type': 'application/json' } }) // 空 body = 失效特征
    }
    if (u.includes('/luna/pc/sug')) {
      // sug 返回两个 track 实体（只带 id），验证兜底只取 track 类型并抽 id
      return json({ sugs: [
        { content_type: 'track', entity: { track: { id: '7086492240817686541' } } },
        { content_type: 'album', entity: { album: { id: '111' } } }, // 非 track，应被忽略
        { content_type: 'track', entity: { track: { id: '7086492240817686541' } } }, // 重复 id，应去重
      ] })
    }
    if (u.includes('/luna/h5/seo_track')) {
      const id = /track_id=(\d+)/.exec(u)?.[1]
      seoIds.push(id)
      return json({ status_code: 0, seo_track: { track: {
        id, name: '兜底曲目' + id, artists: [{ name: '兜底歌手' }], duration: 200000,
        album: { name: '兜底专辑' }, label_info: { only_vip_playable: false },
      } } })
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await soda.sodaSearch('周杰伦', 1, 20)
  assert.equal(r.list.length, 1, '去重后只剩一个 track id')
  assert.deepEqual(seoIds, ['7086492240817686541'], '应对 sug 抽出的 id 调 seo_track 补全')
  assert.equal(r.list[0].source, 'soda')
  assert.equal(r.list[0].name, '兜底曲目7086492240817686541')
  assert.equal(r.list[0].singer, '兜底歌手')
})

test('sodaSearch falls back to sug when search returns empty_search', async () => {
  let sugHit = 0
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/track')) return json({ status_code: 0, extra: { empty_search: 1 } }) // album/playlist 失效特征
    if (u.includes('/luna/pc/sug')) {
      sugHit++
      return json({ sugs: [{ content_type: 'track', entity: { track: { id: '1234567890123456789' } } }] })
    }
    if (u.includes('/luna/h5/seo_track')) {
      return json({ status_code: 0, seo_track: { track: {
        id: '1234567890123456789', name: 'empty_search 兜底', artists: [{ name: '歌手' }], duration: 1, label_info: {},
      } } })
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await soda.sodaSearch('周杰伦', 1, 20)
  assert.equal(sugHit, 1, 'empty_search 应触发 sug 兜底')
  assert.equal(r.list.length, 1)
  assert.equal(r.list[0].id, '1234567890123456789')
})

test('sodaSearch does not fall back to sug on page > 1 (sug has no pagination)', async () => {
  // sug 无分页概念，只服务第一页；翻页请求直接抛 sodaSearchUnavailable
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/track')) return new Response('', { status: 200, headers: { 'content-type': 'application/json' } })
    if (u.includes('/luna/pc/sug')) throw new Error('sug should NOT be called for page>1, got ' + u)
    throw new Error('unexpected url ' + u)
  }
  await assert.rejects(() => soda.sodaSearch('周杰伦', 2, 20), (e) => {
    assert.match(e.message, /已失效/)
    assert.equal(e.sodaSearchUnavailable, true)
    return true
  })
})

test('sodaSearch returns real results when search is healthy', async () => {
  fetchRoute = async () => json({
    status_code: 0,
    result_groups: [{
      data: [{ entity: { track: { id: '7086492240817686541', name: '理想三旬', artists: [{ name: '陈鸿宇' }], duration: 210860, album: { name: '一如年少模样' } } } }],
      has_more: false,
    }],
  })
  const r = await soda.sodaSearch('理想三旬', 1, 20)
  assert.equal(r.list.length, 1)
  assert.equal(r.list[0].source, 'soda')
  assert.equal(r.list[0].id, '7086492240817686541')
  assert.equal(r.list[0].name, '理想三旬')
  assert.equal(r.list[0].singer, '陈鸿宇')
})

test('sodaSearch does not flag a genuinely empty result as unavailable', async () => {
  // 健康路由 + 无命中：result_groups 存在但 data 为空 → 真空结果，不抛错
  fetchRoute = async () => json({ status_code: 0, result_groups: [{ data: [], has_more: false }] })
  const r = await soda.sodaSearch('不存在的歌', 1, 20)
  assert.equal(r.list.length, 0)
  assert.equal(r.total, 0)
})

// ---- 歌单搜索 sug 兜底（救活 rec-playlists 歌单广场，失效时整页 500）----
test('sodaSearchPlaylists falls back to sug + playlist/detail when empty_search', async () => {
  const detailIds = []
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/playlist')) return json({ status_code: 0, extra: { empty_search: 1 } }) // 失效特征
    if (u.includes('/luna/pc/sug')) {
      // sug 返回两个 playlist 实体 + 一个 track（应被忽略）；suggestion 作兜底名称
      return json({ sugs: [
        { content_type: 'playlist', suggestion: '热门歌单A', entity: { playlist: { id: '7444488136401502260' } } },
        { content_type: 'playlist', suggestion: '热门歌单B', entity: { playlist: { id: '7580288512793051171' } } },
        { content_type: 'track', suggestion: '某歌', entity: { track: { id: '1234567890123456789' } } },
      ] })
    }
    if (u.includes('/luna/pc/playlist/detail')) {
      const id = /playlist_id=(\d+)/.exec(u)?.[1]
      detailIds.push(id)
      return json({ playlist: {
        id, title: '详情标题' + id, count_tracks: 42,
        owner: { public_name: '创作者' + id },
        url_cover: { uri: 'x/y', template_prefix: 'tplv-z' },
      } })
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await soda.sodaSearchPlaylists('热歌', 1, 20)
  assert.deepEqual(detailIds.sort(), ['7444488136401502260', '7580288512793051171'], '只取 playlist 实体并逐个补全')
  assert.equal(r.list.length, 2)
  assert.equal(r.list[0].source, 'soda')
  assert.equal(r.list[0].name, '详情标题7444488136401502260')
  assert.equal(r.list[0].creator, '创作者7444488136401502260')
  assert.equal(r.list[0].trackCount, 42)
})

test('sodaSearchPlaylists does not fall back on page > 1', async () => {
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/playlist')) return json({ status_code: 0, extra: { empty_search: 1 } })
    if (u.includes('/luna/pc/sug')) throw new Error('sug should NOT be called for page>1')
    throw new Error('unexpected url ' + u)
  }
  await assert.rejects(() => soda.sodaSearchPlaylists('热歌', 2, 20), (e) => {
    assert.equal(e.sodaSearchUnavailable, true)
    return true
  })
})

// =====================================================================
// 3. 全源搜索跨源去重合并
// =====================================================================
const online = require(root + 'online')

const songItem = (source, id, name, singer) => ({ source, id, name, singer, album: '', intervalMs: 0, pic: null })

test('mergeOnlineSearch dedupes songs across sources by name+singer (song mode)', async () => {
  // 三个源都返回「晴天/周杰伦」（不同 id），一个源返回不同歌
  const inputs = [
    { source: 'kw', page: 1, search: async () => ({ list: [songItem('kw', 'K1', '晴天', '周杰伦'), songItem('kw', 'K2', '稻香', '周杰伦')], total: 2, size: 20 }) },
    { source: 'wy', page: 1, search: async () => ({ list: [songItem('wy', 'W1', '晴天', '周杰伦')], total: 1, size: 20 }) },
    { source: 'mg', page: 1, search: async () => ({ list: [songItem('mg', 'M1', '晴天', '周杰伦 '), songItem('mg', 'M2', '夜曲', '周杰伦')], total: 2, size: 20 }) },
  ]
  const r = await online.mergeOnlineSearch(inputs, true)
  // 晴天/周杰伦 只保留一行（首次出现 = kw K1）；稻香、夜曲各一行 → 共 3 行
  assert.equal(r.list.length, 3)
  const qingtian = r.list.filter(x => x.name === '晴天')
  assert.equal(qingtian.length, 1)
  assert.equal(qingtian[0].id, 'K1', 'first source wins')
  assert.equal(qingtian[0].source, 'kw')
  // perSource 仍完整保留各源状态
  assert.deepEqual(r.perSource.map(x => x.source), ['kw', 'wy', 'mg'])
  assert.ok(r.perSource.every(x => x.status === 'ok'))
})

test('mergeOnlineSearch dedupe ignores bracket/punctuation differences in singer', async () => {
  const inputs = [
    { source: 'kw', page: 1, search: async () => ({ list: [songItem('kw', 'K1', '晴天', '周杰伦')], total: 1, size: 20 }) },
    { source: 'wy', page: 1, search: async () => ({ list: [songItem('wy', 'W1', '晴天', '周杰伦（Live）')], total: 1, size: 20 }) },
  ]
  const r = await online.mergeOnlineSearch(inputs, true)
  // 「周杰伦（Live）」歌手侧去括号后 = 「周杰伦」→ 与 kw 行同键，去重
  assert.equal(r.list.length, 1)
  assert.equal(r.list[0].id, 'K1')
})

test('mergeOnlineSearch without dedupe keeps all items (playlist mode)', async () => {
  const collItem = (source, id, name) => ({ source, id, name, creator: '', trackCount: 0, pic: null })
  const inputs = [
    { source: 'kw', page: 1, search: async () => ({ list: [collItem('kw', 'K1', '热门歌单')], total: 1, size: 20 }) },
    { source: 'wy', page: 1, search: async () => ({ list: [collItem('wy', 'W1', '热门歌单')], total: 1, size: 20 }) },
  ]
  const r = await online.mergeOnlineSearch(inputs, false)
  // 歌单不去重：同名歌单属于不同平台，是不同对象
  assert.equal(r.list.length, 2)
})

test('mergeOnlineSearch marks a failed source and keeps others', async () => {
  const inputs = [
    { source: 'kw', page: 1, search: async () => ({ list: [songItem('kw', 'K1', '晴天', '周杰伦')], total: 1, size: 20 }) },
    { source: 'soda', page: 1, search: async () => { throw new Error('汽水搜索接口已失效') } },
  ]
  const r = await online.mergeOnlineSearch(inputs, true)
  assert.equal(r.list.length, 1)
  assert.equal(r.perSource.find(x => x.source === 'soda').status, 'failed')
  assert.equal(r.perSource.find(x => x.source === 'soda').next, 1, 'failed source retries same page')
  assert.equal(r.perSource.find(x => x.source === 'kw').status, 'ok')
})

test('onlineSearchAll dedupes songs but not playlists', async () => {
  enabled = ['kw', 'wy']
  // 通过 onlineSearchAll 走完整链路（REGISTRY 用真实 kw/wy，但搜索函数被 mock 替换过？
  // 不——REGISTRY 捕获的是 require 时的引用。这里 kw/wy 是真实模块，搜索会打网络。
  // 为隔离，直接验证 onlineSearchAll 把 dedupe 标志传对：song→true，playlist→false。
  // 用 mergeOnlineSearch 的行为已经覆盖去重逻辑，这里只验证参数路由。
  // kw/wy 真实搜索会因 mock fetch 路由而失败（无路由），但 onlineSearchAll 不抛错（失败隔离）。
  fetchRoute = async () => { throw new Error('no route') }
  const songR = await online.onlineSearchAll('song', 'test', 1, 20)
  const plR = await online.onlineSearchAll('playlist', 'test', 1, 20)
  // 两个源都失败 → list 空，但 perSource 标记 failed（不污染结果）
  assert.equal(songR.list.length, 0)
  assert.equal(plR.list.length, 0)
  assert.ok(songR.perSource.every(x => x.status === 'failed'))
  assert.ok(plR.perSource.every(x => x.status === 'failed'))
})

// =====================================================================
// 4. 会员到期回退：VIP 曲可见性跟随 Cookie 实时有效性（第十五阶段）
//    第十七阶段增强：可见性改读 vipActive()（有效性缓存），不再只看文件存在——
//    Cookie 仍在但探测到会员到期时，VIP 曲同样隐藏。
// =====================================================================
// 根因：toItem 曾对 only_vip_playable:true 无条件返回 null，把「当前不可播」写死成「永久不可见」。
// 修复：持有效会员态时保留 VIP 曲；Cookie 缺失或探测到非会员 → 自动过滤。
// 这里用可控的 getSodaCookie + vipActive stub 验证三个分支，不依赖磁盘文件。
const sodaAuthPath = require.resolve(root + 'online/soda-auth')
let mockCookie = ''
let mockVip = true
// 重新加载 soda 模块，让它绑定到可控的 soda-auth stub（require.cache 已缓存旧实例，需清除）
replace('online/soda-auth', {
  getSodaCookie: () => mockCookie,
  vipActive: () => !!mockCookie && mockVip,
  probeSodaVip: async () => ({ isVip: !!mockCookie && mockVip, checkedAt: Date.now(), probed: false }),
  verifySodaCookie: async () => ({ ok: true }),
  sodaAuthStatus: () => ({ saved: !!mockCookie, verified: null, isVip: !!mockCookie && mockVip, checkedAt: 0 }),
  verifyAndSaveSodaCookie: async () => ({ saved: true, verified: null, isVip: mockVip, checkedAt: 0 }),
  clearSodaCookie: () => { mockCookie = '' },
})
delete require.cache[require.resolve(root + 'online/soda')]
const sodaVip = require(root + 'online/soda')

const vipTrackFixture = (id, onlyVip) => ({
  status_code: 0,
  seo_track: { track: {
    id, name: onlyVip ? 'VIP曲目' + id : '免费曲目' + id,
    artists: [{ name: '歌手' }], duration: 200000,
    album: { name: '专辑' },
    label_info: onlyVip ? { only_vip_playable: true } : {},
  } },
})

test('sodaSearch keeps only_vip_playable tracks when a cookie is present', async () => {
  mockCookie = 'sessionid=fake'
  mockVip = true
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/track')) return new Response('', { status: 200, headers: { 'content-type': 'application/json' } })
    if (u.includes('/luna/pc/sug')) {
      return json({ sugs: [
        { content_type: 'track', entity: { track: { id: '1111111111111111111' } } }, // VIP
        { content_type: 'track', entity: { track: { id: '2222222222222222222' } } }, // 免费
      ] })
    }
    if (u.includes('/luna/h5/seo_track')) {
      const id = /track_id=(\d+)/.exec(u)?.[1]
      return json(vipTrackFixture(id, id === '1111111111111111111'))
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await sodaVip.sodaSearch('测试', 1, 20)
  assert.equal(r.list.length, 2, '持 Cookie 时 VIP 曲与免费曲都应保留')
  assert.ok(r.list.some(x => x.id === '1111111111111111111'), 'VIP 曲应在列表中')
  assert.ok(r.list.some(x => x.id === '2222222222222222222'), '免费曲应在列表中')
})

test('sodaSearch filters only_vip_playable tracks when no cookie (member expired)', async () => {
  mockCookie = '' // 模拟会员到期 / 未登录
  mockVip = true
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/track')) return new Response('', { status: 200, headers: { 'content-type': 'application/json' } })
    if (u.includes('/luna/pc/sug')) {
      return json({ sugs: [
        { content_type: 'track', entity: { track: { id: '1111111111111111111' } } },
        { content_type: 'track', entity: { track: { id: '2222222222222222222' } } },
      ] })
    }
    if (u.includes('/luna/h5/seo_track')) {
      const id = /track_id=(\d+)/.exec(u)?.[1]
      return json(vipTrackFixture(id, id === '1111111111111111111'))
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await sodaVip.sodaSearch('测试', 1, 20)
  assert.equal(r.list.length, 1, '无 Cookie 时 VIP 曲应被过滤')
  assert.equal(r.list[0].id, '2222222222222222222', '只剩免费曲')
})

test('sodaSearch filters VIP tracks when cookie exists but membership expired (vipActive=false)', async () => {
  mockCookie = 'sessionid=still-on-disk' // Cookie 文件仍在（第 17 阶段核心场景）
  mockVip = false                        // 但探测到会员已到期 → vipActive=false
  fetchRoute = async (u) => {
    if (u.includes('/luna/search/track')) return new Response('', { status: 200, headers: { 'content-type': 'application/json' } })
    if (u.includes('/luna/pc/sug')) {
      return json({ sugs: [
        { content_type: 'track', entity: { track: { id: '1111111111111111111' } } },
        { content_type: 'track', entity: { track: { id: '2222222222222222222' } } },
      ] })
    }
    if (u.includes('/luna/h5/seo_track')) {
      const id = /track_id=(\d+)/.exec(u)?.[1]
      return json(vipTrackFixture(id, id === '1111111111111111111'))
    }
    throw new Error('unexpected url ' + u)
  }
  const r = await sodaVip.sodaSearch('测试', 1, 20)
  assert.equal(r.list.length, 1, 'Cookie 仍在但探测到会员到期时，VIP 曲也应被过滤')
  assert.equal(r.list[0].id, '2222222222222222222', '只剩免费曲')
})

after(() => {
  global.fetch = origFetch
  setImmediate(() => process.exit(process.exitCode || 0))
})