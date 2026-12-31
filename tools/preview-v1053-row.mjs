// v1.0.53 全屏底部单行并列布局专项验收：多宽度下进度卡(左) + 触控胶囊(右) 同一水平行、不重叠、不溢出
// 用法：node tools/preview-v1053-row.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1053row-'))
const PORT = 19953
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9353
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const OUT = path.resolve('tools')

const child = spawn(process.execPath, [path.resolve('server/server/index.js')], {
  env: {
    ...process.env, PORT: String(PORT), BIND_IP: '127.0.0.1',
    DATA_PATH: path.join(tmp, 'data'), LOG_PATH: path.join(tmp, 'logs'),
    GS_ADMIN_PASSWORD: ADMIN_PW, GS_WEB_STATIC_DIR: path.resolve('ui/dist'),
    GS_APP_STATIC_DIR: path.resolve('ui/app'), GS_APP_RELEASE_DIR: path.resolve('release'),
    GS_QUOTES_FILE: path.resolve('data/quotes.json'), GS_ACCESSIBLE_PATHS: path.join(tmp, 'media'),
  }, stdio: ['ignore', 'pipe', 'pipe'],
})
child.stderr.on('data', (d) => process.stderr.write('[srv] ' + d))

let pass = 0, fail = 0
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log('[PASS] ' + name + (detail ? '  -- ' + detail : '')) } else { fail++; console.log('[FAIL] ' + name + (detail ? '  -- ' + detail : '')) } }
async function waitUp() { for (let i = 0; i < 100; i++) { try { const r = await fetch(BASE + '/admin/api/status'); if (r.status === 401) return true } catch {} await sleep(300) } return false }

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.exceptions = []
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', () => rej(new Error('CDP fail'))) })
    this.ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.method === 'Runtime.exceptionThrown') this.exceptions.push(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || 'exception'); if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(m.error.message)) : resolve(m.result) } })
  }
  async send(method, params = {}) { await this.ready; const id = ++this.id; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })) }) }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval failed'); return r.result ? r.result.value : undefined }
  async waitFor(expr, timeout = 10000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await this.eval('Boolean(' + expr + ')')) return true } catch {} await sleep(150) } return false }
  async shot(name) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64')) }
  close() { try { this.ws.close() } catch {} }
}

let browserProc = null, cdp = null
try {
  check('server 启动可达', await waitUp())
  const login = await fetch(BASE + '/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: ADMIN_PW }) })
  const { token: adminToken } = await login.json()
  await fetch(BASE + '/admin/api/users', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Admin-Token': adminToken }, body: JSON.stringify({ name: 'uiuser', password: 'ui-pass', scope: 'web' }) })
  const wl = await fetch(BASE + '/web/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'uiuser', password: 'ui-pass' }) })
  const wlj = await wl.json(); const webToken = wlj.token || (wlj.data && wlj.data.token)

  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  browserProc = spawn(edge, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + path.join(tmp, 'edge-profile'), '--window-size=1280,860', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' })
  let target = null
  for (let i = 0; i < 60 && !target; i++) { try { const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json(); target = list.find((t) => t.type === 'page') } catch {} if (!target) await sleep(250) }
  check('Edge headless CDP 就绪', !!target)
  cdp = new CDP(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })
  await cdp.send('Page.navigate', { url: BASE + '/' })
  await sleep(600); await cdp.waitFor("document.readyState === 'complete'")
  await cdp.eval(`localStorage.setItem('gusi-web-token', ${JSON.stringify(webToken)}); localStorage.removeItem('gusi_sidebar_collapsed'); localStorage.removeItem('gusi_skin'); true`)
  await cdp.send('Page.reload')
  await cdp.waitFor("!document.getElementById('shell').hidden", 12000)
  await sleep(700)
  await cdp.eval(`document.getElementById('player').hidden = false; document.body.classList.add('has-player'); location.hash = '#/home'; true`)
  await sleep(700)
  await cdp.eval("document.getElementById('btn-lyric').click(); true")
  await cdp.waitFor("!document.getElementById('lyric-full').hidden", 4000)
  await sleep(1200)

  // 多宽度扫描：桌面 1280 / 中间 768 / 小屏 600 / 超小 390
  const widths = [
    { w: 1280, h: 860, name: 'desktop-1280', expectRow: true },
    { w: 1024, h: 768, name: 'desktop-1024', expectRow: true },
    { w: 768, h: 900, name: 'mid-768', expectRow: true },
    { w: 600, h: 900, name: 'narrow-600', expectRow: false },
    { w: 390, h: 844, name: 'mobile-390', expectRow: false },
  ]
  for (const cfg of widths) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: cfg.w, height: cfg.h, deviceScaleFactor: 1, mobile: false })
    await sleep(500)
    const g = await cdp.eval(`(() => {
      const card = document.querySelector('.lf-card').getBoundingClientRect()
      const btns = document.querySelector('.lf-btns').getBoundingClientRect()
      const play = document.getElementById('lf-play').getBoundingClientRect()
      const ctrls = document.getElementById('lf-ctrls')
      return {
        vw: innerWidth,
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        dir: getComputedStyle(ctrls).flexDirection,
        card: [Math.round(card.left), Math.round(card.top), Math.round(card.width), Math.round(card.height)],
        btns: [Math.round(btns.left), Math.round(btns.top), Math.round(btns.width), Math.round(btns.height)],
        play: [Math.round(play.width), Math.round(play.height)],
      }
    })()`)
    const [cl, ct, cw, ch] = g.card, [bl, bt, bw, bh] = g.btns
    const isRow = g.dir === 'row'
    const sameRow = isRow && Math.abs(ct - bt) <= 8 && bl >= cl + cw - 1
    const noOverlap = isRow ? (bl >= cl + cw - 1 || cl >= bl + bw - 1) : (bt >= ct + ch - 1 || ct >= bt + bh - 1)
    const inScreen = cl >= 0 && cl + cw <= g.vw + 1 && bl >= 0 && bl + bw <= g.vw + 1 && g.overflowX === false
    check(`${cfg.name} (${cfg.w}px)：${cfg.expectRow ? '单行并列' : '上下堆叠'}、不重叠、不溢出`,
      isRow === cfg.expectRow && sameRow === cfg.expectRow && noOverlap && inScreen,
      `dir=${g.dir} card[w=${cw}] btns[w=${bw}] play[w=${g.play[0]}] ${JSON.stringify({ card: g.card, btns: g.btns })}`)
    await cdp.shot('v1053-row-' + cfg.name + '.png')
  }

  check('无未捕获页面异常', cdp.exceptions.length === 0, cdp.exceptions.slice(0, 3).join(' | '))
  console.log(`\nSUMMARY pass=${pass} fail=${fail}`)
  process.exitCode = fail ? 1 : 0
} catch (e) { console.error('ERR', e); process.exitCode = 1 }
finally { if (cdp) cdp.close(); if (browserProc) { try { browserProc.kill() } catch {} } try { child.kill() } catch {} try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {} setTimeout(() => process.exit(process.exitCode || 0), 300) }
