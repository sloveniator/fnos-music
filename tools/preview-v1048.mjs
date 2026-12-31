// v1.0.48 网页端验收：快捷键展示压缩为 1~2 行速查条（设置页与 ? 弹层一致）
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1047.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1048-'))
const PORT = 19998
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9338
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

  const probe = async () => cdp.eval(`(() => {
    const rowsOf = (root) => {
      const hints = [...root.querySelectorAll('.kb-hint')]
      const tops = new Set(hints.filter(h => h.getBoundingClientRect().width > 0).map(h => Math.round(h.getBoundingClientRect().top)))
      return { hints: hints.length, rows: tops.size }
    }
    const line = document.querySelector('#view .kb-line')
    const sec = line ? line.closest('.set-section') : null
    const lr = line ? line.getBoundingClientRect() : null
    const sr = sec ? sec.getBoundingClientRect() : null
    return { ...rowsOf(document.getElementById('view')), lineW: lr ? Math.round(lr.width) : 0, lineH: lr ? Math.round(lr.height) : 0,
      secH: sr ? Math.round(sr.height) : 0, oldGroups: document.querySelectorAll('.kb-group').length,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)

  // 1) 设置页快捷键区
  await cdp.eval("location.hash = '#/settings'; true")
  check('进入设置页并渲染快捷键速查条', await cdp.waitFor("document.querySelectorAll('#view .kb-line .kb-hint').length === 12", 8000))
  await sleep(500)
  const s1 = await probe()
  console.log('SETTINGS=' + JSON.stringify(s1))
  check('设置页快捷键为 12 项键帽速查、无旧分组大卡片', s1.hints === 12 && s1.oldGroups === 0, JSON.stringify(s1))
  check('设置页快捷键在桌面 1280 宽下不超过 2 行', s1.rows >= 1 && s1.rows <= 2, 'rows=' + s1.rows)
  check('设置页快捷键区高度显著压缩（<= 140px）且无横向溢出', s1.secH <= 140 && s1.overflowX === false, 'secH=' + s1.secH)
  await cdp.eval("document.querySelector('#view .kb-line').scrollIntoView({ block: 'center' }); true")
  await sleep(300)
  await cdp.shot('v1048-settings-light.png')

  // 2) ? 弹层
  await cdp.eval("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true })); true")
  check('? 弹层打开', await cdp.waitFor("document.getElementById('help-panel') && !document.getElementById('help-panel').hidden", 4000))
  await sleep(400)
  const h1 = await cdp.eval(`(() => {
    const p = document.getElementById('help-panel')
    const card = p.querySelector('.kb-card'), r = card.getBoundingClientRect()
    const hints = [...p.querySelectorAll('.kb-line .kb-hint')]
    const rows = new Set(hints.map(h => Math.round(h.getBoundingClientRect().top))).size
    const body = p.querySelector('.kb-card-body')
    return { hints: hints.length, rows, card: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      bodyH: Math.round(body.getBoundingClientRect().height), sub: !!p.querySelector('.kb-card-sub'), foot: !!p.querySelector('.kb-card-foot'),
      groups: p.querySelectorAll('.kb-group').length, vw: innerWidth, vh: innerHeight,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)
  console.log('HELP=' + JSON.stringify(h1))
  check('? 弹层复用同一份 12 项速查条，无副标题/页脚/分组卡片', h1.hints === 12 && !h1.sub && !h1.foot && h1.groups === 0, JSON.stringify(h1))
  check('? 弹层桌面端 1~2 行、卡片高度 <= 170px 且宽度 <= 660px', h1.rows <= 2 && h1.card[3] <= 170 && h1.card[2] <= 660, JSON.stringify(h1))
  check('? 弹层完整落在视口内且无溢出', h1.card[0] >= 0 && h1.card[1] >= 0 && h1.card[0] + h1.card[2] <= h1.vw && h1.card[1] + h1.card[3] <= h1.vh && h1.overflow === false, JSON.stringify(h1.card))
  await cdp.shot('v1048-help-light.png')

  // 真实按键 → 键帽 pressed 高亮仍生效
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 })
  await sleep(60)
  const pressed = await cdp.eval("document.querySelector('#help-panel .keycap[data-codes~=\"ArrowLeft\"]')?.classList.contains('pressed') || false")
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 })
  check('按方向键键帽仍同步亮起', pressed === true)

  // Esc 关闭
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(220)
  check('Esc 关闭 ? 弹层', await cdp.eval("document.getElementById('help-panel').hidden === true"))

  // 3) 深色主题
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await sleep(300)
  await cdp.eval("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true })); true")
  await sleep(350)
  await cdp.shot('v1048-help-dark.png')
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(200)
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

  // 4) 移动端 390×844
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(500)
  const m1 = await probe()
  console.log('MOBILE_SETTINGS=' + JSON.stringify(m1))
  check('移动端设置页快捷键无横向溢出', m1.hints === 12 && m1.overflowX === false, JSON.stringify(m1))
  await cdp.shot('v1048-settings-mobile.png')
  await cdp.eval("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true })); true")
  await cdp.waitFor("document.getElementById('help-panel') && !document.getElementById('help-panel').hidden", 4000)
  await sleep(400)
  const mh = await cdp.eval(`(() => {
    const p = document.getElementById('help-panel')
    const card = p.querySelector('.kb-card'), r = card.getBoundingClientRect()
    const hints = [...p.querySelectorAll('.kb-line .kb-hint')]
    const rows = new Set(hints.map(h => Math.round(h.getBoundingClientRect().top))).size
    return { hints: hints.length, rows, card: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      ok: r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)
  console.log('MOBILE_HELP=' + JSON.stringify(mh))
  check('移动端 ? 弹层贴合视口、不溢出且仍为紧凑速查条', mh.hints === 12 && mh.ok && mh.overflow === false && mh.card[3] <= 260, JSON.stringify(mh))
  await cdp.shot('v1048-help-mobile.png')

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
