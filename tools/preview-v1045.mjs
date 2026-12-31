// v1.0.45 网页端验收：侧栏折叠 + 桌面端底栏不遮挡侧栏
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1045.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1045-'))
const PORT = 19995
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9334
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

const metricsExpr = `(() => {
  const rect = (sel) => { const el = document.querySelector(sel); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) } }
  const side = document.getElementById('sidebar')
  const cs = side ? getComputedStyle(side) : null
  const nav = document.querySelector('.nav a')
  const navCS = nav ? getComputedStyle(nav) : null
  return {
    bodyClass: document.body.className,
    shell: rect('#shell'), sidebar: rect('#sidebar'), foot: rect('.side-foot'), player: rect('#player'),
    main: rect('#main'), viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
    sidePadBottom: cs ? cs.paddingBottom : '', sideWidthVar: cs ? cs.width : '',
    collapsed: document.body.classList.contains('side-collapsed'),
    toggle: rect('#side-toggle'), toggleVisible: (() => { const t = document.getElementById('side-toggle'); if (!t) return false; const r = t.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(t).visibility !== 'hidden' })(),
    brandTextDisplay: (() => { const s = document.querySelector('.brand span'); return s ? getComputedStyle(s).display : '' })(),
    navFontSize: navCS ? navCS.fontSize : '',
    navLabelVisible: (() => { const a = document.querySelector('.nav a'); if (!a) return false; return a.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(a).fontSize) >= 8 })(),
    dlTextDisplay: (() => { const s = document.querySelector('.side-app-dl .sad-text'); return s ? getComputedStyle(s).display : '' })(),
    dlVisibleW: (() => { const s = document.querySelector('.side-app-dl .sad-sub'); return s ? Math.round(s.getBoundingClientRect().width) : -1 })(),
    whoDisplay: (() => { const s = document.getElementById('who'); return s ? getComputedStyle(s).display : '' })(),
    footButtons: [...document.querySelectorAll('.side-foot button, .side-links a:not([hidden])')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }),
    stored: localStorage.getItem('gusi_sidebar_collapsed'),
    scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
  }
})()`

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
    '--window-size=1280,860', '--hide-scrollbars', 'about:blank',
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
    true
  `)
  await cdp.send('Page.reload')
  check('登录并进入应用', await cdp.waitFor("!document.getElementById('shell').hidden", 12000))
  await sleep(600)

  // 模拟底栏出现（与 app.js 的 restore()/start() 相同：显示 #player 并给 body 加 has-player）
  await cdp.eval("document.getElementById('player').hidden = false; document.body.classList.add('has-player'); true")
  await sleep(350)
  const m1 = await cdp.eval(metricsExpr)
  console.log('M1=' + JSON.stringify(m1))
  check('桌面端有播放器时侧栏脚不被底栏遮挡', !!m1.foot && !!m1.player && (m1.foot.bottom <= m1.player.y || m1.player.x >= m1.sidebar.right), `foot.bottom=${m1.foot?.bottom} player=${JSON.stringify(m1.player)} sidebar.right=${m1.sidebar?.right}`)
  check('桌面端底栏不与侧栏水平重叠', !!m1.player && (m1.player.x >= m1.sidebar.right || m1.player.y >= m1.sidebar.bottom), `player=${JSON.stringify(m1.player)} sidebar=${JSON.stringify(m1.sidebar)}`)
  check('侧栏底部账号/按钮完整可见', !!m1.foot && m1.foot.y >= 0 && m1.foot.bottom <= m1.viewport[1], JSON.stringify(m1.foot))
  await cdp.shot('v1045-expanded-light.png')

  // 矮视口（如 1366×768 笔记本 / 125% 缩放）：侧栏内容应滚动而不是溢出到固定底栏下面
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 560, deviceScaleFactor: 1, mobile: false })
  await sleep(450)
  const ms = await cdp.eval(metricsExpr)
  console.log('MS=' + JSON.stringify(ms))
  check('矮视口下侧栏脚不被底栏遮挡', !!ms.foot && !!ms.player && (ms.foot.bottom <= ms.player.y || ms.player.x >= ms.sidebar.right), `foot.bottom=${ms.foot?.bottom} player=${JSON.stringify(ms.player)}`)
  check('矮视口下侧栏导航可滚动（不顶出账号脚）', await cdp.eval("(() => { const n = document.querySelector('.nav'); const cs = getComputedStyle(n); return n.scrollHeight <= n.clientHeight + 1 || (cs.overflowY === 'auto' && n.scrollHeight > 0) })()"), 'nav=' + JSON.stringify(await cdp.eval("(() => { const n = document.querySelector('.nav'); const r = n.getBoundingClientRect(); return { scrollH: n.scrollHeight, clientH: n.clientHeight, overflow: getComputedStyle(n).overflowY, rect: [Math.round(r.y), Math.round(r.bottom)] } })()")))
  check('矮视口下侧栏内容都在壳层内', !!ms.foot && ms.foot.bottom <= ms.shell.bottom + 1 && ms.sidebar.bottom <= ms.shell.bottom + 1, `foot.bottom=${ms.foot?.bottom} shell.bottom=${ms.shell?.bottom}`)
  await cdp.shot('v1045-short-560.png')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false })
  await sleep(350)

  // 折叠按钮
  check('侧栏存在折叠按钮', m1.toggleVisible && !!m1.toggle, 'toggle=' + JSON.stringify(m1.toggle))
  if (m1.toggleVisible) {
    // 管理员入口对普通用户隐藏；验收时显式显示，确保两枚底部按钮在窄栏里都完整可点
    await cdp.eval("(() => { const a = document.querySelector('[data-admin-entry]'); if (a) a.hidden = false; return true })()")
    await cdp.click('#side-toggle')
    await sleep(450)
    const m2 = await cdp.eval(metricsExpr)
    console.log('M2=' + JSON.stringify(m2))
    check('点击后侧栏收成窄栏', m2.sidebar.w <= 84 && m2.sidebar.w >= 56, 'w=' + m2.sidebar?.w)
    check('收起态隐藏文字标签与副标题', m2.brandTextDisplay === 'none' && !m2.navLabelVisible && m2.dlTextDisplay === 'none' && m2.dlVisibleW === 0, JSON.stringify({ brand: m2.brandTextDisplay, navFont: m2.navFontSize, dlText: m2.dlTextDisplay, dlSubW: m2.dlVisibleW }))
    check('收起态无横向溢出', m2.scrollW <= m2.clientW, `scrollW=${m2.scrollW} clientW=${m2.clientW}`)
    check('收起态底部按钮仍完整可见', m2.footButtons.length >= 2 && m2.footButtons.every(([x, y, w, h]) => x >= m2.sidebar.x - 1 && x + w <= m2.sidebar.x + m2.sidebar.w + 1 && y + h <= m2.viewport[1] + 1), JSON.stringify(m2.footButtons))
    check('收起态底栏仍不遮挡侧栏', !!m2.player && (m2.foot.bottom <= m2.player.y || m2.player.x >= m2.sidebar.right), `foot.bottom=${m2.foot?.bottom} player=${JSON.stringify(m2.player)} sidebar.right=${m2.sidebar?.right}`)
    check('折叠状态写入 localStorage', m2.stored === '1', 'stored=' + m2.stored)
    await cdp.shot('v1045-collapsed-light.png')

    await cdp.send('Page.reload')
    check('刷新后保持折叠态', await cdp.waitFor("document.body.classList.contains('side-collapsed')", 8000))
    await sleep(500)
    const m3 = await cdp.eval(metricsExpr)
    check('刷新后侧栏仍为窄栏', m3.sidebar.w <= 84, 'w=' + m3.sidebar?.w)

    await cdp.click('#side-toggle')
    await sleep(450)
    const m4 = await cdp.eval(metricsExpr)
    check('再次点击恢复展开', m4.sidebar.w > 200 && m4.stored === '0' && m4.navLabelVisible, JSON.stringify({ w: m4.sidebar?.w, stored: m4.stored }))
  }

  // 深色 + 1024 宽度
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(450)
  const m5 = await cdp.eval(metricsExpr)
  console.log('M5=' + JSON.stringify(m5))
  check('1024 宽度下底栏不遮挡侧栏', !!m5.player && !!m5.foot && (m5.foot.bottom <= m5.player.y || m5.player.x >= m5.sidebar.right), `foot.bottom=${m5.foot?.bottom} player=${JSON.stringify(m5.player)} sidebar.right=${m5.sidebar?.right}`)
  check('1024 宽度底栏控件不溢出', (() => {
    return m5.player && m5.player.right <= m5.viewport[0] + 1 && m5.player.w >= 700
  })(), JSON.stringify({ player: m5.player, vp: m5.viewport }))
  await cdp.shot('v1045-expanded-dark-1024.png')

  // 移动端：抽屉侧栏不显示折叠按钮，底栏仍全宽
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(500)
  const m6 = await cdp.eval(metricsExpr)
  console.log('M6=' + JSON.stringify(m6))
  check('移动端折叠按钮隐藏', m6.toggleVisible === false, 'toggle=' + JSON.stringify(m6.toggle))
  check('移动端底栏仍全宽浮层', !!m6.player && m6.player.x <= 12 && m6.player.w >= 360 && m6.player.right >= m6.viewport[0] - 12, JSON.stringify(m6.player))
  await cdp.shot('v1045-mobile.png')

  console.log(`\nSUMMARY pass=${pass} fail=${fail}`)
} catch (e) {
  console.error('FATAL', e)
  fail++
} finally {
  try { cdp && cdp.close() } catch {}
  try { browserProc && browserProc.kill() } catch {}
  try { child.kill() } catch {}
  setTimeout(() => process.exit(fail ? 1 : 0), 200)
}
