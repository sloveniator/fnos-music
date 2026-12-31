// v1.0.44 网页端验收：下载卡片 / 快捷键设置页与 ? 弹层 / 默认谷歌蓝（浅色 + 深色）
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1044.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1044-'))
const PORT = 19994
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9333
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
    this.events = []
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
      } else if (msg.method) {
        this.events.push(msg)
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
  async key(type, key, code, vk, modifiers = 0) {
    await this.send('Input.dispatchKeyEvent', {
      type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers,
      text: type === 'keyDown' && key.length === 1 ? key : undefined,
    })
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
  check('web 登录取得 token', wl.status === 200 && !!webToken, 'status=' + wl.status + ' keys=' + Object.keys(wlj).join(','))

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

  for (const mode of ['light', 'dark']) {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] })
    await cdp.send('Page.navigate', { url: BASE + '/' })
    await sleep(600)
    await cdp.waitFor("document.readyState === 'complete'")
    // 模拟升级前的旧默认值：已登录 + gusi_skin=teal + 无迁移标记
    await cdp.eval(`
      localStorage.setItem('gusi-web-token', ${JSON.stringify(webToken)});
      localStorage.setItem('gusi_skin', 'teal');
      localStorage.removeItem('gusi_skin_default_v2');
      true
    `)
    await cdp.send('Page.reload')
    await sleep(400)
    check(`[${mode}] 登录并进入应用`, await cdp.waitFor("!document.getElementById('shell').hidden", 12000))
    check(`[${mode}] 下载卡片渲染`, await cdp.waitFor("document.querySelector('.side-app-dl')", 5000))
    await sleep(800)

    const base = await cdp.eval(`(() => {
      const root = document.documentElement
      const dl = document.querySelector('.side-app-dl')
      const r = dl ? dl.getBoundingClientRect() : null
      const cs = getComputedStyle(root)
      return {
        skin: root.dataset.skin || '',
        stored: localStorage.getItem('gusi_skin'),
        accent: cs.getPropertyValue('--accent').trim(),
        dlHref: dl ? dl.getAttribute('href') : '',
        dlSub: document.getElementById('side-app-dl-sub')?.textContent || '',
        dlRect: r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null,
        bodyClass: document.body.className,
      }
    })()`)
    check(`[${mode}] 旧 teal 默认迁移为谷歌蓝`, base.skin === 'blue' && base.stored === 'blue', JSON.stringify({ skin: base.skin, stored: base.stored }))
    check(`[${mode}] 主色为 Google Blue`, mode === 'light' ? base.accent.toUpperCase() === '#1A73E8' : base.accent.toUpperCase() === '#8AB4F8', 'accent=' + base.accent)
    check(`[${mode}] 下载卡片指向 /api/app/download`, base.dlHref === '/api/app/download' && !!base.dlRect && base.dlRect[2] > 100 && base.dlRect[3] > 40, JSON.stringify(base.dlRect))
    check(`[${mode}] 下载副标题取到版本与体积`, /v1\.0\.\d+/.test(base.dlSub) && /MB/.test(base.dlSub), base.dlSub)
    await cdp.shot(`v1044-home-${mode}.png`)

    // 设置页快捷键区
    await cdp.eval("location.hash = '#/settings'; true")
    check(`[${mode}] 设置页快捷键速查条渲染`, await cdp.waitFor("document.querySelectorAll('#view .kb-line .kb-hint').length === 12", 8000))
    await sleep(500)
    const kb = await cdp.eval(`(() => ({
      hints: document.querySelectorAll('#view .kb-line .kb-hint').length,
      caps: document.querySelectorAll('#view .keycap').length,
      lineCaps: document.querySelectorAll('#view .kb-line .keycap').length,
      first: document.querySelector('#view .kb-hint .kb-hint-t')?.textContent || '',
      rows: new Set([...document.querySelectorAll('#view .kb-line .kb-hint')].map(h => Math.round(h.getBoundingClientRect().top))).size,
    }))()`)
    check(`[${mode}] 设置页 12 项键帽速查（1~2 行）`, kb.hints === 12 && kb.caps >= 12 && kb.rows <= 2 && kb.first === '播放/暂停', JSON.stringify(kb))
    await cdp.eval("document.querySelector('#view .kb-line').scrollIntoView({ block: 'center' }); true")
    await sleep(400)
    await cdp.shot(`v1044-settings-${mode}.png`)

    // ? 弹层（页面内触发 Shift+Slash 等价事件）
    await cdp.eval("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true })); true")
    check(`[${mode}] ? 弹层打开`, await cdp.waitFor("document.getElementById('help-panel') && !document.getElementById('help-panel').hidden", 4000))
    await sleep(450)
    const help = await cdp.eval(`(() => {
      const p = document.getElementById('help-panel')
      const hints = [...p.querySelectorAll('.kb-line .kb-hint')]
      return {
        hints: hints.length,
        caps: p.querySelectorAll('.keycap').length,
        inBody: p.querySelectorAll('#help-groups .kb-line .kb-hint').length,
        rows: new Set(hints.map(h => Math.round(h.getBoundingClientRect().top))).size,
        cardH: Math.round(p.querySelector('.kb-card').getBoundingClientRect().height),
        modalClass: p.className,
      }
    })()`)
    check(`[${mode}] ? 弹层复用同一份 12 项速查条且紧凑（<=2 行）`, help.hints === 12 && help.inBody === 12 && help.caps === kb.lineCaps && help.rows <= 2 && help.cardH <= 170, JSON.stringify(help))
    await cdp.shot(`v1044-help-${mode}.png`)

    // 真实按键 → 键帽 pressed 高亮
    await cdp.key('keyDown', 'ArrowLeft', 'ArrowLeft', 37)
    await sleep(60)
    const pressed = await cdp.eval("document.querySelector('#help-panel .keycap[data-codes~=\"ArrowLeft\"]')?.classList.contains('pressed') || false")
    await cdp.key('keyUp', 'ArrowLeft', 'ArrowLeft', 37)
    check(`[${mode}] 按方向键键帽同步亮起`, pressed === true)

    // 点遮罩关闭
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 10, y: 10, button: 'left', clickCount: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 10, y: 10, button: 'left', clickCount: 1 })
    await sleep(250)
    const closed = await cdp.eval("document.getElementById('help-panel').hidden")
    check(`[${mode}] 点击遮罩关闭弹层`, closed === true)

    // 再次打开后 Esc 关闭
    await cdp.eval("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true })); true")
    await cdp.waitFor("!document.getElementById('help-panel').hidden", 3000)
    await cdp.key('keyDown', 'Escape', 'Escape', 27)
    await cdp.key('keyUp', 'Escape', 'Escape', 27)
    await sleep(250)
    const escClosed = await cdp.eval("document.getElementById('help-panel').hidden")
    check(`[${mode}] Esc 关闭弹层`, escClosed === true)

    // 手动切回青绿应被记住，不被迁移覆盖
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('.skin-swatch')].find(b => b.textContent.includes('青绿'))
      if (btn) btn.click()
      return true
    })()`)
    await sleep(200)
    const switched = await cdp.eval("({ stored: localStorage.getItem('gusi_skin'), skin: document.documentElement.dataset.skin || '' })")
    check(`[${mode}] 手动切换青绿仍生效`, switched.stored === 'teal' && switched.skin === '', JSON.stringify(switched))

    const errs = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown').slice(0, 3)
    check(`[${mode}] 无未捕获页面异常`, errs.length === 0, errs.map((e) => e.params?.exceptionDetails?.text).join(' | '))
  }

  // 移动端 390px：设置页快捷键单列、弹层不溢出
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.send('Page.navigate', { url: BASE + '/#/settings' })
  await sleep(500)
  check('[mobile] 进入设置页', await cdp.waitFor("document.querySelectorAll('#view .kb-line .kb-hint').length === 12", 12000))
  await sleep(400)
  const mob = await cdp.eval(`(() => {
    const line = document.querySelector('#view .kb-line')
    const rows = new Set([...document.querySelectorAll('#view .kb-line .kb-hint')].map(h => Math.round(h.getBoundingClientRect().top))).size
    return { line: !!line, rows, overflow: document.documentElement.scrollWidth - window.innerWidth }
  })()`)
  check('[mobile] 快捷键速查条紧凑换行且无横向溢出', mob.line && mob.rows <= 3 && mob.overflow <= 0, JSON.stringify(mob))
  await cdp.eval("document.querySelector('#view .kb-line').scrollIntoView({ block: 'center' }); true")
  await sleep(300)
  await cdp.shot('v1044-settings-mobile.png')
  await cdp.eval("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true })); true")
  await cdp.waitFor("document.getElementById('help-panel') && !document.getElementById('help-panel').hidden", 4000)
  await sleep(400)
  const mobHelp = await cdp.eval(`(() => {
    const card = document.querySelector('#help-panel .kb-card')
    const r = card ? card.getBoundingClientRect() : null
    const line = document.querySelector('#help-groups .kb-line')
    return {
      cardW: r ? Math.round(r.width) : 0,
      cardH: r ? Math.round(r.height) : 0,
      within: r ? (r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.top >= 0 && r.bottom <= window.innerHeight + 0.5) : false,
      line: !!line,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })()`)
  check('[mobile] 弹层宽度贴合屏幕、紧凑且无溢出', mobHelp.within && mobHelp.line && mobHelp.cardW <= 390 && mobHelp.cardH <= 260 && mobHelp.overflow <= 0, JSON.stringify(mobHelp))
  await cdp.shot('v1044-help-mobile.png')
} catch (e) {
  fail++
  console.log('[FAIL] 脚本异常: ' + (e && e.stack ? e.stack : e))
} finally {
  if (cdp) cdp.close()
  if (browserProc) browserProc.kill()
  child.kill()
}
console.log(`SUMMARY pass=${pass} fail=${fail}`)
process.exit(fail ? 1 : 0)
