// v1.0.51 网页端验收：全屏播放页「封套 + 黑胶 + 错落浮动控件」（参考 Taste Skill 唱片排布）
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1051.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1051-'))
const PORT = 19952
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9352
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
    if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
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
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'))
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

  await cdp.send('Page.navigate', { url: BASE + '/' })
  await sleep(600)
  await cdp.waitFor("document.readyState === 'complete'")
  await cdp.eval(`
    localStorage.setItem('gusi-web-token', ${JSON.stringify(webToken)});
    localStorage.removeItem('gusi_sidebar_collapsed');
    localStorage.removeItem('gusi_skin');
    true
  `)
  await cdp.send('Page.reload')
  check('登录并进入应用', await cdp.waitFor("!document.getElementById('shell').hidden", 12000))
  await sleep(700)
  await cdp.eval(`
    (() => {
      document.getElementById('player').hidden = false; document.body.classList.add('has-player')
      location.hash = '#/home'
      return true
    })()
  `)
  await sleep(700)

  // 打开全屏播放页（togglePlayPage 内 updateLfBg 会把同一张封面同步到转盘圆标与封套）
  await cdp.eval("document.getElementById('btn-lyric').click(); true")
  check('点击底栏歌词按钮打开全屏播放器', await cdp.waitFor("!document.getElementById('lyric-full').hidden", 4000))
  await sleep(1200)
  check('封套与黑胶中心圆标使用同一张封面', await cdp.waitFor("(() => { const a = document.getElementById('lf-sleeve-cover'), b = document.getElementById('lf-disc-cover'); return a && b && a.src && a.src === b.src && a.complete && a.naturalWidth > 0 && b.complete && b.naturalWidth > 0 })()", 8000))

  const geo = await cdp.eval(`(() => {
    const q = (s) => document.querySelector(s)
    const disc = q('#lf-disc'), sleeve = q('.lf-sleeve'), inner = q('.lf-disc-inner'), hub = q('.lf-disc-hub')
    const dr = disc.getBoundingClientRect(), sr = sleeve.getBoundingClientRect(), ir = inner.getBoundingClientRect(), hr = hub.getBoundingClientRect()
    const dcs = getComputedStyle(disc), scs = getComputedStyle(sleeve), ics = getComputedStyle(inner)
    const scr = document.getElementById('lf-sleeve-cover').getBoundingClientRect()
    return {
      disc: { w: Math.round(dr.width), h: Math.round(dr.height), bg: dcs.backgroundImage.slice(0, 120), radius: dcs.borderRadius },
      sleeve: { w: Math.round(sr.width), h: Math.round(sr.height), tf: scs.transform, radius: scs.borderRadius, shadow: scs.boxShadow !== 'none',
        img: [Math.round(scr.width), Math.round(scr.height)], left: Math.round(sr.left) },
      inner: { w: Math.round(ir.width), h: Math.round(ir.height), cx: Math.round(ir.left + ir.width / 2 - (dr.left + dr.width / 2)), cy: Math.round(ir.top + ir.height / 2 - (dr.top + dr.height / 2)), radius: ics.borderRadius },
      hub: { w: Math.round(hr.width), cx: Math.round(hr.left + hr.width / 2 - (dr.left + dr.width / 2)) },
      before: getComputedStyle(disc, '::before').backgroundImage.slice(0, 80),
      label: getComputedStyle(q('.lf-disc-label')).display,
      title: getComputedStyle(document.getElementById('lf-title')).display,
      elsAt: document.elementsFromPoint(593, 148).map(e => e.tagName + '.' + String(e.className).slice(0, 26) + '#' + e.id),
    }
  })()`)
  console.log('GEO=' + JSON.stringify(geo))
  check('黑胶唱片：360×360 圆盘 + 沟槽径向渐变 + 反光层 + 封套正方形略倾斜',
    geo.disc.w === 360 && geo.disc.h === 360 && /radial-gradient/.test(geo.disc.bg) && /conic-gradient/.test(geo.before) &&
    Math.abs(geo.sleeve.w - geo.sleeve.h) <= 1 && geo.sleeve.w >= 150 && geo.sleeve.w <= 320 && geo.sleeve.img[0] === geo.sleeve.w &&
    geo.sleeve.shadow && geo.sleeve.tf !== 'none' && geo.sleeve.left >= 0, JSON.stringify({ disc: geo.disc.w, sleeve: geo.sleeve, before: geo.before }))
  check('中心圆标：封面缩入黑胶中心（30~48% 圆盘、与盘心同心、轴孔 ≤32）',
    geo.inner.w >= geo.disc.w * 0.3 && geo.inner.w <= geo.disc.w * 0.48 && Math.abs(geo.inner.w - geo.inner.h) <= 1 &&
    Math.abs(geo.inner.cx) <= 2 && Math.abs(geo.inner.cy) <= 2 && geo.inner.radius === '50%' && geo.hub.w <= 32 && Math.abs(geo.hub.cx) <= 2,
    JSON.stringify({ inner: geo.inner, hub: geo.hub }))
  check('顶栏不再重复显示曲名（改由播放卡承载）', geo.title === 'none')

  const skins = await cdp.eval(`(() => {
    const box = document.getElementById('lf-skins')
    const btns = [...box.querySelectorAll('.lf-skin')]
    const cs = box ? getComputedStyle(box) : null
    return { count: btns.length, dots: btns.map(b => getComputedStyle(b).getPropertyValue('--dot').trim()),
      active: btns.findIndex(b => b.classList.contains('on')), checked: btns.filter(b => b.getAttribute('aria-pressed') === 'true').length,
      blur: cs ? cs.backdropFilter : '', radius: cs ? cs.borderRadius : '', shadow: cs ? cs.boxShadow !== 'none' : false }
  })()`)
  console.log('SKINS=' + JSON.stringify(skins))
  check('右上角配色胶囊：5 个皮肤色点、当前皮肤带选中对勾、玻璃胶囊',
    skins.count === 5 && skins.dots.every(d => /^#[0-9A-Fa-f]{6}$/.test(d)) && skins.active === 1 && skins.checked === 1 && /blur/.test(skins.blur) && parseFloat(skins.radius) >= 20 && skins.shadow, JSON.stringify(skins))

  await cdp.shot('v1051-full-light.png')

  const dock = await cdp.eval(`(() => {
    const card = document.querySelector('.lf-card'), cs = getComputedStyle(card), cr = card.getBoundingClientRect()
    const btns = document.querySelector('.lf-btns'), bs = getComputedStyle(btns), br = btns.getBoundingClientRect()
    const play = document.getElementById('lf-play'), ps = getComputedStyle(play), pr = play.getBoundingClientRect()
    const seek = document.getElementById('lf-seek'), sks = getComputedStyle(seek), sr = seek.getBoundingClientRect()
    const fill = document.getElementById('lf-seek-fill'), fs = getComputedStyle(fill)
    const knob = seek.querySelector('.seek-knob'), ks = getComputedStyle(knob)
    const root = getComputedStyle(document.documentElement)
    const order = [...btns.children].map(x => x.id || x.className.split(' ')[0])
    return {
      card: { w: Math.round(cr.width), top: Math.round(cr.top), left: Math.round(cr.left), right: Math.round(cr.right), bg: cs.backgroundImage.slice(0, 40), bgColor: cs.backgroundColor, blur: cs.backdropFilter, radius: parseFloat(cs.borderRadius), shadow: cs.boxShadow !== 'none' },
      head: { title: document.getElementById('lf-dock-title').textContent, eqDisplay: getComputedStyle(document.querySelector('.lf-dock-eq')).display },
      btns: { w: Math.round(br.width), h: Math.round(br.height), top: Math.round(br.top), left: Math.round(br.left), right: Math.round(br.right), bg: bs.backgroundImage.slice(0, 40), bgColor: bs.backgroundColor, blur: bs.backdropFilter, radius: parseFloat(bs.borderRadius), shadow: bs.boxShadow !== 'none', order },
      play: { w: Math.round(pr.width), h: Math.round(pr.height), bg: ps.backgroundImage.slice(0, 120), bgColor: ps.backgroundColor, color: ps.color, onAccent: root.getPropertyValue('--g-on-accent').trim(), shadow: ps.boxShadow !== 'none' },
      wave: { h: Math.round(sr.height), mask: (sks.maskImage || sks.webkitMaskImage || '').slice(0, 60), fillBg: fs.backgroundImage.slice(0, 80), brand: root.getPropertyValue('--g-brand').trim(), knobW: parseInt(ks.width), knobH: parseInt(ks.height), knobTransform: ks.transform },
    }
  })()`)
  console.log('DOCK=' + JSON.stringify(dock))
  check('正在播放卡：统一磨玻璃 + 标题 + 均衡器 + 波形进度（柱状 mask，品牌色填充，竖线播放头）',
    dock.card.w >= 420 && dock.card.w <= 700 && /blur/.test(dock.card.blur) && dock.card.bgColor !== 'rgba(0, 0, 0, 0)' && dock.card.radius >= 20 && dock.card.shadow &&
    dock.head.title.length > 0 && dock.head.eqDisplay !== 'none' &&
    dock.wave.h === 36 && /data:image\/svg\+xml/.test(dock.wave.mask) && /gradient/.test(dock.wave.fillBg) && dock.wave.brand && /^#/.test(dock.wave.brand) &&
    dock.wave.knobW === 3 && dock.wave.knobH >= 20 && /matrix\(1, 0, 0, 1/.test(dock.wave.knobTransform), JSON.stringify(dock))
  // v1.0.53+：进度卡与触控胶囊统一为同一磨玻璃、同一水平行并列（左进度右触控，同一 blur/材质/层级）
  check('进度卡与触控胶囊同一磨玻璃层级、同一水平行并列（左进度右触控），播放键品牌色实心',
    /blur/.test(dock.card.blur) && /blur/.test(dock.btns.blur) &&
    dock.card.blur === dock.btns.blur && dock.card.bgColor === dock.btns.bgColor &&
    dock.card.radius === dock.btns.radius && dock.btns.shadow &&
    Math.abs(dock.card.top - dock.btns.top) <= 6 &&
    dock.btns.left >= dock.card.right && dock.btns.right > dock.card.right &&
    dock.btns.w < dock.card.w &&
    dock.play.w >= 56 && dock.play.w <= 64 && dock.play.h >= 56 && dock.play.h <= 64 && dock.play.shadow &&
    dock.play.bgColor !== 'rgba(0, 0, 0, 0)' &&
    dock.play.onAccent.toLowerCase() === '#ffffff' && dock.play.color === 'rgb(255, 255, 255)' &&
    dock.btns.order.join(',') === 'lf-mode,lf-prev,lf-play,lf-next,lf-love,lf-sep,lf-sfx,vol-wrap', JSON.stringify({ card: dock.card, b: dock.btns, p: dock.play, o: dock.btns.order }))

  // 点右上角色卡切皮肤：active 迁移 + 品牌令牌重派生
  await cdp.click('#lf-skins .lf-skin:nth-child(4)')
  await sleep(600)
  const skinSwitch = await cdp.eval(`(() => {
    const root = getComputedStyle(document.documentElement)
    const btns = [...document.querySelectorAll('#lf-skins .lf-skin')]
    return { stored: localStorage.getItem('gusi_skin'), active: btns.findIndex(b => b.classList.contains('on')),
      brand: root.getPropertyValue('--g-brand').trim().toUpperCase(), accent: root.getPropertyValue('--accent').trim().toUpperCase(),
      playColor: getComputedStyle(document.getElementById('lf-play')).color, onAccent: root.getPropertyValue('--g-on-accent').trim() }
  })()`)
  console.log('SKINSWITCH=' + JSON.stringify(skinSwitch))
  check('点色卡切换皮肤：选中态迁移、--g-brand 跟随主色、播放键文字仍按对比度取色',
    skinSwitch.stored === 'rose' && skinSwitch.active === 3 && skinSwitch.brand === skinSwitch.accent && skinSwitch.brand === '#B3265A' && skinSwitch.playColor === 'rgb(255, 255, 255)', JSON.stringify(skinSwitch))
  await cdp.click('#lf-skins .lf-skin:nth-child(2)')
  await sleep(400)

  // 深色主题：播放键改用深色图标
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }],
  })
  await cdp.shot('v1051-full-dark.png')
  await sleep(500)
  const darkPlay = await cdp.eval(`(() => {
    window.GusiGlass.refreshPalette()
    const root = getComputedStyle(document.documentElement)
    const ps = getComputedStyle(document.getElementById('lf-play'))
    return { onAccent: root.getPropertyValue('--g-on-accent').trim(), color: ps.color, brand: root.getPropertyValue('--g-brand').trim().toUpperCase() }
  })()`)
  console.log('DARK=' + JSON.stringify(darkPlay))
  check('深色主题：--g-brand 为 #8AB4F8、播放键图标改用深色（对比度达标）',
    darkPlay.brand === '#8AB4F8' && darkPlay.onAccent === '#0b1220' && darkPlay.color === 'rgb(11, 18, 32)', JSON.stringify(darkPlay))

  // 减少动效：均衡器静止但可见、封套无过渡
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await sleep(400)
  const rm = await cdp.eval(`(() => {
    const i = document.querySelector('.lf-dock-eq i'), s = getComputedStyle(i)
    const sl = getComputedStyle(document.querySelector('.lf-sleeve'))
    return { an: s.animationName, tf: s.transform, transition: sl.transitionDuration, opacity: s.opacity }
  })()`)
  console.log('REDUCED=' + JSON.stringify(rm))
  check('减少动效：均衡器改为静态柱（动画 none、transform 可见），封套去掉过渡', rm.an === 'none' && /matrix/.test(rm.tf) && parseFloat(rm.transition) <= 0.001 && rm.opacity === '1', JSON.stringify(rm))
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })

  // 移动端 390×844：封套+黑胶仍在、两张浮卡不溢出
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
  await sleep(700)
  const mob = await cdp.eval(`(() => {
    const lf = document.getElementById('lyric-full')
    const disc = document.getElementById('lf-disc').getBoundingClientRect()
    const sleeve = document.querySelector('.lf-sleeve').getBoundingClientRect()
    const card = document.querySelector('.lf-card').getBoundingClientRect()
    const btns = document.querySelector('.lf-btns').getBoundingClientRect()
    const skins = document.getElementById('lf-skins').getBoundingClientRect()
    const play = document.getElementById('lf-play').getBoundingClientRect()
    return { overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      disc: [Math.round(disc.width), Math.round(disc.height), Math.round(disc.left)],
      sleeve: [Math.round(sleeve.width), Math.round(sleeve.left), Math.round(sleeve.top)],
      card: [Math.round(card.left), Math.round(card.width), Math.round(card.bottom)],
      btns: [Math.round(btns.left), Math.round(btns.width), Math.round(btns.bottom)],
      skins: [Math.round(skins.left), Math.round(skins.width)], play: [Math.round(play.width), Math.round(play.height)], vw: innerWidth,
      doc: [document.documentElement.scrollWidth, innerWidth] }
  })()`)
  console.log('MOBILE=' + JSON.stringify(mob))
  check('移动端 390×844：黑胶 220、封套可见、播放卡与传输胶囊均在屏内且无横向溢出',
    mob.overflowX === false && mob.disc[0] >= 160 && mob.disc[0] <= 220 && mob.sleeve[0] >= 96 && mob.sleeve[1] >= 0 &&
    mob.card[0] >= 0 && mob.card[0] + mob.card[1] <= 390 && mob.btns[0] >= 0 && mob.btns[0] + mob.btns[1] <= 390 &&
    mob.skins[0] >= 0 && mob.skins[0] + mob.skins[1] <= 390 && mob.btns[2] <= 844, JSON.stringify(mob))
  await cdp.shot('v1051-full-mobile.png')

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
