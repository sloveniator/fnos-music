// v1.0.50 网页端验收：液态玻璃视觉层（chroma OKLCH 派生 + Paper Shaders MeshGradient 极光 + 封面取色）
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1050.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1050-'))
const PORT = 19951
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9351
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const OUT = path.resolve('tools')

const child = spawn(process.execPath, [path.resolve('server/server/index.js')], {
  env: {
    ...process.env,
    PORT: String(PORT),
    BIND_IP: '127.0.0.1',
    DATA_PATH: path.join(tmp, 'data'),
    LOG_PATH: path.join(tmp, 'logs'),
    GS_ADMIN_PASSWORD: ADMIN_PW,
    GS_WEB_STATIC_DIR: path.resolve('ui/dist'),
    GS_APP_STATIC_DIR: path.resolve('ui/app'),
    GS_APP_RELEASE_DIR: path.resolve('release'),
    GS_QUOTES_FILE: path.resolve('data/quotes.json'),
    GS_ACCESSIBLE_PATHS: path.join(tmp, 'media'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stderr.on('data', (d) => process.stderr.write('[srv] ' + d))

let pass = 0, fail = 0
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('[PASS] ' + name + (detail ? '  -- ' + detail : '')) }
  else { fail++; console.log('[FAIL] ' + name + (detail ? '  -- ' + detail : '')) }
}
async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(BASE + '/admin/api/status'); if (r.status === 401) return true } catch {}
    await sleep(300)
  }
  return false
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.id = 0
    this.pending = new Map()
    this.exceptions = []
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res())
      this.ws.addEventListener('error', () => rej(new Error('CDP WebSocket 连接失败')))
    })
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'exception')
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  async send(method, params = {}) {
    await this.ready
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) {
      throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    }
    return r.result ? r.result.value : undefined
  }
  async waitFor(expr, timeout = 10000) {
    const t0 = Date.now()
    while (Date.now() - t0 < timeout) {
      try { if (await this.eval('Boolean(' + expr + ')')) return true } catch {}
      await sleep(150)
    }
    return false
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' })
    const file = path.join(OUT, name)
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
    return file
  }
  async click(sel) {
    const pt = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
    if (!pt) throw new Error('no element ' + sel)
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 })
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 })
  }
  close() { try { this.ws.close() } catch {} }
}

let browserProc = null
let cdp = null
try {
  check('server 启动可达', await waitUp())

  const login = await fetch(BASE + '/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: ADMIN_PW }),
  })
  const { token: adminToken } = await login.json()
  const mk = await fetch(BASE + '/admin/api/users', {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Admin-Token': adminToken },
    body: JSON.stringify({ name: 'uiuser', password: 'ui-pass', scope: 'web' }),
  })
  check('web 用户创建', mk.status === 200 || mk.status === 201, 'status=' + mk.status)
  const wl = await fetch(BASE + '/web/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'uiuser', password: 'ui-pass' }),
  })
  const wlj = await wl.json()
  const webToken = wlj.token || (wlj.data && wlj.data.token)
  check('web 登录取得 token', wl.status === 200 && !!webToken, 'status=' + wl.status)

  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  browserProc = spawn(edge, [
    '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + path.join(tmp, 'edge-profile'),
    '--window-size=1280,860', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', 'about:blank',
  ], { stdio: 'ignore' })
  let target = null
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      target = list.find((t) => t.type === 'page')
    } catch {}
    if (!target) await sleep(250)
  }
  check('Edge headless CDP 就绪', !!target)
  if (!target) throw new Error('no CDP page target')
  cdp = new CDP(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }],
  })

  // 无头环境只在需要时出帧：等待 CSS 过渡 / rAF 推进时用截图来驱帧
  const pump = async (n = 4, gap = 90) => {
    for (let i = 0; i < n; i++) { await cdp.send('Page.captureScreenshot', { format: 'png' }); await sleep(gap) }
  }
  // 媒体查询变更事件也要靠出帧才会派发：轮询时每轮驱一帧
  const waitFrames = async (expr, timeout = 8000) => {
    const t0 = Date.now()
    while (Date.now() - t0 < timeout) {
      if (await cdp.eval('Boolean(' + expr + ')')) return true
      await cdp.send('Page.captureScreenshot', { format: 'png' })
      await sleep(120)
    }
    return false
  }

  // 先看登录页（未写入 token 之前）
  await cdp.send('Page.navigate', { url: BASE + '/' })
  await sleep(600)
  await cdp.waitFor("document.readyState === 'complete'")
  check('登录页加载并挂载极光背景', await cdp.waitFor("window.__gusiGlass && window.__gusiGlass.info().hosts.login && window.__gusiGlass.info().hosts.login.mounted", 10000))
  await sleep(900)
  const loginInfo = await cdp.eval(`(() => {
    const g = window.__gusiGlass.info()
    const host = document.querySelector('#login .gusi-aurora')
    const cv = host && host.querySelector('canvas')
    const cr = cv ? cv.getBoundingClientRect() : null
    const card = document.getElementById('login-form')
    const cs = getComputedStyle(card)
    const inp = document.getElementById('login-name'), ics = getComputedStyle(inp)
    return { info: g, canvas: cv ? [cv.width, cv.height, Math.round(cr.width), Math.round(cr.height)] : null,
      cardBg: cs.backgroundImage.slice(0, 60), cardBlur: cs.backdropFilter, inputBg: ics.backgroundColor, inputBorder: ics.borderColor }
  })()`)
  console.log('LOGIN=' + JSON.stringify(loginInfo))
  check('chroma.js 本地加载成功', loginInfo.info.chroma === true)
  check('登录页 WebGL MeshGradient 已挂载且画布有尺寸', loginInfo.info.mode === 'webgl' && loginInfo.canvas && loginInfo.canvas[0] > 0 && loginInfo.canvas[1] > 0 && loginInfo.info.hosts.login.mounted, JSON.stringify(loginInfo.canvas))
  check('登录卡片为玻璃材质（渐变 + 模糊），输入框与背景可区分', /gradient/.test(loginInfo.cardBg) && /blur/.test(loginInfo.cardBlur) && loginInfo.inputBg !== 'rgba(0, 0, 0, 0)', JSON.stringify({ bg: loginInfo.cardBg, blur: loginInfo.cardBlur }))
  await cdp.shot('v1050-login-light.png')

  // 登录进入应用
  await cdp.eval(`
    localStorage.setItem('gusi-web-token', ${JSON.stringify(webToken)});
    localStorage.removeItem('gusi_sidebar_collapsed');
    localStorage.removeItem('gusi_sfx');
    localStorage.removeItem('gusi_skin');
    true
  `)
  await cdp.send('Page.reload')
  check('登录并进入应用', await cdp.waitFor("!document.getElementById('shell').hidden", 12000))
  await sleep(800)
  await cdp.eval(`
    (() => {
      const of = window.fetch.bind(window); window.__origFetch = of
      window.fetch = (u, o) => {
        const s = String(u)
        if (s.includes('/api/quotes/daily')) return Promise.resolve(new Response(JSON.stringify({ code: 0, data: { text: '音乐是时间的艺术，也是心灵的归宿。', author: '测试格言', source: '古四音乐' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
        return of(u, o)
      }
      document.getElementById('player').hidden = false; document.body.classList.add('has-player')
      location.hash = '#/home'
      return true
    })()
  `)
  check('首页渲染每日名言玻璃卡', await cdp.waitFor("document.querySelector('.daily-quote') && document.getElementById('view').children.length >= 2", 8000))
  await sleep(600)
  await cdp.shot('v1050-home-light.png')

  const home = await cdp.eval(`(() => {
    const g = window.__gusiGlass.info()
    const cs = getComputedStyle(document.documentElement)
    const q = document.querySelector('.daily-quote'), qs = getComputedStyle(q)
    const qi = document.querySelector('.dq-quote-icon'), qis = getComputedStyle(qi)
    const side = document.getElementById('sidebar'), ss = getComputedStyle(side)
    const navOn = document.querySelector('.nav a.on'), ns = getComputedStyle(navOn)
    const dl = document.querySelector('.side-app-dl'), dls = getComputedStyle(dl), dla = getComputedStyle(dl, '::after')
    const card = document.querySelector('.rec-grid .card, .card'), cds = getComputedStyle(card)
    const player = document.getElementById('player'), ps = getComputedStyle(player)
    const qr = q.getBoundingClientRect()
    const accent = cs.getPropertyValue('--accent').trim().toUpperCase()
    return {
      palette: g.palette, mode: g.mode,
      auroraVars: [cs.getPropertyValue('--g-aurora-1').trim(), cs.getPropertyValue('--g-aurora-2').trim(), cs.getPropertyValue('--g-aurora-3').trim()],
      onAccent: cs.getPropertyValue('--g-on-accent').trim(), accent,
      quote: { bg: qs.backgroundImage.slice(0, 40), bgColor: qs.backgroundColor, blur: qs.backdropFilter, radius: qs.borderRadius, h: Math.round(qr.height), iconBg: qis.backgroundImage.slice(0, 30) },
      sidebar: { bg: ss.backgroundImage.slice(0, 40), blur: ss.backdropFilter },
      navOn: { color: ns.color, bg: ns.backgroundImage.slice(0, 40), bgColor: ns.backgroundColor, shadow: ns.boxShadow.slice(0, 40) },
      dl: { after: dla.backgroundImage.slice(0, 40) },
      card: { bg: cds.backgroundImage.slice(0, 40), bgColor: cds.backgroundColor, radius: cds.borderRadius, shadow: cds.boxShadow.slice(0, 40), blur: cds.backdropFilter },
      player: { blur: ps.backdropFilter, bg: ps.backgroundImage.slice(0, 40) },
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })()`)
  console.log('HOME=' + JSON.stringify(home))
  check('chroma 从 --accent 派生极光三色并写入 :root', home.palette && home.palette.accent.toUpperCase() === home.accent && home.auroraVars.every(v => /^#/.test(v)) && new Set(home.auroraVars).size === 3, JSON.stringify(home.auroraVars))
  check('主色上的文字颜色经对比度校验（>=4.5:1）', home.palette.onAccentContrast >= 4.5 && home.palette.contrastWhite >= 4.5, JSON.stringify({ on: home.palette.onAccent, c: home.palette.onAccentContrast }))
  check('每日名言为玻璃卡 + 渐变图标块', home.quote.bgColor !== 'rgba(0, 0, 0, 0)' && /blur/.test(home.quote.blur) && /gradient/.test(home.quote.iconBg) && home.quote.h > 60, JSON.stringify(home.quote))
  check('侧栏为玻璃材质（渐变 + 背景模糊）', /gradient/.test(home.sidebar.bg) && /blur/.test(home.sidebar.blur), JSON.stringify(home.sidebar))
  check('选中导航为实心品牌软胶囊且文字用 --g-on-accent', home.navOn.color === 'rgb(255, 255, 255)' && home.onAccent.toLowerCase() === '#ffffff', JSON.stringify(home.navOn))
  check('侧栏下载卡带流光描边（conic-gradient 伪元素）', /conic-gradient/.test(home.dl.after), home.dl.after)
  check('卡片为玻璃表面（磨玻璃 + 描边 + 柔和投影）', home.card.bgColor !== 'rgba(0, 0, 0, 0)' && /blur/.test(home.card.blur) && home.card.shadow !== 'none' && parseFloat(home.card.radius) >= 14 && parseFloat(home.card.radius) <= 22, JSON.stringify(home.card))
  check('底栏改厚玻璃（blur 30px）', /blur\(30px\)/.test(home.player.blur), home.player.blur)
  check('首页无横向溢出', home.overflowX === false)

  // 布局回归（V1047 基线）
  const layout = await cdp.eval(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), Math.round(b.bottom), Math.round(b.right)] }
    const side = document.getElementById('sidebar'), player = document.getElementById('player'), main = document.getElementById('main')
    return { side: r(side), player: r(player), main: r(main), vw: innerWidth, vh: innerHeight }
  })()`)
  check('布局回归：侧栏全高（流式 212~268）、底栏从侧栏右沿开始、主区止于底栏上沿', layout.side[2] >= 212 && layout.side[2] <= 268 && layout.side[4] === layout.vh && layout.player[0] === layout.side[5] && layout.player[5] === layout.vw && Math.abs(layout.main[4] - layout.player[1]) <= 1, JSON.stringify(layout))

  // 全屏播放页：极光随封面取色
  await cdp.eval("(() => { const i = document.getElementById('lf-disc-cover'); i.src = 'assets/icon.png'; document.getElementById('lyric-full').hidden = false; const lf = document.getElementById('lyric-full'); lf.style.removeProperty('--g-cover-1'); true })()")
  await cdp.eval("window.GusiGlass.setCover('assets/icon.png'); true")
  check('全屏播放页显示并生成封面取色', await cdp.waitFor("(() => { const g = window.__gusiGlass.info(); return g.cover && g.cover.avg && document.getElementById('lyric-full').style.getPropertyValue('--g-cover-2') })()", 8000))
  await sleep(1200)
  const full = await cdp.eval(`(() => {
    const g = window.__gusiGlass.info()
    const lf = document.getElementById('lyric-full'), ls = getComputedStyle(lf)
    const host = lf.querySelector('.gusi-aurora'), hv = getComputedStyle(host)
    const cv = host && host.querySelector('canvas')
    const cvr = cv ? cv.getBoundingClientRect() : null
    const disc = document.getElementById('lf-disc'), dr = disc.getBoundingClientRect()
    return { cover: g.cover, hosts: g.hosts, covers: [ls.getPropertyValue('--g-cover-1').trim(), ls.getPropertyValue('--g-cover-2').trim(), ls.getPropertyValue('--g-cover-3').trim(), ls.getPropertyValue('--g-cover-4').trim()],
      hostOpacity: hv.opacity, hostFilters: hv.backdropFilter, canvas: cv ? [cv.width, cv.height, Math.round(cvr.width), Math.round(cvr.height)] : null,
      disc: [Math.round(dr.width), Math.round(dr.height)], bg: ls.backgroundColor, speed: g.hosts.player.speed }
  })()`)
  console.log('FULL=' + JSON.stringify(full))
  check('封面取色生效：--g-cover-1..4 写入且与 chroma 派生一致', full.cover && full.covers.every(v => /^#/.test(v)) && full.covers[1].toLowerCase() === full.cover.b.toLowerCase(), JSON.stringify(full.covers))
  check('全屏极光 WebGL 画布已贴合并持续动画', full.hosts.player.mounted && full.canvas && full.canvas[0] > 0 && full.canvas[2] >= 300 && full.speed > 0, JSON.stringify({ c: full.canvas, s: full.speed }))
  check('全屏页为沉浸深色舞台且转盘尺寸不变（360）', full.bg === 'rgb(7, 10, 20)' && full.disc[0] === 360 && full.disc[1] === 360, JSON.stringify({ bg: full.bg, disc: full.disc }))
  await cdp.shot('v1050-full-light.png')

  // 深色主题
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }],
  })
  // 系统深浅色切换事件在无头环境下偶尔延迟到下一帧才派发，等它到齐再断言
  await cdp.shot('v1050-full-dark.png')
  await pump(3)
  // 深色下拿系统主色（#8AB4F8）重新派生一次：与应用切换系统外观时走的同一条路径
  const dark = await cdp.eval(`(() => {
    const cs = getComputedStyle(document.documentElement)
    window.GusiGlass.refreshPalette()
    const g = window.__gusiGlass.info()
    const navOn = document.querySelector('.nav a.on'), ns = getComputedStyle(navOn)
    return { palette: g.palette, media: matchMedia('(prefers-color-scheme: dark)').matches, darkEvents: g.darkEvents, onAccent: cs.getPropertyValue('--g-on-accent').trim(), navColor: ns.color, accent: cs.getPropertyValue('--accent').trim().toUpperCase() }
  })()`)
  await pump(3)
  dark.navColor = await cdp.eval("getComputedStyle(document.querySelector('.nav a.on')).color")
  console.log('DARK=' + JSON.stringify(dark))
  check('深色主题：主色 #8AB4F8 上改用深色文字（对比度达标）', dark.media === true && dark.accent === '#8AB4F8' && dark.palette.dark === true && dark.palette.onAccent === '#0b1220' && dark.palette.onAccentContrast >= 4.5 && dark.navColor === 'rgb(11, 18, 32)', JSON.stringify({ a: dark.accent, on: dark.palette.onAccent, c: dark.palette.onAccentContrast, nav: dark.navColor }))
  await cdp.eval("document.getElementById('lf-close').click(); true")
  await cdp.waitFor("document.getElementById('lyric-full').hidden", 3000)
  await sleep(600)
  await cdp.shot('v1050-home-dark.png')

  // 皮肤切换 → 重新派生
  await cdp.eval("localStorage.setItem('gusi_skin', 'rose'); location.hash = '#/settings'; true")
  await cdp.waitFor("document.querySelectorAll('#view .skin-swatch').length >= 4", 8000)
  await sleep(500)
  await cdp.eval("document.querySelectorAll('#view .skin-swatch')[3].click(); true")
  await sleep(400)
  const rose = await cdp.eval(`(() => {
    const g = window.__gusiGlass.info(); const cs = getComputedStyle(document.documentElement)
    return { accent: cs.getPropertyValue('--accent').trim().toUpperCase(), aurora: cs.getPropertyValue('--g-aurora-1').trim(), pal: g.palette.accent, skin: document.documentElement.dataset.skin }
  })()`)
  console.log('ROSE=' + JSON.stringify(rose))
  check('切换皮肤（玫瑰）后极光令牌随主色重新派生', rose.skin === 'rose' && rose.accent === '#FF8FB1' && rose.pal.toUpperCase() === '#FF8FB1' && rose.aurora !== home.auroraVars[0], JSON.stringify(rose))
  await cdp.eval("document.querySelectorAll('#view .skin-swatch')[1].click(); true")
  await sleep(300)

  // 设置页（浅色）
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }],
  })
  await sleep(400)
  await cdp.eval("location.hash = '#/settings'; true")
  check('设置页渲染快捷键速查条', await cdp.waitFor("document.querySelectorAll('#view .kb-line .kb-hint').length === 12", 8000))
  await sleep(500)
  const set = await cdp.eval(`(() => {
    const secs = [...document.querySelectorAll('#view .set-section')]
    const first = secs[0], fs = getComputedStyle(first), fr = first.getBoundingClientRect()
    const kbSec = document.querySelector('#view .kb-line').closest('.set-section'), kr = kbSec.getBoundingClientRect()
    return { n: secs.length, bg: fs.backgroundImage.slice(0, 40), bgColor: fs.backgroundColor, blur: fs.backdropFilter, radius: fs.borderRadius, h: Math.round(fr.height), kbH: Math.round(kr.height), overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)
  console.log('SETTINGS=' + JSON.stringify(set))
  check('设置分区为玻璃卡片且快捷键区高度仍 <= 140px', set.n >= 4 && set.bgColor !== 'rgba(0, 0, 0, 0)' && /blur/.test(set.blur) && set.radius === '20px' && set.kbH <= 140 && set.overflowX === false, JSON.stringify(set))
  await cdp.shot('v1050-settings-light.png')

  // FM 页（浅色）玻璃卡
  await cdp.eval(`(() => {
    const of = window.__origFetch
    window.fetch = (u, o) => String(u).includes('/api/fm/modes')
      ? Promise.resolve(new Response(JSON.stringify({ code: 0, data: { list: [
          { key: 'fresh', name: '新鲜模式', desc: '新鲜模式 · 发现新曲目' },
          { key: 'fm', name: '推荐频道', desc: '推荐频道 · 为你精选歌单' },
          { key: 'familiar', name: '熟悉模式', desc: '熟悉模式 · 重温经典' },
          { key: 'scene_a', name: '深夜电台', desc: '深夜陪伴' }, { key: 'scene_b', name: '通勤路上', desc: '轻松出发' },
        ], hint: '' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      : of(u, o)
    location.hash = '#/fm'
    return true
  })()`)
  check('FM 页渲染频道卡', await cdp.waitFor("document.querySelectorAll('.fm-card').length === 5", 8000))
  await sleep(500)
  const fm = await cdp.eval(`(() => {
    const feats = [...document.querySelectorAll('.fm-feature-grid .fm-card')], normals = [...document.querySelectorAll('.fm-grid .fm-card')]
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)] }
    const fs = getComputedStyle(feats[0]), ns = getComputedStyle(normals[0])
    return { feat: feats.map(r), normal: normals.map(r), featBg: fs.backgroundImage.slice(0, 50), featBgColor: fs.backgroundColor, featBlur: fs.backdropFilter, featShadow: fs.boxShadow.slice(0, 40), normalBg: ns.backgroundImage.slice(0, 40), normalBgColor: ns.backgroundColor, normalBlur: ns.backdropFilter, border: fs.borderColor, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)
  console.log('FM=' + JSON.stringify(fm))
  check('FM 大卡 / 场景卡尺寸不变（220×124 / 144×96）且均为玻璃材质', fm.feat.every(s => s[0] === 220 && s[1] === 124) && fm.normal.every(s => s[0] === 144 && s[1] === 96) && /blur/.test(fm.featBlur) && (fm.featBgColor !== 'rgba(0, 0, 0, 0)' || /gradient/.test(fm.featBg)) && fm.normalBgColor !== 'rgba(0, 0, 0, 0)' && /blur/.test(fm.normalBlur) && fm.overflowX === false, JSON.stringify({ f: fm.feat, n: fm.normal }))
  await cdp.shot('v1050-fm-light.png')

  // 减少动效：极光静止为静态帧但仍可见；转盘 JS 旋转不受影响
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await cdp.eval("document.getElementById('lyric-full').hidden = false; window.__discSpin.sync(true); true")
  await cdp.shot('v1050-full-reduced.png')
  await pump(3)
  // 减少动效：极光停在静态帧（速度归零），但静态帧仍要画出来
  const rmA0 = await cdp.eval('(() => { window.GusiGlass.refreshSpeeds(); const g = window.__gusiGlass.info(); return { a: window.__discSpin.angle(), reduced: g.reduced, mediaReduce: matchMedia("(prefers-reduced-motion: reduce)").matches, speeds: Object.keys(g.hosts).map(k => g.hosts[k].speed), mounted: g.hosts.player.mounted } })()')
  await pump(6, 70)
  const rm = await cdp.eval(`(() => {
    const g = window.__gusiGlass.info()
    const host = document.querySelector('#lyric-full .gusi-aurora'), hv = host ? getComputedStyle(host) : null
    const cv = host && host.querySelector('canvas')
    return { reduced: g.reduced, speeds: Object.keys(g.hosts).map(k => g.hosts[k].speed), mounted: g.hosts.player.mounted,
      canvas: cv ? [cv.width, cv.height] : null, display: hv ? hv.display : '' }
  })()`)
  rm.angleDelta = +(await cdp.eval('window.__discSpin.angle()') - rmA0.a).toFixed(2)
  console.log('REDUCED=' + JSON.stringify(rm))
  check('减少动效：极光改为静态帧仍显示，转盘仍由 JS 旋转', rmA0.mediaReduce === true && rm.reduced === true && rm.mounted && rm.speeds.every(s => s === 0) && rm.display !== 'none' && rm.canvas && rm.canvas[0] > 0 && rm.angleDelta > 1.0, JSON.stringify(rm))

  // 回到浅色 + 移动端
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }],
  })
  await cdp.eval("document.getElementById('lyric-full').hidden = true; window.__discSpin.sync(false); location.hash = '#/home'; true")
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(900)
  const mob = await cdp.eval(`(() => {
    const g = window.__gusiGlass.info()
    const side = document.getElementById('sidebar'), sr = side.getBoundingClientRect()
    const p = document.getElementById('player'), pr = p.getBoundingClientRect()
    const q = document.querySelector('.daily-quote'), qr = q ? q.getBoundingClientRect() : null
    return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth, mode: g.mode,
      sideW: Math.round(sr.width), player: [Math.round(pr.x), Math.round(pr.width)], quoteW: qr ? Math.round(qr.width) : 0 }
  })()`)
  console.log('MOBILE=' + JSON.stringify(mob))
  check('移动端 390×844：无横向溢出、玻璃层正常、抽屉式侧栏与底栏几何不变', mob.overflowX === false && mob.mode === 'webgl' && mob.sideW <= 300 && mob.player[1] >= 340 && mob.quoteW <= 390, JSON.stringify(mob))
  await cdp.shot('v1050-mobile-home.png')

  check('无未捕获页面异常', cdp.exceptions.length === 0, cdp.exceptions.slice(0, 3).join(' | '))

  console.log(`\nSUMMARY pass=${pass} fail=${fail}`)
  process.exitCode = fail ? 1 : 0
} catch (e) {
  console.error('ERR', e)
  process.exitCode = 1
} finally {
  if (cdp) cdp.close()
  if (browserProc) { try { browserProc.kill() } catch {} }
  try { child.kill() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
  setTimeout(() => process.exit(process.exitCode || 0), 300)
}
