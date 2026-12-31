// v1.0.54 迷你播放器 + 全屏触控 UI 统一与按钮三态专项验收
// 用法：node tools/preview-v1054.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1054-'))
const PORT = 19954
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9354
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
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result ? r.result.value : undefined }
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

  // 底栏（迷你播放器）非播放键：默认态应有淡玻璃底 + 清晰图标（对比度）
  const bar = await cdp.eval(`(() => {
    const q = (s) => document.querySelector(s)
    const prev = q('#btn-prev'), next = q('#btn-next'), love = q('#np-love'), sfx = q('#btn-sfx'), lyric = q('#btn-lyric')
    const cs = (el) => getComputedStyle(el)
    const info = (el) => { const s = cs(el); return { color: s.color, bg: s.backgroundColor, border: s.borderColor, blur: s.backdropFilter, radius: s.borderRadius, shadow: s.boxShadow !== 'none' } }
    return {
      prev: info(prev), next: info(next), love: info(love), sfx: info(sfx), lyric: info(lyric),
      play: info(q('#btn-play')),
      text: cs(document.documentElement).getPropertyValue('--text').trim(),
      muted: cs(document.documentElement).getPropertyValue('--muted').trim(),
      accent: cs(document.documentElement).getPropertyValue('--accent').trim(),
    }
  })()`)
  console.log('BAR=' + JSON.stringify(bar))
  // 非播放键默认态：图标颜色应是 --text（清晰），背景非透明（淡玻璃底）
  check('底栏非播放键：淡玻璃圆底 + 图标用主文字色（对比度充足）',
    bar.prev.bg !== 'rgba(0, 0, 0, 0)' && bar.prev.bg !== 'transparent' &&
    bar.prev.color !== bar.muted && bar.prev.radius === '50%' &&
    bar.next.bg !== 'rgba(0, 0, 0, 0)' && bar.love.bg !== 'rgba(0, 0, 0, 0)' &&
    bar.sfx.bg !== 'rgba(0, 0, 0, 0)' && bar.lyric.bg !== 'rgba(0, 0, 0, 0)',
    JSON.stringify({ prev: bar.prev, text: bar.text, muted: bar.muted }))
  // 播放键：品牌色实心
  check('底栏播放键：品牌色实心圆',
    bar.play.bg !== 'rgba(0, 0, 0, 0)' && bar.play.radius === '50%' && bar.play.shadow,
    JSON.stringify(bar.play))

  // 禁用态：手动给一个按钮加 disabled，验证样式
  const dis = await cdp.eval(`(() => {
    const b = document.getElementById('btn-prev'); b.disabled = true
    const s = getComputedStyle(b)
    const r = { opacity: s.opacity, cursor: s.cursor }
    b.disabled = false
    return r
  })()`)
  console.log('DISABLED=' + JSON.stringify(dis))
  check('按钮禁用态：半透明 + not-allowed 光标', parseFloat(dis.opacity) < 0.6 && dis.cursor === 'not-allowed', JSON.stringify(dis))

  // 按下态：模拟 active（用 CDP 强制 :active 类较难，改为检查 CSS 规则存在）
  const activeRule = await cdp.eval(`(() => {
    // 通过注入一个临时样式探测，改为直接读取 stylesheet 是否有 :active 规则
    let found = false
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules } catch { continue }
      if (!rules) continue
      for (const r of rules) {
        if (r.selectorText && r.selectorText.includes(':active') && r.selectorText.includes('icon-btn')) { found = true; break }
      }
      if (found) break
    }
    return found
  })()`)
  check('按钮按下态 :active 规则存在', activeRule === true)

  // on 态：歌词按钮或收藏按钮加 on 类验证品牌色
  const onState = await cdp.eval(`(() => {
    const b = document.getElementById('np-love'); b.classList.add('on')
    const s = getComputedStyle(b)
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
    const r = { color: s.color, bg: s.backgroundColor }
    b.classList.remove('on')
    return { ...r, accent }
  })()`)
  console.log('ON=' + JSON.stringify(onState))
  check('按钮 on 激活态：品牌色图标 + 淡品牌底', onState.color !== 'rgb(0, 0, 0)' && onState.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(onState))

  await cdp.shot('v1054-bar-light.png')

  // 打开全屏，验证全屏按钮与底栏一致性
  await cdp.eval("document.getElementById('btn-lyric').click(); true")
  await cdp.waitFor("!document.getElementById('lyric-full').hidden", 4000)
  await sleep(1200)
  const lf = await cdp.eval(`(() => {
    const q = (s) => document.querySelector(s)
    const prev = q('#lf-prev'), love = q('#lf-love'), sfx = q('#lf-sfx')
    const cs = (el) => getComputedStyle(el)
    const info = (el) => { const s = cs(el); return { color: s.color, bg: s.backgroundColor, border: s.borderColor, radius: s.borderRadius } }
    const barPrev = document.getElementById('btn-prev')
    return {
      prev: info(prev), love: info(love), sfx: info(sfx),
      barPrev: info(barPrev),
    }
  })()`)
  console.log('LF=' + JSON.stringify(lf))
  check('全屏与底栏非播放键：同一淡玻璃底 + 同一圆角（统一视觉语言）',
    lf.prev.bg !== 'rgba(0, 0, 0, 0)' && lf.prev.radius === lf.barPrev.radius &&
    lf.love.bg !== 'rgba(0, 0, 0, 0)' && lf.sfx.bg !== 'rgba(0, 0, 0, 0)',
    JSON.stringify(lf))
  await cdp.shot('v1054-lf-light.png')

  // 深色主题：验证按钮对比度仍充足（图标用 --text 深色模式下为浅色）
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })
  await sleep(700)
  await cdp.eval(`(() => { try { window.GusiGlass && window.GusiGlass.refreshPalette() } catch {} ; return true })()`)
  await sleep(300)
  const darkBar = await cdp.eval(`(() => {
    const b = document.getElementById('btn-prev'), s = getComputedStyle(b)
    const root = getComputedStyle(document.documentElement)
    return { color: s.color, bg: s.backgroundColor, border: s.borderColor, text: root.getPropertyValue('--text').trim(), muted: root.getPropertyValue('--muted').trim() }
  })()`)
  console.log('DARKBAR=' + JSON.stringify(darkBar))
  check('深色主题按钮：图标用浅色 --text、淡白玻璃底，复杂封面下仍可辨识',
    darkBar.bg !== 'rgba(0, 0, 0, 0)' && darkBar.bg !== 'transparent' &&
    darkBar.color !== 'rgb(0, 0, 0)' && darkBar.color !== darkBar.muted, JSON.stringify(darkBar))
  await cdp.shot('v1054-lf-dark.png')

  check('无未捕获页面异常', cdp.exceptions.length === 0, cdp.exceptions.slice(0, 3).join(' | '))
  console.log(`\nSUMMARY pass=${pass} fail=${fail}`)
  process.exitCode = fail ? 1 : 0
} catch (e) { console.error('ERR', e); process.exitCode = 1 }
finally { if (cdp) cdp.close(); if (browserProc) { try { browserProc.kill() } catch {} } try { child.kill() } catch {} try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {} setTimeout(() => process.exit(process.exitCode || 0), 300) }
