// v1.0.47 网页端验收：桌面端底部播放栏只铺右侧主区，不再横向占据左侧导航栏
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1047.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1047-'))
const PORT = 19997
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9337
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

  const measure = async () => cdp.eval(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), Math.round(b.bottom), Math.round(b.right)] }
    const side = document.getElementById('sidebar'), player = document.getElementById('player'), main = document.getElementById('main'), foot = document.querySelector('.side-foot')
    const cs = getComputedStyle(player)
    return { vw: innerWidth, vh: innerHeight, side: r(side), player: r(player), main: r(main), foot: r(foot),
      sideW: getComputedStyle(side).width, sideVar: getComputedStyle(document.documentElement).getPropertyValue('--side-w').trim(),
      playerLeft: cs.left, playerPos: cs.position, collapsed: document.body.classList.contains('side-collapsed'),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)

  const d = await measure()
  console.log('DESKTOP=' + JSON.stringify(d))
  check('桌面 1280×860：侧栏保持全高到视口底部', d.side[0] === 0 && d.side[1] === 0 && d.side[4] === d.vh, `side=${JSON.stringify(d.side)} vh=${d.vh}`)
  check('桌面 1280×860：底栏左边界从侧栏右沿开始（不覆盖导航栏）', d.player[0] === d.side[5] && Math.abs(d.player[0] - d.side[2]) <= 2, `player.x=${d.player[0]} side.right=${d.side[5]} side.h=${d.side[4]}`)
  check('桌面 1280×860：底栏铺满右侧至视口右边、高度为播放器高度', d.player[5] === d.vw && d.player[4] === d.vh && d.player[3] > 40, JSON.stringify({ x: d.player[0], w: d.player[2], h: d.player[3] }))
  check('桌面 1280×860：主区滚动区域止于底栏上沿', Math.abs(d.main[4] - d.player[1]) <= 1, `main.bottom=${d.main[4]} player.top=${d.player[1]}`)
  check('桌面 1280×860：侧栏账号脚完整可见（不低于底栏）', d.foot[4] <= d.vh && d.foot[1] >= 0, JSON.stringify(d.foot))
  check('桌面 1280×860：无横向溢出', d.overflowX === false)
  await cdp.shot('v1047-player-right.png')

  // 折叠为图标栏：底栏左边界跟随 72px
  await cdp.click('#side-toggle')
  await sleep(450)
  const c = await measure()
  console.log('COLLAPSED=' + JSON.stringify(c))
  check('折叠态：侧栏 72px、底栏左边界同步到 72px', c.collapsed && Math.abs(c.side[2] - 72) <= 1 && Math.abs(c.player[0] - 72) <= 1, JSON.stringify({ side: c.side[2], left: c.player[0] }))
  check('折叠态：底栏仍铺到右边且无溢出', c.player[5] === c.vw && c.overflowX === false, JSON.stringify({ right: c.player[5], vw: c.vw }))
  await cdp.shot('v1047-player-collapsed.png')
  await cdp.click('#side-toggle')
  await sleep(450)
  const back = await measure()
  check('展开态恢复：底栏左边界回到侧栏宽度', !back.collapsed && Math.abs(back.player[0] - back.side[2]) <= 2, JSON.stringify({ left: back.player[0], side: back.side[2] }))

  // 1024×768
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(450)
  const m2 = await measure()
  console.log('1024=' + JSON.stringify(m2))
  check('1024×768：侧栏全高、底栏从侧栏右沿开始', m2.side[4] === 768 && Math.abs(m2.player[0] - m2.side[2]) <= 2 && m2.player[5] === 1024 && m2.overflowX === false, JSON.stringify({ side: m2.side, player: m2.player }))

  // 矮视口 1280×560
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 560, deviceScaleFactor: 1, mobile: false })
  await sleep(450)
  const m3 = await measure()
  console.log('SHORT=' + JSON.stringify(m3))
  check('矮视口 1280×560：侧栏全高、账号脚在视口内、底栏不压侧栏', m3.side[4] === 560 && m3.foot[4] <= 560 && m3.foot[1] >= 0 && Math.abs(m3.player[0] - m3.side[2]) <= 2, JSON.stringify({ side: m3.side, foot: m3.foot, px: m3.player[0] }))
  await cdp.shot('v1047-player-short.png')

  // 移动端 390×844：底栏仍全宽（抽屉式侧栏不应受桌面规则影响）
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(500)
  const mob = await cdp.eval(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] }
    const p = document.getElementById('player')
    return { player: r(p), vw: innerWidth, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  })()`)
  console.log('MOBILE=' + JSON.stringify(mob))
  check('移动端 390×844：底栏仍按既有窄屏样式铺满视口宽度（≤900px 规则不受影响）', mob.player[0] <= 12 && mob.player[2] >= 360 && mob.player[0] + mob.player[2] <= mob.vw && mob.overflowX === false, JSON.stringify(mob))
  await cdp.shot('v1047-mobile.png')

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
