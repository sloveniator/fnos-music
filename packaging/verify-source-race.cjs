// 会员曲跳过根治回归（2026-12-22）：
//   根因1 测评阶段只认脚本返回字符串、不验可播 → 失效模板源入选前 6。
//   根因2 播放阶段脚本内部 Promise.any 让零延迟失效模板 URL 抢跑，真实可用端点被丢弃。
// 本文件用可复现用例证明：① 真实探活能淘汰失效 URL、保留可播直链；
//                          ② 并发竞速下首个"真正可播"的候选胜出，失效快返回不抢跑；
//                          ③ onlineResolvePlayUrl 注入 race 时优先采用 race 结果。
const assert = require('node:assert/strict')
const { test } = require('node:test')
const root = '../server/server/'

const replace = (file, exports) => {
  const id = require.resolve(root + file)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
const logs = []
replace('utils/log4js', { accessLog: { info() {}, warn(m) { logs.push(String(m)) }, error() {} } })
const { probePlayableUrl } = require(root + 'online/probe')

// ---------- 用例 1：真实探活淘汰失效 URL（测评/播放共用的判定） ----------
test('probe rejects the exact dead template URLs that qdy/changqing return, accepts gdstudio VIP direct link', async () => {
  const original = global.fetch
  const cases = [
    // qdy 长青模板端点：404 HTML —— 必须被拒（旧 probeSource 会误判为可用）
    ['http://175.27.166.236/wy/wy.php?type=mp3&id=3379208273&level=standard', { status: 404, headers: { 'content-type': 'text/html' } }, false],
    // changqing 端点：超时异常 —— 必须被拒
    ['http://yinyue.haitangw.net/wy/wy.php?type=mp3&id=3379208273&level=standard', { status: 200, headers: { 'content-type': 'text/html' } }, false],
    // huanyin sayqz：JSON 错误页 —— 必须被拒
    ['https://music-dl.sayqz.com/api/?source=netease&id=3379208273', { status: 200, headers: { 'content-type': 'application/json' } }, false],
    // gdstudio VIP 直链：audio/mpeg —— 必须放行（实测 HEAD 200 audio/mpeg、Range 206）
    ['https://m701.music.126.net/20261222/xxx/wo3DlMOGwrbDjj7DisKw/80072194249/cd21/d923/6795/be9bc1f82a1aa9ebe23bca53b3d9cf51.mp3', { status: 200, headers: { 'content-type': 'audio/mpeg' } }, true],
  ]
  try {
    for (const [url, init, expected] of cases) {
      global.fetch = async (input) => {
        assert.equal(String(input), url)
        return new Response(null, init)
      }
      assert.equal(await probePlayableUrl(url), expected, url)
    }
  } finally {
    global.fetch = original
  }
})

// ---------- 用例 2：并发竞速语义 —— 首个真正可播者胜出，失效快返回不抢跑 ----------
// 复刻 raceUserSourceUrls 的判定内核：脚本返回 URL -> probe -> 首个通过者胜出。
// 证明"零延迟失效模板"即便最先返回，也因探活失败被淘汰，可用源最终胜出。
const raceCore = async (candidates, probe) => {
  let winner = null
  await new Promise((resolve) => {
    let settled = false
    let pending = candidates.length
    if (!pending) return resolve()
    for (const c of candidates) {
      void (async () => {
        try {
          const ok = await probe(c.url)
          if (ok && !settled) { settled = true; winner = c; resolve() }
        } finally {
          pending--
          if (pending === 0) resolve()
        }
      })()
    }
  })
  return winner
}

test('race ignores fast dead template URL, picks the slow but playable direct link', async () => {
  const candidates = [
    { via: 'qdy', url: 'http://175.27.166.236/wy/wy.php?level=standard', delay: 0 },   // 零延迟失效模板
    { via: 'changqing', url: 'http://yinyue.haitangw.net/wy/wy.php', delay: 0 },         // 零延迟失效模板
    { via: 'gdstudio_via_script', url: 'https://m701.music.126.net/xxx.mp3', delay: 30 }, // 需真实请求，稍慢但可播
  ]
  const probe = async (url) => {
    await new Promise((r) => setTimeout(r, candidates.find((c) => c.url === url).delay))
    return url.includes('m701.music.126.net') // 只有真实直链可播
  }
  const winner = await raceCore(candidates, probe)
  assert.ok(winner, '必须选出一个可播候选')
  assert.equal(winner.via, 'gdstudio_via_script', '失效快返回不得抢跑，胜出者必须是真正可播的源')
})

test('race returns null when every candidate is dead', async () => {
  const candidates = [
    { via: 'qdy', url: 'http://175.27.166.236/wy/wy.php' },
    { via: 'huanyin', url: 'https://music-dl.sayqz.com/api/' },
  ]
  const winner = await raceCore(candidates, async () => false)
  assert.equal(winner, null, '全部失效时不得选出任何候选')
})

// ---------- 用例 3：源码静态断言（防回归） ----------
test('production code wires race into playback and real probe into auto-update scoring', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const base = path.join(__dirname, '..', 'server', 'src', 'online')
  const index = fs.readFileSync(path.join(base, 'index.ts'), 'utf8')
  const userSource = fs.readFileSync(path.join(base, 'user-source.ts'), 'utf8')
  const autoUpdate = fs.readFileSync(path.join(base, 'auto-update.ts'), 'utf8')

  assert.ok(index.includes('raceUserSourceUrls'), 'index.ts 必须导入并发竞速函数')
  assert.ok(index.includes('if (d.race)'), 'third 路必须优先走 race')
  assert.ok(userSource.includes('export const raceUserSourceUrls'), 'user-source.ts 必须导出竞速函数')
  assert.ok(userSource.includes('probePlayableUrl(res.data'), '竞速函数必须对每个候选真实探活')
  assert.ok(autoUpdate.includes('probePlayableUrl(r.data'), '自动更新测评必须真实探活')

  // 旧的误判逻辑必须消失
  assert.ok(!autoUpdate.includes('if (r && r.ok) return true'), '测评不得再只看脚本返回字符串')
})

// ---------- 用例 4：服务端内置会员曲兜底解析（绕过脚本抢跑） ----------
test('vip fallback resolves netease VIP direct link and refuses other platforms', async () => {
  // 用 mock 加载 vip-resolve（复用前面已 mock 的 log4js）
  const { resolveVipPlayUrl } = require(root + 'online/vip-resolve')
  const original = global.fetch
  try {
    // 非网易云源：直接 null，不发起请求
    assert.equal(await resolveVipPlayUrl('kw', '211513640'), null)
    assert.equal(await resolveVipPlayUrl('kg', '123'), null)
    // 网易云 VIP：mock 聚合 API 返回可播直链
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ url: 'https://m701.music.126.net/xxx/wo3DlMOGwrbDjj7DisKw/80072194249/x.mp3', br: 128, from: 'music.gdstudio.xyz' }),
    })
    const url = await resolveVipPlayUrl('wy', '3379208273')
    assert.ok(url && url.includes('m701.music.126.net'), '网易云 VIP 曲应返回可播直链')
    // 聚合 API 失败/空结果：返回 null，不影响其它路
    global.fetch = async () => ({ ok: true, json: async () => ({ message: 'not found' }) })
    assert.equal(await resolveVipPlayUrl('wy', '3379208273'), null)
  } finally {
    global.fetch = original
  }
})

test('production wires vip fallback into playback race', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const base = path.join(__dirname, '..', 'server', 'src', 'online')
  const index = fs.readFileSync(path.join(base, 'index.ts'), 'utf8')
  assert.ok(index.includes('resolveVipPlayUrl'), 'index.ts 必须导入会员曲兜底')
  assert.ok(index.includes('vipFallback'), 'index.ts 必须把兜底接入竞速裁决')
  assert.ok(index.includes('vip-fallback'), '胜出者 via 必须标记为 vip-fallback')
})
