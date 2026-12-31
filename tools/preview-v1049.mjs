// v1.0.49 网页端验收：底栏歌词/音量按钮尺寸一致清晰、FM 三模式大卡重排、全屏转盘显示封面并恒转
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1047.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1049-'))
const PORT = 19999
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9339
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
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res())
      this.ws.addEventListener('error', () => rej(new Error('CDP WebSocket 连接失败')))
    })
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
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
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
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
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

  await cdp.send('Page.navigate', { url: BASE + '/' })
  await sleep(500)
  await cdp.waitFor("document.readyState === 'complete'")
  await cdp.eval(`
    localStorage.setItem('gusi-web-token', ${JSON.stringify(webToken)});
    localStorage.removeItem('gusi_sidebar_collapsed');
    localStorage.removeItem('gusi_sfx');
    true
  `)
  await cdp.send('Page.reload')
  check('登录并进入应用', await cdp.waitFor("!document.getElementById('shell').hidden", 12000))
  await sleep(700)
  await cdp.eval("document.getElementById('player').hidden = false; document.body.classList.add('has-player'); true")
  await sleep(320)

  // 1) 底栏右侧按钮：音效/歌词/音量尺寸与图标清晰度一致
  const rb = await cdp.eval(`(() => {
    const ids = ['btn-sfx', 'btn-lyric', 'vol-ico']
    const out = {}
    for (const id of ids) {
      const b = document.getElementById(id); const br = b.getBoundingClientRect()
      const s = b.querySelector('svg'); const sr = s.getBoundingClientRect(); const cs = getComputedStyle(s)
      out[id] = { bw: Math.round(br.width), bh: Math.round(br.height), bx: Math.round(br.x), by: Math.round(br.y),
        sw: +sr.width.toFixed(1), sh: +sr.height.toFixed(1), stroke: cs.strokeWidth, paths: s.querySelectorAll('path').length,
        cxOff: +Math.abs((sr.x + sr.width / 2) - (br.x + br.width / 2)).toFixed(2),
        cyOff: +Math.abs((sr.y + sr.height / 2) - (br.y + br.height / 2)).toFixed(2) }
    }
    return { out, lyricPaths: [...document.querySelectorAll('#btn-lyric svg path')].map(p => p.getAttribute('d')),
      volPaths: document.querySelectorAll('#vol-ico svg path').length,
      rightGap: getComputedStyle(document.querySelector('#player .right')).gap }
  })()`)
  console.log('RIGHTBTN=' + JSON.stringify(rb))
  const rbItems = Object.values(rb.out)
  check('底栏右侧 3 个按钮外框统一为 44×44 居中图标', rbItems.every(b => b.bw === 44 && b.bh === 44 && b.cxOff <= 0.6 && b.cyOff <= 0.6), JSON.stringify(rbItems.map(b => [b.bw, b.bh, b.cxOff, b.cyOff])))
  check('歌词图标尺寸与音效一致（21px）且描边一致、图标已重绘', rb.out['btn-lyric'].sw === 21 && rb.out['btn-lyric'].sw === rb.out['btn-sfx'].sw && rb.out['btn-lyric'].stroke === rb.out['btn-sfx'].stroke && rb.lyricPaths.includes('M4 6h16') && rb.lyricPaths.length === 5, JSON.stringify(rb.out['btn-lyric']))
  check('音量喇叭图标放大到 24px（大于其它 21px 图标）并带双弧线', rb.out['vol-ico'].sw === 24 && rb.out['vol-ico'].sw > rb.out['btn-lyric'].sw && rb.volPaths === 3, JSON.stringify(rb.out['vol-ico']))
  await cdp.shot('v1049-player-right.png')

  // 2) FM 电台：三个模式大卡置顶 + 其余场景卡原尺寸
  await cdp.eval(`(() => {
    const of = window.fetch.bind(window); window.__origFetch = of
    const list = [
      { key: 'fresh', name: '新鲜模式', desc: '新鲜模式 · 发现新曲目' },
      { key: 'fm', name: '推荐频道', desc: '推荐频道 · 为你精选歌单' },
      { key: 'familiar', name: '熟悉模式', desc: '熟悉模式 · 重温经典' },
      { key: 'scene_a', name: '深夜电台', desc: '深夜陪伴' },
      { key: 'scene_b', name: '通勤路上', desc: '轻松出发' },
      { key: 'scene_c', name: '咖啡馆', desc: '午后时光' },
      { key: 'scene_d', name: '运动节拍', desc: '燃动全身' },
      { key: 'scene_e', name: '专注学习', desc: '静心专注' },
    ]
    window.fetch = (u, o) => String(u).includes('/api/fm/modes')
      ? Promise.resolve(new Response(JSON.stringify({ code: 0, data: { list, hint: '' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      : of(u, o)
    location.hash = '#/fm'
    return true
  })()`)
  check('FM 页渲染 8 张频道卡', await cdp.waitFor("document.querySelectorAll('.fm-card').length === 8", 8000))
  await sleep(450)
  const fm = await cdp.eval(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), Math.round(b.bottom)] }
    const feats = [...document.querySelectorAll('.fm-feature-grid .fm-card')]
    const normals = [...document.querySelectorAll('.fm-grid .fm-card')]
    const fg = document.querySelector('.fm-feature-grid'), g = document.querySelector('.fm-grid')
    return {
      featCount: feats.length, normalCount: normals.length,
      featKeys: feats.map(e => e.dataset.key),
      featRect: r(feats[0]), normalRect: r(normals[0]),
      featSizes: feats.map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)] }),
      normalSizes: normals.map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)] }),
      gapAbove: Math.round(g.getBoundingClientRect().top - fg.getBoundingClientRect().bottom),
      featFont: getComputedStyle(feats[0].querySelector('.fm-nm')).fontSize,
      normalFont: getComputedStyle(normals[0].querySelector('.fm-nm')).fontSize,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })()`)
  console.log('FM=' + JSON.stringify(fm))
  check('新鲜/熟悉/推荐三模式放大为置顶大卡（220×124）', fm.featCount === 3 && fm.featKeys.join(',') === 'fresh,fm,familiar' && fm.featSizes.every(s => s[0] === 220 && s[1] === 124), JSON.stringify(fm.featSizes))
  check('其余场景卡保持原尺寸 144×96 且排在大卡下方、无溢出', fm.normalCount === 5 && fm.normalSizes.every(s => s[0] === 144 && s[1] === 96) && fm.featSizes[0][0] > fm.normalSizes[0][0] && fm.gapAbove >= 10 && fm.overflowX === false && fm.featFont === '17px' && fm.normalFont === '14px', JSON.stringify({ normal: fm.normalRect, gap: fm.gapAbove, fonts: [fm.featFont, fm.normalFont] }))
  await cdp.shot('v1049-fm-desktop.png')

  // 3) 全屏播放器：整张封面铺满转盘 + 减少动效下仍持续旋转
  await cdp.eval("location.hash = '#/home'; true")
  await sleep(500)
  await cdp.click('#btn-lyric')
  check('点击底栏歌词按钮打开全屏播放器', await cdp.waitFor("!document.getElementById('lyric-full').hidden", 4000))
  await sleep(450)
  const disc1 = await cdp.eval(`(() => {
    // v1.0.51 改版为参考图的「方形封套（整张封面）+ 黑胶（中心圆标显示同一张封面）」
    const img = document.getElementById('lf-disc-cover'); img.src = 'assets/icon.png'
    const sleeve = document.getElementById('lf-sleeve-cover'); sleeve.src = 'assets/icon.png'
    const d = document.getElementById('lf-disc'), inner = document.querySelector('.lf-disc-inner'), hub = document.querySelector('.lf-disc-hub')
    const dr = d.getBoundingClientRect(), ir = inner.getBoundingClientRect(), hr = hub.getBoundingClientRect(), sr = sleeve.getBoundingClientRect()
    return { disc: [Math.round(dr.width), Math.round(dr.height)],
      inner: [Math.round(ir.width), Math.round(ir.height)],
      sleeve: [Math.round(sr.width), Math.round(sr.height)],
      hub: [Math.round(hr.width)],
      radius: getComputedStyle(inner).borderRadius,
      animName: getComputedStyle(d).animationName,
      imgFit: getComputedStyle(img).objectFit,
      srcOk: img.src.endsWith('assets/icon.png') && sleeve.src.endsWith('assets/icon.png') }
  })()`)
  await sleep(300)
  const discImg = await cdp.eval(`(() => { const i = document.getElementById('lf-disc-cover'); const r = i.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), complete: i.complete, natural: i.naturalWidth } })()`)
  console.log('DISC=' + JSON.stringify({ disc1, discImg }))
  check('全屏封面可见：方形封套显示整张封面、黑胶中心圆标显示同一封面（参考图黑胶布局）', disc1.sleeve[0] >= 170 && disc1.sleeve[1] >= 170 && disc1.inner[0] >= 110 && disc1.inner[0] <= disc1.disc[0] * 0.5 && discImg.w >= 100 && discImg.h >= 100 && disc1.hub[0] <= 32 && disc1.imgFit === 'cover' && disc1.srcOk, JSON.stringify({ d: disc1, img: discImg }))
  check('转盘不再依赖 CSS animation（animation-name=none）', disc1.animName === 'none')

  // 模拟系统「减少动态效果」：CSS 动画会被压停，但 JS 驱动的转盘仍要转
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
  await sleep(200)
  const spin0 = await cdp.eval("(() => { window.__discSpin.sync(true); return { angle: window.__discSpin.angle(), running: window.__discSpin.running(), tf0: document.getElementById('lf-disc').style.transform } })()")
  await sleep(1000)
  const spin1 = await cdp.eval("({ angle: window.__discSpin.angle(), running: window.__discSpin.running(), tf: document.getElementById('lf-disc').style.transform, cls: document.getElementById('lf-disc').className, anim: getComputedStyle(document.getElementById('lf-disc')).animationName })")
  console.log('SPIN=' + JSON.stringify({ spin0, spin1 }))
  check('系统开启减少动效时转盘仍持续旋转（1s 内转角 > 8°）', spin0.running && spin1.running && spin1.angle - spin0.angle > 8 && spin0.tf0 !== spin1.tf && spin1.cls.includes('playing') && spin1.anim === 'none', JSON.stringify({ a0: spin0.angle, a1: spin1.angle, tf: spin1.tf }))
  await cdp.shot('v1049-fullscreen-reduced.png')
  const stop0 = await cdp.eval("(() => { window.__discSpin.sync(false); return { angle: window.__discSpin.angle(), running: window.__discSpin.running() } })()")
  await sleep(450)
  const stop1 = await cdp.eval("({ angle: window.__discSpin.angle(), running: window.__discSpin.running() })")
  check('暂停播放后转盘停止在当前位置', !stop0.running && !stop1.running && Math.abs(stop1.angle - stop0.angle) < 0.01, JSON.stringify({ stop0, stop1 }))
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.shot('v1049-fullscreen-light.png')
  await cdp.click('#lf-close')
  await cdp.waitFor("document.getElementById('lyric-full').hidden", 3000)
  await cdp.eval("location.hash = '#/home'; true")
  await sleep(400)

  // 4) 移动端 FM：3 张大卡 2 列排布 + 第三张整行，不溢出
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(500)
  await cdp.eval("location.hash = '#/fm'; true")
  check('移动端 FM 重新进入渲染频道卡', await cdp.waitFor("document.querySelectorAll('.fm-card').length === 8", 8000))
  await sleep(450)
  const fmM = await cdp.eval(`(() => {
    const feats = [...document.querySelectorAll('.fm-feature-grid .fm-card')]
    const rects = feats.map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] })
    return { rects, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)
  console.log('FM_MOBILE=' + JSON.stringify(fmM))
  check('移动端 3 模式大卡 2 列排布、第三张整行且无横向溢出', fmM.rects.length === 3 && fmM.rects[0][1] === fmM.rects[1][1] && fmM.rects[2][1] > fmM.rects[0][1] && fmM.rects[2][2] > fmM.rects[0][2] * 1.5 && fmM.overflowX === false, JSON.stringify(fmM.rects))
  await cdp.shot('v1049-fm-mobile.png')

  console.log(`\nSUMMARY pass=${pass} fail=${fail}`)
} catch (e) {
  console.error('[ERROR]', e && e.stack || e)
  fail++
} finally {
  try { cdp && cdp.close() } catch {}
  try { browserProc && browserProc.kill() } catch {}
  try { child.kill() } catch {}
  await sleep(300)
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
  process.exitCode = fail ? 1 : 0
}
