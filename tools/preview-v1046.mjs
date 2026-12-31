// v1.0.46 网页端验收：骨架屏 / 账号头像菜单 / 喜欢位置 / 音效 / 后台一键导入全部
// 无第三方依赖：本地起服务 + Edge headless 通过 CDP 驱动
// 用法：node tools/preview-v1046.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-v1046-'))
const PORT = 19996
const ADMIN_PW = 'preview-admin'
const BASE = 'http://127.0.0.1:' + PORT
const CDP_PORT = 9336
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
  async rightClick(sel) {
    const pt = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
    if (!pt) throw new Error('no element ' + sel)
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'right', clickCount: 1 })
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'right', clickCount: 1 })
  }
  close() { try { this.ws.close() } catch {} }
}

let browserProc = null
let cdp = null
try {
  check('server 启动可达', await waitUp())
  const htmlAdmin = await (await fetch(BASE + '/admin/')).text()
  const jsAdmin = await (await fetch(BASE + '/admin/assets/admin.js')).text()
  check('后台存在「一键导入全部」按钮与逻辑', htmlAdmin.includes('btn-reg-import-all') && htmlAdmin.includes('一键导入全部') && jsAdmin.includes('btn-reg-import-all') && jsAdmin.includes('source-registries/apply'))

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

  // 模拟底栏出现
  await cdp.eval("document.getElementById('player').hidden = false; document.body.classList.add('has-player'); true")
  await sleep(300)

  // 1) 设置图标 & 退出按钮移除 & 头像菜单
  const navInfo = await cdp.eval(`(() => {
    const a = document.querySelector('.nav a[data-nav="settings"]')
    const svg = a && a.querySelector('svg')
    const paths = svg ? [...svg.querySelectorAll('path')].map(p => p.getAttribute('d') || '') : []
    return {
      gear: paths.some(d => d.startsWith('M19.4 15a1.65')),
      sunRays: paths.some(d => d.includes('M12 2.5v3.2')),
      logoutBtn: !!document.getElementById('logout'),
      chip: !!document.getElementById('user-chip'),
      avatarText: (document.getElementById('user-av') || {}).textContent || '',
      whoText: (document.getElementById('who') || {}).textContent || '',
      navTitle: a ? a.getAttribute('title') : '',
    }
  })()`)
  console.log('NAV=' + JSON.stringify(navInfo))
  check('设置导航为齿轮图标（非太阳射线）', navInfo.gear && !navInfo.sunRays)
  check('侧栏不再有独立退出按钮', navInfo.logoutBtn === false)
  check('账号区为头像+用户名', navInfo.chip && navInfo.avatarText === 'U' && navInfo.whoText === 'uiuser', JSON.stringify(navInfo))
  check('导航项带 title 提示', (await cdp.eval("document.querySelector('.nav a[data-nav=\"settings\"]').getAttribute('title')")) === '设置', 'title=' + await cdp.eval("document.querySelector('.nav a[data-nav=\"settings\"]').getAttribute('title')"))

  // 点击头像打开菜单
  await cdp.click('#user-chip')
  await sleep(260)
  const menuOpen = await cdp.eval(`(() => {
    const m = document.getElementById('user-menu')
    const r = m.getBoundingClientRect()
    return { hidden: m.hidden, text: m.innerText.replace(/\\s+/g, ' ').trim(), logout: !!document.getElementById('um-logout'),
      expanded: document.getElementById('user-chip').getAttribute('aria-expanded'), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      vp: [innerWidth, innerHeight] }
  })()`)
  console.log('MENU=' + JSON.stringify(menuOpen))
  check('点击头像弹出账号菜单且含「退出登录」', !menuOpen.hidden && menuOpen.logout && menuOpen.text.includes('退出登录') && menuOpen.expanded === 'true', menuOpen.text)
  check('账号菜单完整落在视口内', menuOpen.rect[0] >= 0 && menuOpen.rect[1] >= 0 && menuOpen.rect[0] + menuOpen.rect[2] <= menuOpen.vp[0] && menuOpen.rect[1] + menuOpen.rect[3] <= menuOpen.vp[1], JSON.stringify(menuOpen.rect))
  await cdp.shot('v1046-account-menu.png')
  // Esc 关闭
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(150)
  check('Esc 关闭账号菜单', await cdp.eval("document.getElementById('user-menu').hidden === true"))
  // 右击打开
  await cdp.rightClick('#user-chip')
  await sleep(220)
  check('右击头像也能弹出账号菜单', await cdp.eval("document.getElementById('user-menu').hidden === false"))
  await cdp.click('#main')
  await sleep(150)
  check('点击外部关闭账号菜单', await cdp.eval("document.getElementById('user-menu').hidden === true"))

  // 设置页无退出按钮
  await cdp.eval("location.hash = '#/settings'; true")
  await cdp.waitFor("!!document.querySelector('#view .set-section')", 6000)
  await sleep(300)
  const settingsLogout = await cdp.eval("[...document.querySelectorAll('#view button, #view a')].filter(e => e.textContent.includes('退出登录')).length")
  check('设置页不再有独立退出登录按钮', settingsLogout === 0, 'count=' + settingsLogout)
  await cdp.eval("location.hash = '#/home'; true")
  await sleep(500)

  // 2) 喜欢按钮位置（先打开全屏播放页，保证全屏按钮有真实尺寸）
  await cdp.eval("document.getElementById('lyric-full').hidden = false; true")
  await sleep(300)
  const lovePos = await cdp.eval(`(() => {
    const npLove = document.getElementById('np-love'), mode = document.getElementById('btn-mode')
    const npDl = document.getElementById('np-download')
    const lfLove = document.getElementById('lf-love'), lfMode = document.getElementById('lf-mode'), lfDl = document.getElementById('lf-download')
    const r = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } }
    return {
      npLoveInCtrls: !!npLove.closest('.ctrls'), npLove: r(npLove), mode: r(mode),
      npDlInNp: !!npDl.closest('.np'),
      lfLoveInBtns: !!lfLove.closest('.lf-btns'), lfLove: r(lfLove), lfMode: r(lfMode),
      lfDlInActs: !!lfDl.closest('.lf-acts'),
    }
  })()`)
  console.log('LOVE=' + JSON.stringify(lovePos))
  check('底栏喜欢键位于控制区且在模式键左侧', lovePos.npLoveInCtrls && lovePos.npLove.x + lovePos.npLove.w <= lovePos.mode.x + 2, JSON.stringify(lovePos))
  check('底栏下载键仍在曲目信息区', lovePos.npDlInNp)
  // v1.0.51 按参考图重排传输胶囊（模式 → 上一首 → 播放 → 下一首 → 喜欢 → 音效/音量）
  check('全屏喜欢键位于控制条、排在下一首之后（参考图传输胶囊顺序）', lovePos.lfLoveInBtns && lovePos.lfLove.x >= lovePos.lfMode.x + lovePos.lfMode.w, JSON.stringify({ love: lovePos.lfLove, mode: lovePos.lfMode }))
  check('全屏下载键保留在右上角动作区', lovePos.lfDlInActs)
  await cdp.eval("document.getElementById('lyric-full').hidden = true; true")
  await sleep(200)

  // 3) 音效面板
  check('音效按钮存在于底栏右侧与全屏控制条', await cdp.eval("!!document.getElementById('btn-sfx') && !!document.getElementById('lf-sfx') && !!document.querySelector('#player .right #btn-sfx') && !!document.querySelector('.lf-btns #lf-sfx')"))
  await cdp.click('#btn-sfx')
  await sleep(300)
  const sfxOpen = await cdp.eval(`(() => {
    const p = document.getElementById('sfx-panel'); const r = p.getBoundingClientRect()
    return { hidden: p.hidden, presets: p.querySelectorAll('.sfx-preset').length, ranges: p.querySelectorAll('#sfx-bands input[type=range]').length,
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], isOff: p.classList.contains('is-off'),
      state: document.getElementById('sfx-state').textContent }
  })()`)
  console.log('SFX=' + JSON.stringify(sfxOpen))
  check('音效面板打开且包含 8 预设 / 5 频段', !sfxOpen.hidden && sfxOpen.presets === 8 && sfxOpen.ranges === 5 && sfxOpen.isOff, JSON.stringify(sfxOpen))
  check('音效面板落在视口内（底栏上方）', sfxOpen.rect[0] >= 0 && sfxOpen.rect[1] >= 0 && sfxOpen.rect[0] + sfxOpen.rect[2] <= 1280 && sfxOpen.rect[1] + sfxOpen.rect[3] <= 860, JSON.stringify(sfxOpen.rect))
  await cdp.click('#sfx-presets .sfx-preset[data-id="rock"]')
  await sleep(350)
  const sfxRock = await cdp.eval(`(() => ({
    enabled: window.__audioFx.enabled, preset: window.__audioFx.preset, gains: window.__audioFx.gains,
    ctx: !!window.__audioFx.ctx, filters: window.__audioFx.filters.length, filterGains: window.__audioFx.filters.map(f => f.gain.value),
    stored: localStorage.getItem('gusi_sfx'), btnOn: document.getElementById('btn-sfx').classList.contains('on'),
    state: document.getElementById('sfx-state').textContent,
  }))()`)
  console.log('SFX_ROCK=' + JSON.stringify(sfxRock))
  check('选择「摇滚」生效：AudioContext 已接入、5 段滤波增益写入、按钮高亮', sfxRock.enabled && sfxRock.preset === 'rock' && sfxRock.ctx && sfxRock.filters === 5 && JSON.stringify(sfxRock.filterGains) === JSON.stringify([4, 2, -1, 2.5, 4]) && sfxRock.btnOn, JSON.stringify(sfxRock.filterGains))
  check('音效设置持久化到 localStorage', String(sfxRock.stored || '').includes('"preset":"rock"') && String(sfxRock.stored || '').includes('"enabled":true'))
  await cdp.shot('v1046-sfx-panel.png')
  // 调一个频段 → custom
  await cdp.eval(`(() => { const inp = document.querySelectorAll('#sfx-bands input[type=range]')[0]; inp.value = '7'; inp.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await sleep(200)
  const sfxCustom = await cdp.eval("({ preset: window.__audioFx.preset, gain0: window.__audioFx.filters[0].gain.value, state: document.getElementById('sfx-state').textContent })")
  check('手动拖动频段进入自定义均衡', sfxCustom.preset === 'custom' && sfxCustom.gain0 === 7 && sfxCustom.state.includes('自定义'), JSON.stringify(sfxCustom))
  await cdp.click('#sfx-reset')
  await sleep(250)
  const sfxFlat = await cdp.eval("({ enabled: window.__audioFx.enabled, preset: window.__audioFx.preset, gains: window.__audioFx.filters.map(f => f.gain.value), btnOn: document.getElementById('btn-sfx').classList.contains('on') })")
  check('恢复原声后所有频段归零且按钮取消高亮', !sfxFlat.enabled && sfxFlat.preset === 'flat' && sfxFlat.gains.every(g => g === 0) && !sfxFlat.btnOn, JSON.stringify(sfxFlat))
  // Esc 关闭面板
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(150)
  check('Esc 关闭音效面板', await cdp.eval("document.getElementById('sfx-panel').hidden === true"))

  // 4) 歌单加载骨架屏
  await cdp.eval(`(() => {
    const of = window.fetch.bind(window)
    window.__origFetch = of
    window.fetch = (u, o) => String(u).includes('/api/online/rec-playlists')
      ? new Promise((res) => setTimeout(() => res(new Response(JSON.stringify({ list: [], hint: '平台歌单' }), { status: 200, headers: { 'Content-Type': 'application/json' } })), 4500))
      : of(u, o)
    location.hash = '#/online'
    return true
  })()`)
  check('进入在线音乐页并显示骨架屏', await cdp.waitFor("document.querySelectorAll('.sk-grid .sk-card').length === 8", 8000))
  await sleep(600)
  const sk = await cdp.eval(`(() => {
    const cards = [...document.querySelectorAll('.sk-grid .sk-card')]
    const info = document.querySelector('.res-info')
    const first = cards[0]
    const cov = first && first.querySelector('.sk-cov')
    const note = first && first.querySelector('.sk-note svg')
    return {
      count: cards.length, loading: info.classList.contains('is-loading'), text: info.textContent,
      cov: cov ? Math.round(cov.getBoundingClientRect().width) : 0,
      noteW: note ? Math.round(note.getBoundingClientRect().width) : 0,
      lines: cards.map(c => c.querySelectorAll('.sk-line').length),
      delay: first ? getComputedStyle(first.querySelector('.sk-cov'), '::after').animationDelay : '',
      docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })()`)
  console.log('SK=' + JSON.stringify(sk))
  check('骨架屏 8 张卡片：封面/音符/三条信息条/加载标题', sk.count === 8 && sk.loading && sk.text.includes('正在加载平台歌单') && sk.cov > 100 && sk.noteW > 20 && sk.lines.every(n => n === 3), JSON.stringify(sk))
  check('骨架屏无横向溢出', sk.docOverflow === false)
  await cdp.shot('v1046-skeleton-light.png')
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await sleep(350)
  await cdp.shot('v1046-skeleton-dark.png')
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp.eval("window.fetch = window.__origFetch; true")

  // 5) 移动端 390×844
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await sleep(500)
  await cdp.eval("location.hash = '#/home'; true")
  await sleep(600)
  await cdp.eval("document.getElementById('player').hidden = false; document.body.classList.add('has-player'); true")
  await sleep(300)
  const mob = await cdp.eval(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] }
    const player = document.getElementById('player')
    const ctrls = [...document.querySelectorAll('#player .ctrls .icon-btn')]
    return { player: r(player), vw: innerWidth, ctrls: ctrls.map(r), overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      loveLeftOfMode: r(document.getElementById('np-love'))[0] + r(document.getElementById('np-love'))[2] <= r(document.getElementById('btn-mode'))[0] + 2 }
  })()`)
  console.log('MOBILE=' + JSON.stringify(mob))
  check('移动端底栏全宽、无横向溢出、喜欢在模式左侧', mob.player[0] <= 12 && mob.player[2] >= 360 && !mob.overflow && mob.loveLeftOfMode, JSON.stringify({ p: mob.player, vw: mob.vw }))
  check('移动端控制行 6 个按钮全部落在底栏内', mob.ctrls.length === 6 && mob.ctrls.every(([x, y, w, h]) => x >= mob.player[0] && x + w <= mob.player[0] + mob.player[2] + 1 && y + h <= mob.player[1] + mob.player[3] + 1), JSON.stringify(mob.ctrls))
  await cdp.shot('v1046-mobile.png')

  // 移动端打开全屏播放页 + 音效面板
  await cdp.eval("document.getElementById('lyric-full').hidden = false; true")
  await sleep(300)
  const lfLovePos = await cdp.eval(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.width)] }
    return { love: r(document.getElementById('lf-love')), mode: r(document.getElementById('lf-mode')), sfx: !!document.getElementById('lf-sfx') }
  })()`)
  check('移动端全屏播放页喜欢在传输键之后、含音效键', lfLovePos.sfx && lfLovePos.love[0] >= lfLovePos.mode[0] + lfLovePos.mode[1], JSON.stringify(lfLovePos))
  await cdp.click('#lf-sfx')
  await sleep(300)
  const mSfx = await cdp.eval(`(() => { const p = document.getElementById('sfx-panel'); const r = p.getBoundingClientRect(); return { hidden: p.hidden, x: Math.round(r.x), w: Math.round(r.width), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight } })()`)
  check('移动端音效面板在视口内完整显示', !mSfx.hidden && mSfx.x >= 0 && mSfx.x + mSfx.w <= mSfx.vw && mSfx.bottom <= mSfx.vh, JSON.stringify(mSfx))
  await cdp.shot('v1046-mobile-sfx.png')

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
