/* 古四音乐 · 消费者端 */
(function () {
  'use strict'

  // ---------------- 基础 ----------------
  const SVG = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M9 6.2v11.6c0 .8.9 1.3 1.6.9l9-5.8c.6-.4.6-1.4 0-1.8l-9-5.8c-.7-.4-1.6.1-1.6.9Z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 5h3.8v14H7Z"/><path d="M13.2 5H17v14h-3.8Z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 20.6s-7.9-5-7.9-10.3A4.5 4.5 0 0 1 12 7.5a4.5 4.5 0 0 1 7.9 2.8c0 5.3-7.9 10.3-7.9 10.3Z"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24"><path d="M3 7h3.6c1.5 0 2.9.8 3.6 2.1l1.5 2.7c.7 1.3 2.1 2.1 3.6 2.1H21"/><path d="M17.5 4.5 21 7l-3.5 2.5"/><path d="M3 17h3.6c1.5 0 2.9-.8 3.6-2.1l1.5-2.7c.7-1.3 2.1-2.1 3.6-2.1H21"/><path d="M17.5 14.5 21 17l-3.5 2.5"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 3.5v10"/><path d="m7.5 10 4.5 4 4.5-4"/><path d="M4.5 16.5v2.8c0 .6.5 1.2 1.2 1.2h12.6c.7 0 1.2-.6 1.2-1.2v-2.8"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M9 18.5V5.5L21 3.2v13"/><circle cx="6.5" cy="18.5" r="2.8"/><circle cx="18.5" cy="16.2" r="2.8"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9.5 7V4.8h5V7"/><path d="M6.2 7l.9 12c.05.66.6 1.17 1.26 1.17h7.28c.66 0 1.21-.51 1.26-1.17l.9-12"/><path d="M10.3 10.8v6.2"/><path d="M13.7 10.8v6.2"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2v11.4"/><path d="m7.8 7.4 4.2-4.2 4.2 4.2"/><path d="M5.2 13.6v5.4c0 .9.7 1.6 1.6 1.6h10.4c.9 0 1.6-.7 1.6-1.6v-5.4"/></svg>',
  }
  const $ = (s) => document.querySelector(s)
  // 网关前缀自适应：页面部署在 <base>/ 下（'/' → ''；'/app/xxx/' → '/app/xxx'）
  const BASE = location.pathname.replace(/[^/]*$/, '').replace(/\/$/, '')
  let token = localStorage.getItem('gusi-web-token') || ''

  // 皮肤定版（第四十二轮）：霓虹默认+午夜唱片店/石墨曜石/青瓷釉/苔原苔藓/咖啡馆木纹共6款，日夜成对全表面同温。
  const SKINS = [
    { id: 'neon', name: '霓虹电光', swatch: '#116D8B', dot: '#86BCF5', liquid: ['#86BCF5', '#116D8B', '#D76EAF'] },
    { id: 'midnight', name: '午夜唱片店', swatch: '#5B5BD6', dot: '#E8B04B', liquid: ['#8E7CC3', '#5B5BD6', '#E8B04B'] },
    { id: 'graphite', name: '石墨曜石', swatch: '#5F666E', dot: '#4ECDC4', liquid: ['#C7CCD4', '#8A8F98', '#4ECDC4'] },
    { id: 'celadon', name: '青瓷釉', swatch: '#41695E', dot: '#E3D5B8', liquid: ['#A3C4BC', '#5E8B7E', '#E3D5B8'] },
    { id: 'moss', name: '苔原苔藓', swatch: '#4E6B38', dot: '#E8DCC3', liquid: ['#A8C686', '#6B8F4E', '#E8DCC3'] },
    { id: 'cafe', name: '咖啡馆木纹', swatch: '#7D5A3E', dot: '#8FAE94', liquid: ['#C9A882', '#A67B5B', '#8FAE94'] },
  ]
  // 默认款与 Android 对齐为霓虹电光 neon：无 data-skin 属性即 neon（三入口统一，CSS :root 即默认款）。
  const DEFAULT_SKIN = 'neon'
  // 旧 5 款 id 迁移（与 Android Skin.kt LEGACY 一致）：已选旧皮肤映射到气质最接近的新款，不重置。
  const LEGACY_SKINS = { green: 'moss', mint: 'moss', teal: 'moss', red: 'cafe', rose: 'cafe', burgundy: 'cafe', coral: 'cafe', pink: 'neon', blue: 'midnight', klein: 'midnight', indigo: 'midnight', violet: 'midnight', aurora: 'midnight', obsidian: 'graphite', ice: 'celadon', vinyl: 'cafe', amber: 'cafe' }
  const SKIN_MIGRATED = 'gusi_skin_default_v2'
  const readStoredSkin = () => {
    const raw = localStorage.getItem('gusi_skin')
    let id = SKINS.some(s => s.id === raw) ? raw : (LEGACY_SKINS[raw] || '')
    if (!localStorage.getItem(SKIN_MIGRATED)) {
      // v1.0.44 一次性迁移的延续：从未跑过 v2 且存有旧默认 teal 的用户（无法区分是否主动选择）
      // 按旧逻辑本应落到谷歌蓝，现落到其继任款电光蓝，保持观感连续；
      // 全新用户（无存值）落默认 neon，其余已选旧款按 LEGACY_SKINS 映射。
      localStorage.setItem(SKIN_MIGRATED, '1')
      if (raw === 'teal') id = 'moss'
    }
    return id || DEFAULT_SKIN
  }
  const applySkin = (id) => {
    const valid = SKINS.some(s => s.id === id) ? id : (LEGACY_SKINS[id] || DEFAULT_SKIN)
    if (valid === 'neon') delete document.documentElement.dataset.skin
    else document.documentElement.dataset.skin = valid
    localStorage.setItem('gusi_skin', valid)
    // v1.0.50：皮肤切换后让 chroma 重新从 --accent 派生极光/玻璃令牌
    if (window.GusiGlass && window.GusiGlass.refreshPalette) window.GusiGlass.refreshPalette()
    // 第四十轮：皮肤选择只在设置，全屏圆点已删
  }
  applySkin(readStoredSkin())

  const el = (tag, cls, text) => {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  let toastTimer = null
  function toast(msg, isErr) {
    const t = $('#toast')
    t.textContent = msg
    t.hidden = false
    t.style.color = isErr ? 'var(--danger)' : ''
    clearTimeout(toastTimer)
    if (window.GusiMotion) window.GusiMotion.springOpen(t)
    toastTimer = setTimeout(() => { t.hidden = true }, 2600)
  }

  function prompt2(title, def, okText) {
    return new Promise((resolve) => {
      const box = $('#dialog')
      $('#dlg-title').textContent = title
      const input = $('#dlg-input')
      input.value = def || ''
      input.hidden = false
      $('#dlg-msg').hidden = true
      $('#dlg-ok').textContent = okText || '确定'
      box.hidden = false
      if (window.GusiMotion) window.GusiMotion.springOpen(box.querySelector('.dialog-box'))
      input.focus()
      input.select()
      const done = (v) => { box.hidden = true; $('#dlg-ok').onclick = $('#dlg-cancel').onclick = null; resolve(v) }
      $('#dlg-ok').onclick = () => done(input.value.trim() || null)
      $('#dlg-cancel').onclick = () => done(null)
    })
  }
  function confirm2(title, msg) {
    return new Promise((resolve) => {
      const box = $('#dialog')
      $('#dlg-title').textContent = title
      $('#dlg-input').hidden = true
      $('#dlg-msg').textContent = msg
      $('#dlg-msg').hidden = false
      $('#dlg-ok').textContent = '确定'
      box.hidden = false
      const done = (v) => { box.hidden = true; $('#dlg-ok').onclick = $('#dlg-cancel').onclick = null; resolve(v) }
      $('#dlg-ok').onclick = () => done(true)
      $('#dlg-cancel').onclick = () => done(false)
    })
  }

  async function api(path, opt) {
    opt = opt || {}
    // 没会话就别发鉴权请求：退出登录后残留的页面渲染不该再往服务端打一串 401
    if (!token && !opt.skipAuth) throw new Error('未登录')
    const headers = {}
    if (token && !opt.skipAuth) headers['X-Web-Token'] = token
    if (opt.body) headers['Content-Type'] = 'application/json'
    const res = await fetch(BASE + '/web' + path, {
      method: opt.method || 'GET', headers, body: opt.body ? JSON.stringify(opt.body) : undefined,
    })
    // 401 只在「这次确实带着 token」时才当会话过期：登录页没有 token，
    // 那里的 401 是业务错误（用户名或密码错误），得把服务端文案原样透出去
    if (res.status === 401 && token && !opt.skipAuth) {
      logout()
      const e = new Error('登录已过期')
      e.auth = true
      e.status = 401
      throw e
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.code === -1) {
      // 错误上带 status：调用方要能分清「服务端明确拒绝（401/403…）」和
      // 「这次根本没连上（fetch 直接抛，没有 status）」—— 冷启动重试靠这个判断
      const e = new Error(data.msg || data.message || ('HTTP ' + res.status))
      e.status = res.status
      throw e
    }
    return data.data
  }
  const mediaUrl = (kind, id) => BASE + '/web/media/' + kind + '/' + encodeURIComponent(id) + '?k=' + encodeURIComponent(token)

  const fmtDur = (sec) => {
    if (!sec || sec < 0 || !isFinite(sec)) return '0:00'
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60)
    return m + ':' + String(s).padStart(2, '0')
  }
  const fmtBytes = (b) => {
    b = Number(b) || 0
    if (b < 1024) return b + ' B'
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB'
    if (b < 1024 * 1024 * 1024) return (b / 1024 / 1024).toFixed(2) + ' MB'
    return (b / 1024 / 1024 / 1024).toFixed(2) + ' GB'
  }
  const parseInterval = (v) => {
    if (v == null) return 0
    if (typeof v == 'number') return v
    const m = /^(\d+):(\d{1,2})$/.exec(String(v))
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0
  }

  // ---------------- 「我喜欢」收藏 ----------------
  // 一个列表同时装本地曲目与在线曲目，所以「这个 id 长什么样」「怎么切」只在这里定义一次。
  const isOnlineTrack = (t) => !!(t && (t.kind === 'online' || t.online === true))
  /**
   * 曲目 → 服务端「我喜欢」列表里的 MusicInfo id：
   *   本地曲库 local_<trackId>（服务端 trackToMusicInfo）
   *   在线音源 <source>_<rid>（服务端 onlineToMusicInfo，酷我 id 去掉 MUSIC_ 前缀）
   */
  const loveKeyOf = (t) => {
    if (!t) return ''
    if (isOnlineTrack(t)) {
      const rid = t.rid != null && t.rid !== '' ? t.rid : String(t.id || '').replace(/^[A-Za-z][A-Za-z0-9]*_/, '')
      if (!t.source || rid === '') return ''
      return t.source + '_' + String(rid).replace(/^MUSIC_/, '')
    }
    return t.id ? 'local_' + t.id : ''
  }
  const isLoved = (t) => { const k = loveKeyOf(t); return !!k && loveIds.has(k) }
  // 不喜欢（v1.0.57）：服务端 dislike 规则「歌名@歌手」集合，与喜欢单值互斥
  let dislikeRules = new Set()
  const dislikeNorm = (v) => String(v ?? '').replaceAll('@', '#').toLowerCase().trim()
  const dislikeRuleOf = (t) => {
    if (!t || !dislikeNorm(t.name)) return ''
    const sg = dislikeNorm(t.singer)
    return sg ? dislikeNorm(t.name) + '@' + sg : dislikeNorm(t.name)
  }
  const isDisliked = (t) => {
    const r = dislikeRuleOf(t)
    return !!r && (dislikeRules.has(r) || dislikeRules.has(dislikeNorm(t.name)))
  }
  /** 切换不喜欢；服务端权威判定，成立时服务端同步移出「我喜欢」（互斥） */
  async function toggleDislikeOf(t) {
    if (!t || !dislikeRuleOf(t)) { toast('该曲目无法标记不喜欢', true); return false }
    const d = await api('/api/dislike/toggle', {
      method: 'POST',
      body: { name: t.name, singer: t.singer || '', loveId: loveKeyOf(t) },
    })
    const r = dislikeRuleOf(t)
    if (d.disliked) {
      dislikeRules.add(r)
      const k = loveKeyOf(t)
      if (k) loveIds.delete(k)
    } else {
      dislikeRules.delete(r)
      dislikeRules.delete(dislikeNorm(t.name))
    }
    return !!d.disliked
  }
  /** 在线行时长字段名不统一（intervalMs / interval），取值统一定义为毫秒 */
  const loveIntervalMs = (t) => {
    const n = Number(t.intervalMs != null ? t.intervalMs : t.interval)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
  }
  /** 切换喜欢；返回切换后的收藏状态（服务端为准，失败时保持原状态） */
  async function toggleLoveOf(t) {
    if (!t) return false
    const k = loveKeyOf(t)
    if (!k) { toast('该曲目无法收藏', true); return false }
    const body = isOnlineTrack(t)
      ? {
        source: t.source, rid: t.rid != null && t.rid !== '' ? t.rid : String(t.id || '').replace(/^[A-Za-z][A-Za-z0-9]*_/, ''),
        name: t.name, singer: t.singer, album: t.album, intervalMs: loveIntervalMs(t), pic: t.pic,
      }
      : { trackId: t.id }
    const d = await api('/api/love/toggle', { method: 'POST', body })
    if (d.loved) {
      loveIds.add(k)
      // 互斥：服务端已清同曲 dislike 规则，本地集合同步
      dislikeRules.delete(dislikeRuleOf(t))
      dislikeRules.delete(dislikeNorm(t.name))
      // C1：收藏来自推荐的曲目记一笔，用于推荐收藏率（失败静默）
      if (t._fromRecommend) {
        const key = isOnlineTrack(t)
          ? String(t.source || '') + '_' + String(t.rid || '').replace(/^MUSIC_/, '')
          : String(t.name || '') + '|' + String(t.singer || '')
        api('/api/listen-event', { method: 'POST', body: { event: 'recommend_love', trackKey: key, recommend: true } }).catch(() => {})
      }
    } else loveIds.delete(k)
    return !!d.loved
  }
  /** 心形按钮：初始态取自 loveIds，点完就地换样式并在「我喜欢」页重绘列表。
   *  target 可以是曲目，也可以是返回曲目的函数——切源下拉会改行内 source/rid，
   *  用函数取「当前行」，心形状态才跟得上。 */
  const loveBtn = (target, cls) => {
    const get = typeof target === 'function' ? target : () => target
    const b = el('button', 'iconbtn love-btn' + (isLoved(get()) ? ' loved' : ''))
    b.innerHTML = SVG.heart
    b.title = isLoved(get()) ? '取消喜欢' : '加入我喜欢'
    b.onclick = async (e) => {
      e.stopPropagation()
      const t = get()
      const before = isLoved(t)
      try {
        const loved = await toggleLoveOf(t)
        b.classList.toggle('loved', loved)
        b.title = loved ? '取消喜欢' : '加入我喜欢'
        toast(loved ? '已加入我喜欢' : '已取消喜欢')
        // 「我喜欢」列表页：移除后必须重绘（否则取消喜欢只是心形变灰，行还赖在那）
        if (location.hash.indexOf('#/playlist/love') === 0 && before && !loved) route()
      } catch (err) { toast(err.message, true) }
    }
    if (cls) b.classList.add(cls)
    return b
  }
  /** 菜单项文案随收藏状态变（菜单是快照，打开那一刻的状态就够用） */
  const loveMenuLabel = (t) => (isLoved(t) ? '取消喜欢' : '加入我喜欢')
  /** 菜单里的收藏动作：切换 + 重绘当前页（列表里心形状态/「我喜欢」页要跟着变） */
  const loveMenuAction = async (t) => {
    try {
      const loved = await toggleLoveOf(t)
      toast(loved ? '已加入我喜欢' : '已取消喜欢')
      route()
      refreshPlaylists()
    } catch (e) { toast(e.message, true) }
  }

  // ---------------- 状态 ----------------
  let me = null
  let loveIds = new Set()
  let playlistsCache = []
  let onlineSourcesCache = [{ id: 'kw', name: '酷我音乐' }]
  const coverCache = new Set() // 已知有封面的 trackId（来自曲库 hasCover）

  // ---------------- 登录 ----------------
  function showLogin() {
    $('#login').hidden = false
    $('#shell').hidden = true
    loadLoginState()
  }
  // 第三十四轮追加：忘记密码。重置链接 ?reset=TOKEN 进站时先把 token 收进内存
  // 并从地址栏抹掉（防截图/历史泄露），再直达重置表单，不受已有登录态影响。
  let resetToken = ''
  try {
    const u = new URL(location.href)
    resetToken = u.searchParams.get('reset') || ''
    if (resetToken) { u.searchParams.delete('reset'); history.replaceState(null, '', u.pathname + u.search + u.hash) }
  } catch {}
  /** 登录 ⇄ 注册 ⇄ 忘记密码 ⇄ 重置 四个表单互切 */
  function authForm(mode) {
    $('#login-form').hidden = mode !== 'login'
    $('#register-form').hidden = mode !== 'register'
    $('#forgot-form').hidden = mode !== 'forgot'
    $('#reset-form').hidden = mode !== 'reset'
    $('#to-login-wrap').hidden = mode !== 'register'
    const focusId = { login: '#login-name', register: '#reg-name', forgot: '#forgot-email', reset: '#reset-pass' }[mode]
    if (focusId && $(focusId)) $(focusId).focus()
  }
  /**
   * 拉取注册开关，决定 UI 分支：
   *   firstRun（还没有任何用户）→ 直接进注册表单，登录无处可登；
   *   registerOpen（默认开放）→ 登录页 + 「立即注册」入口；
   *   都不满足 → 只留登录表单。
   */
  async function loadLoginState() {
    if (resetToken) { authForm('reset'); return }
    try {
      const d = await api('/login-state', { skipAuth: true })
      const open = !!(d && d.registerOpen)
      const first = !!(d && d.firstRun)
      $('#to-register-wrap').hidden = !open // 首次运行取消回登录后仍要有注册入口，不能困住
      $('#login-hint').textContent = first ? '首次使用，请先创建账户' : ''
      authForm(open && first ? 'register' : 'login')
    } catch {
      authForm('login')
    }
  }
  $('#to-register').onclick = () => { $('#login-err').textContent = ''; authForm('register') }
  const regCancel = $('#reg-cancel'); if (regCancel) regCancel.onclick = () => { $('#reg-err').textContent = ''; authForm('login') }
  $('#to-forgot').onclick = () => { $('#login-err').textContent = ''; $('#forgot-msg').textContent = ''; authForm('forgot') }
  $('#forgot-to-login').onclick = () => authForm('login')
  $('#reset-to-login').onclick = () => { resetToken = ''; authForm('login') }
  $('#forgot-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const btn = $('#forgot-btn'); btn.disabled = true
    $('#forgot-msg').textContent = '发送中…'
    try {
      // 服务端防枚举统一提示；邮件未配置时也会诚实说明，不假装已发送
      const d = await api('/forgot', { method: 'POST', body: { email: $('#forgot-email').value.trim() }, skipAuth: true })
      $('#forgot-msg').textContent = (d && d.message) || '若该邮箱已注册，重置链接已发送到邮箱。'
    } catch (err) {
      $('#forgot-msg').textContent = err.message || '发送失败，请稍后再试'
    } finally { btn.disabled = false }
  })
  $('#reset-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    $('#reset-err').textContent = ''
    const pw = $('#reset-pass').value
    const cf = $('#reset-pass2').value
    if (pw !== cf) { $('#reset-err').textContent = '两次输入的密码不一致'; return }
    if (pw.length < 6) { $('#reset-err').textContent = '密码至少 6 位'; return }
    const btn = $('#reset-btn'); btn.disabled = true
    try {
      await api('/reset-password', { method: 'POST', body: { token: resetToken, password: pw, confirm: cf }, skipAuth: true })
      resetToken = ''
      $('#reset-pass').value = ''; $('#reset-pass2').value = ''
      // 旧会话已被服务端全部失效，本机 token 一并清掉，用新密码重新登录
      localStorage.removeItem('gusi-web-token'); token = ''
      authForm('login')
      $('#login-hint').textContent = '密码已重置，请用新密码登录'
    } catch (err) {
      $('#reset-err').textContent = err.message || '重置失败，请重新申请链接'
    } finally { btn.disabled = false }
  })
  /**
   * 登录态相关的全局缓存：喜欢 id 集合 + 在线音源能力表。
   * boot() 与「登录/注册成功」都必须走一遍 —— 只在 boot 里拉的话，首次在登录页
   * 输密码进来的用户拿到的是空 loveIds（boot 没 token 时提前 return，压根没请求），
   * 于是所有心形都显示成未收藏，得刷新一次才对，这是个真 bug。
   */
  async function loadUserState() {
    try {
      const d = await api('/api/love-ids')
      loveIds = new Set(d.ids || [])
    } catch {}
    try {
      const d = await api('/api/dislike-rules')
      dislikeRules = new Set(d.rules || [])
    } catch {}
    try {
      const d = await api('/api/online/sources')
      if (d.sources && d.sources.length) onlineSourcesCache = d.sources
    } catch {}
  }
  /**
   * 管理后台入口的闸门：只有站长的账户看得到（主人 2026-09-17 要求）。
   * 侧栏齿轮图标、设置页那一行、FM 提示条里的后台深链，全部按这个判断走 ——
   * 其他账户连入口都不显示，省得点进去撞一堵「要口令」的墙。
   * 后台本身仍有独立口令这道锁，这里管的是「不给别人顺手点进去的入口」。
   */
  const ADMIN_ACCOUNT = 'slceleto'
  const isAdminAccount = () => String((me && me.name) || '').trim().toLowerCase() === ADMIN_ACCOUNT
  /** 带 data-admin-entry 标记的元素默认隐藏，进应用时按账户决定是否放出来 */
  function applyAdminEntry() {
    const on = isAdminAccount()
    document.querySelectorAll('[data-admin-entry]').forEach((e) => { e.hidden = !on })
  }
  // ---------------- 第三十四轮：入场音乐风格多选 ----------------
  // 旧 firstrun 弹窗（主题/语言/地区）在 boot 时就弹，旧 token 残留时未登录也弹，
  // 已删除——那三项只在设置页。入场只问一件事：喜欢什么风格（账号级、服务端存，
  // 直接喂推荐种子）。未登录绝不出现：只在 enterApp（登录/注册成功或会话恢复）
  // 与设置页手动重开时创建覆盖层。
  const STYLE_OPTIONS = ['流行', '摇滚', '民谣', '电子', '嘻哈', '爵士', '古典', '国风', '粤语', '欧美', '日韩', '轻音乐', 'R&B', '金属']
  /**
   * 全屏风格多选覆盖层。initial=预选数组；onDone(styles) 在保存成功后回调
   * （跳过时 styles=[]，同样已落盘算 chosen）。保存失败不关层、可重试。
   */
  function openStylePicker(initial, onDone) {
    document.querySelectorAll('.style-picker').forEach(n => n.remove())
    const chosen = new Set((initial || []).filter(s => STYLE_OPTIONS.includes(s)))
    const wrap = el('div', 'style-picker')
    wrap.setAttribute('role', 'dialog')
    wrap.setAttribute('aria-label', '选你喜欢的风格')
    const card = el('div', 'style-picker-card')
    // 第三十八轮：标题移到上方提示区，不塞中心/框内；整屏无边界、无方框容器。
    const head = el('div', 'style-picker-head')
    head.appendChild(el('h2', 'style-picker-title', '选你喜欢的风格'))
    head.appendChild(el('p', 'style-picker-sub', '可多选 · 推荐会按它来，之后在设置里随时能改'))
    card.appendChild(head)
    const cloud = el('div', 'style-cloud')
    // 中心不放文字：动态唱片（旋转唱片环）+ 波形柱呼吸，14 标签绕中心径向三圈。
    const center = el('div', 'style-center')
    const disc = el('div', 'style-disc')
    const bars = el('div', 'style-disc-bars')
    for (let i = 0; i < 5; i++) bars.appendChild(el('i'))
    disc.appendChild(bars)
    center.appendChild(disc)
    cloud.appendChild(center)
    for (let r = 0; r < 3; r++) cloud.appendChild(el('div', 'style-ring ring' + r))
    const startBtn = el('button', 'style-picker-start', '开始听歌')
    startBtn.type = 'button'
    const syncStart = () => { startBtn.disabled = chosen.size === 0 }
    // [x%,y%,x%,y%,特效类,圈层] 正圆轨道：半径内17/中30/外40（%），x/y 同半径，桌面移动同坐标
    // 第三十九轮：近小远大——内圈标签最小、外圈最大，中心扩散视觉
    const ORBIT = [
      [50, 33, 50, 33, 'pop', 0], [64.7, 58.5, 64.7, 58.5, 'rock', 0], [35.3, 58.5, 35.3, 58.5, 'folk', 0],
      [35, 24, 35, 24, 'elec', 1], [65, 24, 65, 24, 'hiphop', 1], [80, 50, 80, 50, 'jazz', 1],
      [65, 76, 65, 76, 'classic', 1], [20, 50, 20, 50, 'guofeng', 1], [35, 76, 35, 76, 'canton', 1],
      [15.4, 30, 15.4, 30, 'western', 2], [50, 10, 50, 10, 'jpk', 2], [37.6, 88, 37.6, 88, 'light', 2],
      [84.6, 30, 84.6, 30, 'rnb', 2], [62.4, 88, 62.4, 88, 'metal', 2],
    ]

    // ---- 第四十轮：选中放大 + 风格音效/爆发 + 碰撞推挤 ----
    // 音效全部 WebAudio 现场合成（无音频文件），点击手势内创建/恢复
    // AudioContext，合规自动播放策略；主增益克制 0.14，短音效不吵人。
    let styleAudio = null
    const styleTone = (freq, delay, dur, type, vol, glideTo, lp) => {
      const ac = styleAudio; if (!ac) return
      const t0 = ac.currentTime + delay
      const o = ac.createOscillator(); o.type = type || 'sine'
      o.frequency.setValueAtTime(freq, t0)
      if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, glideTo), t0 + dur)
      const g = ac.createGain()
      g.gain.setValueAtTime(0, t0)
      g.gain.linearRampToValueAtTime(vol || 0.5, t0 + Math.min(0.012, dur / 4))
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
      let node = o
      if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f); node = f }
      node.connect(g); g.connect(ac._styleMaster)
      o.start(t0); o.stop(t0 + dur + 0.05)
    }
    const styleNoise = (delay, dur, vol, hp) => {
      const ac = styleAudio; if (!ac) return
      const t0 = ac.currentTime + delay
      const len = Math.max(1, Math.floor(ac.sampleRate * dur))
      const buf = ac.createBuffer(1, len, ac.sampleRate)
      const d = buf.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len)
      const src = ac.createBufferSource(); src.buffer = buf
      const f = ac.createBiquadFilter(); f.type = hp ? 'highpass' : 'lowpass'; f.frequency.value = hp || 900
      const g = ac.createGain(); g.gain.setValueAtTime(vol, t0)
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
      src.connect(f); f.connect(g); g.connect(ac._styleMaster); src.start(t0)
    }
    const styleDistort = (freq, delay, dur, vol) => {
      const ac = styleAudio; if (!ac) return
      const t0 = ac.currentTime + delay
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq
      const ws = ac.createWaveShaper()
      const curve = new Float32Array(256)
      for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(3.2 * x) }
      ws.curve = curve
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600
      const g = ac.createGain()
      g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
      o.connect(ws); ws.connect(f); f.connect(g); g.connect(ac._styleMaster)
      o.start(t0); o.stop(t0 + dur + 0.05)
    }
    const STYLE_SFX = {
      pop: () => [523, 659, 784].forEach((f, i) => styleTone(f, i * 0.07, 0.22, 'sine', 0.5)),
      rock: () => { styleDistort(82, 0, 0.34, 0.55); styleDistort(123, 0, 0.34, 0.4); styleDistort(165, 0, 0.3, 0.35) },
      folk: () => [392, 494, 587].forEach((f, i) => { styleTone(f, i * 0.09, 0.4, 'triangle', 0.55); styleTone(f * 2, i * 0.09, 0.16, 'sine', 0.12) }),
      elec: () => [440, 523, 659, 880].forEach((f, i) => styleTone(f, i * 0.055, 0.14, 'square', 0.22, f * 1.06)),
      hiphop: () => { styleTone(150, 0, 0.22, 'sine', 0.9, 48); styleNoise(0.12, 0.05, 0.25, 6000); styleTone(150, 0.24, 0.2, 'sine', 0.8, 48); styleNoise(0.36, 0.05, 0.2, 6000) },
      jazz: () => [261, 329, 392, 493].forEach((f, i) => styleTone(f, i * 0.08, 0.5, 'triangle', 0.34)),
      classic: () => [261, 329, 392].forEach(f => styleTone(f, 0, 0.7, 'sawtooth', 0.13, null, 1400)),
      guofeng: () => [587, 659, 784, 880].forEach((f, i) => { styleTone(f, i * 0.11, 0.55, 'sine', 0.42); styleTone(f * 3, i * 0.11, 0.2, 'sine', 0.07) }),
      canton: () => [440, 523, 659].forEach((f, i) => styleTone(f, i * 0.1, 0.3, 'sine', 0.4, f * 1.01)),
      western: () => [523, 659, 784, 1046].forEach((f, i) => styleTone(f, i * 0.06, 0.3, 'triangle', 0.4)),
      jpk: () => [784, 988].forEach((f, i) => styleTone(f, i * 0.08, 0.18, 'square', 0.16)),
      light: () => { styleTone(1318, 0, 0.8, 'sine', 0.3); styleTone(1975, 0, 0.6, 'sine', 0.1); styleTone(1568, 0.14, 0.7, 'sine', 0.2) },
      rnb: () => [261, 311, 392, 466].forEach(f => { styleTone(f, 0, 0.6, 'sine', 0.3); styleTone(f * 2, 0, 0.3, 'triangle', 0.08) }),
      metal: () => { styleDistort(65, 0, 0.16, 0.6); styleDistort(65, 0.14, 0.16, 0.6); styleDistort(98, 0.28, 0.3, 0.5); styleNoise(0.28, 0.25, 0.12, 7000) },
    }
    const playStyleSfx = (fx, on) => {
      try {
        if (!styleAudio) {
          const AC = window.AudioContext || window.webkitAudioContext
          if (!AC) return
          styleAudio = new AC()
          const master = styleAudio.createGain(); master.gain.value = 0.14
          const comp = styleAudio.createDynamicsCompressor()
          master.connect(comp); comp.connect(styleAudio.destination)
          styleAudio._styleMaster = master
        }
        if (styleAudio.state === 'suspended') styleAudio.resume()
        if (on && STYLE_SFX[fx]) STYLE_SFX[fx]()
        else styleTone(520, 0, 0.16, 'sine', 0.3, 330) // 取消：柔和下滑音
        window.__styleSfxCount = (window.__styleSfxCount || 0) + 1
        window.__styleSfxLast = fx + (on ? ':on' : ':off')
      } catch {}
    }
    const BURST_COLORS = { pop: '#38BDF8', rock: '#F43F5E', folk: '#84CC16', elec: '#22D3EE', hiphop: '#F59E0B', jazz: '#A78BFA', classic: '#E7C873', guofeng: '#2DD4BF', canton: '#F472B6', western: '#60A5FA', jpk: '#FB9EC6', light: '#FDE68A', rnb: '#C084FC', metal: '#94A3B8' }
    const styleBurst = (chip, fx) => {
      const burst = el('span', 'style-burst fx-' + fx)
      burst.style.left = chip.offsetLeft + 'px'; burst.style.top = chip.offsetTop + 'px'
      burst.style.setProperty('--burst', BURST_COLORS[fx] || '#38BDF8')
      for (let i = 0; i < 8; i++) {
        const p = el('i')
        const a = (i / 8) * Math.PI * 2 + Math.random() * 0.5
        const dist = 34 + Math.random() * 30
        p.style.setProperty('--bx', Math.cos(a) * dist + 'px')
        p.style.setProperty('--by', Math.sin(a) * dist + 'px')
        burst.appendChild(p)
      }
      cloud.appendChild(burst)
      setTimeout(() => burst.remove(), 760)
    }
    const chipMeta = []
    // 碰撞推挤：选中变大的标签把邻近标签沿远离方向推开（弹簧回弹），
    // 取消选中后重算回位；位移钳制在云区内，多选叠加不重叠不出屏。
    const layoutPush = () => {
      const W = cloud.clientWidth; if (!W) return
      if (!chosen.size) {
        cloud.style.setProperty('--shrink', 1)
        chipMeta.forEach(m => { m.chip.style.translate = '0px 0px'; m.chip.dataset.push = 0 })
        return
      }
      const H = cloud.clientHeight || W
      const unit = W / 740
      // 多选收缩：选得越多整体略缩，给放大与推挤留空间（相对放大比不变）
      const shrink = chosen.size >= 10 ? 0.82 : chosen.size >= 6 ? 0.90 : chosen.size >= 3 ? 0.94 : 1
      cloud.style.setProperty('--shrink', shrink)
      const reach = W * 0.36, maxPush = 34 * unit
      const pos = chipMeta.map(m => {
        m.x = m.ox / 100 * W; m.y = m.oy / 100 * H
        const scale = (chosen.has(m.name) ? 1.09 : 0.92) * shrink
        return { m, x: m.x, y: m.y,
          hw: m.chip.offsetWidth * scale / 2 + 3 + 8 * unit,
          hh: m.chip.offsetHeight * scale / 2 + 3 + 13 * unit }
      })
      // 初推：选中标签把邻近标签沿远离方向推开
      pos.forEach(p => {
        pos.forEach(s => {
          if (s === p || !chosen.has(s.m.name)) return
          const dx = p.x - s.x, dy = p.y - s.y
          const dist = Math.hypot(dx, dy) || 1
          if (dist < reach) {
            const push = ((reach - dist) / reach) * maxPush
            p.x += (dx / dist) * push; p.y += (dy / dist) * push
          }
        })
      })
      const clamp = p => {
        p.x = Math.min(Math.max(p.x, p.hw), W - p.hw)
        p.y = Math.min(Math.max(p.y, p.hh), H - p.hh)
      }
      // 迭代碰撞消解：任意两标签重叠就沿小穿透轴互相推开，中心唱片作障碍
      const discR = Math.min(92, Math.max(42, W * 0.135)) / 2 + 5
      for (let iter = 0; iter < 28; iter++) {
        let moved = false
        pos.forEach(p => {
          const dx = p.x - W / 2, dy = p.y - H / 2
          const dist = Math.hypot(dx, dy) || 1
          const need = discR + Math.min(p.hw, p.hh)
          if (dist < need) { p.x += dx / dist * (need - dist); p.y += dy / dist * (need - dist); moved = true }
          clamp(p)
        })
        for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
          const a = pos[i], b = pos[j]
          const dx = b.x - a.x, dy = b.y - a.y
          const ox = a.hw + b.hw - Math.abs(dx), oy = a.hh + b.hh - Math.abs(dy)
          if (ox > 0 && oy > 0) {
            moved = true
            if (ox < oy) { const s = (dx >= 0 ? 1 : -1) * ox / 2; a.x -= s; b.x += s }
            else { const s = (dy >= 0 ? 1 : -1) * oy / 2; a.y -= s; b.y += s }
            clamp(a); clamp(b)
          }
        }
        if (!moved) break
      }
      pos.forEach(p => {
        const px = p.x - p.m.x, py = p.y - p.m.y
        p.m.chip.style.translate = px.toFixed(1) + 'px ' + py.toFixed(1) + 'px'
        p.m.chip.dataset.push = Math.round(Math.hypot(px, py))
      })
    }
    STYLE_OPTIONS.forEach((name, i) => {
      const [ox, oy, mx, my, fx, ring] = ORBIT[i]
      const chip = el('button', 'style-chip ring' + ring + ' fx-' + fx)
      chip.style.setProperty('--ox', ox + '%'); chip.style.setProperty('--oy', oy + '%')
      chip.style.setProperty('--mx', mx + '%'); chip.style.setProperty('--my', my + '%')
      chip.style.setProperty('--d', (ring * 200 + i * 35) + 'ms') // 逐圈扩散：内圈先、中圈次、外圈后
      chip.type = 'button'
      chip.setAttribute('aria-pressed', chosen.has(name) ? 'true' : 'false')
      if (chosen.has(name)) chip.classList.add('on')
      chip.appendChild(el('span', 'style-chip-name', name))
      chip.appendChild(el('span', 'style-chip-check', '✓'))
      chipMeta.push({ name, chip, ox, oy, x: 0, y: 0 })
      chip.onclick = () => {
        if (chosen.has(name)) chosen.delete(name); else chosen.add(name)
        const on = chosen.has(name)
        chip.classList.toggle('on', on)
        chip.setAttribute('aria-pressed', on ? 'true' : 'false')
        playStyleSfx(fx, on)
        if (on) styleBurst(chip, fx)
        layoutPush()
        syncStart()
      }
      cloud.appendChild(chip)
    })
    card.appendChild(cloud)
    requestAnimationFrame(() => {
      chipMeta.forEach(m => { m.x = m.ox / 100 * cloud.clientWidth; m.y = m.oy / 100 * cloud.clientHeight })
      layoutPush()
    })
    const onResize = () => {
      chipMeta.forEach(m => { m.x = m.ox / 100 * cloud.clientWidth; m.y = m.oy / 100 * cloud.clientHeight })
      layoutPush()
    }
    window.addEventListener('resize', onResize)
    const foot = el('div', 'style-picker-foot')
    const skipBtn = el('button', 'style-picker-skip', '先跳过')
    skipBtn.type = 'button'
    let saving = false
    const save = async (styles) => {
      if (saving) return
      saving = true
      startBtn.disabled = true
      skipBtn.disabled = true
      try {
        const d = await api('/api/prefs/styles', { method: 'POST', body: { styles } })
        window.removeEventListener('resize', onResize)
        wrap.remove()
        if (onDone) onDone((d && d.styles) || styles)
      } catch (e) {
        toast('保存失败：' + e.message, true)
        saving = false
        skipBtn.disabled = false
        syncStart()
      }
    }
    startBtn.onclick = () => { if (chosen.size) save(STYLE_OPTIONS.filter(s => chosen.has(s))) }
    skipBtn.onclick = () => save([])
    foot.appendChild(skipBtn)
    foot.appendChild(startBtn)
    card.appendChild(foot)
    wrap.appendChild(card)
    document.body.appendChild(wrap)
    syncStart()
    return wrap
  }
  async function enterApp() {
    $('#login').hidden = true
    $('#shell').hidden = false
    const name = String((me && me.name) || '')
    const who = $('#who'); if (who) who.textContent = name
    const av = $('#user-av'); if (av) av.textContent = avatarInitial(name)
    closeUserMenu()
    applyAdminEntry()
    await Promise.all([loadUserState(), refreshPlaylists()])
    const goHome = () => {
      route()
      // 打开网页/APP 自动开台（FM 电台）：等首屏渲染落地后再起播，不抢首屏
      setTimeout(maybeFmAutoplay, 400)
    }
    // 第三十四轮：登录后先查账号风格偏好——从未选过才弹全屏多选，
    // 选完/跳过保存后进首页；已选过（含跳过）直接进。查不到（旧服务端/网络）
    // 不拦人，直接进首页。
    let prefs = null
    try { prefs = await api('/api/prefs/styles') } catch {}
    if (prefs && !prefs.chosen) {
      openStylePicker([], goHome)
      return
    }
    goHome()
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    $('#login-err').textContent = ''
    $('#login-btn').disabled = true
    try {
      const d = await api('/login', { method: 'POST', body: { name: $('#login-name').value.trim(), password: $('#login-pass').value }, skipAuth: true })
      token = d.token
      localStorage.setItem('gusi-web-token', token)
      me = { name: d.name }
      await enterApp()
    } catch (err) {
      $('#login-err').textContent = err.message
    } finally {
      $('#login-btn').disabled = false
    }
  })
  $('#register-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    $('#reg-err').textContent = ''
    $('#reg-btn').disabled = true
    try {
      const name = $('#reg-name').value.trim()
      const pw = $('#reg-pass').value
      const cf = $('#reg-pass2').value
      const email = $('#reg-email').value.trim()
      if (pw !== cf) throw new Error('两次输入的密码不一致')
      // 与后端同规则的前置校验：早提示，别等服务端绕一圈
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('邮箱格式不正确')
      if (pw.length < 6) throw new Error('密码至少 6 位')
      const d = await api('/register', { method: 'POST', body: { name, password: pw, confirm: cf, email }, skipAuth: true })
      token = d.token
      localStorage.setItem('gusi-web-token', token)
      me = { name: d.name }
      $('#reg-name').value = ''
      $('#reg-pass').value = ''
      $('#reg-pass2').value = ''
      $('#reg-email').value = ''
      await enterApp()
    } catch (err) {
      $('#reg-err').textContent = err.message || '注册失败'
    } finally {
      $('#reg-btn').disabled = false
    }
  })
  function logout() {
    localStorage.removeItem('gusi-web-token')
    token = ''
    me = null
    // 用户态缓存必须清：换个人登录不能看到上一位的收藏与音源配置
    loveIds = new Set()
    dislikeRules = new Set()
    onlineSourcesCache = [{ id: 'kw', name: '酷我音乐' }]
    player.stopAll()
    showLogin()
  }
  $('#logout') && ($('#logout').onclick = async () => {
    try { await api('/logout', { method: 'POST' }) } catch {}
    logout()
  })

  // ---------------- 账号头像菜单（退出登录统一收进菜单） ----------------
  function avatarInitial(name) {
    const s = String(name || '').trim()
    if (!s) return '·'
    const ch = [...s][0]
    return /[a-z]/i.test(ch) ? ch.toUpperCase() : ch
  }
  function closeUserMenu() {
    const menu = $('#user-menu')
    if (!menu || menu.hidden) return
    menu.hidden = true
    const chip = $('#user-chip')
    if (chip) chip.setAttribute('aria-expanded', 'false')
  }
  function openUserMenu(e) {
    const menu = $('#user-menu')
    const chip = $('#user-chip')
    if (!menu || !chip) return
    if (e) { e.preventDefault(); e.stopPropagation() }
    const name = String((me && me.name) || '')
    const av = $('#um-av'); if (av) av.textContent = avatarInitial(name)
    const nm = $('#um-name'); if (nm) nm.textContent = name || '未登录'
    menu.hidden = false
    const r = chip.getBoundingClientRect()
    const mw = menu.offsetWidth || 200
    const mh = menu.offsetHeight || 120
    let left = Math.min(r.left, window.innerWidth - mw - 8)
    left = Math.max(8, left)
    // 优先在头像上方展开；上方空间不足时改为下方
    let bottom = window.innerHeight - r.top + 8
    if (r.top - mh - 14 < 8) bottom = Math.max(8, window.innerHeight - r.bottom - 8)
    menu.style.left = left + 'px'
    menu.style.bottom = bottom + 'px'
    menu.style.top = 'auto'
    chip.setAttribute('aria-expanded', 'true')
  }
  function setupUserMenu() {
    const chip = $('#user-chip')
    const menu = $('#user-menu')
    if (!chip || !menu) return
    chip.addEventListener('click', (e) => {
      e.stopPropagation()
      if (menu.hidden) openUserMenu(e)
      else closeUserMenu()
    })
    chip.addEventListener('contextmenu', openUserMenu)
    const settingsBtn = $('#um-settings')
    if (settingsBtn) settingsBtn.onclick = () => { closeUserMenu(); if (location.hash === '#/settings') route(); else location.hash = '#/settings' }
    const logoutBtn = $('#um-logout')
    if (logoutBtn) logoutBtn.onclick = async () => {
      closeUserMenu()
      try { await api('/logout', { method: 'POST' }) } catch {}
      logout()
    }
    document.addEventListener('pointerdown', (e) => {
      if (menu.hidden) return
      const t = e.target
      if (menu.contains(t) || chip.contains(t)) return
      closeUserMenu()
    })
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeUserMenu() })
  }
  setupUserMenu()

  // ---------------- 侧栏 / 路由 ----------------
  const TITLES = { home: '首页', tracks: '全部歌曲', albums: '歌单', artists: '歌手', search: '搜索', online: '在线音乐', fm: 'FM 电台', downloads: '下载中心', playlists: '我的歌单', settings: '设置' }
  /**
   * 高亮侧边栏项 + 顶栏标题。
   * title 可选：侧边栏收成「歌单」一个入口后，歌手/专辑/我的歌单这些页面
   * 仍然要顶栏显示自己的名字，但高亮的还是「歌单」那一项。
   */
  function setActiveNav(name, title) {
    document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.dataset.nav === name))
    $('#top-title').textContent = title || TITLES[name] || '古四音乐'
  }
  function closeDrawer() { $('#sidebar').classList.remove('open'); $('#mask').hidden = true }
  $('#menu-btn').onclick = () => { $('#sidebar').classList.add('open'); $('#mask').hidden = false }
  $('#mask').onclick = closeDrawer

  // ---------------- 侧栏折叠（仅桌面端；移动端抽屉始终完整展开） ----------------
  const SIDE_COLLAPSED_KEY = 'gusi_sidebar_collapsed'
  function applySidebarCollapsed(on, persist = true) {
    const collapsed = !!on
    document.body.classList.toggle('side-collapsed', collapsed)
    const btn = $('#side-toggle')
    if (btn) {
      const label = collapsed ? '展开侧栏' : '收起侧栏'
      btn.setAttribute('aria-expanded', String(!collapsed))
      btn.title = label
      btn.setAttribute('aria-label', label)
    }
    if (persist) { try { localStorage.setItem(SIDE_COLLAPSED_KEY, collapsed ? '1' : '0') } catch {} }
  }
  document.querySelectorAll('.nav a').forEach(a => { if (!a.title) a.title = a.textContent.trim() })
  const sideToggleBtn = $('#side-toggle')
  if (sideToggleBtn) {
    sideToggleBtn.onclick = () => applySidebarCollapsed(!document.body.classList.contains('side-collapsed'))
  }
  let savedSideCollapsed = false
  try { savedSideCollapsed = localStorage.getItem(SIDE_COLLAPSED_KEY) === '1' } catch {}
  applySidebarCollapsed(savedSideCollapsed, false)
  window.addEventListener('hashchange', () => { closeDrawer(); route() })

  async function refreshPlaylists() {
    try {
      const d = await api('/api/playlists')
      playlistsCache = d.playlists
    } catch {}
  }

  const routes = {}
  function route() {
    const hash = location.hash || '#/home'
    const [pathPart, queryPart] = hash.substring(2).split('?')
    const seg = pathPart.split('/')
    const fn = routes[seg[0]]
    // 每次导航都换成全新节点：上一页未完成的异步渲染持有的是旧节点引用，
    // 其后续 append 会落在已脱离文档的节点上，不再串进新页面
    //（此前首页数据晚到时会把自己的区块混进当前页）
    const oldView = $('#view')
    const view = oldView.cloneNode(false)
    oldView.replaceWith(view)
    // 路由切换淡入动画
    view.classList.remove('route-in')
    void view.offsetWidth // 强制 reflow 重启动画
    view.classList.add('route-in')
    if (window.GusiMotion) window.GusiMotion.observeView(view)
    if (!fn) {
      // 404：未知路由
      view.appendChild(el('div', 'empty nf404', ''))
      const icon = el('div', 'nf404-icon', '404')
      view.querySelector('.nf404').appendChild(icon)
      view.querySelector('.nf404').appendChild(el('p', 'nf404-msg', '页面不存在'))
      const a = el('a', 'btn primary')
      a.href = '#/home'
      a.textContent = '回到首页'
      a.style.display = 'inline-block'
      a.style.marginTop = '16px'
      view.querySelector('.nf404').appendChild(a)
      return
    }
    fn(seg.slice(1), queryPart || '').catch(err => {
      if (String(err.message).includes('登录')) return
      view.appendChild(el('div', 'empty', '加载失败：' + err.message))
    })
  }

  // 骨架屏：在数据到达前展示占位
  function skeletonRows(n) {
    const wrap = el('div', 'sk-wrap')
    for (let i = 0; i < n; i++) {
      const row = el('div', 'sk-row')
      row.appendChild(el('div', 'sk-cov'))
      const lines = el('div', 'sk-lines')
      lines.appendChild(el('div', 'sk-line'))
      lines.appendChild(el('div', 'sk-line short'))
      row.appendChild(lines)
      row.appendChild(el('div', 'sk-dur'))
      wrap.appendChild(row)
    }
    return wrap
  }
  function skeletonGrid(n) {
    const wrap = el('div', 'grid sk-grid')
    for (let i = 0; i < n; i++) {
      const c = el('div', 'card sk-card')
      c.style.setProperty('--sk-i', String(i))
      const cov = el('div', 'sk-cov')
      const note = el('span', 'sk-note')
      note.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18.5V5.5L21 3.2v13"/><circle cx="6.5" cy="18.5" r="2.8"/><circle cx="18.5" cy="16.2" r="2.8"/></svg>'
      cov.appendChild(note)
      c.appendChild(cov)
      const meta = el('div', 'sk-meta')
      meta.appendChild(el('div', 'sk-line'))
      meta.appendChild(el('div', 'sk-line short'))
      meta.appendChild(el('div', 'sk-line tiny'))
      c.appendChild(meta)
      wrap.appendChild(c)
    }
    return wrap
  }

  // ---------------- 曲目表渲染（共享） ----------------
  // ---------------- 曲目表统一列模板 ----------------
  // 五处曲目表（全部歌曲 / 歌单详情 / 在线音源 / 推荐详情 / 下载中心）以前各自手写表头，
  // 列集合与顺序稍有不一致就错列；宽度又靠 auto 布局分配，结果「歌曲」被撑到几百像素，
  // 而末列被推到最右边、在它前面凭空留出一段空隙（量出来 156px）。
  // 现在列定义只有这一份：表头与每一行都按同一份 colKeys 拼，缺的列补空单元格；
  // 表格用 table-layout:fixed（宽度只认表头那一行），末列 pad 吃掉剩余宽度，因此必然逐列对齐。
  const COLS = {
    sel: { cls: 'sel-col' },
    num: { cls: 'num', label: '#' },
    cov: { cls: 'cov' },
    name: { cls: 'name-col', label: '歌曲' },
    album: { cls: 'album-col ell', label: '专辑' },
    love: { cls: 'love' },
    dl: { cls: 'dl-col' },
    dur: { cls: 'dur', label: '时长' },
    order: { cls: 'order-col' },
    acts: { cls: 'acts' },
    pad: { cls: 'pad-col' },   // 空列，只用来吃剩余宽度
  }
  /** 本表要哪些列：表头与行必须用同一份结果，否则一定错列 */
  function colKeys(opts) {
    opts = opts || {}
    const ks = []
    if (opts.noSelect !== true) ks.push('sel')
    if (opts.noNum !== true) ks.push('num')
    ks.push('cov', 'name')
    if (opts.showAlbum !== false) ks.push('album')
    if (opts.showLove !== false) ks.push('love')
    if (opts.dl) ks.push('dl')
    ks.push('dur')
    if (opts.order) ks.push('order')
    if (opts.menu) ks.push('acts')
    ks.push('pad')
    return ks
  }
  /** 表头行（宽度全由 th 类名决定，所以表头必须由它生成） */
  function trackHead(opts) {
    const htr = el('tr')
    colKeys(opts).forEach((k) => {
      // 勾选列的复选框只对「.row-sel」这套勾选上下文有效；下载中心另有一套批量勾选
      // （它自己把全选框挂在批量条上），那里传 onSelHead 自己往格子里塞控件。
      if (k === 'sel') {
        const th = (opts && opts.plainSelHead) ? el('th', 'sel-col', '') : selHeadCell()
        if (opts && opts.onSelHead) opts.onSelHead(th)
        htr.appendChild(th)
        return
      }
      const c = COLS[k]
      const label = (k === 'acts' && opts && opts.actsLabel) ? opts.actsLabel : (c.label || '')
      htr.appendChild(el('th', c.cls, label))
    })
    return htr
  }
  /** 按同一份列模板拼一行；cells 里没给的列补空单元格（宁可空着，也不错列） */
  function trackRowEl(opts, cells) {
    const tr = el('tr', 'row')
    colKeys(opts).forEach((k) => tr.appendChild(cells[k] || el('td', COLS[k].cls, '')))
    return tr
  }
  /** 行尾「…」菜单单元格（歌单移除 / 删除 / 分享等都在这个菜单里） */
  function trackMenuCell(t, musics, idx) {
    const td = el('td', 'acts')
    const wrap = el('span', 'more-wrap')
    const mb = el('button', 'iconbtn', '…')
    mb.onclick = (e) => { e.stopPropagation(); openTrackMenu(mb, t, musics, idx) }
    wrap.appendChild(mb)
    td.appendChild(wrap)
    return td
  }

  function trackRow(t, musics, idx, opts) {
    opts = opts || {}
    const cells = {}
    // 首页推荐类列表不做勾选下载，故可省去多选列
    if (opts.noSelect !== true) cells.sel = t.officialUrl ? el('td', 'sel') : selRowCell(t)
    cells.num = el('td', 'num', String(idx + 1))
    // NAS 曲库行内封面（hasCover 时懒加载；在线源行走 t.pic）
    const tdCov = el('td', 'cov')
    if (t.online) {
      tdCov.appendChild(picImg(t.pic, null, (t.name || '') + (t.singer || '')))
    } else {
      tdCov.appendChild(coverImg(t, null, (t.singer || '') + (t.album || '') + (t.name || '')))
    }
    cells.cov = tdCov
    // 歌名列带上列名（此前只有表头是 name-col，行里没类名）：
    // 窄屏的「歌名最多两行 + 歌手省略号」密度规则要有个稳定的挂钩（见 app.css ≤560px）
    const tdName = el('td', 'name-col')
    tdName.appendChild(el('div', null, t.name))
    if (opts.showSinger !== false) tdName.appendChild(el('div', 'sub', t.singer || '未知歌手'))
    cells.name = tdName
    if (opts.showAlbum !== false) cells.album = el('td', 'album-col ell', t.album || '—')
    const love = el('td', 'love')
    cells.love = love
    const dur = el('td', 'dur')
    cells.dur = dur
    const playRow = () => {
      const queue = musics.filter(m => !m.officialUrl)
      if (queue.includes(t)) player.play(queue, queue.indexOf(t))
    }
    if (t.officialUrl) {
      tdName.appendChild(officialShareLink(t.officialUrl))
      if (opts.order) cells.order = orderCell(t, musics, idx)
      if (opts.menu) {
        cells.acts = el('td', 'acts')
        cells.acts.appendChild(el('div', 'more-wrap'))
      }
      return trackRowEl(opts, cells)
    }
    if (t.online) {
      // 在线音源行（手机端同步进歌单的，或 Web 端刚收藏进「我喜欢」的）：
      // 现在服务端能解析在线直链，所以这些行与在线音乐页一致——可播、可收藏、可移除。
      // 只有连 source/rid 都没有的残项才置灰（历史数据 / 导入的坏条目）。
      const broken = !t.source || !(t.rid || t.id)
      love.appendChild(broken ? el('span', 'iconbtn', '·') : loveBtn(t))
      dur.textContent = broken ? (t.interval || '') : fmtDur(loveIntervalMs(t) / 1000)
      if (opts.order) cells.order = orderCell(t, musics, idx)
      if (opts.menu) cells.acts = trackMenuCell(t, musics, idx)
      const tr = trackRowEl(opts, cells)
      if (player.cur && player.cur.id === t.id) tr.classList.add('playing')
      if (broken) {
        tr.classList.add('disabled')
        tr.onclick = () => toast('「' + t.name + '」缺少音源信息，无法播放', true)
        return tr
      }
      tr.onclick = playRow
      return tr
    }
    // 死引用（歌单里指向已被删/改名的曲库文件）：灰显，只留菜单里的「从歌单移除」
    love.appendChild(t.missing ? el('span', 'iconbtn', '·') : loveBtn(t))
    dur.textContent = t.interval || ''
    if (opts.order && !t.missing) cells.order = orderCell(t, musics, idx)
    if (opts.menu) cells.acts = trackMenuCell(t, musics, idx)
    const tr = trackRowEl(opts, cells)
    if (player.cur && player.cur.id === t.id) tr.classList.add('playing')
    if (t.missing) {
      tr.classList.add('disabled')
      tr.onclick = () => toast('「' + t.name + '」的文件已不在曲库，用右侧「…」→「从歌单移除」清理', true)
      return tr
    }
    tr.ondblclick = playRow
    tr.onclick = () => { if (localStorage.getItem('gusi-autoplay') === 'off') { tr.parentElement?.querySelectorAll('tr.sel-row').forEach(x=>x.classList.remove('sel-row')); tr.classList.add('sel-row'); return } playRow() }
    return tr
  }

  /** 歌单排序按钮（↑↓）：交换后整表提交 order API。返回单元格（列模板要按序拼） */
  function orderCell(t, musics, idx) {
    const td = el('td', 'order-col')
    const up = el('button', 'iconbtn', '↑')
    up.title = '上移'
    const dn = el('button', 'iconbtn', '↓')
    dn.title = '下移'
    const move = async (from, to) => {
      if (to < 0 || to >= musics.length) return
      const ids = musics.map(m => m._musicId || ('local_' + m.id))
      const [item] = ids.splice(from, 1)
      ids.splice(to, 0, item)
      try {
        await api('/api/playlists/' + encodeURIComponent(musics[0]._listId) + '/order', { method: 'POST', body: { musicIds: ids } })
        route()
      } catch (e) { toast(e.message, true) }
    }
    up.onclick = (e) => { e.stopPropagation(); move(idx, idx - 1) }
    dn.onclick = (e) => { e.stopPropagation(); move(idx, idx + 1) }
    td.appendChild(up)
    td.appendChild(dn)
    return td
  }

  function trackTable(musics, opts) {
    const table = el('table', 'tracks' + (opts.compact ? ' compact' : ''))
    const thead = el('thead')
    thead.appendChild(trackHead(opts))
    table.appendChild(thead)
    const tbody = el('tbody')
    musics.forEach((t, i) => tbody.appendChild(trackRow(t, musics, i, opts)))
    table.appendChild(tbody)
    // 当前播放曲目滚动到可见（主列表页开启；避免打断用户浏览，仅在渲染完成后一次性执行）
    if (opts.autoScroll) {
      const playingTr = table.querySelector('tr.playing')
      if (playingTr) setTimeout(() => playingTr.scrollIntoView({ block: 'nearest' }), 60)
    }
    return table
  }

  /**
   * 首页推荐区块列表：默认 8 首紧凑行，多余部分原地「展开全部」（不跳页）。
   * 这类列表不参与勾选下载，因此去掉多选列。
   */
  function sectionTracks(list, opts) {
    opts = Object.assign({}, opts, { noSelect: true, compact: true })
    const box = el('div', 'sec-tracks')
    const LIMIT = 8
    let expanded = false
    const paint = () => {
      box.innerHTML = ''
      box.appendChild(trackTable(expanded ? list : list.slice(0, LIMIT), opts))
      if (list.length > LIMIT) {
        const b = el('button', 'btn ghost more-inline', expanded ? '收起' : `展开全部 ${list.length} 首`)
        b.onclick = () => { expanded = !expanded; paint() }
        box.appendChild(b)
      }
    }
    paint()
    return box
  }

  function openTrackMenu(btn, track, musics, idx) {
    document.querySelectorAll('.menu').forEach(m => m.remove())
    const menu = el('div', 'menu')
    // fn 收到点击坐标（程序化 .click() 时 clientX/Y 为 0，回退到按钮自身位置）
    const mk = (label, fn) => {
      const b = el('button', null, label)
      b.onclick = (e) => {
        e.stopPropagation()
        const r = b.getBoundingClientRect()
        const pt = (e.clientX > 1 || e.clientY > 1) ? { x: e.clientX, y: e.clientY + 4 } : { x: r.left, y: r.bottom + 4 }
        menu.remove()
        fn(pt)
      }
      menu.appendChild(b)
    }
    const mount = () => {
      const wrap = btn.parentElement
      wrap.appendChild(menu)
      const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', off) } }
      setTimeout(() => document.addEventListener('click', off), 0)
    }
    // 死引用（曲库已无这首）：播放/收藏/下载/删除全是死路，只给「从歌单移除」
    if (track.missing) {
      if (track._listId && track._musicId) {
        mk('从歌单移除', async () => {
          try {
            await api('/api/playlists/' + encodeURIComponent(track._listId) + '/remove', { method: 'POST', body: { musicIds: [track._musicId] } })
            toast('已从歌单移除')
            route()
            refreshPlaylists()
          } catch (e) { toast(e.message, true) }
        })
      } else {
        menu.appendChild(el('div', 'menu-note', '该曲目已不在曲库'))
      }
      mount()
      return
    }
    mk('立即播放', () => player.play(musics, idx))
    mk('下一首播放', () => { player.insertNext(track); toast('已插入下一首') })
    // 收藏：本地与在线同一份「我喜欢」列表，文案随当前状态变
    if (loveKeyOf(track)) mk(loveMenuLabel(track), () => loveMenuAction(track))
    // 歌单目前只能存曲库内的曲目，所以只对本地曲目显示（与「删除…」一致）
    if (!track.online && track.id) mk('添加到歌单…', () => askAddToPlaylist([track]))
    // 分享这首（免登录可听的公开链接，默认 7 天、默认允许下载）
    if (!track.online && track.id) {
      mk('分享这首…', () => shareDialog({
        type: 'track', ids: [String(track.id)], count: 1,
        title: track.name, subtitle: (track.singer && track.singer !== '未知歌手') ? track.singer : '',
      }))
    }
    // 下载到本地：
    //   本地曲目（track.id）走 /web/media/download/<id>
    //   在线曲目（kind==='online' 且有 rid）走 /web/media/online/<source>/<rid>?dl=1
    //   若曲目既无本地 id 又无在线 rid（如从第三方客户端同步过来的歌单项）则不显示
    const canDl = track.id || (track.kind === 'online' && track.rid) || (track.online === true && track.rid)
    if (canDl) {
      mk('下载…', (pt) => askDownload([track], pt))
    }
    // 重命名 / 编辑标签：改的是磁盘文件名与内嵌标签，只对本地曲库曲目有意义
    if (!track.online && track.id) {
      mk('重命名…', () => askRenameTrack(track))
      mk('编辑标签…', () => askEditTags(track))
      mk('元数据候选…', () => askMetaCandidates(track)) // B1：多来源候选预览 + 锁定
      mk('解除元数据锁定', () => askUnlockMeta(track))  // B1：清除人工锁定
    }
    // 删除：仅本地曲库曲目（在线曲目属于音源，服务端无对应文件）
    if (!track.online && track.id) mk('删除…', () => askDeleteTracks([track]))
    mount()
  }

  // 无内嵌封面时的占位配色（按标题哈希取色，同一专辑颜色稳定）
  const PH_TONES = [
    ['#4f63e8', '#8b5cf6'], ['#e8548b', '#f0894f'], ['#2aa79b', '#4f8ff9'],
    ['#e8894f', '#e25c5c'], ['#6d5cd6', '#b95cf6'], ['#33a866', '#2aa79b'],
  ]
  const hashStr = (x) => {
    let h = 0
    const str = String(x ?? '')
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
    return Math.abs(h)
  }
  /** 该曲目是否可显示封面：文件内嵌 或 在线回填缓存 */
  const hasCoverOf = (t) => !!(t && (t.hasCover || t.coverCache))

  /** 第三方图片地址 → 本机代理地址（图床多为 http，直连会被浏览器拦） */
  const picProxy = (url) => (url && /^https?:\/\//.test(url))
    ? BASE + '/web/media/pic?u=' + encodeURIComponent(url) + '&k=' + encodeURIComponent(token)
    : ''

  /** 在线图片：经 NAS 代理加载（第三方图床多为 http，直连会被浏览器拦），失败回退渐变占位 */
  const picImg = (url, cls, seed) => {
    const img = el('img', cls)
    img.loading = 'lazy'
    img.alt = ''
    const ph = () => {
      const [a, b] = PH_TONES[hashStr(seed || url || '') % PH_TONES.length]
      img.classList.add('ph')
      img.style.setProperty('--ph-a', a)
      img.style.setProperty('--ph-b', b)
      img.removeAttribute('src')
      img.onerror = null
    }
    if (url && /^https?:\/\//.test(url)) {
      img.src = picProxy(url)
      img.onerror = ph
    } else {
      ph()
    }
    return img
  }

  /** 封面图：有内嵌封面走 /media/cover，否则输出渐变 + 音符占位（seed 决定配色） */
  function coverImg(track, cls, seed) {
    const img = el('img', cls)
    img.loading = 'lazy'
    img.alt = ''
    const placeholder = () => {
      const key = seed || (track && (track.id || track.name)) || ''
      const [a, b] = PH_TONES[hashStr(key) % PH_TONES.length]
      img.classList.add('ph')
      img.style.setProperty('--ph-a', a)
      img.style.setProperty('--ph-b', b)
      img.removeAttribute('src')
      img.onerror = null
    }
    if (track && hasCoverOf(track)) {
      img.src = mediaUrl('cover', track.id)
      img.onerror = placeholder
    } else {
      placeholder()
    }
    return img
  }

  // 下载当前曲目：
  //   本地曲目走 /web/media/download/<id>（服务端按 track.name+ext 生成 Content-Disposition）
  //   在线曲目走 /web/media/online/<source>/<rid>?dl=1&name=... 由服务端附加
  //   Content-Disposition: attachment 让浏览器触发下载（照抄洛雪/六音的在线下载模式）
  // 用锚点触发浏览器原生下载，避免 fetch+blob 把大文件整个拉进内存
  function downloadUrl(t) {
    const token = localStorage.getItem('gusi-web-token') || ''
    if (t.kind === 'online') {
      const name = encodeURIComponent((t.name || '') + (t.singer ? ' - ' + t.singer : ''))
      // name 仍是下载文件名；title/singer/album/pic/dur 是给服务端写内嵌封面+歌词用的
      const q = [
        'dl=1', 'name=' + name,
        'title=' + encodeURIComponent(t.name || ''),
        'singer=' + encodeURIComponent(t.singer || ''),
        'album=' + encodeURIComponent(t.album || ''),
        'dur=' + encodeURIComponent(String(t.interval || '')),
        'k=' + encodeURIComponent(token),
      ]
      if (t.pic) q.push('pic=' + encodeURIComponent(t.pic))
      return BASE + '/web/media/online/' + encodeURIComponent(t.source) + '/' + encodeURIComponent(t.rid) + '?' + q.join('&')
    }
    return mediaUrl('download', t.id)
  }
  function downloadCurrent(anchor) {
    const t = player.cur
    if (!t) return toast('当前无曲目', true)
    askDownload([t], anchor)
  }
  /** 音质徽标：只认真实字段（quality/format/ext），无数据隐藏，绝不造假徽标 */
  function paintQualityBadge(t) {
    const b = document.getElementById('np-quality')
    if (!b) return
    let label = ''
    const q = String((t && t.quality) || '').trim()
    const fmt = String((t && (t.format || t.ext)) || '').toLowerCase().replace(/^\./, '')
    if (/hi-?res/i.test(q)) label = 'Hi-Res'
    else if (/无损|lossless/i.test(q) || ['flac', 'wav', 'ape', 'alac', 'aiff'].includes(fmt)) label = fmt ? fmt.toUpperCase() + ' 无损' : '无损'
    else if (/320/.test(q)) label = '320K'
    else if (/160/.test(q)) label = '160K'
    else if (fmt === 'm4a' || fmt === 'aac') label = 'AAC'
    else if (fmt === 'mp3') label = 'MP3'
    else if (fmt === 'ogg' || fmt === 'opus') label = fmt.toUpperCase()
    b.textContent = label
    b.hidden = !label
    b.title = label ? '当前曲目音质：' + label : ''
  }
  const NP_MENU_ICONS = {
    cloud: '<svg viewBox="0 0 24 24"><path d="M7 18.5a4.2 4.2 0 0 1-.6-8.35A5.6 5.6 0 0 1 17.3 8.6 4.4 4.4 0 0 1 17.5 18.5Z"/><path class="ic-duo-s" d="M12 11.4v6M9.7 15.2 12 17.5l2.3-2.3"/></svg>',
    local: '<svg viewBox="0 0 24 24"><path d="M12 3.6v10.6"/><path d="m7.6 10.2 4.4 4.4 4.4-4.4"/><path class="ic-duo-s" d="M4.6 19.6h14.8"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M12 3.4v10.8"/><path d="m7.9 7.5 4.1-4.1 4.1 4.1"/><path d="M5.4 13.4v5.2c0 1 .8 1.8 1.8 1.8h9.6c1 0 1.8-.8 1.8-1.8v-5.2"/><circle class="ic-duo" cx="12" cy="17.2" r="1.3"/></svg>',
    artist: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/><circle class="ic-duo" cx="17.8" cy="5.2" r="1.4"/></svg>',
    album: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="2.6"/><circle class="ic-duo" cx="17.9" cy="6.1" r="1.4"/></svg>',
    sfx: '<svg viewBox="0 0 24 24"><path d="M5 5v14M12 5v14M19 5v14"/><circle cx="5" cy="14.5" r="2.1"/><circle class="ic-duo" cx="12" cy="9" r="2.1"/><circle cx="19" cy="16.5" r="2.1"/></svg>',
    queue: '<svg viewBox="0 0 24 24"><path d="M10 6.4h10M10 12h10M10 17.6h10"/><path class="ic-duo-s" d="M3.6 9.6v4.8M6.6 7.4v9.2"/></svg>',
    add: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="5"/><path d="M12 8.6v6.8M8.6 12h6.8"/><circle class="ic-duo" cx="18.4" cy="5.6" r="1.4"/></svg>',
    reduce: '<svg viewBox="0 0 24 24"><path d="M12 20.4s-7.6-4.8-7.6-9.9A4.35 4.35 0 0 1 12 7.7a4.35 4.35 0 0 1 7.6 2.8c0 5.1-7.6 9.9-7.6 9.9Z"/><path class="ic-duo-s" d="M4.6 4.6 19.4 19.4"/></svg>',
  }
  /** 迷你栏更多菜单：玻璃拟态+霓虹描边，向上 sheet 弹出；每项都是真功能（无一起听假项） */
  function openNpMore(anchor, full) {
    const t = player.cur
    if (!t) return toast('当前无曲目', true)
    const old = document.querySelector('.np-menu')
    if (old) { old.remove(); anchor.setAttribute('aria-expanded', 'false'); return }
    const menu = el('div', 'np-menu')
    menu.setAttribute('role', 'menu')
    const close = () => { menu.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc, true) }
    const onDoc = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close() }
    const item = (icon, label, fn, opt) => {
      const b = el('button', 'np-menu-item' + (opt && opt.danger ? ' danger' : ''))
      b.type = 'button'; b.setAttribute('role', 'menuitem')
      b.innerHTML = NP_MENU_ICONS[icon] + '<span></span>'
      b.querySelector('span').textContent = label
      if (opt && opt.disabled) { b.disabled = true; b.title = opt.disabled }
      b.onclick = (e) => { e.stopPropagation(); close(); fn && fn() }
      menu.appendChild(b)
      return b
    }
    const canDl = t.kind === 'online' ? !!t.rid : !!t.id
    // 第二十四轮：队列保持折叠在···菜单（用户定版，不外露）
    if (full) item('queue', '播放队列', () => { const panel = $('#queue'); panel.hidden = false; panel.classList.remove('sheet-in'); void panel.offsetWidth; panel.classList.add('sheet-in'); player.renderQueue() })
    item('add', '加入歌单', () => openAddToPlaylist())
    item('cloud', '云端下载（到 NAS 曲库）', () => saveToCloud([t]), canDl ? null : { disabled: '该曲目无法下载' })
    item('local', '下载到本地（本机设备）', () => downloadLocal([t]), canDl ? null : { disabled: '该曲目无法下载' })
    item('share', '分享', () => {
      if (t.kind === 'online') return toast('在线曲目请先下载到曲库再分享', true)
      shareDialog({ type: 'track', ids: [String(t.id)], title: t.name, subtitle: t.singer || '', count: 1 })
    })
    item('artist', '歌手：' + (t.singer || '未知歌手'), () => { location.hash = '#/search?q=' + encodeURIComponent(t.singer) },
      t.singer ? null : { disabled: '无歌手信息' })
    item('album', '专辑：' + (t.album || '未知专辑'), () => {
      location.hash = '#/album?singer=' + encodeURIComponent(t.singer || '') + '&album=' + encodeURIComponent(t.album)
    }, t.album && t.album !== '未知专辑' ? null : { disabled: '无专辑信息' })
    item('sfx', '音效', () => toggleSfxPanel(true))
    menu.appendChild(el('div', 'np-menu-sep'))
    item('reduce', isDisliked(t) ? '取消减少推荐' : '减少推荐', () => {
      toggleDislikeOf(t).then(v => {
        toast(v ? '已减少推荐，将显著减少推送这首歌' : '已取消减少推荐')
        player.renderNp()
      }).catch(e => toast(e.message, true))
    }, { danger: true })
    document.body.appendChild(menu)
    const r = anchor.getBoundingClientRect()
    menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px'
    // 矮横屏九项菜单：bottom 钳制保证菜单顶不推出视口（首项可见，余下内滚）
    menu.style.bottom = Math.max(8, Math.min(window.innerHeight - r.top + 10,
      window.innerHeight - menu.offsetHeight - 8)) + 'px'
    anchor.setAttribute('aria-expanded', 'true')
    setTimeout(() => document.addEventListener('click', onDoc, true), 0)
  }
  /** 通用浮层小菜单：anchor 为元素（跟随其位置）、坐标对象 {x,y}，或 null（屏幕中上） */
  function popMenu(anchor, items) {
    document.querySelectorAll('.menu.pop').forEach(m => m.remove())
    const menu = el('div', 'menu pop')
    for (const [label, fn] of items) {
      const b = el('button', null, label)
      b.onclick = (e) => { e.stopPropagation(); close(); fn() }
      menu.appendChild(b)
    }
    const close = () => { menu.remove(); document.removeEventListener('click', onDoc, true) }
    const onDoc = (e) => { if (!menu.contains(e.target)) close() }
    document.body.appendChild(menu)
    let x, y
    if (anchor && anchor.getBoundingClientRect) {
      const r = anchor.getBoundingClientRect()
      x = r.left; y = r.bottom + 6
    } else if (anchor && typeof anchor.x === 'number') {
      x = anchor.x; y = anchor.y
    } else {
      x = window.innerWidth / 2 - 95; y = Math.max(80, window.innerHeight / 3)
    }
    menu.style.position = 'fixed'
    menu.style.right = 'auto'
    // 此刻菜单已挂进 DOM，能量到真实尺寸
    const mh = menu.offsetHeight, mw = menu.offsetWidth
    // 锚点在视口下半部（底部播放栏、全屏歌词页）时向上弹，
    // 否则菜单只会被 clamp 到贴底，压住播放栏点不到
    if (anchor && anchor.getBoundingClientRect) {
      const ar = anchor.getBoundingClientRect()
      if (ar.bottom + 6 + mh > window.innerHeight - 8 && ar.top - 6 - mh > 8) y = ar.top - mh - 6
    }
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - mh - 10)) + 'px'
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - mw - 10)) + 'px'
    setTimeout(() => document.addEventListener('click', onDoc, true), 0)
    return menu
  }

  /** 云盘（NAS 用户网盘，默认 1GB 配额）：把本地曲目复制进网盘目录 */
  async function saveToCloud(tracks) {
    const all = (tracks || []).filter(Boolean)
    const list = all.filter(t => t.kind !== 'online' && t.id)
    const online = all.filter(t => t.kind === 'online' && t.rid)
    // 在线曲目：走下载入队（服务端拉取后落进云盘目录）
    if (online.length) {
      try {
        const r = await api('/api/downloads/enqueue', { method: 'POST', body: { items: online.map(toEnqueueItem) } })
        toast('已加入下载队列 ' + (r.accepted || 0) + ' 首' + (list.length ? '，另有 ' + list.length + ' 首待复制' : ''), !(r.accepted || 0))
      } catch (e) { toast(e.message, true) }
      if (!list.length) return
    }
    if (!list.length) { toast('没有可保存的曲目', true); return }
    try {
      const r = await api('/api/cloud/save', { method: 'POST', body: { trackIds: list.map(t => t.id) } })
      const parts = ['已存 ' + (r.saved || 0) + ' 首']
      if (r.skipped) parts.push('已在云盘 ' + r.skipped)
      if (r.missing) parts.push('未找到 ' + r.missing)
      if (r.failed) parts.push('失败 ' + r.failed)
      const mb = r.bytes ? '（' + (r.bytes / 1048576).toFixed(1) + ' MB）' : ''
      toast('' + parts.join('、') + mb + (r.reason ? ' · ' + r.reason : ''), !r.saved)
    } catch (e) { toast(e.message, true) }
  }

  /** 浏览器原生下载（原有行为），批量时逐个触发 */
  function downloadLocal(tracks) {
    const list = (tracks || []).filter(Boolean)
    let n = 0
    for (const t of list) {
      if (t.kind === 'online' ? !t.rid : !t.id) continue
      const a = document.createElement('a')
      a.href = downloadUrl(t)
      a.download = ''
      document.body.appendChild(a)
      a.click()
      a.remove()
      n++
    }
    if (!n) return toast('该曲目无法下载', true)
    if (n > 1) toast('已开始下载 ' + n + ' 个文件')
  }

  /** 在线曲目原始 API 数据 → 在线行。幂等：已是在线行则原样返回。
   *  在线列表存在两种形态（/api/online/* 的原始数据、toOnlineRows 转换后的行），
   *  而 downloadLocal/saveToCloud/downloadUrl 都靠 kind+rid 判定在线，
   *  故所有下载入口统一先过这里，避免把 source_id 当本地曲目 id 去下载。 */
  function asOnlineRows(list) {
    return (list || []).map(x => (x && x.kind === 'online' && x.rid) ? x : {
      id: x.source + '_' + String(x.id == null ? '' : x.id).replace(/^MUSIC_/, ''),
      kind: 'online', source: x.source, rid: x.id,
      name: x.name, singer: x.singer, album: x.album,
      interval: x.intervalMs, pic: x.pic,
    })
  }

  /** 点击下载 → 选择下载方式（本机 / 云盘） */
  function askDownload(tracks, anchor) {
    const list = (tracks || []).filter(Boolean)
    if (!list.length) return toast('无可用曲目', true)
    // 本机与云盘支持的能力集一致：本地曲目直接直链/复制，在线曲目由服务端拉取后落盘。
    // 此前云盘计数排除了在线曲目，批量在线下载时菜单会显示「保存到云盘（0 首）」。
    const n = list.filter(t => (t.kind === 'online' ? !!t.rid : !!t.id)).length
    if (!n) return toast('该曲目无法下载', true)
    const tail = list.length > 1 ? (k) => '（' + k + ' 首）' : () => ''
    // 第十四轮：只允许云端下载与下载到本地（不允许上传），两入口命名说清去向
    popMenu(anchor, [
      ['云端下载（到 NAS 曲库）' + tail(n), () => saveToCloud(list)],
      ['下载到本地（本机设备）' + tail(n), () => downloadLocal(list)],
    ])
  }

  function downloadTrack(t, anchor) {
    if (!t) return toast('该曲目无法下载', true)
    askDownload([t], anchor)
  }

  // ---------------- 视图：首页 ----------------
  routes.home = async () => {
    setActiveNav('home')
    const v = $('#view')
    const hour = new Date().getHours()
    v.appendChild(el('h2', 'page home-page', hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'))
    paintHomeTop(v) // r33 首页顶部内容区（快捷钮与侧栏重复，撤）
    paintSavedMedia(v, { hideEmpty: true })
    paintHomeRecent(v)
    // 趋势已并入顶部四卡（热门潮流趋势），不再标题下列表

    // 每日哲学名言：来自同源 /api/quotes/daily（1000 条名言单一事实来源）
    try {
      const dq = await api('/api/quotes/daily')
      if (dq && dq.text) {
        const card = el('div', 'daily-quote')
        card.appendChild(el('div', 'dq-quote-icon', '“'))
        const body = el('div', 'dq-body')
        body.appendChild(el('p', 'dq-text', dq.text))
        body.appendChild(el('p', 'dq-meta', `—— ${dq.author || '佚名'}${dq.source && dq.source !== dq.author ? ' · ' + dq.source : ''}`))
        card.appendChild(body)
        v.appendChild(card)
      }
    } catch { /* 名言接口暂不可用时不影响首页主体 */ }

    // 统计条（专辑 27 张 / 歌手 22 位 / 全部歌曲 32 首 / 我喜欢 0 首）已按需求下线：
    // 专辑·歌手·全部歌曲 在侧边栏，「我喜欢」在「专辑/歌单 → 我的歌单」里，
    // 首屏直接进「为你推荐」更干净。空曲库提示与「去管理后台」引导也已按需求删除（首页只留内容）。

    // 为你推荐：按账户口味生成的两份歌单（今日推荐 / 猜你喜欢）。
    // 这里是「UI 封面」形态 —— 只给封面 + 推荐依据，点开才进详情（#/mix/daily、#/mix/guess）。
    const fyBox = el('div', 'foryou-slot')
    fyBox.appendChild(forYouSkeleton())
    v.appendChild(fyBox)
    paintForYou(fyBox).catch(() => { fyBox.remove() })

    // 推荐歌单（r33 按平台区分：默认全部聚合，chips 切单平台真数据）
    {
      const rh = el('div', 'row-head')
      rh.appendChild(el('h3', null, '推荐歌单'))
      const btns = el('div', 'btns')
      const bMore = el('button', 'btn ghost', '去在线音乐 ›')
      bMore.onclick = () => { location.hash = '#/online' }
      btns.appendChild(bMore); rh.appendChild(btns); v.appendChild(rh)
      const chipRow = el('div', 'chips plaza-src-chips'); v.appendChild(chipRow)
      const sc = el('div', 'rec-grid'); v.appendChild(sc)
      let recSource = 'all'
      const paintChips = () => {
        chipRow.innerHTML = ''
        const mk = (id, label) => { const c = el('button', 'chip' + (recSource === id ? ' on' : ''), label); c.onclick = () => { recSource = id; paintChips(); loadRec() }; chipRow.appendChild(c) }
        mk('all', '全部')
        for (const sd of onlineSourcesCache.filter(x => x.enabled && (x.abilities || []).includes('playlists'))) mk(sd.id, sd.name || srcName(sd.id))
      }
      const loadRec = async () => {
        try {
          const rec = await api('/api/online/rec-playlists?source=' + encodeURIComponent(recSource) + '&limit=12')
          if (!sc.isConnected) return
          sc.innerHTML = ''
          if (!rec.list || !rec.list.length) { sc.appendChild(el('div', 'home-top-empty', srcName(recSource) + '推荐歌单暂时取不到。')); return }
          for (const rp of rec.list) {
            const card = el('div', 'card mini')
            const cov = el('div', 'cover'); cov.appendChild(picImg(rp.pic, null, rp.name)); card.appendChild(cov)
            card.appendChild(el('div', 't', rp.name))
            card.appendChild(el('div', 's', srcName(rp.source || recSource) + ' · ' + (rp.trackCount ? rp.trackCount + ' 首' : '歌单')))
            card.onclick = () => {
              window.__pendingRec = { source: rp.source || 'wy', type: 'playlist', item: { id: rp.id, name: rp.name, pic: rp.pic, creator: rp.creator, trackCount: rp.trackCount } }
              location.hash = '#/online'
            }
            sc.appendChild(card)
          }
        } catch (e) { if (sc.isConnected) { sc.innerHTML = ''; sc.appendChild(el('div', 'home-top-empty', '推荐歌单暂时加载失败。')) } }
      }
      paintChips(); loadRec()
    }
  }

  // ---------------- 为你推荐（首页入口卡片 + 详情页） ----------------
  /**
   * 推荐封面：一个格子只放一张图（本地曲目走封面接口、在线曲目走源图）。
   * 接口给的是一个候选序列，这里按顺序顶替 —— 第一张挂了（封面文件缺失 / 图床失效）
   * 就换下一张，界面上始终只有一张图，不会退回占满格子的拼图。
   */
  function fyCover(items, cls) {
    const box = el('div', cls || 'fy-cov')
    const list = (items || []).slice(0, 4)
    if (!list.length) {
      box.appendChild(el('div', 'fy-cov-ph', '♪'))
      return box
    }
    const img = el('img')
    img.alt = ''
    img.loading = 'lazy'
    let i = 0
    const giveUp = () => {
      if (!img.parentNode) return
      box.removeChild(img)
      box.appendChild(el('div', 'fy-cov-ph', '♪'))
    }
    const swap = () => {
      const t = list[i]
      if (!t || (t.kind === 'online' ? !t.pic : !hasCoverOf(t))) { i++; return i < list.length ? swap() : giveUp() }
      if (t.kind === 'online') img.src = picProxy(t.pic)
      else img.src = mediaUrl('cover', t.id)
    }
    img.onerror = () => { i++; if (i < list.length) swap(); else giveUp() }
    box.appendChild(img)
    swap()
    return box
  }

  /** 首页推荐区加载占位（与卡片同尺寸，数据到达后原地替换） */
  function forYouSkeleton() {
    const wrap = el('div', 'foryou')
    for (let i = 0; i < 2; i++) {
      const card = el('div', 'fy-card sk')
      card.appendChild(el('div', 'fy-cov'))
      const body = el('div', 'fy-body')
      body.appendChild(el('div', 'sk-line'))
      body.appendChild(el('div', 'sk-line short'))
      card.appendChild(body)
      wrap.appendChild(card)
    }
    return wrap
  }

  /** 渲染「为你推荐」两张入口卡片：表面是 UI 封面 + 推荐依据，点开进详情 */
  async function paintForYou(box) {
    const d = await api('/api/for-you')
    box.innerHTML = ''
    const rh = el('div', 'row-head')
    rh.appendChild(el('h3', null, '为你推荐'))
    box.appendChild(rh)
    const grid = el('div', 'foryou')
    for (const mix of [d.daily, d.guess]) {
      if (!mix || !(mix.tracks || []).length) continue
      const card = el('div', 'fy-card')
      card.appendChild(fyCover(mix.cover))
      const body = el('div', 'fy-body')
      body.appendChild(el('div', 'fy-name', mix.name))
      body.appendChild(el('div', 'fy-reason', mix.reason || ''))
      // 卡片上先把「这一份多少首」摆出来（老版只写本地/在线两条分项，
      // 凑不满时看不出总量目标，用户会以为功能没做）
      const total = (mix.tracks || []).length
      const meta = [total + ' 首' + (mix.onlineCount
        ? '（本地 ' + (mix.localCount || 0) + ' + 在线 ' + mix.onlineCount + '）'
        : '')]
      body.appendChild(el('div', 'fy-meta', (meta.join(' · ') || '—') + ' · 点开看详情'))
      card.appendChild(body)
      card.onclick = () => { location.hash = '#/mix/' + mix.id }
      grid.appendChild(card)
    }
    box.appendChild(grid)
  }

  /** 推荐详情表：本地行与在线行混排（列结构一致，避免错列） */
  function mixTable(tracks) {
    const table = el('table', 'tracks compact')
    const opts = { noSelect: true, compact: true, menu: true }
    const thead = el('thead')
    thead.appendChild(trackHead(opts))
    table.appendChild(thead)
    const tbody = el('tbody')
    tracks.forEach((t, i) => {
      tbody.appendChild(t.kind === 'online'
        ? mixOnlineRow(t, tracks, i, opts)
        : trackRow(t, tracks, i, opts))
    })
    table.appendChild(tbody)
    return table
  }

  /** 在线行：本地行右侧是「…」菜单，这里同样给「…」，列结构才对得齐 */
  function mixOnlineRow(t, list, idx, opts) {
    opts = opts || { noSelect: true, compact: true, menu: true }
    const cells = {}
    cells.num = el('td', 'num', String(idx + 1))
    const tdCov = el('td', 'cov')
    tdCov.appendChild(picImg(t.pic, null, (t.name || '') + (t.singer || '')))
    cells.cov = tdCov
    // 歌名列带上列名（此前只有表头是 name-col，行里没类名）：
    // 窄屏的「歌名最多两行 + 歌手省略号」密度规则要有个稳定的挂钩（见 app.css ≤560px）
    const tdName = el('td', 'name-col')
    tdName.appendChild(el('div', null, t.name))
    tdName.appendChild(el('div', 'sub', (t.singer || '未知歌手') + ' · 在线'))
    cells.name = tdName
    cells.album = el('td', 'album-col ell', t.album || '—')
    const love = el('td', 'love')
    love.appendChild(loveBtn(t))
    cells.love = love
    cells.dur = el('td', 'dur', t.interval ? fmtDur(Number(t.interval) / 1000) : '')
    const acts = trackMenuCell(t, list, idx)
    cells.acts = acts
    const wrap = acts.querySelector('.more-wrap')
    const mb = wrap.querySelector('button')
    mb.onclick = (e) => {
      e.stopPropagation()
      popMenu(mb, [
        ['▶ 立即播放', () => player.play(list, idx)],
        ['⏭ 下一首播放', () => player.insertNext(t)],
        [isLoved(t) ? '取消喜欢' : '加入我喜欢', () => toggleLoveOf(t).then(v => { toast(v ? '已加入我喜欢' : '已取消喜欢'); route() }).catch(err => toast(err.message, true))],
        ['⬇ 下载…', () => askDownload(asOnlineRows([t]), mb)],
        ['保存到云盘', () => saveToCloud(asOnlineRows([t]))],
      ])
    }
    const tr = trackRowEl(opts, cells)
    if (player.cur && player.cur.id === t.id) tr.classList.add('playing')
    tr.onclick = () => player.play(list, idx)
    return tr
  }

  // ---------------- 视图：推荐详情（今日推荐 / 猜你喜欢） ----------------
  routes.mix = async (args) => {
    setActiveNav('home')
    const v = $('#view')
    const kind = args[0] === 'guess' ? 'guess' : 'daily'
    v.appendChild(skeletonRows(4))
    const d = await api('/api/for-you')
    v.querySelectorAll('.sk-wrap').forEach(s => s.remove())
    const mix = (kind === 'guess' ? d.guess : d.daily) || { tracks: [] }
    const tracks = mix.tracks || []
    // C1：标记推荐来源，播放器据此在 play/progress 事件带 recommend 标记；
    // 收藏推荐曲目时补一笔 recommend_love 用于推荐收藏率。
    tracks.forEach(t => { t._fromRecommend = true })

    const hero = el('div', 'fy-hero')
    hero.appendChild(fyCover(mix.cover, 'fy-cov big'))
    const box = el('div')
    const crumb = el('div', 'crumb', '‹ 为你推荐')
    crumb.onclick = () => { location.hash = '#/home' }
    box.appendChild(crumb)
    box.appendChild(el('h2', null, mix.name))
    const bits = []
    if (mix.reason) bits.push(mix.reason)
    bits.push(tracks.length + ' 首（本地 ' + (mix.localCount || 0) + (mix.onlineCount ? ' + 在线 ' + mix.onlineCount : '') + '）')
    box.appendChild(el('div', 'meta', bits.join(' · ')))
    const btns = el('div', 'btns')
    const pb = el('button', 'btn primary')
    pb.innerHTML = SVG.play + '<span>播放全部</span>'
    pb.onclick = () => player.play(tracks, 0)
    const sb = shuffleBtn('随机播放')
    sb.onclick = () => player.shufflePlay(tracks)
    const ab = el('button', 'btn')
    ab.textContent = '＋ 全部加到队列'
    ab.onclick = () => { player.enqueue(tracks); toast('已加入 ' + tracks.length + ' 首') }
    btns.appendChild(pb); btns.appendChild(sb); btns.appendChild(ab)
    box.appendChild(btns)
    hero.appendChild(box)
    v.appendChild(hero)

    if (!tracks.length) {
      v.appendChild(el('div', 'empty', '还没有足够的数据生成推荐。多听几首（本地或在线的都算），这里会跟着变准。'))
      return
    }
    v.appendChild(mixTable(tracks))
    if (kind === 'daily') v.appendChild(el('div', 'fy-note', '今日推荐每天换一批，同一天内保持不变；「猜你喜欢」更贴近你最近在听的内容。'))
  }

  // ---------------- 视图：全部歌曲 ----------------
  let tracksPage = { page: 0, size: 60, total: 0, list: [], loading: false }
  routes.tracks = async () => {
    setActiveNav('tracks')
    const v = $('#view')
    const head = el('div', 'page-head')
    head.appendChild(el('h2', 'page', '全部歌曲'))
    const meta = el('span', 'meta', '…')
    const btns = el('div', 'btns')
    const btnAll = el('button', 'btn', '播放全部')
    btnAll.title = '从第一首开始顺序播放当前已加载的曲目'
    const btnShuf = el('button', 'btn ghost')
    btnShuf.innerHTML = SVG.shuffle + '<span>随机播放</span>'
    btnShuf.title = '打乱当前已加载的曲目顺序播放'
    btnAll.onclick = () => { if (tracksPage.list.length) player.play(tracksPage.list, 0); else toast('暂无曲目', true) }
    btnShuf.onclick = () => { if (tracksPage.list.length) player.shufflePlay(tracksPage.list); else toast('暂无曲目', true) }
    btns.appendChild(btnAll); btns.appendChild(btnShuf)
    // 勾选列一直存在，但此前没有任何批量操作接上去；补齐「下载/删除选中」
    btns.appendChild(selDlBtn())
    btns.appendChild(selLoveBtn())
    btns.appendChild(selDelBtn())
    btns.appendChild(selPlBtn())
    btns.appendChild(selShareBtn())
    head.appendChild(meta); head.appendChild(btns)
    v.appendChild(head)
    tracksPage = { page: 0, size: 60, total: 0, list: [], loading: false }
    // 本页此前从未绑定多选上下文，勾选框形同虚设（批量按钮读不到列表）
    initSel([])
    const table = trackTable([], { menu: true, autoScroll: true })
    const tbody = table.querySelector('tbody')
    const more = el('button', 'load-more', '加载更多')
    v.appendChild(table)
    v.appendChild(more)
    const load = async () => {
      if (tracksPage.loading) return
      tracksPage.loading = true
      try {
        const d = await api('/api/tracks?page=' + (tracksPage.page + 1) + '&size=' + tracksPage.size)
        tracksPage.page++
        tracksPage.total = d.total
        tracksPage.list = tracksPage.list.concat(d.tracks)
        tbody.innerHTML = ''
        tracksPage.list.forEach((t, i) => tbody.appendChild(trackRow(t, tracksPage.list, i, { menu: true })))
        rebindSel(tracksPage.list)
        more.hidden = tracksPage.list.length >= d.total
        more.textContent = '加载更多（已加载 ' + tracksPage.list.length + ' / ' + d.total + '）'
        meta.textContent = '共 ' + d.total + ' 首 · 已加载 ' + tracksPage.list.length
      } catch (e) { toast(e.message, true) }
      tracksPage.loading = false
    }
    more.onclick = load
    // 首次加载骨架屏
    const sk = skeletonRows(8)
    sk.id = 'tracks-skeleton'
    v.insertBefore(sk, table)
    await load()
    sk.remove()
  }

  function officialShareLink(url) {
    const a = el('a', 'btn ghost mini', '在汽水音乐打开')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.onclick = e => e.stopPropagation()
    return a
  }

  function paintSodaShare(result, preview) {
    const { info, list, officialUrl } = preview
    result.appendChild(el('div', 'coll-name', info.name || '汽水音乐分享'))
    result.appendChild(officialShareLink(officialUrl))
    if (preview.unavailable || !list.length) {
      result.appendChild(el('p', 'hint', '未获取到可导入的公开曲目，可前往官方页面查看。'))
      return
    }
    result.appendChild(el('p', 'hint', '可导入 ' + list.length + ' 首公开曲目；不提供站内播放。' +
      (info.trackCount > list.length ? ' 部分曲目缺少公开标识，未列入导入。' : '')))
    const add = el('button', 'btn primary mini', '加入我的歌单')
    add.onclick = async () => {
      add.disabled = true
      try {
        const target = await pickPlaylist()
        if (!target) return
        const saved = await api('/api/playlists/' + encodeURIComponent(target.id) + '/add', {
          method: 'POST', body: { shareUrl: officialUrl, trackIds: list.map(t => t.id) },
        })
        toast(saved.added ? '已新增 ' + saved.added + ' 首，不重复添加已有曲目' : '歌单中已有这些曲目')
        void refreshPlaylists()
      } catch (e) { toast(e.message, true) }
      finally { add.disabled = false }
    }
    result.appendChild(add)
    const ordered = el('ol')
    for (const track of list) {
      const row = el('li', null, track.name + (track.singer ? ' · ' + track.singer : '') + ' ')
      row.appendChild(officialShareLink(track.officialUrl))
      ordered.appendChild(row)
    }
    result.appendChild(ordered)
  }

  // ---------------- 视图：歌单（第十三轮纯净化） ----------------
  // 用户定版：歌单页只管自己的歌单（新建/编辑/删除/播放），不再堆功能。
  // 导入类（平台链接/Spotify/清单文件）整合到设置页「导入」一处；
  // 已保存专辑/歌手移到首页；歌手/专辑浏览走首页快捷入口的独立页。
  // 旧 ?tab= 深链重定向到新位置，不丢入口。
  routes.albums = async (args, query) => {
    const want = new URLSearchParams(query || '').get('tab') || ''
    if (want === 'artists') { location.replace('#/artists'); return }
    if (want === 'albums') { location.replace('#/albums-list'); return }
    if (want === 'import') { location.replace('#/settings'); return }
    setActiveNav('albums', '歌单')
    const v = $('#view')
    v.appendChild(el('h2', 'page', '我的歌单'))
    await renderPlaylistsView(v, { title: false })
  }

  /** 歌手网格：歌单页的「歌手」tab 与 #/artists 深链共用同一份渲染 */
  const paintArtistsInto = async (v) => {
    const d = await api('/api/artists?size=200')
    if (!d.artists.length) return v.appendChild(el('div', 'empty', '暂无歌手'))
    const grid = el('div', 'grid')
    for (const a of d.artists) {
      const c = el('div', 'card')
      c.appendChild(coverImg(a.coverTrackId ? { id: a.coverTrackId, hasCover: true } : null, 'cover round', a.name || ''))
      c.appendChild(el('div', 't', a.name))
      c.appendChild(el('div', 's', a.count + ' 首 · ' + a.albumCount + ' 专辑'))
      c.onclick = () => { location.hash = '#/artist?singer=' + encodeURIComponent(a.name) }
      grid.appendChild(c)
    }
    v.appendChild(grid)
  }

  routes.artists = async () => {
    setActiveNav('albums', '歌手')
    const v = $('#view')
    v.appendChild(el('h2', 'page', '歌手'))
    await paintArtistsInto(v)
  }
  routes['albums-list'] = async () => {
    setActiveNav('albums', '专辑')
    const v = $('#view')
    v.appendChild(el('h2', 'page', '专辑'))
    await paintAlbumsInto(v)
  }

  function heroBlock(coverTrack, title, metaText, onPlayAll, extraBtns) {
    const hero = el('div', 'hero')
    hero.appendChild(coverImg(coverTrack, 'cover'))
    const box = el('div')
    box.appendChild(el('h2', null, title))
    box.appendChild(el('div', 'meta', metaText))
    const btns = el('div', 'btns')
    const pb = el('button', 'btn primary')
      pb.innerHTML = SVG.play + '<span>播放全部</span>'
    pb.onclick = onPlayAll
    btns.appendChild(pb)
    for (const b of (extraBtns || [])) btns.appendChild(b)
    box.appendChild(btns)
    hero.appendChild(box)
    return hero
  }

  /** 随机播放：打乱当前曲目列表后从头播放（在线源歌曲已在调用侧过滤） */
  const SHUFFLE_ICON = '<svg viewBox="0 0 24 24"><path d="M3 7h3.6c1.5 0 2.9.8 3.6 2.1l1.5 2.7c.7 1.3 2.1 2.1 3.6 2.1H21"/><path d="M17.5 4.5 21 7l-3.5 2.5"/><path d="M3 17h3.6c1.5 0 2.9-.8 3.6-2.1l1.5-2.7c.7-1.3 2.1-2.1 3.6-2.1H21"/><path d="M17.5 14.5 21 17l-3.5 2.5"/></svg>'
  const shuffleBtn = (label) => {
    const b = el('button', 'btn')
    b.innerHTML = SHUFFLE_ICON + '<span>' + label + '</span>'
    return b
  }

  routes.album = async (args, query) => {
    const q = new URLSearchParams(query)
    const singer = q.get('singer') || ''
    const album = q.get('album') || ''
    setActiveNav('albums', '专辑')
    const v = $('#view')
    const d = await api('/api/album?singer=' + encodeURIComponent(singer) + '&album=' + encodeURIComponent(album))
    const cover = d.tracks.find(hasCoverOf)
    const addAll = el('button', 'btn')
    addAll.textContent = '＋ 全部加到队列'
    addAll.onclick = () => { player.enqueue(d.tracks); toast('已加入 ' + d.tracks.length + ' 首') }
    const shuf = shuffleBtn('随机播放')
    shuf.onclick = () => player.shufflePlay(d.tracks)
    // 总时长：累加 intervalMs（毫秒，可能有缺失，跳过缺失项）
    let durSec = 0
    for (const t of d.tracks) if (t.intervalMs) durSec += t.intervalMs
    const durStr = durSec ? ' · 总时长 ' + fmtDur(durSec / 1000) : ''
    const metaParts = [singer + ' · ' + d.tracks.length + ' 首', durStr]
    if (d.tracks[0] && d.tracks[0].year) metaParts.push(' · ' + d.tracks[0].year)
    const shareB = el('button', 'btn')
    shareB.innerHTML = SVG.share + '<span>分享专辑</span>'
    shareB.onclick = () => shareDialog({ type: 'album', album, artist: singer, title: album, subtitle: singer, count: d.tracks.length })
    const saveB = el('button', 'btn', '保存专辑')
    saveB.onclick = () => saveMedia({ type: 'album', name: album, hash: '#/album?singer=' + encodeURIComponent(singer) + '&album=' + encodeURIComponent(album) })
    v.appendChild(heroBlock(cover, album, metaParts.join(''), () => player.play(d.tracks, 0), [shuf, addAll, saveB, shareB]))
    v.appendChild(trackTable(d.tracks, { showSinger: false, showAlbum: false, menu: true, autoScroll: true }))
  }

  routes.artist = async (args, query) => {
    const q = new URLSearchParams(query)
    const singer = q.get('singer') || ''
    setActiveNav('albums', '歌手')
    const v = $('#view')
    const d = await api('/api/artist?singer=' + encodeURIComponent(singer))
    const cover = d.tracks.find(hasCoverOf)
    const addAll = el('button', 'btn')
    addAll.textContent = '＋ 全部加到队列'
    addAll.onclick = () => { player.enqueue(d.tracks); toast('已加入 ' + d.tracks.length + ' 首') }
    const shuf = shuffleBtn('随机播放')
    shuf.onclick = () => player.shufflePlay(d.tracks)
    const shareB = el('button', 'btn')
    shareB.innerHTML = SVG.share + '<span>分享歌手</span>'
    shareB.onclick = () => shareDialog({ type: 'artist', artist: singer, title: singer, count: d.tracks.length })
    const saveB = el('button', 'btn', '保存歌手')
    saveB.onclick = () => saveMedia({ type: 'artist', name: singer, hash: '#/artist?singer=' + encodeURIComponent(singer) })
    v.appendChild(heroBlock(cover, singer, d.tracks.length + ' 首 · ' + d.albums.length + ' 专辑', () => player.play(d.tracks, 0), [shuf, addAll, saveB, shareB]))

    // 标签页：热门歌曲 / 专辑
    let aTab = 'hot'
    const tabWrap = el('div', 'tabs')
    const tabHot = el('button', 'on', '热门歌曲')
    const tabAlbums = el('button', '', '专辑 (' + d.albums.length + ')')
    tabWrap.appendChild(tabHot); tabWrap.appendChild(tabAlbums)
    v.appendChild(tabWrap)
    const tabContent = el('div')
    v.appendChild(tabContent)

    const renderHot = () => {
      tabContent.innerHTML = ''
      // 热门歌曲：同曲目数排序不够（全部同歌手），改为按名称字母序取前 20 作为"热门"
      const hot = d.tracks.slice(0, 20)
      tabContent.appendChild(trackTable(hot, { showSinger: false, menu: true, autoScroll: true }))
    }
    const renderAlbums = () => {
      tabContent.innerHTML = ''
      if (!d.albums.length) { tabContent.appendChild(el('div', 'empty', '暂无专辑')); return }
      const grid = el('div', 'grid')
      grid.style.marginBottom = '24px'
      for (const a of d.albums) {
        const c = el('div', 'card')
        c.appendChild(coverImg(a.coverTrackId ? { id: a.coverTrackId, hasCover: true } : null, 'cover'))
        c.appendChild(el('div', 't', a.name))
        c.appendChild(el('div', 's', a.count + ' 首'))
        c.onclick = () => { location.hash = '#/album?singer=' + encodeURIComponent(singer) + '&album=' + encodeURIComponent(a.name) }
        grid.appendChild(c)
      }
      tabContent.appendChild(grid)
    }
    tabHot.onclick = () => { aTab = 'hot'; tabHot.classList.add('on'); tabAlbums.classList.remove('on'); renderHot() }
    tabAlbums.onclick = () => { aTab = 'albums'; tabAlbums.classList.add('on'); tabHot.classList.remove('on'); renderAlbums() }
    renderHot()
  }

  // ---------------- 视图：歌单 ----------------
  /**
   * 「我的歌单」区块。作为歌单页的 tab 使用时传 { title: false }：
   * tab 名已经写着「我的歌单」，再来一个同名大标题就是两层重复，只留右上角的操作按钮。
   */
  const renderPlaylistsView = async (v, opt) => {
    const head = el('div', 'page-head')
    if (!opt || opt.title !== false) head.appendChild(el('h2', 'page', '我的歌单'))
    else head.classList.add('acts-only')
    const btns = el('div', 'btns')
    const newBtn = el('button', 'btn primary')
    newBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>新建歌单</span>'
    newBtn.title = '新建歌单'
    newBtn.onclick = async () => {
      const name = await prompt2('新建歌单', '')
      if (!name) return
      try {
        const d = await api('/api/playlists', { method: 'POST', body: { name } })
        await refreshPlaylists()
        location.hash = '#/playlist/' + encodeURIComponent(d.id)
      } catch (e) { toast(e.message, true) }
    }
    btns.appendChild(newBtn)
    head.appendChild(btns)
    v.appendChild(head)
    await refreshPlaylists()
    const grid = el('div', 'grid')
    for (const pl of playlistsCache) {
      const c = el('div', 'card')
      const cov = el('div', 'cover')
      cov.innerHTML = pl.id === 'love'
        ? '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.8-5-7.8-10.2A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.8 2.7C19.8 15.5 12 20.5 12 20.5Z"/></svg>'
        : pl.id === 'default'
          ? '<svg viewBox="0 0 24 24"><path d="M9 18.5V5.5L21 3.2v13"/><circle cx="6.5" cy="18.5" r="2.8"/><circle cx="18.5" cy="16.2" r="2.8"/></svg>'
          : '<svg viewBox="0 0 24 24"><path d="M6 3.5h8l4 4V20.5H6Z"/><path d="M14 3.5v4h4"/><path d="M9.5 12h5M9.5 16h5"/></svg>'
      c.appendChild(cov)
      c.appendChild(el('div', 't', pl.name))
      c.appendChild(el('div', 's', pl.count + ' 首'))
      c.onclick = () => { location.hash = '#/playlist/' + encodeURIComponent(pl.id) }
      grid.appendChild(c)
    }
    v.appendChild(grid)
  }

  routes.playlists = async () => {
    setActiveNav('albums', '我的歌单')
    const v = $('#view')
    await renderPlaylistsView(v)
  }

  routes.playlist = async (args) => {
    const id = decodeURIComponent(args.join('/'))
    const v = $('#view')
    const d = await api('/api/playlists/' + encodeURIComponent(id))
    // 歌单详情属于「歌单」这一段：侧边栏高亮它，顶栏换成歌单自己的名字
    setActiveNav('albums', d.name || '歌单')
    const isFixed = id === 'default' || id === 'love'
    // 歌单里的曲目有两种：本地曲库项（source=local）与在线音源项（手机端同步进来的、
    // 以及 Web 端「加入我喜欢」存进来的）。后者带着 source + id，Web 端能解析直链播放，
    // 所以这里必须把 source/rid 保留下来，不能一律当成「不可播的第三方项」。
    const tracks = d.tracks.map(m => {
      const src = m.source || 'local'
      if (!m.trackId && src !== 'local') {
        return {
          id: m.id, kind: 'online', source: src,
          // 存的 id 是 <source>_<rid>；rid 用于拼 /web/media/online/<source>/<rid>
          rid: String(m.id || '').replace(/^[A-Za-z][A-Za-z0-9]*_/, ''),
          officialUrl: src === 'soda' && m.meta?.shareOnly === true && /^soda_\d{1,24}$/.test(m.id)
            ? 'https://music.douyin.com/qishui/share/track?track_id=' + m.id.slice(5) : '',
          name: m.name, singer: m.singer, album: (m.meta && m.meta.albumName) || '',
          interval: parseInterval(m.interval) * 1000,
          pic: (m.meta && m.meta.picUrl) || '',
          online: true, missing: false, hasCover: false,
          _musicId: m.id,
          _listId: id,
        }
      }
      return {
        id: m.trackId || m.id,
        name: m.name, singer: m.singer, album: (m.meta && m.meta.albumName) || '',
        interval: m.interval,
        online: false,
        // 曲库里已没有这个 id（文件被删/改名/外部移动后重扫）：引用失效，只能从歌单移除
        missing: !!m.missing,
        hasCover: !!m.trackId && !m.missing,
        _musicId: m.id,
        _listId: id,
      }
    })
    const playable = tracks.filter(t => !t.missing && !t.officialUrl && (t.kind === 'online' ? !!t.rid : true))
    const deadCount = tracks.filter(t => t.missing).length
    const rmBtn = el('button', 'btn')
    rmBtn.textContent = '删除歌单'
    rmBtn.onclick = async () => {
      if (await confirm2('删除歌单', '确定删除「' + d.name + '」？所有设备上同步移除。')) {
        try {
          await api('/api/playlists/remove', { method: 'POST', body: { ids: [id] } })
          toast('已删除')
          location.hash = '#/home'
          refreshPlaylists()
        } catch (e) { toast(e.message, true) }
      }
    }
    const clrBtn = el('button', 'btn')
    clrBtn.textContent = '清空'
    clrBtn.onclick = async () => {
      if (await confirm2('清空歌单', '确定清空「' + d.name + '」里的 ' + tracks.length + ' 首歌？')) {
        await api('/api/playlists/' + encodeURIComponent(id) + '/clear', { method: 'POST' })
        toast('已清空')
        route()
        refreshPlaylists()
      }
    }
    const rnBtn = el('button', 'btn')
    rnBtn.textContent = '✎ 重命名'
    rnBtn.onclick = async () => {
      const name = await prompt2('重命名歌单', d.name)
      if (!name) return
      await api('/api/playlists/' + encodeURIComponent(id) + '/rename', { method: 'POST', body: { name } })
      toast('已重命名')
      refreshPlaylists()
    }
    const extra = []
    if (!isFixed) extra.push(rnBtn)
    extra.push(clrBtn)
    if (!isFixed) extra.push(rmBtn)
    const linkCount = tracks.filter(t => t.officialUrl).length
    const thirdCount = tracks.length - playable.length - deadCount - linkCount
    const metaText = tracks.length + ' 首' + (linkCount ? ' · ' + linkCount + ' 首在汽水打开' : '')
      + (thirdCount > 0 ? '（' + thirdCount + ' 首缺少音源信息，无法播放）' : '')
      + (deadCount > 0 ? '（' + deadCount + ' 首引用已失效，可从行内 × 移除）' : '')
    const shuf = shuffleBtn('随机播放')
    shuf.onclick = () => { if (playable.length) player.shufflePlay(playable); else toast('歌单里没有可播放的曲目', true) }
    // 分享歌单：快照当前歌单内容（之后改歌单不影响已发出的链接）；在线源曲目服务端会自动跳过
    const shareB = el('button', 'btn')
    shareB.innerHTML = SVG.share + '<span>分享歌单</span>'
    shareB.onclick = () => shareDialog({ type: 'playlist', listId: id, title: d.name, count: playable.length })
    v.appendChild(heroBlock(tracks.find(hasCoverOf), d.name, metaText, () => playable.length && player.play(playable, 0), [shuf, shareB, ...extra]))
    if (!tracks.length) {
      v.appendChild(el('div', 'empty', '歌单还是空的，去曲库添加喜欢的歌吧'))
      return
    }
    const table = trackTable(tracks, { menu: true, order: !isFixed, autoScroll: true })
    // 内置歌单（我的歌单/我喜欢）平时不给移除按钮，但失效引用必须能清掉：
    // 否则它是一行永远删不掉的幽灵曲目（点「删除」只会得到「曲目不存在」）
    if (!isFixed || deadCount > 0) {
      const tbody = table.querySelector('tbody')
      tbody.querySelectorAll('tr').forEach((tr, i) => {
        if (isFixed && !tracks[i].missing) return
        const acts = tr.querySelector('.acts .more-wrap')
        if (!acts) return
        const b = el('button', 'iconbtn', '×')
        b.title = tracks[i].missing ? '从歌单移除此失效引用' : '从歌单移除'
        b.style.marginLeft = '4px'
        b.onclick = async (e) => {
          e.stopPropagation()
          await api('/api/playlists/' + encodeURIComponent(id) + '/remove', { method: 'POST', body: { musicIds: [tracks[i]._musicId] } })
          toast('已移除')
          route()
          refreshPlaylists()
        }
        acts.appendChild(b)
      })
    }
    v.appendChild(table)
  }

  // 侧边栏「歌单」区（列表 + 新建）已删除：歌单全部收进「专辑 / 歌单」页的「我的歌单」tab，
  // 新建入口就在那个 tab 里，不再有两套入口各自为政。

  // ---------------- 视图：搜索 ----------------
  // ---------------- 视图：搜索（一次搜全部在线平台） ----------------
  // 主人 2026-09-15 决定：搜索框不再查本地曲库，改为一次并发查全部已启用在线源。
  // 服务端 /web/api/downloads/search 已按「歌名 + 歌手」跨源合并去重（含 &nbsp; 解码、
  // 默认挑有封面且优先级高的源），前端只负责渲染 + 切源 + 播放 + 下载。
  routes.search = async (args, query) => {
    setActiveNav('search')
    const v = $('#view')
    v.appendChild(el('h2', 'page', '搜索'))
    const box = el('div', 'search-box')
    const input = el('input')
    input.placeholder = '搜索歌曲、歌手…（一次搜全部平台）'
    input.autocomplete = 'off'
    const btn = el('button', 'btn primary', '搜索')
    box.appendChild(input)
    box.appendChild(btn)
    v.appendChild(box)
    v.appendChild(histChips('gusi-lh', (q) => { input.value = q; doSearch() }))
    const result = el('div')
    v.appendChild(result)

    const SRC_LABEL = { kw: '酷我', wy: '网易云', mg: '咪咕', soda: '汽水' }
    const srcLabel = (id) => SRC_LABEL[id] || srcName(id) || id
    const st = { q: '', list: [], perSource: [], loading: false }
    const q0 = new URLSearchParams(query).get('q') || ''

    /** 合并行 → 播放行：队列/歌词/媒体流全靠 kind=online + source + rid 解析 */
    const toRows = (list) => list.map(r => ({
      id: r.source + '_' + String(r.id == null ? '' : r.id).replace(/^MUSIC_/, ''), kind: 'online',
      source: r.source, rid: r.id,
      name: r.name, singer: r.singer, album: r.album,
      interval: r.intervalMs, pic: r.pic,
    }))

    /** 单行：封面 / 歌名（多平台时给切源下拉）/ 专辑 / 时长 / 播放·下载 */
    const SEARCH_TBL_OPTS = { noSelect: true, showLove: false, menu: true, actsLabel: '操作' }
    const buildRow = (r, i) => {
      const cells = {}
      cells.num = el('td', 'num', String(i + 1))
      const tdCov = el('td', 'cov')
      const paintCov = () => { tdCov.innerHTML = ''; tdCov.appendChild(picImg(r.pic, null, (r.name || '') + (r.singer || ''))) }
      paintCov()
      cells.cov = tdCov

      const tdName = el('td')
      tdName.appendChild(el('div', 'dl-nm', r.name || '未知曲目'))
      const sub = el('div', 'dl-sub')
      sub.appendChild(el('span', 'dl-sg', r.singer || '未知歌手'))
      let tdAlbum = null, tdDur = null
      if ((r.choices || []).length > 1) {
        const sel = el('select', 'dl-src-sel')
        sel.title = '这首歌在 ' + r.choices.length + ' 个平台都有，可切换来源'
        for (const c of r.choices) {
          const o = document.createElement('option')
          o.value = c.source
          o.textContent = srcLabel(c.source)
          sel.appendChild(o)
        }
        sel.value = r.source
        sel.onclick = (e) => e.stopPropagation()
        sel.onchange = () => {
          const c = (r.choices || []).find(x => x.source === sel.value)
          if (!c) return
          r.source = c.source; r.id = c.id; r.intervalMs = c.intervalMs
          if (c.pic && c.pic !== r.pic) { r.pic = c.pic; paintCov() }
          if (c.album) { r.album = c.album; if (tdAlbum) tdAlbum.textContent = c.album }
          if (tdDur) tdDur.textContent = fmtDur((r.intervalMs || 0) / 1000)
          // 换了平台就是另一首歌：收藏态跟着重算
          bLove.classList.toggle('loved', isLoved(loveTarget()))
          bLove.title = isLoved(loveTarget()) ? '取消喜欢' : '加入我喜欢'
        }
        sub.appendChild(sel)
      } else if (r.source) {
        sub.appendChild(el('span', 'dl-src-tag', srcLabel(r.source)))
      }
      tdName.appendChild(sub)
      cells.name = tdName

      tdAlbum = el('td', 'album-col ell', r.album || '—')
      cells.album = tdAlbum
      tdDur = el('td', 'dur', fmtDur((r.intervalMs || 0) / 1000))
      cells.dur = tdDur

      const tdAct = el('td', 'acts')
      // 行内数据是「搜索结果」（source + 原始 id），而收藏要的是「播放行」（kind/rid）；
      // 用函数取当前行：切源下拉改了 source/id 后，心形的收藏态跟着重算
      const loveTarget = () => asOnlineRows([r])[0]
      const bLove = loveBtn(loveTarget)
      const bPlay = el('button', 'iconbtn')
      // el() 的第三个参数是 textContent：图标必须走 innerHTML，否则 SVG 源码会被转义成文本显示
      bPlay.innerHTML = SVG.play
      bPlay.title = '播放'
      bPlay.onclick = (e) => { e.stopPropagation(); player.play(toRows(st.list), i) }
      const bDl = el('button', 'iconbtn dl')
      bDl.innerHTML = SVG.dl
      bDl.title = '下载'
      bDl.onclick = (e) => { e.stopPropagation(); askDownload(asOnlineRows([r]), bDl) }
      // 顺序固定为 ▶ ⬇ ♥：起播/下载仍是行内头两个动作，收藏排在最后（与既有操作习惯一致）
      tdAct.appendChild(bPlay)
      tdAct.appendChild(bDl)
      tdAct.appendChild(bLove)
      cells.acts = tdAct

      const tr = trackRowEl(SEARCH_TBL_OPTS, cells)
      tr.onclick = (e) => {
        if (e.target.closest('select, button, input, a')) return
        player.play(toRows(st.list), i)
      }
      return tr
    }

    const paint = () => {
      result.innerHTML = ''
      if (!st.q) return
      const head = el('div', 'row-head')
      head.appendChild(el('h3', null, '「' + st.q + '」· ' + st.list.length + ' 首'))
      const btns = el('div', 'btns')
      const bAll = el('button', 'btn ghost')
      bAll.innerHTML = SVG.play + '<span>播放全部</span>'
      bAll.disabled = !st.list.length
      bAll.onclick = () => player.play(toRows(st.list), 0)
      const bShuf = el('button', 'btn ghost')
      bShuf.innerHTML = SVG.shuffle + '<span>随机播放</span>'
      bShuf.disabled = !st.list.length
      bShuf.onclick = () => player.shufflePlay(toRows(st.list))
      btns.appendChild(bAll)
      btns.appendChild(bShuf)
      head.appendChild(btns)
      result.appendChild(head)

      const hit = (st.perSource || []).filter(x => x.count > 0).map(x => srcLabel(x.id) + ' ' + x.count)
      const bad = (st.perSource || []).filter(x => x.error).map(x => srcLabel(x.id))
      if (hit.length || bad.length) {
        result.appendChild(el('div', 'sr-meta',
          '平台命中：' + (hit.join(' · ') || '无') + (bad.length ? ' · 未响应：' + bad.join('、') : '')))
      }
      if (!st.list.length) {
        result.appendChild(el('div', 'empty', st.perSource.length
          ? '没有找到相关歌曲，换个关键词试试'
          : '在线音源已在管理后台停用，请到「音源与代理」页开启后再搜索'))
        return
      }
      const tbl = el('table', 'tracks sr-tbl')
      const thead = el('thead')
      thead.appendChild(trackHead(SEARCH_TBL_OPTS))
      tbl.appendChild(thead)
      const tbody = el('tbody')
      st.list.forEach((r, i) => tbody.appendChild(buildRow(r, i)))
      tbl.appendChild(tbody)
      result.appendChild(tbl)
    }

    const doSearch = async () => {
      const q = input.value.trim()
      if (!q || st.loading) return
      pushHist('gusi-lh', q)
      // 写进地址栏，刷新/分享能回到同一结果；已经是这个关键词就不再改（避免 hashchange 重跑一遍）
      if (new URLSearchParams(query).get('q') !== q) location.hash = '#/search?q=' + encodeURIComponent(q)
      st.q = q
      st.loading = true
      st.list = []
      st.perSource = []
      result.innerHTML = ''
      result.appendChild(el('div', 'dl-loading', '正在搜索全部平台…'))
      try {
        const d = await api('/api/downloads/search?q=' + encodeURIComponent(q) + '&size=30')
        st.list = d.list || []
        st.perSource = d.perSource || []
      } catch (e) {
        st.loading = false
        result.innerHTML = ''
        result.appendChild(el('div', 'empty', '搜索失败：' + e.message))
        return
      }
      st.loading = false
      paint()
    }

    btn.onclick = doSearch
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch() })
    if (q0) { input.value = q0; doSearch() }
    else input.focus()
  }

  // ---------------- 视图：在线音乐 v2（搜索 / 榜单） ----------------
  let onlChips = null
  let onlTabs = null
  let onlArea = null
  // view 默认 'plaza'（平台歌单广场）：进在线音乐先看歌单，想看搜索框点「搜索」tab
  let ostate = { view: 'plaza', type: 'song', q: '', source: 'all', plazaSource: 'all', /* r33 歌单按平台区分（聚合例外）：广场独立状态，不污染搜索聚合 */ /* 第十四轮聚合：默认全平台综合，不再默认单源 */ page: 0, size: 20, total: 0, list: [], boards: [], bid: '', loading: false, autoRun: false, perSource: {} }
  let searchGeneration = 0
  const resetSearch = () => {
    searchGeneration++
    Object.assign(ostate, { page: 0, list: [], total: 0, loading: false, perSource: {} })
  }
  // 歌单广场缓存（按音源各存一份 batch/list/hint），切回来不必重放请求
  const plazaState = new Map()

  // ---- 在线列表：多选 + 批量下载 ----
  // selCtx.list 绑定当前渲染的在线列表，sel 存 rid（切换视图时重置）
  let selCtx = { list: [], sel: new Set() }
  const initSel = (rows) => {
    selCtx = { list: rows || [], sel: new Set() }
    setTimeout(syncSel, 0)
  }
  /**
   * 列表原地扩容/刷新时重新绑定引用，保留已勾选项。
   * initSel 会清空选中，只适合切换视图；而 list.concat() 会产生新数组，
   * 不重绑的话批量按钮的 filter 会落在旧数组上（表现为「勾了却说没勾」）。
   */
  const rebindSel = (rows) => { selCtx.list = rows || []; syncSel() }
  const selRid = (t) => String(t.rid || t.id || '')
  const syncSel = () => {
    const n = selCtx.sel.size
    document.querySelectorAll('.dl-sel').forEach(b => {
      b.disabled = n === 0
      const sp = b.querySelector('.bn')
      if (sp) sp.textContent = '(' + n + ')'
    })
    // 删除只对本地曲目有效（在线曲目属于音源，删不了），故单独计数
    const nLocal = selCtx.list.filter(t => selCtx.sel.has(selRid(t)) && !t.online).length
    document.querySelectorAll('.del-sel').forEach(b => {
      b.disabled = nLocal === 0
      const sp = b.querySelector('.bn')
      if (sp) sp.textContent = '(' + nLocal + ')'
    })
    // 加入歌单同样只认本地曲目，与删除共用一个计数
    document.querySelectorAll('.pl-sel').forEach(b => {
      b.disabled = nLocal === 0
      const sp = b.querySelector('.bn')
      if (sp) sp.textContent = '(' + nLocal + ')'
    })
    // 分享也只认本地曲目（在线曲目没有可打包的文件）
    document.querySelectorAll('.share-sel').forEach(b => {
      b.disabled = nLocal === 0
      const sp = b.querySelector('.bn')
      if (sp) sp.textContent = '(' + nLocal + ')'
    })
    // 收藏同样只认本地曲目（本页的在线行不在列表里，无从勾选）
    document.querySelectorAll('.love-sel').forEach(b => {
      b.disabled = nLocal === 0
      const sp = b.querySelector('.bn')
      if (sp) sp.textContent = '(' + nLocal + ')'
    })
    const boxes = document.querySelectorAll('.row-sel')
    const hdr = document.querySelector('.all-sel')
    if (hdr) {
      hdr.checked = boxes.length > 0 && n === boxes.length
      hdr.indeterminate = n > 0 && n < boxes.length
    }
  }
  const selHeadCell = () => {
    const th = el('th', 'sel-col')
    const box = el('input')
    box.type = 'checkbox'
    box.className = 'all-sel'
    box.title = '全选 / 取消全选'
    box.onchange = () => {
      selCtx.sel.clear()
      document.querySelectorAll('.row-sel').forEach(b => {
        b.checked = box.checked
        if (box.checked && b.dataset.rid) selCtx.sel.add(b.dataset.rid)
      })
      syncSel()
    }
    th.appendChild(box)
    return th
  }
  const selRowCell = (t) => {
    const td = el('td', 'sel-col')
    const rid = selRid(t)
    const box = el('input')
    box.type = 'checkbox'
    box.className = 'row-sel'
    box.dataset.rid = rid
    box.checked = selCtx.sel.has(rid)
    box.onclick = (e) => e.stopPropagation()
    box.onchange = () => {
      if (box.checked) selCtx.sel.add(rid)
      else selCtx.sel.delete(rid)
      syncSel()
    }
    td.appendChild(box)
    return td
  }
  const toEnqueueItem = (t) => ({
    source: t.source, id: t.rid || t.id, name: t.name, singer: t.singer,
    intervalMs: t.interval, pic: t.pic, album: t.album,
  })
  /** 「下载选中 (n)」按钮：读取当前列表的勾选项 */
  const selDlBtn = (cls) => {
    const b = el('button', (cls || 'btn mini ghost') + ' dl-sel batch-btn')
    b.innerHTML = SVG.dl + '<span class="bl">下载选中</span><span class="bn">(0)</span>'
    b.disabled = true
    b.onclick = () => {
      const items = selCtx.list.filter(t => selCtx.sel.has(selRid(t)))
      if (!items.length) { toast('请先勾选要下载的歌曲', true); return }
      askDownload(asOnlineRows(items), b)
    }
    return b
  }
  /** 「删除选中 (n)」按钮：只对本地曲目生效（在线曲目属于音源，删不了） */
  const selDelBtn = (cls) => {
    const b = el('button', (cls || 'btn mini ghost') + ' del-sel batch-btn')
    b.innerHTML = SVG.trash + '<span class="bl">删除选中</span><span class="bn">(0)</span>'
    b.disabled = true
    b.onclick = () => {
      const items = selCtx.list.filter(t => selCtx.sel.has(selRid(t)) && !t.online)
      if (!items.length) { toast('请先勾选要删除的本地歌曲', true); return }
      askDeleteTracks(items)
    }
    return b
  }
  /** 「加入歌单 (n)」按钮：歌单目前只存曲库内曲目，故与删除共用「本地曲目」计数 */
  const selPlBtn = (cls) => {
    const b = el('button', (cls || 'btn mini ghost') + ' pl-sel batch-btn')
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 17.5V6.2l10-2v11.3"/><circle cx="6.6" cy="17.5" r="2.6"/><circle cx="16.6" cy="15.5" r="2.6"/></svg><span class="bl">加入歌单</span><span class="bn">(0)</span>'
    b.disabled = true
    b.onclick = () => askAddToPlaylist(selCtx.list.filter(t => selCtx.sel.has(selRid(t)) && !t.online))
    return b
  }
  /** 「喜欢选中 (n)」按钮：批量把本地曲目收进「我喜欢」（已在列表里的服务端会跳过） */
  const selLoveBtn = (cls) => {
    const b = el('button', (cls || 'btn mini ghost') + ' love-sel batch-btn')
    b.innerHTML = SVG.heart + '<span class="bl">喜欢选中</span><span class="bn">(0)</span>'
    b.disabled = true
    b.onclick = async () => {
      const items = selCtx.list.filter(t => selCtx.sel.has(selRid(t)) && !t.online && !t.missing && t.id)
      if (!items.length) { toast('请先勾选要收藏的本地歌曲', true); return }
      try {
        const r = await api('/api/love/add', { method: 'POST', body: { trackIds: items.map(t => String(t.id)) } })
        const rel = await api('/api/love-ids').catch(() => null)
        if (rel) loveIds = new Set(rel.ids)
        toast(r.added ? '已加入我喜欢 ' + r.added + ' 首' : '这些曲目都已经在我喜欢里了')
        route()
      } catch (e) { toast(e.message, true) }
    }
    return b
  }
  /** 「分享选中 (n)」按钮：只分享云盘曲目（在线曲目没有稳定文件，服务端会跳过） */
  const selShareBtn = (cls) => {
    const b = el('button', (cls || 'btn mini ghost') + ' share-sel batch-btn')
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3v11"/><path d="M8 7l4-4 4 4"/><path d="M5 14v5.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V14"/></svg><span class="bl">分享选中</span><span class="bn">(0)</span>'
    b.disabled = true
    b.onclick = () => {
      const items = selCtx.list.filter(t => selCtx.sel.has(selRid(t)) && !t.online && t.id && !t.missing)
      if (!items.length) { toast('请先勾选要分享的云盘歌曲', true); return }
      shareDialog({
        type: 'track',
        ids: items.map(t => String(t.id)),
        title: items.length === 1 ? items[0].name : '分享 ' + items.length + ' 首歌曲',
        subtitle: items.length === 1 ? (items[0].singer || '') : '',
        count: items.length,
      })
    }
    return b
  }

  /**
   * 分享弹窗：免登录可听，默认 7 天有效期、可选提取码、默认允许下载。
   * target: { type: 'track'|'playlist'|'album'|'artist', title, subtitle, count, ids?|listId?|album?|artist? }
   */
  function shareDialog(target) {
    const box = $('#share-dialog')
    if (!box) return
    const what = $('#share-what'), daysSel = $('#share-days'), passOn = $('#share-pass-on')
    const passInput = $('#share-pass'), dlCb = $('#share-dl')
    const result = $('#share-result'), link = $('#share-link'), tip = $('#share-tip')
    const msg = $('#share-msg'), okBtn = $('#share-ok'), cancelBtn = $('#share-cancel')
    const typeText = { track: '单曲', playlist: '歌单', album: '专辑', artist: '歌手' }[target.type] || '音乐'
    what.innerHTML = ''
    what.appendChild(el('div', 'share-w-title', target.title || '未命名分享'))
    what.appendChild(el('div', 'share-w-sub', typeText + ' · ' + target.count + ' 首曲目' + (target.subtitle ? ' · ' + target.subtitle : '')))
    // 每次打开都回到初始态：7 天 / 无提取码 / 允许下载
    daysSel.value = '7'
    passOn.checked = false
    passInput.value = ''
    passInput.disabled = true
    dlCb.checked = true
    result.hidden = true
    link.value = ''
    msg.hidden = true
    okBtn.textContent = '生成链接'
    okBtn.disabled = false
    box.hidden = false
    passOn.onchange = () => {
      passInput.disabled = !passOn.checked
      if (passOn.checked) passInput.focus()
    }
    $('#share-copy').onclick = async () => {
      if (!link.value) return
      try {
        if (navigator.clipboard) await navigator.clipboard.writeText(link.value)
        else { link.select(); document.execCommand('copy') }
        toast('链接已复制')
      } catch { link.select(); toast('请手动复制链接') }
    }
    const close = () => {
      box.hidden = true
      okBtn.onclick = cancelBtn.onclick = null
    }
    cancelBtn.onclick = close
    okBtn.onclick = async () => {
      // 已生成 → 按钮变「完成」，关闭即可
      if (!result.hidden) { close(); return }
      const days = parseInt(daysSel.value, 10)
      const password = passOn.checked ? passInput.value.trim() : ''
      if (passOn.checked && (password.length < 4 || password.length > 16)) {
        msg.textContent = '提取码需 4-16 位'
        msg.hidden = false
        return
      }
      okBtn.disabled = true
      try {
        const d = await api('/api/share/create', {
          method: 'POST',
          body: {
            type: target.type, ids: target.ids, listId: target.listId,
            album: target.album, artist: target.artist,
            title: target.title, subtitle: target.subtitle,
            days, password, allowDownload: dlCb.checked,
          },
        })
        link.value = d.url
        const expire = d.expiresAt ? new Date(d.expiresAt).toLocaleString('zh-CN', { hour12: false }) : '永久有效'
        tip.textContent = '链接有效期至 ' + expire + '，拿到链接的人免登录即可收听'
          + (dlCb.checked ? '、可下载' : '（已关闭下载）')
          + (d.skipped ? '；' + d.skipped + ' 首无法分享已跳过（仅支持云盘曲目）' : '')
          + '。可在「设置 → 我的分享」里随时撤销。'
        result.hidden = false
        msg.hidden = true
        okBtn.textContent = '完成'
        try { link.select() } catch {}
      } catch (e) {
        msg.textContent = e.message
        msg.hidden = false
      } finally {
        okBtn.disabled = false
      }
    }
  }

  /**
   * 删除本地曲目。
   * 服务端做的是软删除：文件被移入所在曲库目录下的 .gusi-trash/，并非抹除。
   * 应用内有「回收站」页可恢复/彻底删除，文案如实说明去向，而不是含糊的「已删除」。
   */
  async function askDeleteTracks(items, onDone) {
    if (!items || !items.length) return
    const head = items.slice(0, 3).map(t => '「' + t.name + '」').join('、')
    const rest = items.length > 3 ? ' 等 ' + items.length + ' 首' : ''
    const okDel = await confirm2(
      '删除 ' + items.length + ' 首歌曲',
      head + rest + ' —— 文件将移入「回收站」，可在应用内随时恢复（也可以从 NAS 手动找回）。'
    )
    if (!okDel) return
    let r
    try {
      r = await api('/api/tracks/delete', { method: 'POST', body: { ids: items.map(t => t.id) } })
    } catch (e) { toast(e.message, true); return }
    if (r.removed) {
      let msg = '已删除 ' + r.removed + ' 首，可在「回收站」恢复'
      if (r.playlists && r.playlists.length) msg += '，并已从「' + r.playlists.join('」「') + '」移除引用'
      if (r.failed && r.failed.length) msg += '，' + r.failed.length + ' 首已跳过'
      toast(msg)
    } else {
      const why = (r.failed && r.failed[0] && r.failed[0].reason) || '未知原因'
      toast('未能删除：' + why, true)
    }
    selCtx.sel.clear()
    if (onDone) onDone(r); else route()
  }
  /** 选一个目标歌单（排除内置的「我喜欢」）；取消返回 null */
  async function pickPlaylist() {
    await refreshPlaylists()
    const targets = playlistsCache.filter(p => p.id !== 'love')
    if (!targets.length) { toast('还没有歌单，先在侧栏新建一个', true); return null }
    const names = targets.map((p, i) => (i + 1) + '. ' + p.name).join('\n')
    const input = await prompt2('添加到歌单（输入序号）\n' + names, '1')
    const n = parseInt(input || '0', 10) - 1
    if (n < 0 || n >= targets.length) return null
    return targets[n]
  }
  /** 把若干本地曲目加入歌单；行内单曲入口与页头批量入口共用 */
  async function askAddToPlaylist(items) {
    const list = (items || []).filter(t => !t.online && t.id)
    if (!list.length) { toast('请先勾选要加入歌单的本地歌曲', true); return }
    const target = await pickPlaylist()
    if (!target) return
    try {
      await api('/api/playlists/' + encodeURIComponent(target.id) + '/add', { method: 'POST', body: { trackIds: list.map(t => String(t.id)) } })
      toast('已把 ' + list.length + ' 首加入「' + target.name + '」')
      refreshPlaylists()
    } catch (e) { toast(e.message, true) }
  }
  /**
   * 重命名曲目文件。服务端会把新名字同步写回 title 标签（列表显示名优先取标签，
   * 只改文件名的话看着像没生效），并迁移歌单/我喜欢/最近播放里对旧 id 的引用。
   */
  async function askRenameTrack(track) {
    const def = track.name || ''
    const name = await prompt2('重命名（改文件名，并同步写回标题标签）', def, '重命名')
    if (!name || name === def) return
    let r
    try {
      r = await api('/api/tracks/rename', { method: 'POST', body: { id: track.id, name } })
    } catch (e) { toast(e.message, true); return }
    const parts = ['已重命名为「' + (r.renamed || name) + '」']
    const pls = r.playlists || []
    if (pls.length) parts.push('已同步 ' + pls.length + ' 个歌单的引用')
    if (r.warning) toast(parts.join('，') + '；' + r.warning, true)
    else toast(parts.join('，'))
    route()
  }
  /** 标签编辑表单：返回各字段值对象，取消返回 null */
  function tagForm(init) {
    return new Promise((resolve) => {
      const box = $('#tag-dialog')
      const map = { title: '#tag-title', artist: '#tag-artist', album: '#tag-album', year: '#tag-year', trackNum: '#tag-track' }
      Object.keys(map).forEach(k => { $(map[k]).value = init[k] || '' })
      const msg = $('#tag-msg')
      msg.hidden = true
      box.hidden = false
      $('#tag-title').focus()
      $('#tag-title').select()
      const done = (v) => {
        box.hidden = true
        $('#tag-ok').onclick = $('#tag-cancel').onclick = null
        resolve(v)
      }
      $('#tag-ok').onclick = () => {
        const out = {}
        Object.keys(map).forEach(k => { out[k] = $(map[k]).value.trim() })
        // 留空 = 不修改；全空则没有可提交的内容
        if (!Object.keys(out).some(k => out[k])) {
          msg.textContent = '请至少填写一项（留空表示不修改）'
          msg.hidden = false
          return
        }
        done(out)
      }
      $('#tag-cancel').onclick = () => done(null)
    })
  }
  /** 编辑标签（B1）：留空 = 不修改。经 meta-lock 端点：SQLite 登记人工锁定值 + 尽力写回 mp3 标签，
   *  重扫不再覆盖。非 mp3 仅索引生效，服务端会返回 warning。 */
  async function askEditTags(track) {
    const v = await tagForm({
      title: track.name || '',
      artist: (track.singer && track.singer !== '未知歌手') ? track.singer : '',
      album: (!track.album || track.album === '未知专辑') ? '' : track.album,
      year: track.year || '',
      trackNum: track.trackNum ? String(track.trackNum) : '',
    })
    if (!v) return
    const fields = {}
    if (v.title) fields.name = v.title
    if (v.artist) fields.singer = v.artist
    if (v.album) fields.album = v.album
    if (v.year) fields.year = v.year
    if (v.trackNum) fields.trackNum = Number(v.trackNum) || null
    try {
      const r = await api('/api/tracks/meta-lock', { method: 'POST', body: { id: track.id, fields } })
      toast(r.warning ? ('已锁定（重扫不会覆盖）；' + r.warning) : '元数据已确认并锁定，重扫不会覆盖', !!r.warning)
    } catch (e) { toast(e.message, true); return }
    route()
  }
  /** B1 候选预览：拉取多来源候选，弹菜单让用户选一个 → 锁定其字段 */
  async function askMetaCandidates(track) {
    let cands
    try { cands = (await api('/api/tracks/meta-candidates?id=' + encodeURIComponent(track.id))).candidates || [] }
    catch (e) { toast(e.message, true); return }
    if (!cands.length) { toast('没有可用候选'); return }
    const label = (c) => {
      const tag = { dir: '目录', filename: '文件名', tag: '内嵌标签' }[c.source] || c.source
      return tag + '：' + [c.name, c.singer].filter(Boolean).join(' - ') + (c.album ? ' [' + c.album + ']' : '')
    }
    const anchor = $('#btn-next') // 任意稳定元素作菜单锚点
    popMenu(anchor, cands.map(c => [label(c), () => {
      api('/api/tracks/meta-lock', { method: 'POST', body: {
        id: track.id,
        fields: { name: c.name, singer: c.singer, album: c.album, year: c.year, trackNum: c.trackNum },
      } }).then((r) => {
        toast(r.warning ? ('已锁定；' + r.warning) : '已按候选锁定元数据', !!r.warning)
        route()
      }).catch(e => toast(e.message, true))
    }]))
  }
  /** B1 解除锁定 */
  async function askUnlockMeta(track) {
    try {
      const r = await api('/api/tracks/meta-unlock', { method: 'POST', body: { id: track.id } })
      toast(r.removed ? '已解除锁定，下次重扫恢复文件解析值' : '该曲目没有锁定')
      route()
    } catch (e) { toast(e.message, true) }
  }
  // 在线集合（专辑/歌单）详情缓存：{ source,type,id } -> OnlineCollectionDetail
  let onlColl = null
  /** 集合详情是从哪个 tab 点进来的（'plaza' / 'search'）——详情页的「返回」要回到原处 */
  let onlFrom = 'plaza'
  const onlineRow = (t, idx, list) => {
    const opts = ONLINE_TABLE_OPTS
    const cells = {}
    cells.sel = selRowCell(t)
    cells.num = el('td', 'num', String(idx + 1))
    const tdCov = el('td', 'cov')
    const im = el('img')
    im.loading = 'lazy'
    im.alt = ''
    tdCov.appendChild(picImg(t.pic, null, (t.name || '') + (t.singer || '')))
    cells.cov = tdCov
    // 歌名列带上列名（此前只有表头是 name-col，行里没类名）：
    // 窄屏的「歌名最多两行 + 歌手省略号」密度规则要有个稳定的挂钩（见 app.css ≤560px）
    const tdName = el('td', 'name-col')
    tdName.appendChild(el('div', null, t.name))
    tdName.appendChild(el('div', 'sub', (t.singer || '未知歌手') + (t.showSource ? ' · ' + srcName(t.source) : '')))
    cells.name = tdName
    cells.album = el('td', 'album-col ell', t.album || '—')
    // 收藏列：在线曲目与本地曲目共用「我喜欢」列表（服务端按 source+rid 存 MusicInfo）
    const tdLove = el('td', 'love')
    tdLove.appendChild(loveBtn(t))
    cells.love = tdLove
    // 下载独立成列（原来塞在「时长」格里，把时长列撑变形、表头也对不上）：
    // 操作键成组停在专辑右边，不再孤零零挂在表格最右侧。
    const tdDl = el('td', 'dl-col')
    const dbtn = el('button', 'iconbtn dl')
    dbtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 3.5v10"/><path d="m7.5 10 4.5 4 4.5-4"/><path d="M4.5 16.5v2.8c0 .6.5 1.2 1.2 1.2h12.6c.7 0 1.2-.6 1.2-1.2v-2.8"/></svg>'
    dbtn.title = '下载'
    dbtn.setAttribute('aria-label', '下载')
    dbtn.onclick = (e) => {
      e.stopPropagation()
      askDownload(asOnlineRows([t]), dbtn)
    }
    tdDl.appendChild(dbtn)
    cells.dl = tdDl
    cells.dur = el('td', 'dur', fmtDur(t.interval / 1000))
    // 播放不再单独给按钮：整行点击就是播放（原来的行内「播放」按钮在歌单详情里
    // 传的是搜索列表 ostate.list，点下去播的不是这一行），行内只留下载。
    const tr = trackRowEl(opts, cells)
    if (player.cur && player.cur.id === t.id) tr.classList.add('playing')
    // list 必须是「当前渲染的这一份列表」——歌单详情里它与 ostate.list 不是同一个数组
    tr.onclick = () => { if (list && list.length) player.play(list, idx) }
    return tr
  }
  /** 在线曲目表的列配置：表头与行必须共用同一份，改这里两处一起变 */
  const ONLINE_TABLE_OPTS = { dl: true }
  /** 下载中心结果表：勾选列 + 操作列，没有收藏列（收藏按钮在操作格里） */
  const DL_TBL_OPTS = { noNum: true, showLove: false, menu: true, actsLabel: '操作' }
  const onTableHead = (thead) => {
    thead.appendChild(trackHead(ONLINE_TABLE_OPTS))
  }
  const srcName = (id) => ({ wy: '网易云音乐', kw: '酷我音乐', mg: '咪咕音乐', soda: '汽水音乐', kg: '酷狗音乐', qq: 'QQ音乐', all: '全部平台' }[id] || id || '')
  const searchSummary = (unit) => {
    if (!ostate.q) return ''
    const query = '「' + ostate.q + '」 · ' + srcName(ostate.source)
    if (ostate.source !== 'all') return query + ' · 共 ' + ostate.total + ' ' + unit
    const reports = Object.values(ostate.perSource)
    const failed = reports.filter(r => r.status === 'failed').map(r => srcName(r.source))
    const count = ostate.list.length
    const summary = count ? '已加载 ' + count + ' ' + unit : failed.length ? '暂无已返回的结果' : '没有匹配结果'
    return query + ' · ' + summary + (failed.length ? ' · 查询失败：' + failed.join('、') : '')
  }
  const searchMore = (container, result) => {
    const more = el('button', 'load-more')
    if (ostate.source === 'all') {
      const reports = Object.values(ostate.perSource)
      more.hidden = !reports.some(r => r.next)
      more.textContent = reports.some(r => r.status === 'failed') ? '继续加载 / 重试失败平台' : '加载更多'
    } else {
      more.hidden = ostate.total <= ostate.list.length
      more.textContent = '加载更多（' + ostate.list.length + ' / ' + ostate.total + '）'
    }
    more.onclick = () => loadSearch(container)
    result.appendChild(more)
  }
  const paintSearchTable = (container) => {
    const info = container.querySelector('.res-info')
    const allBtn = container.querySelector('.play-all')
    if (info) info.textContent = searchSummary('首')
    if (allBtn) allBtn.hidden = !ostate.list.length
    const result = container.querySelector('.res')
    result.innerHTML = ''
    const tbl = el('table', 'tracks')
    const thead = el('thead'); onTableHead(thead); tbl.appendChild(thead)
    const tbody = el('tbody')
    ostate.list.forEach((t, i) => tbody.appendChild(onlineRow(t, i, ostate.list)))
    tbl.appendChild(tbody)
    result.appendChild(tbl)
    searchMore(container, result)
  }
  const loadSearch = async (container) => {
    if (ostate.loading || !ostate.q) return
    ostate.loading = true
    const generation = searchGeneration
    const res = container.querySelector('.res')
    try {
      const isColl = ostate.type === 'album' || ostate.type === 'playlist'
      const isArtist = ostate.type === 'artist'
      const all = ostate.source === 'all'
      const cursor = all && ostate.page ? Object.values(ostate.perSource).filter(r => r.next).map(r => r.source + ':' + r.next).join(',') : ''
      if (all && ostate.page && !cursor) return
      const d = await api('/api/online/search?source=' + encodeURIComponent(ostate.source) +
        '&q=' + encodeURIComponent(ostate.q) + '&type=' + ostate.type +
        '&page=' + (ostate.page + 1) + '&size=' + ostate.size + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
      if (generation !== searchGeneration || !res?.isConnected) return
      ostate.page++
      for (const report of d.perSource || []) ostate.perSource[report.source] = report
      if (cursor) {
        const returned = new Set((d.perSource || []).map(r => r.source))
        for (const entry of cursor.split(',')) {
          const id = entry.split(':')[0]
          if (!returned.has(id)) delete ostate.perSource[id]
        }
      }
      ostate.total = d.total || 0
      if (isColl || isArtist) {
        const seen = new Set(ostate.list.map(x => x.source + ':' + x.id))
        ostate.list = ostate.list.concat(d.list.filter(x => {
          const key = x.source + ':' + x.id
          if (seen.has(key)) return false
          seen.add(key); return true
        }))
        if (ostate.page === 1) initSel(ostate.list); else rebindSel(ostate.list)
        if (isArtist) paintArtistGrid(container)
        else paintCollectionGrid(container)
      } else {
        const rows = d.list.map(x => ({
          id: x.source + '_' + x.id.replace(/^MUSIC_/, ''),
          kind: 'online', source: x.source, rid: x.id, showSource: all,
          name: x.name, singer: x.singer, album: x.album,
          interval: x.intervalMs, pic: x.pic,
        }))
        const seen = new Set(ostate.list.map(t => t.id))
        ostate.list = ostate.list.concat(rows.filter(t => {
          if (seen.has(t.id)) return false
          seen.add(t.id); return true
        }))
        if (ostate.page === 1) initSel(ostate.list); else rebindSel(ostate.list)
        paintSearchTable(container)
      }
    } catch (e) { if (generation === searchGeneration && res?.isConnected) toast(e.message, true) }
    finally { if (generation === searchGeneration) ostate.loading = false }
  }
  const openBoard = async (b) => {
    ostate.view = 'board'
    ostate.bid = b.id
    ostate.list = []
    renderBoardDetail()
    try {
      const d = await api('/api/online/board?source=' + encodeURIComponent(ostate.source) + '&bid=' + encodeURIComponent(b.id) + '&limit=50')
      const rows = (d.list || []).map(x => ({
        id: x.source + '_' + x.id,
        kind: 'online', source: x.source, rid: x.id,
        name: x.name, singer: x.singer, album: x.album,
        interval: x.intervalMs, pic: x.pic,
      }))
      ostate.list = rows
      renderBoardDetail()
    } catch (e) { toast(e.message, true) }
  }
  const renderBoardDetail = () => {
    onlArea.innerHTML = ''
    const hd = el('div', 'board-head')
    const back = el('button', 'btn ghost mini', '← 全部榜单')
    back.onclick = () => { ostate.view = 'boards'; loadBoards() }
    hd.appendChild(back)
    const bname = (ostate.boards.find(b => b.id === ostate.bid) || {}).name || ''
    hd.appendChild(el('span', 'bh-name', bname || '排行榜'))
    const allBtn = el('button', 'btn primary mini play-all', '▶ 播放全部')
    allBtn.hidden = !ostate.list.length
    allBtn.onclick = () => { if (ostate.list.length) player.play(ostate.list, 0) }
    hd.appendChild(allBtn)
    const bDl = el('button', 'btn mini play-all dl-all')
    bDl.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" style="width:14px;height:14px;vertical-align:-2px;margin-right:4px"><path d="M12 3.5v10"/><path d="m7.5 10 4.5 4 4.5-4"/><path d="M4.5 16.5v2.8c0 .6.5 1.2 1.2 1.2h12.6c.7 0 1.2-.6 1.2-1.2v-2.8"/></svg>下载全部'
    bDl.hidden = !ostate.list.length
    bDl.onclick = () => {
      if (!ostate.list.length) return
      askDownload(asOnlineRows(ostate.list), bDl)
    }
    hd.appendChild(bDl)
    hd.appendChild(selDlBtn('btn mini ghost'))
    onlArea.appendChild(hd)
    initSel(ostate.list)
    if (!ostate.list.length) { onlArea.appendChild(skeletonRows(8)); return }
    const tbl = el('table', 'tracks')
    const thead = el('thead'); onTableHead(thead); tbl.appendChild(thead)
    const tbody = el('tbody')
    ostate.list.forEach((t, i) => tbody.appendChild(onlineRow(t, i, ostate.list)))
    tbl.appendChild(tbody)
    onlArea.appendChild(tbl)
  }
  const loadBoards = async () => {
    ostate.view = 'boards'
    renderArea()
    if (ostate.boards.length) return
    try {
      const d = await api('/api/online/boards?source=' + encodeURIComponent(ostate.source))
      ostate.boards = d.list || []
      renderArea()
    } catch (e) { toast(e.message, true) }
  }
  const renderArea = () => {
    if (ostate.source === '') { onlArea.innerHTML = ''; return }
    if (ostate.view === 'search') return renderSearch()
    if (ostate.view === 'plaza') return renderPlaza()
    if (ostate.view === 'boards') {
      onlArea.innerHTML = ''
      if (!ostate.boards.length) { onlArea.appendChild(skeletonGrid(8)); return }
      const grid = el('div', 'board-grid')
      ostate.boards.forEach((b, i) => {
        const card = el('div', 'bcard')
        card.appendChild(el('span', 'bnum', String(i + 1).padStart(2, '0')))
        const cap = el('div', 'bcap')
        cap.appendChild(el('div', 'bt', b.name))
        cap.appendChild(el('div', 'bs', '网易云音乐 · 官方榜'))
        card.appendChild(cap)
        card.onclick = () => openBoard(b)
        grid.appendChild(card)
      })
      onlArea.appendChild(grid)
      return
    }
    renderBoardDetail()
  }
  // ---- 歌单广场：默认视图，直接浏览当前音源的在线歌单（不用先搜索） ----
  const PLAZA_PER = 24

  /** 该音源的歌单能不能点开（详情接口受限的源只能看卡片） */
  const canOpenPlaylist = (source) => {
    const s = onlineSourcesCache.find(x => x.id === source)
    return !!s && (s.abilities || []).includes('playlist-detail')
  }

  /** 歌单卡片网格（歌单广场 / 歌单搜索共用同一套渲染） */
  const paintPlaylistCards = (source, list, container) => {
    const grid = el('div', 'grid coll-grid')
    for (const p of list) {
      const card = el('div', 'card coll-card')
      const cov = el('div', 'cover')
      if (p.pic) cov.appendChild(picImg(p.pic, null, p.name))
      else cov.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 6.5h16M4 12h16M4 17.5h10"/></svg>'
      card.appendChild(cov)
      card.appendChild(el('div', 't', p.name))
      card.appendChild(el('div', 's', srcName(p.source || source) + ' · ' + (p.creator ? p.creator + ' · ' : '') + (p.trackCount ? p.trackCount + ' 首' : '歌单')))
      if (!canOpenPlaylist(p.source || source)) card.appendChild(el('span', 'coll-lock', '暂不支持展开'))
      card.onclick = () => openCollection(p.source || source, 'playlist', p)
      grid.appendChild(card)
    }
    container.appendChild(grid)
  }

  const renderPlaza = async () => {
    const source = ostate.plazaSource || 'all'
    const st = plazaState.get(source) || { batch: 0, list: [], hint: '' }
    plazaState.set(source, st)
    const src = onlineSourcesCache.find(x => x.id === source) || {}
    onlArea.innerHTML = ''
    // r33 平台 chips：全部 + 有歌单能力的已启用平台（kg/qq 无歌单能力不给假入口）
    const chipRow = el('div', 'chips plaza-src-chips')
    const mkChip = (id, label) => { const c = el('button', 'chip' + (source === id ? ' on' : ''), label); c.onclick = () => { ostate.plazaSource = id; renderPlaza() }; chipRow.appendChild(c) }
    mkChip('all', '全部')
    for (const srcDef of onlineSourcesCache.filter(x => x.enabled && (x.abilities || []).includes('playlists'))) mkChip(srcDef.id, srcDef.name || srcName(srcDef.id))
    onlArea.appendChild(chipRow)
    const head = el('div', 'res-head')
    const info = el('span', 'res-info', srcName(source) + ' · ' + (st.hint || '歌单'))
    head.appendChild(info)
    const more = el('button', 'btn ghost mini', '换一批')
    head.appendChild(more)
    onlArea.appendChild(head)
    const result = el('div', 'res')
    onlArea.appendChild(result)
    let busy = false
    const paint = () => {
      result.innerHTML = ''
      const loading = busy && !st.list.length
      info.classList.toggle('is-loading', loading)
      info.textContent = srcName(source) + ' · ' + (loading ? '正在加载歌单…' : (st.hint || '歌单'))
      if (st.list.length) return paintPlaylistCards(source, st.list, result)
      if (busy) return result.appendChild(skeletonGrid(8))
      result.appendChild(el('div', 'empty', srcName(source) + '歌单暂时取不到，点「换一批」再试试'))
    }
    const load = async (batch) => {
      if (busy) return
      busy = true
      if (batch != null) st.batch = batch
      more.disabled = true
      paint()
      try {
        const d = await api('/api/online/rec-playlists?source=' + encodeURIComponent(source) +
          '&limit=' + PLAZA_PER + '&batch=' + st.batch)
        st.list = d.list || []
        st.hint = d.hint || st.hint
      } catch (e) {
        st.list = []
        toast(e.message, true)
      }
      busy = false
      more.disabled = false
      // 请求期间用户可能已经切音源/切视图，别往别人的页面上画
      if (ostate.view === 'plaza' && ostate.plazaSource === source) {
        info.textContent = srcName(source) + ' · ' + (st.hint || '歌单')
        paint()
      }
    }
    more.onclick = () => load(st.batch + 1)
    if (st.list.length) paint()
    else await load(null)
  }

  const renderSearch = () => {
    onlArea.innerHTML = ''
    const typeBox = el('div', 'chips mini type-chips')
    const src = onlineSourcesCache.find(x => x.id === ostate.source)
    const ab = (src && src.abilities) || []
    const canAlbums = ab.includes('albums')
    const canPlaylists = ostate.source === 'all' ? onlineSourcesCache.some(x => x.enabled && x.abilities?.includes('playlists')) : ab.includes('playlists')
    const canArtists = ab.includes('artists')
    const typeDefs = [['song', '单曲']]
    if (canAlbums) typeDefs.push(['album', '专辑'])
    if (canPlaylists) typeDefs.push(['playlist', '歌单'])
    if (canArtists) typeDefs.push(['artist', '歌手'])
    // 当前源不支持的类型（换源后残留）：回落到单曲
    if (!typeDefs.some(t => t[0] === ostate.type)) ostate.type = 'song'
    for (const [key, label] of typeDefs) {
      const c = el('button', 'chip' + (ostate.type === key ? ' on' : ''), label)
      c.onclick = () => { ostate.type = key; resetSearch(); renderSearch() }
      typeBox.appendChild(c)
    }
    onlArea.appendChild(typeBox)
    const box = el('div', 'search-box')
    const input = el('input')
    const PH = { song: '搜索在线歌曲…', album: '搜索在线专辑…', playlist: '搜索在线歌单…', artist: '搜索在线歌手…' }
    input.placeholder = PH[ostate.type] || '搜索在线内容…'
    const btn = el('button', 'btn primary', '搜索')
    box.appendChild(input); box.appendChild(btn)
    onlArea.appendChild(box)
    const run = () => {
      const q = input.value.trim()
      if (!q) return
      ostate.q = q; resetSearch()
      onlArea.querySelector('.res').textContent = '正在搜索…'
      onlArea.querySelector('.res-info').textContent = ''
      onlArea.querySelector('.play-all').hidden = true
      initSel([])
      pushHist('gusi-oh', ostate.source + ':' + ostate.type + ':' + q)
      const old = onlArea.querySelector('.s-hist')
      if (old) old.remove()
      const fresh = histChips('gusi-oh', onHist, ostate.source)
      box.after(fresh)
      loadSearch(onlArea)
    }
    const onHist = (q) => {
      input.value = q
      run()
    }
    const hw = histChips('gusi-oh', onHist, ostate.source)
    onlArea.appendChild(hw)
    const head = el('div', 'res-head')
    head.appendChild(el('span', 'res-info'))
    const allBtn = el('button', 'btn ghost mini play-all', '▶ 播放全部')
    allBtn.hidden = true
    allBtn.onclick = () => { if (ostate.list.length) player.play(ostate.list, 0) }
    head.appendChild(allBtn)
    head.appendChild(selDlBtn('btn ghost mini'))
    onlArea.appendChild(head)
    const result = el('div', 'res')
    onlArea.appendChild(result)
    btn.onclick = run
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run() })
    if (ostate.q) input.value = ostate.q
    if (ostate.autoRun) {
      // 点歌手卡片进来：直接按歌手名搜该源的歌曲（不需要用户再按一次搜索）
      ostate.autoRun = false
      loadSearch(onlArea)
    } else if (ostate.page) {
      if (ostate.type === 'song') paintSearchTable(onlArea)
      else if (ostate.type === 'artist') paintArtistGrid(onlArea)
      else paintCollectionGrid(onlArea)
    }
    input.focus()
  }

  // ---- 歌手卡片（歌手搜索 / 点击进该歌手的在线单曲） ----
  const paintArtistGrid = (container) => {
    const info = container.querySelector('.res-info')
    const allBtn = container.querySelector('.play-all')
    if (info) info.textContent = ostate.q ? '「' + ostate.q + '」 · ' + srcName(ostate.source) + ' · 共 ' + ostate.total + ' 位歌手' : ''
    if (allBtn) allBtn.hidden = true
    const result = container.querySelector('.res')
    if (!result) return
    result.innerHTML = ''
    const grid = el('div', 'grid artist-grid')
    for (const a of ostate.list) {
      const card = el('div', 'card artist-card')
      const cov = el('div', 'cover round')
      if (a.pic) cov.appendChild(picImg(a.pic, null, a.name))
      else cov.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="3.6"/><path d="M4.8 20c0-3.6 3.2-6 7.2-6s7.2 2.4 7.2 6"/></svg>'
      card.appendChild(cov)
      card.appendChild(el('div', 't', a.name))
      card.appendChild(el('div', 's', (a.trackCount ? a.trackCount + ' 首歌' : '歌手') + (a.creator ? ' · ' + a.creator : '')))
      card.onclick = () => {
        ostate.type = 'song'
        ostate.q = a.name
        ostate.page = 0; ostate.total = 0; ostate.list = []
        ostate.autoRun = true
        renderSearch()
      }
      grid.appendChild(card)
    }
    result.appendChild(grid)
    searchMore(container, result)
  }
  const renderChips = () => {
    onlChips.innerHTML = ''
    const enabled = onlineSourcesCache.filter(s => s.enabled)
    if (!enabled.length) {
      onlChips.appendChild(el('span', 'online-disabled', '在线搜索源已在管理后台停用，请到「音源与代理」页开启。'))
      ostate.source = ''
      onlArea.innerHTML = ''
      onlTabs.innerHTML = ''
      return
    }
    // 第十四轮聚合：不再按平台切换/区分，搜索与广场恒为全平台综合；
    // 平台只在内部做召回与换源，用户看到的是一份聚合结果。
    ostate.source = 'all'
    const c = el('button', 'chip on', '全平台搜索')
    c.title = '各平台综合搜索与推荐，同一首歌跨平台去重'
    onlChips.appendChild(c)
    if (enabled.some(s => s.id === 'soda')) {
      const login = el('button', 'chip soda-login', '汽水账号')
      login.id = 'soda-entry'
      login.title = '汽水音乐登录（扫码优先，Cookie 兜底）'
      login.onclick = () => sodaDialog()
      onlChips.appendChild(login)
      paintSodaEntry()
    }
  }
  const renderTabs = () => {
    onlTabs.innerHTML = ''
    // 默认 tab 是「歌单广场」：进页面先看平台歌单，搜索框只在「搜索」tab 里出现
    const pt = el('button', 'otab' + (ostate.view === 'plaza' ? ' on' : ''), '歌单广场')
    pt.onclick = () => { ostate.view = 'plaza'; renderTabs(); renderArea() }
    onlTabs.appendChild(pt)
    const st = el('button', 'otab' + (ostate.view === 'search' ? ' on' : ''), '搜索')
    st.onclick = () => { ostate.view = 'search'; renderTabs(); renderArea() }
    onlTabs.appendChild(st)
    // 第十四轮：单平台排行榜下线（聚合思想不按平台分区）；热门内容走聚合歌单/趋势
  }
  // ---- 专辑/歌单集合卡片与详情 ----
  const paintCollectionGrid = (container) => {
    const info = container.querySelector('.res-info')
    const allBtn = container.querySelector('.play-all')
    if (info) info.textContent = searchSummary('个')
    if (allBtn) allBtn.hidden = true
    const result = container.querySelector('.res')
    if (!result) return
    result.innerHTML = ''
    const grid = el('div', 'grid coll-grid')
    for (const c0 of ostate.list) {
      const card = el('div', 'card coll-card')
      const cov = el('div', 'cover')
      if (c0.pic) cov.appendChild(picImg(c0.pic, null, c0.name))
      else cov.innerHTML = ostate.type === 'playlist'
        ? '<svg viewBox="0 0 24 24"><path d="M4 6.5h16M4 12h16M4 17.5h10"/></svg>'
        : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.1"/></svg>'
      card.appendChild(cov)
      card.appendChild(el('div', 't', c0.name))
      card.appendChild(el('div', 's', (c0.creator ? c0.creator + ' · ' : '') + (c0.trackCount ? c0.trackCount + ' 首' : '歌单/专辑')))
      const source = c0.source || ostate.source
      if (ostate.source === 'all') card.appendChild(el('div', 's', srcName(source)))
      card.onclick = () => openCollection(source, ostate.type, c0)
      grid.appendChild(card)
    }
    result.appendChild(grid)
    searchMore(container, result)
  }
  const openCollection = async (source, type, c0) => {
    const src = onlineSourcesCache.find(x => x.id === source)
    const ab = (src && src.abilities) || []
    // 详情能力按类型判定：酷我能开歌单但专辑接口反爬，咪咕两者都开不了
    const need = type === 'album' ? 'album-detail' : 'playlist-detail'
    if (!ab.includes(need)) {
      toast(type === 'album'
        ? '该源暂不支持展开专辑详情，试试网易云音乐源'
        : '该源暂不支持展开歌单详情（接口受限），试试酷我或网易云音乐源', true)
      return
    }
    onlColl = null
    onlFrom = ostate.view === 'search' ? 'search' : 'plaza'
    onlArea.innerHTML = ''
    const hd = el('div', 'board-head')
    const back = el('button', 'btn ghost mini', onlFrom === 'plaza' ? '← 返回歌单广场' : '← 返回搜索结果')
    back.onclick = () => { ostate.view = onlFrom; renderTabs(); renderArea() }
    hd.appendChild(back)
    const name = el('span', 'bh-name', c0.name)
    hd.appendChild(name)
    onlArea.appendChild(hd)
    onlArea.appendChild(skeletonRows(8))
    try {
      const d = await api('/api/online/collection?source=' + encodeURIComponent(source) + '&type=' + type + '&id=' + encodeURIComponent(c0.id))
      if (!hd.isConnected) return
      onlColl = d
      renderCollectionDetail()
    } catch (e) {
      if (!hd.isConnected) return
      onlArea.innerHTML = ''
      onlArea.appendChild(hd)
      onlArea.appendChild(el('div', 'empty', e.message))
    }
  }
  const renderCollectionDetail = () => {
    if (!onlColl) return
    onlArea.innerHTML = ''
    const info = onlColl.info || {}
    const tracks = onlColl.list || []
    // 详情页自己带返回按钮：openCollection 的临时头会被这里清掉，
    // 默认视图改成歌单广场后「点进歌单出不来」会很难受
    const hd = el('div', 'board-head')
    const back = el('button', 'btn ghost mini', onlFrom === 'search' ? '← 返回搜索结果' : '← 返回歌单广场')
    back.onclick = () => { ostate.view = onlFrom; renderTabs(); renderArea() }
    hd.appendChild(back)
    hd.appendChild(el('span', 'bh-name', info.name || ''))
    onlArea.appendChild(hd)
    const hero = el('div', 'coll-hero')
    const cov = el('div', 'cover big')
    if (info.pic) cov.appendChild(picImg(info.pic, null, info.name))
    else cov.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.1"/></svg>'
    hero.appendChild(cov)
    const meta = el('div', 'coll-meta')
    meta.appendChild(el('div', 'coll-type', (ostate.type === 'album' ? '专辑' : '歌单') + ' · ' + srcName(info.source || ostate.source)))
    meta.appendChild(el('div', 'coll-name', info.name || ''))
    meta.appendChild(el('div', 'coll-sub', (info.creator || '') + (info.trackCount ? ' · ' + info.trackCount + ' 首' : '')))
    const btns = el('div', 'btns')
    const bPlay = el('button', 'btn primary')
    bPlay.innerHTML = SVG.play + '<span>播放全部</span>'
    bPlay.disabled = !tracks.length
    bPlay.onclick = () => { if (tracks.length) player.play(toOnlineRows(tracks), 0) }
    const bDl = el('button', 'btn')
    bDl.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 3.5v10"/><path d="m7.5 10 4.5 4 4.5-4"/><path d="M4.5 16.5v2.8c0 .6.5 1.2 1.2 1.2h12.6c.7 0 1.2-.6 1.2-1.2v-2.8"/></svg><span>下载全部</span>'
    bDl.disabled = !tracks.length
    bDl.onclick = () => {
      if (!tracks.length) return
      askDownload(asOnlineRows(tracks), bDl)
    }
    btns.appendChild(bPlay); btns.appendChild(bDl)
    btns.appendChild(selDlBtn('btn'))
    meta.appendChild(btns)
    hero.appendChild(meta)
    onlArea.appendChild(hero)
    if (!tracks.length) { onlArea.appendChild(el('div', 'empty', '暂无曲目')); return }
    const rows = toOnlineRows(tracks)
    initSel(rows)
    const tbl = el('table', 'tracks')
    const thead = el('thead'); onTableHead(thead); tbl.appendChild(thead)
    const tbody = el('tbody')
    rows.forEach((t, i) => tbody.appendChild(onlineRow(t, i, rows)))
    tbl.appendChild(tbody)
    onlArea.appendChild(tbl)
  }
  const toOnlineRows = (list) => list.map(x => ({
    id: x.source + '_' + x.id.replace(/^MUSIC_/, ''),
    kind: 'online', source: x.source, rid: x.id,
    name: x.name, singer: x.singer, album: x.album,
    interval: x.intervalMs, pic: x.pic,
  }))
  // ---- 歌单链接一键导入 ----
  const renderImport = (container) => {
    container.innerHTML = ''
    container.appendChild(el('h3', 'sub-h', '粘贴分享链接 · 一键导入歌单/专辑'))
    const guide = el('div', 'dl-paste-guide')
    guide.innerHTML = `
      <div class="pg-title">支持平台与链接格式</div>
      <div class="pg-desc">粘贴后自动识别平台并拉取全量曲目，可立即播放或批量下载（不会写入本地曲库）。</div>
      <pre class="pg-sample">网易云：music.163.com/#/playlist?id=12557423433
酷我：kuwo.cn/playlist_detail/280301309
咪咕：music.migu.cn/v3/music/playlist/221603627（咪咕专辑暂不支持）</pre>
    `
    container.appendChild(guide)
    const bar = el('div', 'dl-search-bar')
    const inp = el('input')
    inp.type = 'text'
    inp.placeholder = '粘贴网易云/酷我 歌单或专辑分享链接…'
    inp.maxLength = 512
    const btn = el('button', 'btn primary', '一键导入')
    bar.appendChild(inp); bar.appendChild(btn)
    container.appendChild(bar)
    const result = el('div', 'dl-import-result'); container.appendChild(result)
    const run = async () => {
      const url = inp.value.trim()
      if (!url) { toast('请先粘贴链接', true); return }
      btn.disabled = true; btn.textContent = '导入中…'
      result.innerHTML = ''; result.appendChild(el('p', 'hint', '正在解析并拉取曲目…'))
      try {
        const d = await api('/api/online/import?url=' + encodeURIComponent(url))
        const info = d.info || {}
        const list = d.list || []
        result.innerHTML = ''
        const hero = el('div', 'coll-hero')
        const cov = el('div', 'cover')
        if (info.pic) cov.appendChild(picImg(info.pic, null, info.name))
        else cov.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 6.5h16M4 12h16M4 17.5h10"/></svg>'
        hero.appendChild(cov)
        const meta = el('div', 'coll-meta')
        meta.appendChild(el('div', 'coll-type', (d.type === 'album' ? '专辑' : '歌单') + ' · ' + srcName(d.source)))
        meta.appendChild(el('div', 'coll-name', info.name || ''))
        meta.appendChild(el('div', 'coll-sub', (info.creator || '') + ' · 共 ' + list.length + ' 首'))
        const btns = el('div', 'btns')
        const bPlay = el('button', 'btn primary')
        bPlay.innerHTML = SVG.play + '<span>播放全部</span>'
        bPlay.onclick = () => { if (list.length) player.play(toOnlineRows(list), 0) }
        const bDl = el('button', 'btn')
        bDl.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 3.5v10"/><path d="m7.5 10 4.5 4 4.5-4"/><path d="M4.5 16.5v2.8c0 .6.5 1.2 1.2 1.2h12.6c.7 0 1.2-.6 1.2-1.2v-2.8"/></svg><span>下载全部</span>'
        bDl.onclick = () => {
          if (!list.length) return
          askDownload(asOnlineRows(list), bDl)
        }
        btns.appendChild(bPlay); btns.appendChild(bDl)
        btns.appendChild(selDlBtn('btn'))
        meta.appendChild(btns)
        hero.appendChild(meta)
        result.appendChild(hero)
        if (!list.length) { result.appendChild(el('div', 'empty', '该歌单暂无曲目')); return }
        const rows = toOnlineRows(list)
        initSel(rows)
        const tbl = el('table', 'tracks')
        const thead = el('thead'); onTableHead(thead); tbl.appendChild(thead)
        const tbody = el('tbody')
        rows.forEach((t, i) => tbody.appendChild(onlineRow(t, i, rows)))
        tbl.appendChild(tbody)
        result.appendChild(tbl)
      } catch (e) {
        result.innerHTML = ''
        result.appendChild(el('div', 'empty', e.message))
      }
      btn.disabled = false; btn.textContent = '一键导入'
    }
    btn.onclick = run
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') run() })
  }
  // 入口按钮已登录态：绿点 + 昵称，未登录显示「汽水账号」
  const paintSodaEntry = async () => {
    const btn = $('#soda-entry')
    if (!btn) return
    try {
      const st = await api('/api/online/soda-auth')
      const pf = st && st.qr && st.qr.loggedIn ? st.qr.profile : null
      const nick = (pf && pf.nickname) || (st && st.verified && st.verified.ok && st.verified.nickname) || ''
      if (pf || nick) {
        btn.classList.add('logged')
        btn.innerHTML = ''
        btn.appendChild(el('span', 'soda-dot'))
        btn.appendChild(document.createTextNode('汽水' + (nick ? ' · ' + nick : '已登录') + (st.tier === 'vip' ? ' · 会员' : ' · 普通')))
      } else {
        btn.classList.remove('logged')
        btn.textContent = '汽水账号'
      }
    } catch { /* 状态读取失败保持默认文案 */ }
  }
  // ---- 汽水音乐登录（抖音扫码优先，Cookie 粘贴兜底）----
  // 状态行只读服务端状态，不回显 Cookie 原文。
  const sodaDialog = () => {
    const box = $('#soda-dialog')
    if (!box) return
    const status = $('#soda-status'), msg = $('#soda-msg')
    const account = $('#soda-account'), avatar = $('#soda-avatar')
    const nickname = $('#soda-nickname'), accountState = $('#soda-account-state')
    const cookieForm = $('#soda-cookie-form'), cookieToggle = $('#soda-cookie-toggle')
    const cookie = $('#soda-cookie'), saveBtn = $('#soda-save')
    const clearBtn = $('#soda-clear'), cancelBtn = $('#soda-cancel'), rescanBtn = $('#soda-rescan')
    const qrBox = $('#soda-qr'), qrImg = $('#soda-qr-img'), qrHint = $('#soda-qr-hint')
    const qrState = $('#soda-qr-state'), qrOverlay = $('#soda-qr-overlay')
    const qrDeep = $('#soda-qr-deep'), qrRefresh = $('#soda-qr-refresh')
    msg.hidden = true
    cookie.value = ''
    cookieForm.hidden = true
    cookieToggle.hidden = false
    cookieToggle.textContent = 'Cookie 兜底'
    saveBtn.disabled = false; saveBtn.textContent = '校验并保存 Cookie'
    account.hidden = true
    clearBtn.hidden = true; rescanBtn.hidden = true
    qrBox.hidden = false
    box.hidden = false
    let qrTimer = null, closeTimer = null, closed = false
    const stopQr = () => { if (qrTimer) { clearInterval(qrTimer); qrTimer = null } }
    const close = () => {
      closed = true; stopQr()
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null }
      box.hidden = true
      saveBtn.onclick = clearBtn.onclick = cancelBtn.onclick = qrRefresh.onclick = cookieToggle.onclick = rescanBtn.onclick = null
      paintSodaEntry()
    }
    cancelBtn.onclick = close
    cookieToggle.onclick = () => {
      cookieForm.hidden = !cookieForm.hidden
      cookieToggle.textContent = cookieForm.hidden ? 'Cookie 兜底' : '收起 Cookie 兜底'
      if (!cookieForm.hidden) cookie.focus()
    }
    // 状态机：waiting 待扫 → scanned 已扫待确认 → authorizing 授权中 → success/failed
    const setState = (state, text) => {
      qrState.className = 'soda-qr-state' + (state === 'success' ? ' ok' : state === 'failed' ? ' bad' : '')
      qrState.textContent = text
      const overlay = { scanned: '已扫码\n请在抖音确认', authorizing: '授权中…', success: '✓ 登录成功', failed: '授权失败' }[state]
      qrOverlay.hidden = !overlay
      if (overlay) qrOverlay.textContent = overlay
    }
    const tierText = (isVip) => isVip
      ? '会员账号：FM 含 VIP 曲目，完整版 + 高音质已解锁。'
      : '普通账号：FM 播放免费全曲；会员账号登录可解锁 VIP 曲目。'
    const showAccount = (pf, via) => {
      account.hidden = false
      nickname.textContent = (pf && pf.nickname) || '汽水账号'
      accountState.textContent = '已登录' + (via ? ' · ' + via : '') + (pf && pf.isVip ? ' · 会员账号' : ' · 普通账号')
      if (pf && pf.avatarUrl) { avatar.src = pf.avatarUrl; avatar.hidden = false } else avatar.hidden = true
      clearBtn.hidden = false; rescanBtn.hidden = false
    }
    const onSuccess = (pf, via) => {
      stopQr()
      setState('success', '登录成功' + (pf && pf.nickname ? '：' + pf.nickname : '') + '，正在关闭…')
      showAccount(pf, via)
      status.className = 'soda-status ok'
      status.textContent = tierText(pf && pf.isVip)
      toast('汽水登录成功' + (pf && pf.nickname ? '：' + pf.nickname : ''))
      paintSodaEntry()
      closeTimer = setTimeout(close, 1400)
    }
    const paintStatus = (st, autoStart) => {
      status.className = 'soda-status'
      const pf = st && st.qr && st.qr.loggedIn ? st.qr.profile : null
      const v = st && st.verified
      if (pf || (v && v.ok)) {
        // 已登录：只显账号卡 + 退出/重新扫码，不出码、不显 Cookie
        stopQr()
        qrBox.hidden = true
        cookieToggle.hidden = true; cookieForm.hidden = true
        showAccount(pf || { nickname: v.nickname, isVip: v.isVip }, pf ? '扫码登录' : 'Cookie 登录')
        status.classList.add('ok')
        status.textContent = tierText(pf && pf.isVip)
        return
      }
      account.hidden = true; clearBtn.hidden = true; rescanBtn.hidden = true
      qrBox.hidden = false; cookieToggle.hidden = false
      status.textContent = v && v.ok === false
        ? '上次 Cookie 校验失败：' + (v.error || '未知错误') + '，请扫码重新登录。'
        : '扫码授权后自动登录并关闭，无需再点保存。'
      if (autoStart) startQr()
    }
    const startQr = async () => {
      stopQr()
      qrBox.hidden = false
      setState('waiting', '正在生成二维码…')
      try {
        const d = await api('/api/online/soda-auth/qrcode', { method: 'POST', body: {} })
        if (closed) return
        qrImg.src = d.qrcode; qrImg.hidden = false
        if (d.deepLink) { qrDeep.href = d.deepLink; qrDeep.hidden = false } else qrDeep.hidden = true
        const left = () => Math.max(0, Math.round((d.expireTime || 0) - Date.now() / 1000))
        let scanned = false
        setState('waiting', '等待扫码（剩余 ' + left() + ' 秒）')
        qrHint.textContent = '在此弹窗内用抖音扫一扫，确认后自动登录并关闭；截图里的码会过期。'
        qrTimer = setInterval(async () => {
          if (left() <= 0) { setState('waiting', '二维码已过期，正在刷新…'); startQr(); return }
          if (!scanned) qrState.textContent = '等待扫码（剩余 ' + left() + ' 秒）'
          try {
            const r = await api('/api/online/soda-auth/qrcode/status', { method: 'POST', body: { token: d.token } })
            if (closed) return
            if (r.status === 'scanned' && !scanned) { scanned = true; setState('scanned', '已扫码，请在抖音里点确认授权') }
            else if (r.status === 'confirmed') { setState('authorizing', '已确认，正在完成登录…'); onSuccess(r.profile, '扫码登录') }
            else if (r.status === 'expired') { setState('waiting', '二维码已过期，正在刷新…'); startQr() }
            else if (r.status === 'refused') { stopQr(); setState('failed', '已拒绝授权，点「刷新二维码」重试') }
          } catch (e) {
            stopQr()
            setState('failed', '授权失败：' + e.message + '，点「刷新二维码」重试')
          }
        }, 1500)
      } catch (e) {
        setState('failed', '二维码生成失败：' + e.message + '（可展开下方 Cookie 兜底）')
      }
    }
    qrRefresh.onclick = startQr
    rescanBtn.onclick = () => {
      account.hidden = true; clearBtn.hidden = true; rescanBtn.hidden = true
      cookieToggle.hidden = false
      status.className = 'soda-status'
      status.textContent = '扫码授权后自动登录并关闭，无需再点保存。'
      startQr()
    }
    saveBtn.onclick = async () => {
      const c = cookie.value.trim()
      if (!c) { msg.textContent = '请先粘贴 Cookie'; msg.hidden = false; return }
      saveBtn.disabled = true; saveBtn.textContent = '校验中…'
      try {
        const st = await api('/api/online/soda-auth', { method: 'POST', body: { cookie: c } })
        const v = st && st.verified
        onSuccess({ nickname: v && v.nickname, isVip: v && v.isVip }, 'Cookie 登录')
      } catch (e) {
        msg.textContent = 'Cookie 校验失败：' + e.message
        msg.hidden = false
        saveBtn.disabled = false; saveBtn.textContent = '校验并保存 Cookie'
      }
    }
    clearBtn.onclick = async () => {
      clearBtn.disabled = true
      try {
        await api('/api/online/soda-auth', { method: 'DELETE' })
        cookie.value = ''
        toast('已退出汽水登录')
        paintSodaEntry()
        paintStatus({ saved: false, verified: null, qr: { loggedIn: false } }, true)
      } finally { clearBtn.disabled = false }
    }
    status.textContent = '正在读取登录状态…'
    api('/api/online/soda-auth')
      .then((st) => { if (!closed) paintStatus(st, true) })
      .catch(() => { if (!closed) { status.textContent = '读取登录状态失败，可直接扫码。'; startQr() } })
  }
  routes.online = async () => {
    setActiveNav('online')
    const v = $('#view')
    // 顶部介绍横幅已删除（2026-09-15 主人：点开后不要介绍标签，直接显示内容）
    // 顶栏已经写着「在线音乐」，再挂一张标题+副标题的卡就是三层重复

    // 一行工具栏：左音源切换，右视图切换
    const tools = el('div', 'onl-tools')
    onlChips = el('div', 'chips')
    onlTabs = el('div', 'otabs')
    tools.appendChild(onlChips)
    tools.appendChild(onlTabs)
    v.appendChild(tools)

    onlArea = el('div', 'onl-area')
    v.appendChild(onlArea)
    window.__onlineArea = onlArea
    window.__onlineTabs = onlTabs

    api('/api/online/sources').then((d) => {
      if (d.sources && d.sources.length) onlineSourcesCache = d.sources
      renderChips(); renderTabs(); renderArea()
      const pend = window.__pendingRec
      if (pend) {
        window.__pendingRec = null
        ostate.source = pend.source
        ostate.type = pend.type
        renderChips(); renderTabs()
        openCollection(pend.source, pend.type, pend.item)
      }
    }).catch(() => { renderChips(); renderTabs(); renderArea() })
  }

  // ---------------- 下载中心（MVP） ----------------
  let dlState = {
    q: '', size: 20, list: [], perSource: [], loading: false, filter: '',
  }
  let dlSse = null, dlQueue = []
  let dlDir = { current: '', dirs: [], authed: [], userDir: '', autoAssigned: false }
  // 头部信息统一收敛到一行 meta（替代原 banner/目录条/容量卡/统计卡，原占视口 46%）
  let dlQuota = null
  let dlStatsCache = null
  let dlMetaLast = 0

  /** 队列区块统计（共 N 项 · N 下载中 · N 失败） */
  function paintDlBadge() {
    const box = document.getElementById('dl-qcount')
    if (!box) return
    const s = dlStatsCache
    if (!s) { box.textContent = ''; return }
    const bits = ['共 ' + (s.total || 0) + ' 项']
    if (s.downloading) bits.push(s.downloading + ' 下载中')
    if (s.failed) bits.push(s.failed + ' 失败')
    box.textContent = bits.join(' · ')
    box.className = 'dl-qcount' + (s.downloading ? ' busy' : '') + (s.failed ? ' has-bad' : '')
  }
  /**
   * 拉取队列统计 / 配额 / 下载目录。
   * 页头（#dl-meta）只显示**云盘空间容量**一项 —— 队列数量在「下载队列」标题上、
   * 下载目录放进容量条的 tooltip，别的信息不往页头堆。
   */
  async function refreshDlMeta() {
    dlMetaLast = Date.now()
    const box = document.getElementById('dl-meta')
    if (!box) return
    const [stats, quota, dir] = await Promise.all([
      api('/api/downloads/stats').catch(() => null),
      api('/api/quota').catch(() => null),
      api('/api/downloads/dir').catch(() => null),
    ])
    if (stats) dlStatsCache = stats
    if (dir) dlDir = { current: dir.current || '', dirs: dir.dirs || [], authed: dir.authed || [], userDir: dir.userDir || '', autoAssigned: !!dir.autoAssigned }
    dlQuota = quota
    box.innerHTML = ''
    if (quota && quota.effectiveGb) {
      const gb = 1024 * 1024 * 1024
      const used = (quota.usedBytes / gb).toFixed(2)
      const pct = Math.min(100, (quota.usedBytes / gb) / Math.max(quota.effectiveGb, 0.0001) * 100)
      const q = el('span', 'dm-quota')
      const bar = el('span', 'dm-q-bar')
      const fill = el('i')
      if (pct >= 90) fill.className = 'full'
      else if (pct >= 70) fill.className = 'warn'
      fill.style.width = pct.toFixed(1) + '%'
      bar.appendChild(fill)
      q.appendChild(bar)
      q.appendChild(el('span', 'dm-q-txt', used + ' / ' + quota.effectiveGb + ' GB'))
      const dirPath = dlDir.current || dlDir.userDir || ''
      q.title = '云盘空间 ' + used + ' / ' + quota.effectiveGb + ' GB'
        + (dirPath ? '\n下载保存到：' + dirPath + (dlDir.autoAssigned ? '（自动分配）' : '') : '')
        + (quota.note ? '\n' + quota.note : '')
      box.appendChild(q)
    } else {
      box.appendChild(el('span', 'dm-q-txt', '容量不可用'))
    }
    paintDlBadge()
  }

  const renderDlCenter = async (v) => {
    if (dlSse) { try { dlSse.close() } catch {} dlSse = null }
    v.innerHTML = ''
    // ---- 页头：标题 + 云盘空间容量（页头只有这一项信息） ----
    const head = el('div', 'page-head')
    head.appendChild(el('h2', 'page', '下载中心'))
    const metaBar = el('div', 'dl-head-quota'); metaBar.id = 'dl-meta'
    head.appendChild(metaBar)
    v.appendChild(head)

    // ---- 搜索框：平时一小条，点进来（focus）才展开 ----
    const hero = el('div', 'dl-hero')
    const bar = el('div', 'dl-hero-bar')
    const inp = el('input')
    inp.type = 'search'
    inp.placeholder = '搜索歌曲 / 歌手'
    inp.title = '一次搜索覆盖全部已启用平台；同一首歌自动合并成一行，可在曲目上切换下载源'
    inp.value = dlState.q
    inp.maxLength = 100
    const btn = el('button', 'btn primary dl-hero-btn', '搜索')
    bar.appendChild(inp); bar.appendChild(btn)
    hero.appendChild(bar)
    // 只在「所有在线源都被停用」时才出现的一行告警，平时不占位
    const tip = el('div', 'dl-hero-tip'); tip.id = 'dl-hero-tip'; tip.hidden = true
    hero.appendChild(tip)
    v.appendChild(hero)

    const res = el('div', 'dl-res'); res.id = 'dl-res'
    v.appendChild(res)

    // ---- 下载队列（常驻区块，不再是 Tab） ----
    const qsec = el('section', 'dl-qsec')
    const qhead = el('div', 'dl-qhead')
    qhead.appendChild(el('h3', 'dl-qtitle', '下载队列'))
    const qcount = el('span', 'dl-qcount'); qcount.id = 'dl-qcount'
    qhead.appendChild(qcount)
    qsec.appendChild(qhead)
    const area = el('div', 'dl-area'); qsec.appendChild(area)
    v.appendChild(qsec)

    function paintHeroTip() {
      // 平台清单这类说明不占版面：只在全部源被停用时提示一句
      const list = onlineSourcesCache || []
      const none = list.length > 0 && !list.some(s => s.enabled)
      tip.hidden = !none
      tip.textContent = none ? '全部在线源已在管理后台停用，请到「音源与代理」页开启' : ''
    }
    paintHeroTip()
    // 进页面时刷新在线源（init 快照不可靠）
    api('/api/online/sources').then(d => {
      if (d.sources && d.sources.length) { onlineSourcesCache = d.sources; paintHeroTip() }
    }).catch(() => {})

    const SRC_SHORT = { kw: '酷我', wy: '网易', mg: '咪咕', soda: '汽水' }
    const srcShort = (id) => SRC_SHORT[id] || srcName(id) || id
    let dlSearchSelected = new Set()   // 勾选的行 key（跨源合并不受影响）

    async function runDlSearch() {
      const q = inp.value.trim()
      if (!q) { toast('请输入关键词', true); inp.focus(); return }
      if (dlState.loading) return
      dlState.q = q; dlState.loading = true; dlState.list = []; dlState.perSource = []
      dlSearchSelected = new Set()
      res.innerHTML = ''
      res.appendChild(el('div', 'dl-loading', '正在搜索全部平台…'))
      try {
        const d = await api('/api/downloads/search?q=' + encodeURIComponent(q) + '&size=' + dlState.size)
        dlState.list = d.list || []
        dlState.perSource = d.perSource || []
        paintDlResults()
      } catch (e) {
        res.innerHTML = ''
        res.appendChild(el('div', 'dl-res-empty', '搜索失败：' + e.message))
      }
      dlState.loading = false
    }
    inp.onkeydown = (e) => { if (e.key === 'Enter') runDlSearch() }
    btn.onclick = runDlSearch

    function paintDlResults() {
      res.innerHTML = ''
      // 未搜索时不放任何说明文案：搜索框的 placeholder + tooltip 已经说清楚了
      if (!dlState.q) return
      const info = el('div', 'dl-res-info')
      info.appendChild(el('span', 'dl-res-q', '「' + dlState.q + '」'))
      info.appendChild(el('span', 'dl-res-n', dlState.list.length + ' 首'))
      const counts = (dlState.perSource || []).filter(x => x.count > 0).map(x => x.name + ' ' + x.count).join(' · ')
      if (counts) info.appendChild(el('span', 'dl-res-src', counts))
      const failed = (dlState.perSource || []).filter(x => x.error)
      if (failed.length) info.appendChild(el('span', 'dl-res-warn', '' + failed.map(f => f.name + ' 失败').join('、')))
      res.appendChild(info)
      if (!dlState.list.length) { res.appendChild(el('div', 'dl-res-empty', '没有找到匹配的歌曲，换个关键词试试')); return }

      const batchBar = el('div', 'dl-search-batch-bar')
      batchBar.innerHTML = `
        <label class="dl-sel-all" title="全选"><input type="checkbox" id="dl-search-check-all"><span>全选</span></label>
        <span class="dl-sel-count">已选 0 首</span>
        <span class="dl-batch-spacer"></span>
        <button class="btn primary mini" data-op="enqueue" disabled>⬇ 批量下载</button>
      `
      batchBar.addEventListener('click', (e) => { if (e.target.closest('[data-op]')) batchEnqueueSearch() })
      const checkAll = batchBar.querySelector('#dl-search-check-all')
      if (checkAll) checkAll.onchange = () => {
        if (checkAll.checked) { for (const t of dlState.list) dlSearchSelected.add(t.key) }
        else dlSearchSelected = new Set()
        paintDlResults()
      }
      res.appendChild(batchBar)

      const tbl = el('table', 'tracks dl-res-tbl')
      const thead = el('thead')
      // 勾选列走统一模板，全选框由本页自己提供（它另有一套批量勾选状态）
      thead.appendChild(trackHead(Object.assign({}, DL_TBL_OPTS, {
        onSelHead: (th) => {
          const cb = document.createElement('input')
          cb.type = 'checkbox'
          cb.title = '全选'
          cb.onchange = () => {
            if (cb.checked) { for (const t of dlState.list) dlSearchSelected.add(t.key) }
            else dlSearchSelected = new Set()
            paintDlResults()
          }
          th.appendChild(cb)
        },
      })))
      tbl.appendChild(thead)
      const tbody = el('tbody')
      for (const t of dlState.list) tbody.appendChild(dlRow(t))
      tbl.appendChild(tbody)
      res.appendChild(tbl)
      updateSearchBatchBar()
      const checkAllEl = panel => { /* noop 占位，保持结构清晰 */ }
      checkAllEl()
    }

    function updateSearchBatchBar() {
      const bar2 = document.querySelector('.dl-search-batch-bar')
      if (!bar2) return
      const count = dlSearchSelected.size
      bar2.querySelector('.dl-sel-count').textContent = '已选 ' + count + ' 首'
      const b = bar2.querySelector('[data-op="enqueue"]')
      if (b) b.disabled = count === 0
    }

    async function batchEnqueueSearch() {
      const items = dlState.list.filter(t => dlSearchSelected.has(t.key))
      if (!items.length) { toast('请先勾选要下载的曲目', true); return }
      const b0 = document.querySelector('.dl-search-batch-bar [data-op="enqueue"]')
      if (b0) { b0.disabled = true; b0.textContent = '加入中…' }
      try {
        const r = await api('/api/downloads/enqueue', {
          method: 'POST',
          body: { items: items.map(t => ({ source: t.source, id: t.id, name: t.name, singer: t.singer, intervalMs: t.intervalMs, pic: t.pic, album: t.album })) },
        })
        const okN = r.accepted || 0
        const failN = (r.reasons || []).length
        if (okN > 0) toast(`已加入 ${okN} 首到下载队列`)
        if (failN > 0) {
          const r0 = (r.reasons || [])[0]
          if (r0) toast(`${failN} 首入队失败：${r0.reason || ''}`, true)
        }
        if (!okN && !failN) toast('入队失败', true)
        dlSearchSelected = new Set()
        paintDlResults()
        refreshDlMeta()
      } catch (e) {
        toast(e.message, true)
        if (b0) { b0.disabled = false; b0.textContent = '⬇ 批量下载' }
      }
    }

    /** 单行：跨源合并后的歌曲，choices 多于一个时给出源切换下拉 */
    function dlRow(t) {
      const cells = {}
      const tdChk = el('td', 'sel-col')
      const chk = document.createElement('input'); chk.type = 'checkbox'; chk.title = '勾选下载'
      chk.checked = dlSearchSelected.has(t.key)
      chk.onchange = () => {
        if (chk.checked) dlSearchSelected.add(t.key); else dlSearchSelected.delete(t.key)
        updateSearchBatchBar()
        const allCb = document.querySelector('#dl-search-check-all')
        const thCb = res.querySelector('table.tracks thead input[type="checkbox"]')
        const allChecked = dlState.list.length > 0 && dlState.list.every(x => dlSearchSelected.has(x.key))
        if (allCb) allCb.checked = allChecked
        if (thCb) thCb.checked = allChecked
      }
      tdChk.appendChild(chk); cells.sel = tdChk

      const tdCov = el('td', 'cov')
      const paintCov = () => { tdCov.innerHTML = ''; tdCov.appendChild(picImg(t.pic, null, (t.name || '') + (t.singer || ''))) }
      paintCov(); cells.cov = tdCov

      const tdName = el('td')
      tdName.appendChild(el('div', 'dl-nm', t.name))
      const sub = el('div', 'dl-sub')
      sub.appendChild(el('span', 'dl-sg', t.singer || '未知歌手'))
      let tdAlbum = null, tdDur = null
      if (t.choices && t.choices.length > 1) {
        const sel = el('select', 'dl-src-sel')
        sel.title = '这首歌在 ' + t.choices.length + ' 个平台都有，可切换下载源'
        for (const c of t.choices) {
          const o = document.createElement('option')
          o.value = c.source; o.textContent = srcShort(c.source)
          sel.appendChild(o)
        }
        sel.value = t.source
        sel.onchange = () => {
          const c = (t.choices || []).find(x => x.source === sel.value)
          if (!c) return
          t.source = c.source; t.id = c.id; t.intervalMs = c.intervalMs
          if (c.pic && c.pic !== t.pic) { t.pic = c.pic; paintCov() }
          if (c.album) { t.album = c.album; if (tdAlbum) tdAlbum.textContent = c.album }
          if (tdDur) tdDur.textContent = fmtDur((t.intervalMs || 0) / 1000)
        }
        sub.appendChild(sel)
      } else if (t.source) {
        sub.appendChild(el('span', 'dl-src-tag', srcShort(t.source)))
      }
      tdName.appendChild(sub)
      cells.name = tdName

      tdAlbum = el('td', 'album-col ell', t.album || '—'); cells.album = tdAlbum
      tdDur = el('td', 'dur', fmtDur((t.intervalMs || 0) / 1000)); cells.dur = tdDur

      const tdAct = el('td', 'acts')
      const bAdd = el('button', 'btn primary mini', '⬇ 下载')
      bAdd.onclick = async () => {
        bAdd.disabled = true; bAdd.textContent = '加入中…'
        try {
          const r = await api('/api/downloads/enqueue', {
            method: 'POST',
            body: { items: [{ source: t.source, id: t.id, name: t.name, singer: t.singer, intervalMs: t.intervalMs, pic: t.pic, album: t.album }] },
          })
          const reasons = Array.isArray(r.reasons) ? r.reasons : []
          if (r.accepted > 0) {
            bAdd.textContent = '✓ 已加入'; bAdd.classList.remove('primary'); bAdd.classList.add('ghost')
            toast('已加入下载队列'); refreshDlMeta()
          } else if (reasons.length) {
            toast(reasons[0].reason || '入队失败', true)
            bAdd.disabled = false; bAdd.textContent = '⬇ 下载'
          } else {
            toast('入队失败', true)
            bAdd.disabled = false; bAdd.textContent = '⬇ 下载'
          }
        } catch (e) { toast(e.message, true); bAdd.disabled = false; bAdd.textContent = '⬇ 下载' }
      }
      tdAct.appendChild(bAdd); cells.acts = tdAct
      return trackRowEl(DL_TBL_OPTS, cells)
    }

    // ---- 队列 ----
    let dlSelected = new Set()  // 当前勾选的任务 id
    let lastBatchBar = null

    function renderQueue(box) {
      box.innerHTML = ''
      const chips = el('div', 'chips')
      const filters = [['', '全部'], ['downloading', '下载中'], ['pending', '等待中'], ['paused', '已暂停'], ['done', '已完成'], ['failed', '失败'], ['skipped', '已跳过']]
      for (const [k, label] of filters) {
        const c = el('button', 'chip' + (dlState.filter === k ? ' on' : ''), label)
        c.onclick = () => { dlState.filter = k; dlSelected = new Set(); loadQueue() }
        chips.appendChild(c)
      }
      box.appendChild(chips)
      const tools = el('div', 'dl-tools')
      const qInp = el('input'); qInp.type = 'search'; qInp.placeholder = '搜索下载任务（歌名/歌手）'; qInp.value = dlState.q || ''
      qInp.oninput = () => { dlState.q = qInp.value.trim().toLowerCase(); paintQueue(document.getElementById('dl-queue')) }
      const sortSel = el('select', 'set-select')
      ;[['added', '添加日期'], ['title', '标题'], ['artist', '歌手']].forEach(([val, label]) => { const o = el('option', null, label); o.value = val; if (val === (dlState.sort || 'added')) o.selected = true; sortSel.appendChild(o) })
      sortSel.onchange = () => { dlState.sort = sortSel.value; paintQueue(document.getElementById('dl-queue')) }
      const playAll = el('button', 'btn ghost mini', '▶ 全部播放已完成')
      playAll.onclick = () => {
        const done = dlQueue.filter(t => t.status === 'done' && t.source && t.rid)
        if (!done.length) { toast('暂无已完成且可播放的下载', true); return }
        player.play(done.map(t => ({ id: t.source + '_' + t.rid, kind: 'online', source: t.source, rid: t.rid, name: t.name, singer: t.singer, pic: t.pic, interval: t.duration })), 0)
      }
      const shuffleAll = el('button', 'btn ghost mini', '⇄ 随机播放已完成')
      shuffleAll.onclick = () => {
        const done = dlQueue.filter(t => t.status === 'done' && t.source && t.rid)
        if (!done.length) { toast('暂无已完成且可播放的下载', true); return }
        player.shufflePlay(done.map(t => ({ id: t.source + '_' + t.rid, kind: 'online', source: t.source, rid: t.rid, name: t.name, singer: t.singer, pic: t.pic, interval: t.duration })))
      }
      tools.appendChild(qInp); tools.appendChild(sortSel); tools.appendChild(playAll); tools.appendChild(shuffleAll)
      box.appendChild(tools)
      const bar = el('div', 'dl-batch-bar')
      bar.id = 'dl-batch-bar'
      bar.innerHTML = `
        <label class="dl-sel-all" title="全选当前筛选"><input type="checkbox" id="dl-check-all"><span>全选</span></label>
        <span class="dl-sel-count">已选 0 项</span>
        <span class="dl-batch-spacer"></span>
        <button class="btn ghost mini" data-op="pause" disabled>⏸ 批量暂停</button>
        <button class="btn ghost mini" data-op="resume" disabled>▶ 批量继续</button>
        <button class="btn ghost mini" data-op="retry" disabled>↻ 批量重试</button>
        <button class="btn ghost mini" data-op="remove" disabled>✕ 批量移除</button>
        <button class="btn ghost mini danger" data-op="delete-file" disabled>文件进回收站</button>
      `
      bar.style.display = 'none'
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-op]')
        if (b) batchOperate(b.dataset.op)
      })
      const checkAll = bar.querySelector('#dl-check-all')
      if (checkAll) checkAll.onchange = () => {
        if (checkAll.checked) {
          for (const t of dlQueue) dlSelected.add(t.id)
        } else dlSelected = new Set()
        paintQueue(document.getElementById('dl-queue'))
      }
      lastBatchBar = bar
      box.appendChild(bar)
      const qbox = el('div', 'dl-queue-box'); qbox.id = 'dl-queue'
      box.appendChild(qbox)
      loadQueue()
    }
    async function loadQueue() {
      try {
        const url = '/api/downloads/tasks' + (dlState.filter ? '?status=' + encodeURIComponent(dlState.filter) : '')
        const d = await api(url)
        dlQueue = d.tasks || []
        // 清理已不存在或下载中的选择
        const valid = new Set(dlQueue.map(t => t.id))
        for (const id of Array.from(dlSelected)) if (!valid.has(id)) dlSelected.delete(id)
        paintQueue(document.getElementById('dl-queue'))
      } catch (e) { toast(e.message, true) }
    }
    function paintQueue(box) {
      if (!box) return
      // 更新批量工具条状态
      if (lastBatchBar) {
        lastBatchBar.style.display = dlQueue.length ? 'flex' : 'none'
        const cnt = dlSelected.size
        const cntEl = lastBatchBar.querySelector('.dl-sel-count')
        if (cntEl) cntEl.textContent = '已选 ' + cnt + ' 项'
        lastBatchBar.querySelectorAll('[data-op]').forEach(b => { b.disabled = cnt === 0 })
        const checkAll = lastBatchBar.querySelector('#dl-check-all')
        if (checkAll) {
          const eligible = dlQueue
          checkAll.checked = eligible.length > 0 && eligible.every(t => dlSelected.has(t.id))
          checkAll.indeterminate = cnt > 0 && !checkAll.checked
        }
      }
      box.innerHTML = ''
      if (!dlQueue.length) { box.appendChild(el('p', 'hint', '暂无下载任务。在上方搜索并加入歌曲。')); return }
      let shown = dlQueue.slice()
      if (dlState.q) shown = shown.filter(t => ((t.name || '') + ' ' + (t.singer || '')).toLowerCase().includes(dlState.q))
      if (dlState.sort === 'title') shown.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh'))
      else if (dlState.sort === 'artist') shown.sort((a, b) => String(a.singer || '').localeCompare(String(b.singer || ''), 'zh'))
      if (!shown.length) { box.appendChild(el('p', 'hint', '没有匹配的下载任务。')); return }
      for (const t of shown) {
        const row = el('div', 'dl-task ' + t.status)
        // 多选列（下载中禁止选择）
        const chkWrap = el('label', 'dl-check-wrap')
        const chk = el('input', 'dl-check')
        chk.type = 'checkbox'
        chk.checked = dlSelected.has(t.id)
        chk.disabled = false
        chk.onchange = () => {
          if (chk.checked) dlSelected.add(t.id); else dlSelected.delete(t.id)
          paintQueue(document.getElementById('dl-queue'))
        }
        chkWrap.appendChild(chk); row.appendChild(chkWrap)
        const cov = el('div', 'dl-cov')
        const im = el('img'); im.loading = 'lazy'
        im.replaceWith(picImg(t.pic, null, t.name || ''))
        cov.appendChild(im); row.appendChild(cov)
        const main = el('div', 'dl-main')
        const title = el('div', 'dl-title')
        title.appendChild(el('span', null, t.name || '未命名'))
        title.appendChild(el('span', 'dl-singer', ' - ' + (t.singer || '未知')))
        main.appendChild(title)
        const pct = t.totalBytes > 0 ? Math.min(100, Math.round(t.bytes / t.totalBytes * 100)) : (t.size > 0 ? Math.min(100, Math.round(t.bytes / t.size * 100)) : (t.status === 'downloading' ? 30 : (t.status === 'done' ? 100 : 0)))
        const bar = el('div', 'dl-bar')
        const fill = el('div', 'dl-fill'); fill.style.width = pct + '%'
        bar.appendChild(fill); main.appendChild(bar)
        const statusText = {
          pending: '⏳ 等待中' + (t.bytes > 0 ? ' · 已下 ' + fmtBytes(t.bytes) + '，将断点续传' : ''),
          downloading: '⬇ 下载中 ' + pct + '% · ' + fmtBytes(t.bytes) + (t.totalBytes ? ' / ' + fmtBytes(t.totalBytes) : ''),
          paused: '⏸ 已暂停 · 已下 ' + fmtBytes(t.bytes) + (t.totalBytes ? ' / ' + fmtBytes(t.totalBytes) : '') + '，继续时断点续传',
          done: '✓ 已完成 · ' + fmtBytes(t.size) + (t.error ? ' · ' + t.error : ''),
          failed: '✗ 失败' + (t.error ? '：' + t.error : '') + (t.bytes > 0 ? '（已保留断点 ' + fmtBytes(t.bytes) + '，重试续传）' : ''),
          skipped: '⤼ 已跳过' + (t.error ? '：' + t.error : ''),
        }[t.status] || ''
        main.appendChild(el('div', 'dl-status ' + t.status, statusText))
        row.appendChild(main)
        const acts = el('div', 'dl-acts')
        if (t.status === 'downloading' || t.status === 'pending') {
          const bPause = el('button', 'btn ghost mini', '⏸ 暂停')
          bPause.onclick = () => pauseDl(t.id)
          acts.appendChild(bPause)
        }
        if (t.status === 'paused') {
          const bResume = el('button', 'btn ghost mini', '▶ 继续')
          bResume.onclick = () => resumeDl(t.id)
          acts.appendChild(bResume)
        }
        if (t.status === 'failed' || t.status === 'skipped') {
          const bRetry = el('button', 'btn ghost mini', '↻ 重试')
          bRetry.onclick = () => retryDl(t.id)
          acts.appendChild(bRetry)
        }
        if (t.status === 'done') {
          const bPlay = el('button', 'btn ghost mini', '▶ 播放')
          bPlay.onclick = () => player.play([{
            id: t.source + '_' + t.rid, kind: 'online', source: t.source, rid: t.rid,
            name: t.name, singer: t.singer, pic: t.pic, interval: t.duration,
          }], 0)
          acts.appendChild(bPlay)
        }
        const bDel = el('button', 'btn ghost mini dl-del', '删除')
        bDel.onclick = () => delDl(t.id)
        acts.appendChild(bDel); row.appendChild(acts)
        box.appendChild(row)
      }
    }
    async function pauseDl(id) {
      try { await api('/api/downloads/pause', { method: 'POST', body: { id } }); toast('已暂停，断点已保留'); setTimeout(loadQueue, 400) }
      catch (e) { toast(e.message, true) }
    }
    async function resumeDl(id) {
      try { await api('/api/downloads/resume', { method: 'POST', body: { id } }); toast('继续下载（断点续传）'); loadQueue() }
      catch (e) { toast(e.message, true) }
    }
    async function retryDl(id) {
      try { await api('/api/downloads/retry', { method: 'POST', body: { id } }); toast('已加入重试'); loadQueue() }
      catch (e) { toast(e.message, true) }
    }
    async function delDl(id) {
      try { await api('/api/downloads/remove', { method: 'POST', body: { id } }); dlSelected.delete(id); loadQueue() }
      catch (e) { toast(e.message, true) }
    }
    async function batchOperate(op) {
      const ids = Array.from(dlSelected)
      if (!ids.length) return
      const labelMap = { remove: '移除', retry: '重试', 'delete-file': '文件进回收站', pause: '暂停', resume: '继续' }
      const confirmText = op === 'delete-file'
        ? `确认把已选 ${ids.length} 个已完成任务的文件移入回收站？可在回收站恢复。`
        : `确认对已选 ${ids.length} 个任务执行「${labelMap[op]}」？`
      if (!(await confirm2('批量操作', confirmText))) return
      try {
        const r = await api('/api/downloads/batch', { method: 'POST', body: { ids, op } })
        const okN = r.ok || 0
        const skipN = r.skipped || 0
        const note = op === 'delete-file' && r.deletedFiles?.length
          ? `，进回收站 ${r.deletedFiles.length} 个` : ''
        toast(`处理 ${okN} 项${skipN ? '，跳过 ' + skipN + ' 项' : ''}${note}`)
        dlSelected = new Set()
        loadQueue()
      } catch (e) { toast(e.message, true) }
    }

    // ---- 歌单导入 ----
    renderQueue(area); paintDlResults(); refreshDlMeta()

    // SSE（指数退避重连）
    let dlSseRetry = 0
    const dlSseMaxRetry = 5
    function connectDlSse() {
      try {
        const token = localStorage.getItem('gusi-web-token') || ''
        dlSse = new EventSource(BASE + '/web/api/downloads/events' + (token ? '?k=' + encodeURIComponent(token) : ''))
        dlSseRetry = 0
        dlSse.addEventListener('task', (ev) => {
          let t; try { t = JSON.parse(ev.data) } catch { return }
          if (document.getElementById('dl-queue')) {
            const idx = dlQueue.findIndex(x => x.id === t.id)
            if (idx >= 0) dlQueue[idx] = t
            else dlQueue.unshift(t)
            paintQueue(document.getElementById('dl-queue'))
          }
          // 任意 tab 下都刷新顶部统计（节流 2s：进度事件很密集）
          if (Date.now() - dlMetaLast > 2000) refreshDlMeta()
        })
        dlSse.onerror = () => {
          dlSse.close()
          dlSseRetry++
          if (dlSseRetry <= dlSseMaxRetry) {
            const delay = Math.min(30000, 1000 * Math.pow(2, dlSseRetry))
            setTimeout(connectDlSse, delay)
          }
        }
      } catch {}
    }
    connectDlSse()
  }

  routes.downloads = async () => {
    setActiveNav('downloads')
    await renderDlCenter($('#view'))
  }

  // ---------------- 设置 ----------------
  // 回收站：软删除的文件都在这，可恢复（搬回原路径并重扫）或彻底删除（不可恢复）
  routes.trash = async () => {
    setActiveNav('trash')
    const v = $('#view')
    v.appendChild(el('h2', 'page', '回收站'))
    v.appendChild(el('p', 'trash-hint', '在「全部歌曲」删除的歌曲会先移到这里，可随时恢复；彻底删除后无法找回。'))

    const box = el('div', 'trash-box')
    v.appendChild(box)
    const sel = new Set()
    let rows = []
    let items = []

    const fmtSize = (n) => {
      if (!n || n < 0) return '0 B'
      if (n < 1024) return n + ' B'
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
      if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
      return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB'
    }
    const fmtTime = (ts) => {
      if (!ts) return '-'
      const d = new Date(ts)
      const p2 = (n) => String(n).padStart(2, '0')
      return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes())
    }

    const selAll = el('input')
    selAll.type = 'checkbox'
    const cnt = el('span', 'trash-count', '')
    const bRes = el('button', 'btn', '↩ 恢复选中')
    const bPurge = el('button', 'btn danger', '✕ 彻底删除选中')
    const bClear = el('button', 'btn ghost', '清空回收站')

    function sync() {
      for (const r of rows) r.cb.checked = sel.has(r.relPath)
      selAll.checked = items.length > 0 && sel.size === items.length
      const bytes = items.reduce((s, x) => s + (x.size || 0), 0)
      cnt.textContent = items.length
        ? '共 ' + items.length + ' 个文件 · ' + fmtSize(bytes) + (sel.size ? ' · 已选 ' + sel.size : '')
        : '回收站是空的'
      bRes.disabled = !sel.size
      bPurge.disabled = !sel.size
      bClear.disabled = !items.length
    }

    async function load() {
      let d
      try { d = await api('/api/trash') } catch (e) {
        box.innerHTML = ''
        box.appendChild(el('div', 'empty', '加载失败：' + e.message))
        return
      }
      items = (d && d.list) || []
      // 已被外部清理的条目要从选中集合摘掉，否则会去恢复/删除一个幽灵路径
      const alive = new Set(items.map(x => x.relPath))
      for (const p2 of [...sel]) if (!alive.has(p2)) sel.delete(p2)

      box.innerHTML = ''
      rows = []
      const bar = el('div', 'trash-bar')
      const allWrap = el('label', 'trash-selall')
      allWrap.appendChild(selAll)
      allWrap.appendChild(document.createTextNode('全选'))
      allWrap.hidden = !items.length
      bar.appendChild(bRes)
      bar.appendChild(bPurge)
      bar.appendChild(bClear)
      bar.appendChild(cnt)
      box.appendChild(bar)
      if (!items.length) {
        box.appendChild(el('div', 'empty', '回收站是空的。删除歌曲后可以在这里找回。'))
        sync()
        return
      }
      bar.insertBefore(allWrap, bar.firstChild)

      const tbl = el('table', 'trash-tbl')
      const thead = el('thead')
      const htr = el('tr')
      htr.appendChild(el('th', 't-sel', ''))
      htr.appendChild(el('th', null, '歌曲'))
      htr.appendChild(el('th', 't-artist', '歌手'))
      htr.appendChild(el('th', 't-album', '专辑'))
      htr.appendChild(el('th', 't-size', '大小'))
      htr.appendChild(el('th', 't-time', '文件时间'))
      htr.appendChild(el('th', 't-acts', '操作'))
      thead.appendChild(htr)
      tbl.appendChild(thead)
      const tbody = el('tbody')
      for (const it of items) {
        const tr = el('tr')
        const tdSel = el('td', 't-sel')
        const cb = el('input')
        cb.type = 'checkbox'
        cb.onchange = () => { if (cb.checked) sel.add(it.relPath); else sel.delete(it.relPath); sync() }
        tdSel.appendChild(cb)
        tr.appendChild(tdSel)
        const tdName = el('td', 't-name', it.name || it.relPath)
        tdName.title = it.relPath
        tr.appendChild(tdName)
        tr.appendChild(el('td', 't-artist', it.singer || '-'))
        tr.appendChild(el('td', 't-album', it.album || '-'))
        tr.appendChild(el('td', 't-size', fmtSize(it.size || 0)))
        tr.appendChild(el('td', 't-time', fmtTime(it.mtime)))
        const tdActs = el('td', 't-acts')
        const bR = el('button', 'btn', '恢复')
        bR.onclick = async () => {
          bR.disabled = true
          try {
            const r = await api('/api/trash/restore', { method: 'POST', body: { paths: [it.relPath] } })
            if (r.ok) { toast('已恢复「' + it.name + '」，曲库正在重新扫描'); sel.delete(it.relPath); await load() }
            else { toast('恢复失败：' + ((r.failed && r.failed[0] && r.failed[0].reason) || '未知原因'), true); bR.disabled = false }
          } catch (e) { toast('恢复失败：' + e.message, true); bR.disabled = false }
        }
        const bD = el('button', 'btn danger', '删除')
        bD.onclick = async () => {
          if (!await confirm2('彻底删除', '将永久删除「' + it.name + '」，无法恢复。确定继续？')) return
          bD.disabled = true
          try {
            const r = await api('/api/trash/purge', { method: 'POST', body: { paths: [it.relPath] } })
            sel.delete(it.relPath)
            if (r.ok) toast('已彻底删除')
            await load()
          } catch (e) { toast('删除失败：' + e.message, true); bD.disabled = false }
        }
        tdActs.appendChild(bR)
        tdActs.appendChild(bD)
        tr.appendChild(tdActs)
        tbody.appendChild(tr)
        rows.push({ relPath: it.relPath, cb })
      }
      tbl.appendChild(tbody)
      box.appendChild(tbl)
      sync()
    }

    selAll.onchange = () => {
      sel.clear()
      if (selAll.checked) for (const x of items) sel.add(x.relPath)
      sync()
    }
    bRes.onclick = async () => {
      const paths = [...sel]
      if (!paths.length) return
      bRes.disabled = true
      try {
        const r = await api('/api/trash/restore', { method: 'POST', body: { paths } })
        const bad = (r.failed && r.failed.length) || 0
        toast('已恢复 ' + r.ok + ' 个文件，曲库正在重新扫描' + (bad ? '（' + bad + ' 个失败）' : ''), r.ok === 0)
        sel.clear()
        await load()
      } catch (e) { toast('恢复失败：' + e.message, true); sync() }
    }
    bPurge.onclick = async () => {
      const paths = [...sel]
      if (!paths.length) return
      if (!await confirm2('彻底删除', '将永久删除选中的 ' + paths.length + ' 个文件，无法恢复。确定继续？')) return
      bPurge.disabled = true
      try {
        const r = await api('/api/trash/purge', { method: 'POST', body: { paths } })
        sel.clear()
        toast('已彻底删除 ' + r.ok + ' 个文件')
        await load()
      } catch (e) { toast('删除失败：' + e.message, true); sync() }
    }
    bClear.onclick = async () => {
      if (!items.length) return
      if (!await confirm2('清空回收站', '将永久删除回收站里的 ' + items.length + ' 个文件，无法恢复。确定继续？')) return
      bClear.disabled = true
      try {
        const r = await api('/api/trash/purge', { method: 'POST', body: { paths: ['*'] } })
        sel.clear()
        toast('已清空回收站（' + r.ok + ' 个文件）')
        await load()
      } catch (e) { toast('清空失败：' + e.message, true); sync() }
    }

    await load()
  }

  // ---------------- FM 电台（汽水「听歌模式」频道 → 酷我内容池 → 自动续播） ----------------
  // 频道来自汽水 /luna/pc/feed/mode（45 个听歌模式，服务端实时拉取并缓存 1h，该接口仍正常）；
  // 频道的曲目由服务端按「频道名 + 配方词」从酷我歌单/搜索合成（2026-12-18 起：汽水 search 接口
  // 已变更、建池恒为空，改用免登录可用的酷我源），返回的曲目自带 source='kw'，播放链路直接兼容。
  let fmChannelsCache = []

  async function loadFmChannels(force) {
    if (fmChannelsCache.length && !force) return fmChannelsCache
    const d = await api('/api/fm/modes')
    fmChannelsCache = Array.isArray(d.list) ? d.list : []
    return fmChannelsCache
  }

  let fmRequest = 0

  /** 开台：拉首批曲目交给播放器（FM 语义：顺序播放、队列见底自动续、按频道变速） */
  async function startFm(key, opts) {
    const o = opts || {}
    const request = ++fmRequest
    const previous = player.cur
    try {
      if (!o.silent) toast('正在接入频道…')
      const d = await api('/api/fm/next?key=' + encodeURIComponent(key) + '&limit=20')
      if (request !== fmRequest || (o.silent && player.cur !== previous)) return
      const rows = asOnlineRows(d.list).filter(r => r.source === 'soda') // FM 汽水单源
      if (!rows.length) { if (!o.silent) toast('该频道暂时取不到可播放曲目', true); return }
      player.playFm({ key: d.key, name: d.name, rate: d.playbackRate || 1, poolSize: d.poolSize }, rows)
      localStorage.setItem('gusi-fm-key', d.key)
      localStorage.setItem('gusi-fm-name', d.name)
      if (!o.silent) toast('FM 已开台 · ' + d.name + '（池 ' + d.poolSize + ' 首' + ((d.playbackRate || 1) !== 1 ? ' · ' + d.playbackRate + ' 倍速' : '') + '）')
    } catch (e) {
      if (!o.silent) toast('开台失败：' + (e.message || e), true)
    }
  }

  /**
   * 频道卡 = 纯文字（主人 2026-09-15 决定去掉头像）。
   * 上游 feed/mode 确实给了 pic，但那是**近纯白图**：实测 300×300、最暗像素 253/255、
   * 约 2.1KB —— 原始 PNG 带透明通道，被 `~tplv-…resize:300:300.jpg` 这条图片处理参数
   * 压成了白底，深色卡片上就是一块白方块（不是代理挂了、也不是 CORS，直连上游同样是白的）。
   * 所以这里不渲染头像；哪天觉得卡片太素，先换内容源，别把 pic 加回来。
   */
  const FM_FEATURED_KEYS = ['fresh', 'fm', 'familiar']
  function fmCard(ch, opts) {
    const c = el('div', opts && opts.feat ? 'fm-card fm-feat' : 'fm-card')
    c.dataset.key = ch.key
    c.appendChild(el('div', 'fm-nm', ch.name))
    c.appendChild(el('div', 'fm-ds', ch.desc || ''))
    if (ch.playbackRate && ch.playbackRate !== 1) c.appendChild(el('span', 'fm-tag', ch.playbackRate + '× 慢放'))
    c.onclick = () => { startFm(ch.key) }
    return c
  }

  /** 频道卡「播放中」标记（开台/换台后调用；页面不在 #/fm 时自然无操作） */
  function paintFmCurrent() {
    const cur = player.fm ? player.fm.key : ''
    document.querySelectorAll('.fm-card').forEach((c) => {
      const on = !!cur && c.dataset.key === cur
      c.classList.toggle('on', on)
      const badge = c.querySelector('.fm-playing')
      if (on && !badge) c.insertBefore(el('span', 'fm-playing', '播放中'), c.firstChild)
      if (!on && badge) badge.remove()
    })
  }

  /** 打开网页/APP 自动开台：优先接着上次的 FM 队列（含播放位置），否则重开上次频道 */
  function maybeFmAutoplay() {
    if (!player.audio.paused) return
    if (player.fm && player.queue.length) { player.start(); return }
    const key = localStorage.getItem('gusi-fm-key') || 'scene_mode_chill'
    void startFm(key, { silent: true })
  }

  routes.fm = async () => {
    setActiveNav('fm')
    const v = $('#view')
    const grid = el('div', 'fm-grid')
    v.appendChild(grid)
    grid.appendChild(el('div', 'fm-loading', '正在拉取 FM 频道…'))
    try {
      const list = await loadFmChannels()
      grid.innerHTML = ''
      if (!list.length) {
        grid.appendChild(el('div', 'fm-empty', '未取到频道'))
        return
      }
      // 新鲜/熟悉/推荐三个「听歌模式」放大置顶成一行大卡（fm-feature-grid），
      // 其余场景频道维持 144×96 原网格，整体重排为「上大下小」两段。
      const featured = list.filter((ch) => FM_FEATURED_KEYS.indexOf(ch.key) >= 0)
      const rest = list.filter((ch) => FM_FEATURED_KEYS.indexOf(ch.key) < 0)
      if (featured.length) {
        const featGrid = el('div', 'fm-feature-grid')
        for (const ch of featured) featGrid.appendChild(fmCard(ch, { feat: true }))
        v.insertBefore(featGrid, grid)
      }
      for (const ch of rest) grid.appendChild(fmCard(ch))
      paintFmCurrent()
    } catch (e) {
      grid.innerHTML = ''
      grid.appendChild(el('div', 'fm-empty', '频道拉取失败：' + (e.message || e)))
    }
  }

  // ---------------- 快捷键（设置页与 ? 速查弹层共用同一份数据，压缩为 1~2 行速查条） ----------------
  const SHORTCUT_HINTS = [
    { label: '播放/暂停', keys: [['Space', ['Space']]] },
    { label: '下一首', keys: [['N', ['KeyN']]] },
    { label: '上一首', keys: [['P', ['KeyP']]] },
    { label: '模式', keys: [['S', ['KeyS']]] },
    { label: '快退/快进', keys: [['← / →', ['ArrowLeft', 'ArrowRight']]] },
    { label: '音量', keys: [['↑ / ↓', ['ArrowUp', 'ArrowDown']]] },
    { label: '静音', keys: [['M', ['KeyM']]] },
    { label: '歌词', keys: [['L', ['KeyL']]] },
    { label: '队列', keys: [['Q', ['KeyQ']]] },
    { label: '下载', keys: [['D', ['KeyD']]] },
    { label: '快捷键', keys: [['?', ['Slash']]] },
    { label: '关闭', keys: [['Esc', ['Escape']]] },
  ]

  function renderKeycaps(keys) {
    const wrap = el('span', 'kb-keys')
    keys.forEach(([label, codes], i) => {
      if (i) wrap.appendChild(el('span', 'kb-plus', '+'))
      const cap = el('kbd', 'keycap', label)
      cap.dataset.codes = codes.join(' ')
      wrap.appendChild(cap)
    })
    return wrap
  }

  // 一条自适应换行的速查条：桌面端 1~2 行说明全部快捷键，不再用分组大卡片
  function renderShortcutBar() {
    const bar = el('div', 'kb-line')
    for (const it of SHORTCUT_HINTS) {
      const hint = el('span', 'kb-hint')
      hint.appendChild(renderKeycaps(it.keys))
      hint.appendChild(el('span', 'kb-hint-t', it.label))
      bar.appendChild(hint)
    }
    return bar
  }

  // 真实按键按下时，页面里的键帽同步“陷下去”（设置页与 ? 弹层都生效）
  function flashKeycaps(e) {
    if (e.repeat || !e.code) return
    document.querySelectorAll('.kb-line .keycap[data-codes]').forEach((cap) => {
      if ((cap.dataset.codes || '').split(' ').indexOf(e.code) < 0) return
      cap.classList.add('pressed')
      clearTimeout(cap._pt)
      cap._pt = setTimeout(() => cap.classList.remove('pressed'), 180)
    })
  }

  // ---------------- 曲库治理 + 下载设置（第十二轮，LenoMusic 吸收批次二） ----------------
  // 查重报告/清理/升级与模板设置都在服务端真生效；删除类只进回收站（可恢复）。
  function paintGovernance(v) {
    const sec = el('section', 'set-section gov-sec')
    sec.appendChild(el('h3', 'set-sec-h', '曲库治理'))
    sec.appendChild(el('p', 'set-hint', '扫描重复歌曲（歌名+歌手归一，Live 等版本不合并）并按音质分档：Hi-Res / 无损 / 320K / 160K / 低码率。清理只把低音质副本移入回收站，可随时恢复；一键升级全源搜索更高音质，实测更高才替换，旧文件进回收站。'))
    const btns = el('div', 'gov-btns')
    const scanBtn = el('button', 'btn primary', '扫描查重报告')
    const cleanBtn = el('button', 'btn danger', '清理已选副本（进回收站）')
    cleanBtn.disabled = true
    btns.appendChild(scanBtn); btns.appendChild(cleanBtn)
    sec.appendChild(btns)
    const box = el('div', 'gov-box')
    box.appendChild(el('p', 'hint', '尚未扫描。报告只读，不会动任何文件。'))
    sec.appendChild(box)
    v.appendChild(sec)
    let report = null
    const selected = new Set()

    function refreshCleanBtn() {
      cleanBtn.disabled = selected.size === 0
      cleanBtn.textContent = selected.size ? `清理已选 ${selected.size} 个副本（进回收站）` : '清理已选副本（进回收站）'
    }
    async function doClean(ids) {
      if (!ids.length) return
      const bytes = report ? report.groups.flatMap(g => g.items).filter(i => ids.includes(i.id)).reduce((s2, i) => s2 + i.size, 0) : 0
      if (!await confirm2('清理重复副本', `将把 ${ids.length} 个低音质副本（共 ${fmtBytes(bytes)}）移入回收站，保留每组最高音质一份。回收站里可恢复。`)) return
      if (!await confirm2('再次确认', '确认移入回收站？保留项不会被动，副本可在「回收站」恢复。')) return
      try {
        const r = await api('/api/library/dedup-clean', { method: 'POST', body: { ids, confirm: true } })
        toast(`已移入回收站 ${r.removed} 个副本` + (r.refused && r.refused.length ? `，拒绝 ${r.refused.length} 个（保留项/非重复）` : ''))
        await loadReport()
      } catch (e) { toast(e.message, true) }
    }
    async function doUpgrade(item, btn) {
      btn.disabled = true
      btn.textContent = '升级中…'
      try {
        const r = await api('/api/library/upgrade', { method: 'POST', body: { id: item.id } })
        const jobId = r.job.id
        for (let i = 0; i < 90; i++) {
          await new Promise(res => setTimeout(res, 2000))
          const s2 = await api('/api/library/upgrade?job=' + encodeURIComponent(jobId))
          if (s2.job.status !== 'running') {
            toast(s2.job.message, s2.job.status === 'failed')
            if (s2.job.result === 'upgraded') await loadReport()
            break
          }
          btn.textContent = '升级中… ' + s2.job.message
        }
      } catch (e) { toast(e.message, true) }
      btn.disabled = false
      btn.textContent = '一键升级'
    }
    function itemRow(item, group) {
      const row = el('div', 'gov-item' + (item.keep ? ' keep' : ''))
      if (group && !item.keep) {
        const ck = el('input', 'gov-ck')
        ck.type = 'checkbox'
        ck.checked = selected.has(item.id)
        ck.onchange = () => { ck.checked ? selected.add(item.id) : selected.delete(item.id); refreshCleanBtn() }
        row.appendChild(ck)
      } else {
        row.appendChild(el('span', 'gov-ck-spacer'))
      }
      const badge = el('span', 'gov-badge rank' + item.rank, (item.keep && group ? '保留 · ' : '') + item.quality)
      row.appendChild(badge)
      const main = el('div', 'gov-main')
      main.appendChild(el('div', 'gov-title', item.name + ' - ' + (item.singer || '未知歌手')))
      main.appendChild(el('div', 'gov-sub', item.relPath + ' · ' + fmtBytes(item.size) + (item.interval ? ' · ' + item.interval : '')))
      row.appendChild(main)
      if (item.rank >= 1 && item.rank <= 2) {
        const up = el('button', 'btn ghost mini', '一键升级')
        up.onclick = () => doUpgrade(item, up)
        row.appendChild(up)
      }
      return row
    }
    async function loadReport() {
      box.innerHTML = ''
      box.appendChild(el('p', 'hint', '正在扫描曲库索引…'))
      try {
        report = await api('/api/library/dedup-report')
      } catch (e) {
        box.innerHTML = ''
        box.appendChild(el('p', 'hint', '扫描失败：' + e.message))
        return
      }
      selected.clear()
      for (const g of report.groups) for (const i of g.items) if (!i.keep) selected.add(i.id)
      refreshCleanBtn()
      box.innerHTML = ''
      const sum = el('div', 'gov-summary')
      sum.textContent = `曲库 ${report.total} 首 · 重复组 ${report.groupCount} 组 · 冗余副本 ${report.duplicateFiles} 个（${fmtBytes(report.redundantBytes)}）· 低音质 ${report.lowQualityCount} 首`
      box.appendChild(sum)
      if (!report.groups.length) box.appendChild(el('p', 'hint', '没有发现重复歌曲。'))
      for (const g of report.groups) {
        const card = el('div', 'gov-group')
        const head = el('div', 'gov-group-head')
        head.appendChild(el('b', null, g.name + ' - ' + (g.singer || '未知歌手')))
        head.appendChild(el('span', 'gov-sub', g.items.length + ' 个文件 · 冗余 ' + fmtBytes(g.redundantBytes)))
        const keepBtn = el('button', 'btn ghost mini', '保留最高音质，其余进回收站')
        keepBtn.onclick = () => doClean(g.items.filter(i => !i.keep).map(i => i.id))
        head.appendChild(keepBtn)
        card.appendChild(head)
        for (const item of g.items) card.appendChild(itemRow(item, g))
        box.appendChild(card)
      }
      if (report.lowQuality.length) {
        box.appendChild(el('h4', 'gov-h', '低音质（可尝试一键升级）'))
        for (const item of report.lowQuality) box.appendChild(itemRow(item, null))
      }
    }
    scanBtn.onclick = loadReport
    cleanBtn.onclick = () => doClean([...selected])
  }

  const TPL_PREVIEW_CTX = { title: '晴天', artist: '周杰伦', artists: '周杰伦', album: '叶惠美', year: '2003', platform: '酷我音乐', source: 'kw', quality: 'MP3', playlist: '我的歌单', track: '3', ext: 'mp3' }
  function tplPreview(pathTpl, nameTpl) {
    const san = (s2) => s2.replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').trim().replace(/\.+$/, '')
    const render = (tpl) => tpl.replace(/\{([^{}]*)\}/g, (_m, raw) => {
      const [name, width] = raw.split(':')
      let val = TPL_PREVIEW_CTX[name.trim()] || ''
      const w = parseInt((width || '').trim(), 10)
      if (w > 0 && /^\d+$/.test(val)) val = val.padStart(w, '0')
      return val
    })
    const dirs = pathTpl ? pathTpl.replace(/\\/g, '/').split('/').map(p2 => san(render(p2.trim()))).filter(x => x && x !== '.' && x !== '..').slice(0, 6) : []
    let name = san(render(nameTpl).replace(/\[\s*\]|\(\s*\)|（\s*）|【\s*】/g, '')).replace(/ {2,}/g, ' ').trim() || TPL_PREVIEW_CTX.title
    return [...dirs, name + '.' + TPL_PREVIEW_CTX.ext].join('/')
  }

  async function paintAlbumsInto(area) {
    const d = await api('/api/albums?size=200')
    if (!d.albums.length) return area.appendChild(el('div', 'empty', '暂无专辑'))
    const grid = el('div', 'grid')
    for (const a of d.albums) {
      const c = el('div', 'card')
      const cover = coverImg(a.coverTrackId ? { id: a.coverTrackId, hasCover: true } : null, 'cover', (a.singer || '') + (a.name || ''))
      c.appendChild(cover)
      c.appendChild(el('div', 't', a.name))
      c.appendChild(el('div', 's', a.singer + ' · ' + a.count + ' 首'))
      const fab = el('button', 'play-fab')
      fab.innerHTML = SVG.play
      fab.onclick = async (e) => {
        e.stopPropagation()
        const t = await api('/api/album?singer=' + encodeURIComponent(a.singer) + '&album=' + encodeURIComponent(a.name))
        player.play(t.tracks, 0)
      }
      c.appendChild(fab)
      c.onclick = () => { location.hash = '#/album?singer=' + encodeURIComponent(a.singer) + '&album=' + encodeURIComponent(a.name) }
      grid.appendChild(c)
    }
    area.appendChild(grid)
  }

  // 第十四轮：导入只一个框兼容所有平台——自动识别分享链接/文案/Spotify/
  // CSV·M3U·TXT 清单文本，统一走打分确认 → 建歌单/入下载。不允许上传文件。
  function paintImportInto(area) {
    const bar = el('div', 'dl-search-bar with-textarea')
    const ta = el('textarea', 'li-text import-one')
    ta.placeholder = '粘贴任意平台的歌单/专辑分享链接或文案（汽水/网易云/酷我/酷狗/咪咕/Spotify），或 CSV/M3U/TXT 清单文本，一框全兼容…'
    ta.rows = 3
    const btn = el('button', 'btn primary', '导入')
    bar.appendChild(ta); bar.appendChild(btn)
    area.appendChild(bar)
    const result = el('div', 'dl-import-result')
    area.appendChild(result)
    const run = async () => {
      const text = ta.value.trim()
      if (!text) { toast('先粘贴链接、分享文案或清单文本', true); return }
      const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i)
      // Spotify 公开歌单
      if (/open\.spotify\.com|spotify:/i.test(text)) {
        paintSpotifyImport(result, urlMatch ? urlMatch[0] : text)
        return
      }
      // 清单文本：多行，或 M3U 标记，或「歌名,歌手」式逗号行
      const lines = text.split(/\r?\n/).filter(x => x.trim())
      const isList = /#EXTM3U|#EXTINF/i.test(text) || lines.length >= 2 ||
        (!urlMatch && /[,，]/.test(text))
      if (isList) { paintListImport(result, text); return }
      // 平台分享链接/文案
      if (btn.disabled) return
      btn.disabled = true; btn.textContent = '导入中…'
      result.innerHTML = ''; result.appendChild(el('p', 'hint', '正在识别平台并拉取曲目…'))
      try {
        const d = await api('/api/online/import?url=' + encodeURIComponent(text))
        const info = d.info || {}
        const list = d.list || []
        result.innerHTML = ''
        if (d.metadataOnly) { paintSodaShare(result, d); return }
        result.appendChild(el('div', 'coll-type', (d.type === 'album' ? '专辑' : '歌单') + ' · 全平台聚合导入'))
        result.appendChild(el('div', 'coll-name', info.name || ''))
        result.appendChild(el('div', 'coll-sub', (info.creator || '') + ' · 共 ' + list.length + ' 首'))
        const btns = el('div', 'btns')
        const bPlay = el('button', 'btn primary')
        bPlay.innerHTML = SVG.play + '<span>播放全部</span>'
        bPlay.onclick = () => { if (list.length) player.play(toOnlineRows(list), 0) }
        const bCreate = el('button', 'btn', '建为我的歌单')
        bCreate.onclick = async () => {
          if (!list.length) { toast('无可导入曲目', true); return }
          bCreate.disabled = true
          try {
            const name = await prompt2('歌单名称', info.name || '导入歌单', '创建')
            if (!name) return
            const made = await api('/api/playlists', { method: 'POST', body: { name } })
            const id = made.id || made.playlist?.id
            const added = await api('/api/playlists/' + encodeURIComponent(id) + '/add', {
              method: 'POST',
              body: { online: list.map(t => ({ source: t.source, rid: t.rid || t.id, name: t.name, singer: t.singer, album: t.album, intervalMs: t.intervalMs, pic: t.pic })) },
            })
            toast('已创建歌单并加入 ' + (added.added ?? list.length) + ' 首')
            refreshPlaylists()
          } catch (e) { toast(e.message, true) }
          bCreate.disabled = false
        }
        const bDl = el('button', 'btn', '云端下载全部')
        bDl.onclick = () => {
          if (!list.length) { toast('无可下载曲目', true); return }
          askDownload(asOnlineRows(list), bDl)
        }
        btns.appendChild(bPlay); btns.appendChild(bCreate); btns.appendChild(bDl)
        result.appendChild(btns)
        if (!list.length) { result.appendChild(el('div', 'empty', '该歌单暂无曲目')); return }
        const rows = toOnlineRows(list)
        initSel(rows)
        const tbl = el('table', 'tracks')
        const thead = el('thead'); onTableHead(thead); tbl.appendChild(thead)
        const tbody = el('tbody')
        rows.forEach((t, i) => tbody.appendChild(onlineRow(t, i, rows)))
        tbl.appendChild(tbody)
        result.appendChild(tbl)
      } catch (e) {
        result.innerHTML = ''
        result.appendChild(el('div', 'empty', '识别失败：' + e.message + '。支持汽水/网易云/酷我/酷狗/咪咕/Spotify 链接与分享文案，或粘贴 CSV/M3U/TXT 清单文本。'))
      } finally { btn.disabled = false; btn.textContent = '导入' }
    }
    btn.onclick = run
  }

// 第十三轮：导入整合——平台链接/Spotify/清单文件三类导入统一收进设置页一处，
  // 歌单页回归纯净（只管自己的歌单）。功能与接口不变，只换入口位置。
  function paintImportSettings(v) {
    const sec = el('section', 'set-section import-sec')
    sec.appendChild(el('h3', 'set-sec-h', '导入'))
    sec.appendChild(el('p', 'set-hint', '一个框兼容所有平台：粘贴分享链接/文案或清单文本，自动识别并聚合匹配，建为我的歌单或云端下载。不接受文件上传。'))
    paintImportInto(sec)
    v.appendChild(sec)
  }

  // 第十四轮：下载设置只留最基础三项，一行勾选解决——
  // (a) 要不要封面 (b) 要不要歌词 (c) 歌手/歌曲名命名顺序。
  // 目录（歌手/专辑）、冲突（自动改名）、并行数是后端默认，不再暴露；
  // 按平台分目录删除（聚合后不再按平台区分）。
  function paintDownloadSettings(v) {
    const sec = el('section', 'set-section dlset-sec')
    sec.appendChild(el('h3', 'set-sec-h', '下载设置'))
    const body = el('div', 'dlset-body')
    body.appendChild(el('p', 'hint', '载入中…'))
    sec.appendChild(body)
    v.appendChild(sec)
    const state = { embedCover: true, embedLyric: true, nameOrder: 'title-artist' }
    const preview = el('div', 'dlset-preview', '')
    let saveTimer = null
    const save = () => {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(async () => {
        try {
          const r = await api('/api/downloads/settings', { method: 'POST', body: { settings: { ...state } } })
          Object.assign(state, r.settings)
          preview.textContent = '云端下载落盘：' + r.preview
          toast('下载设置已保存')
          paint()
        } catch (e) { toast(e.message, true) }
      }, 200)
    }
    function paint() {
      body.innerHTML = ''
      const row = el('div', 'chip-row')
      row.appendChild(el('span', 'chip-label', '下载时'))
      const wrap = el('div', 'chip-wrap')
      const toggle = (key, label) => {
        const b = el('button', 'set-chip' + (state[key] ? ' on' : ''), (state[key] ? '✓ ' : '') + label)
        b.type = 'button'
        b.onclick = () => { state[key] = !state[key]; paint(); save() }
        wrap.appendChild(b)
      }
      toggle('embedCover', '封面')
      toggle('embedLyric', '歌词')
      wrap.appendChild(el('span', 'chip-label inline', '命名'))
      ;[['title-artist', '歌名 - 歌手'], ['artist-title', '歌手 - 歌名'], ['title', '只歌名']].forEach(([val, text]) => {
        const b = el('button', 'set-chip' + (val === state.nameOrder ? ' on' : ''), (val === state.nameOrder ? '✓ ' : '') + text)
        b.type = 'button'
        b.onclick = () => { state.nameOrder = val; paint(); save() }
        wrap.appendChild(b)
      })
      row.appendChild(wrap)
      body.appendChild(row)
      body.appendChild(preview)
      body.appendChild(el('p', 'set-hint dlset-note', '云端下载到 NAS 曲库、下载到本地设备都按此命名；目录与冲突处理由系统自动安排。'))
      // 第十五轮音源分层状态：内置源优先、洛雪外置兜底（聚合，不按平台选歌）
      const builtinNames = onlineSourcesCache.filter(s => s.enabled).map(s => s.name.replace(/音乐$/, '')).join('、')
      body.appendChild(el('p', 'set-hint dlset-note', '音源：内置源优先（' + (builtinNames || '酷我、网易云、咪咕、酷狗、QQ、汽水') + '），内置无法播放时自动用洛雪外置源兜底；全平台聚合，不按平台分区。'))
    }
    api('/api/downloads/settings').then(d => {
      Object.assign(state, d.settings)
      preview.textContent = '云端下载落盘：' + d.preview
      paint()
    }).catch(e => { body.innerHTML = ''; body.appendChild(el('p', 'hint', '载入下载设置失败：' + e.message)) })
  }

  routes.settings = async () => {
    setActiveNav('settings')
    const v = $('#view')

    // 标题
    v.appendChild(el('h2', 'page', '设置'))

    // 外观与皮肤
    const skinSec = el('section', 'set-section')
    skinSec.appendChild(el('h3', 'set-sec-h', '外观与皮肤'))
    skinSec.appendChild(el('p', 'set-hint', '浅色与深色随系统自动切换；每套皮肤有独立的主色、辅助色与背景氛围，结构一致。'))
    const swatches = el('div', 'skin-swatches')
    const currentSkin = readStoredSkin()
    SKINS.forEach(s => {
      const btn = el('button', 'skin-swatch' + (s.id === currentSkin ? ' on' : ''))
      btn.style.setProperty('--swatch', s.swatch)
      btn.style.setProperty('--swatch-a', s.liquid[0])
      btn.style.setProperty('--swatch-c', s.liquid[2])
      btn.appendChild(el('span', 'dot'))
      btn.appendChild(el('span', null, s.name))
      btn.onclick = () => {
        applySkin(s.id)
        swatches.querySelectorAll('.skin-swatch').forEach(x => x.classList.remove('on'))
        btn.classList.add('on')
      }
      swatches.appendChild(btn)
    })
    skinSec.appendChild(swatches)
    v.appendChild(skinSec)
    paintR9Settings(v)

    // 关于
    const about = el('section', 'set-section')
    about.appendChild(el('h3', 'set-sec-h', '关于'))
    const aboutGrid = el('div', 'set-grid')
    const aboutItems = [
      ['应用名称', '古四音乐'],
      ['定位', 'NAS 私人音乐库'],
      ['项目', 'github.com/sloveniator/fnos-music'],
    ]
    for (const [k, val] of aboutItems) {
      aboutGrid.appendChild(el('span', 'set-k', k))
      const valEl = el('span', 'set-v', val)
      if (val.startsWith('github.com')) {
        valEl.innerHTML = ''
        const a = el('a', null, val)
        a.href = 'https://' + val
        a.target = '_blank'
        a.rel = 'noopener'
        valEl.appendChild(a)
      }
      aboutGrid.appendChild(valEl)
    }
    about.appendChild(aboutGrid)
    v.appendChild(about)
    // 服务端版本（异步）
    api('/version').then(d => {
      if (!d.version) return
      const row = el('span', 'set-v', d.version)
      aboutGrid.appendChild(el('span', 'set-k', '服务端版本'))
      aboutGrid.appendChild(row)
    }).catch(() => {})

    // 播放偏好
    const pbPref = el('section', 'set-section')
    pbPref.appendChild(el('h3', 'set-sec-h', '播放偏好'))
    const pbGrid = el('div', 'set-grid')

    // 默认音量
    pbGrid.appendChild(el('span', 'set-k', '默认音量'))
    const volRow = el('label', 'set-vol-row')
    const volSlider = document.createElement('input')
    volSlider.type = 'range'; volSlider.min = '0'; volSlider.max = '100'
    volSlider.value = parseInt(localStorage.getItem('gusi-vol') ?? '80', 10)
    const volLabel = el('span', 'set-vol-val', volSlider.value + '%')
    volSlider.oninput = () => {
      volLabel.textContent = volSlider.value + '%'
      localStorage.setItem('gusi-vol', volSlider.value)
      if (player.audio) { player.audio.volume = volSlider.value / 100; $('#vol').value = volSlider.value }
    }
    volRow.appendChild(volSlider)
    volRow.appendChild(volLabel)
    pbGrid.appendChild(volRow)

    // 自动播放
    pbGrid.appendChild(el('span', 'set-k', '点击即播放'))
    const autoToggle = el('label', 'set-toggle')
    const autoCb = document.createElement('input')
    autoCb.type = 'checkbox'
    autoCb.checked = localStorage.getItem('gusi-autoplay') !== 'off'
    autoCb.onchange = () => localStorage.setItem('gusi-autoplay', autoCb.checked ? 'on' : 'off')
    autoToggle.appendChild(autoCb)
    autoToggle.appendChild(el('span', 'set-toggle-track'))
    pbGrid.appendChild(autoToggle)

    // 音效（v1.0.59：从迷你/全屏播放界面移入设置，均衡器面板与实时生效不变）
    pbGrid.appendChild(el('span', 'set-k', '音效'))
    const sfxRow = el('span', 'set-v')
    const sfxBtn = el('button', 'btn set-sfx-btn')
    sfxBtn.id = 'set-sfx-open'
    sfxBtn.type = 'button'
    sfxBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/></svg><span>均衡器</span><span class="set-sfx-state" id="set-sfx-state"></span>'
    sfxRow.appendChild(sfxBtn)
    pbGrid.appendChild(sfxRow)

    pbPref.appendChild(pbGrid)
    v.appendChild(pbPref)
    paintSfxPanel()

    // FM 电台（2026-12-20 主人拍板：自动播放恒开，开关移除）
    const fmSec = el('section', 'set-section')
    fmSec.appendChild(el('h3', 'set-sec-h', 'FM 电台'))
    const fmGrid = el('div', 'set-grid')
    fmGrid.appendChild(el('span', 'set-k', '上次频道'))
    fmGrid.appendChild(el('span', 'set-v', localStorage.getItem('gusi-fm-name') || '未开台'))
    fmGrid.appendChild(el('span', 'set-k', '频道目录'))
    const fmGo = el('span', 'set-v')
    const fmGoBtn = el('button', 'btn btn-sm', '前往 FM 电台 →')
    fmGoBtn.onclick = () => { location.hash = '#/fm' }
    fmGo.appendChild(fmGoBtn)
    fmGrid.appendChild(fmGo)
    fmSec.appendChild(fmGrid)
    v.appendChild(fmSec)

    // 数据管理
    const dataSec = el('section', 'set-section')
    dataSec.appendChild(el('h3', 'set-sec-h', '数据管理'))
    const dataGrid = el('div', 'set-grid')

    dataGrid.appendChild(el('span', 'set-k', '搜索历史'))
    const clearHist = el('button', 'btn')
    clearHist.textContent = '清除搜索历史'
    clearHist.onclick = () => {
      localStorage.removeItem('gusi-lh'); localStorage.removeItem('gusi-oh')
      toast('搜索历史已清除')
    }
    dataGrid.appendChild(el('span', 'set-v', ''))
    dataGrid.lastChild.appendChild(clearHist)

    dataGrid.appendChild(el('span', 'set-k', '播放队列'))
    const clearQ = el('button', 'btn')
    clearQ.textContent = '清除保存的队列'
    clearQ.onclick = () => {
      localStorage.removeItem('gusi-q'); localStorage.removeItem('gusi-queue')
      localStorage.removeItem('gusi-mode'); localStorage.removeItem('gusi_shuffle'); localStorage.removeItem('gusi_repeat'); localStorage.removeItem('gusi_play_mode')
      toast('播放队列已清除')
    }
    dataGrid.appendChild(el('span', 'set-v', ''))
    dataGrid.lastChild.appendChild(clearQ)

    dataSec.appendChild(dataGrid)
    v.appendChild(dataSec)

    paintGovernance(v)
    paintDownloadSettings(v)
    paintImportSettings(v)

    // 我的分享（公开链接：免登录可听、有效期、提取码、允许下载）
    const shareSec = el('section', 'set-section')
    shareSec.appendChild(el('h3', 'set-sec-h', '我的分享'))
    const shareBox = el('div', 'share-list')
    shareBox.appendChild(el('div', 'share-empty', '正在载入…'))
    shareSec.appendChild(shareBox)
    const shareRefresh = el('button', 'btn btn-sm', '刷新')
    shareRefresh.onclick = () => paintShares()
    shareSec.appendChild(shareRefresh)
    v.appendChild(shareSec)

    async function paintShares() {
      shareBox.innerHTML = ''
      let list = []
      try {
        const d = await api('/api/share/list')
        list = d.shares || []
      } catch (e) {
        shareBox.appendChild(el('div', 'share-empty', '载入失败：' + e.message))
        return
      }
      if (!list.length) {
        shareBox.appendChild(el('div', 'share-empty', '还没有分享。在歌曲行菜单、专辑页、歌手页或歌单页点「分享」即可生成免登录链接。'))
        return
      }
      for (const s of list) {
        const row = el('div', 'share-item' + (s.expired ? ' dead' : ''))
        const main = el('div', 'share-item-main')
        main.appendChild(el('div', 'share-item-t', s.title || '(未命名)'))
        const bits = [s.typeText, s.count + ' 首', s.hasPassword ? '有提取码' : '无提取码', s.allowDownload ? '可下载' : '仅收听']
        const exp = s.expiresAt ? new Date(s.expiresAt).toLocaleString('zh-CN', { hour12: false }) : '永久有效'
        bits.push((s.expired ? '已过期 ' : '有效至 ') + exp)
        bits.push('访问 ' + (s.visits || 0) + ' 次')
        main.appendChild(el('div', 'share-item-s', bits.join(' · ')))
        const ln = el('input', 'share-item-url')
        ln.value = s.url
        ln.readOnly = true
        ln.onclick = () => ln.select()
        main.appendChild(ln)
        row.appendChild(main)
        const acts = el('div', 'share-item-acts')
        const cp = el('button', 'btn btn-sm', '复制链接')
        cp.onclick = async () => {
          try {
            if (navigator.clipboard) await navigator.clipboard.writeText(s.url)
            else { ln.select(); document.execCommand('copy') }
            toast('链接已复制')
          } catch { ln.select(); toast('请手动复制') }
        }
        const revoke = el('button', 'btn btn-sm danger-btn', '撤销')
        revoke.onclick = async () => {
          if (!await confirm2('撤销分享', '撤销后这条链接立刻失效（已经拿到链接的人也听不了）。')) return
          try {
            await api('/api/share/remove', { method: 'POST', body: { codes: [s.code] } })
            toast('已撤销')
            paintShares()
          } catch (e) { toast(e.message, true) }
        }
        acts.appendChild(cp)
        acts.appendChild(revoke)
        row.appendChild(acts)
        shareBox.appendChild(row)
      }
    }
    paintShares()

    // 账户
    const acctSec = el('section', 'set-section')
    acctSec.appendChild(el('h3', 'set-sec-h', '账户'))
    const acctGrid = el('div', 'set-grid')
    acctGrid.appendChild(el('span', 'set-k', '当前用户'))
    acctGrid.appendChild(el('span', 'set-v', me ? me.name : '—'))
    // 「管理后台」这一行只给站长看：别人的账户里连标签带按钮一起不生成
    if (isAdminAccount()) {
      acctGrid.appendChild(el('span', 'set-k', '管理后台'))
      const adminLink = el('a', 'btn')
      adminLink.href = BASE + '/admin/'
      adminLink.textContent = '打开管理后台 →'
      acctGrid.appendChild(el('span', 'set-v', ''))
      acctGrid.lastChild.appendChild(adminLink)
    }
    // 退出登录入口已统一收进侧栏头像菜单（#user-menu），这里不再单独放退出按钮
    acctSec.appendChild(acctGrid)
    v.appendChild(acctSec)

    // 键盘快捷键（与 ? 速查弹层共用同一份数据，不再两处硬编码）
    const kbSec = el('section', 'set-section')
    const kbHead = el('div', 'kb-sec-head')
    kbHead.appendChild(el('h3', 'set-sec-h', '键盘快捷键'))
    const kbTip = el('span', 'kb-sec-tip')
    kbTip.appendChild(document.createTextNode('按 '))
    const tipCap = el('kbd', 'keycap mini', '?')
    tipCap.dataset.codes = 'Slash'
    kbTip.appendChild(tipCap)
    kbTip.appendChild(document.createTextNode(' 随时呼出速查面板'))
    kbHead.appendChild(kbTip)
    kbSec.appendChild(kbHead)
    kbSec.appendChild(renderShortcutBar())
    v.appendChild(kbSec)
  }

  // ---------------- 播放器 ----------------
  // 第二十三轮：单模式钮四态循环（推翻第九轮照搬 openspot 拆随机开关+循环两钮，用户定版：
  // 随机和循环不该是两个按钮，一个钮点击循环切换）。顺序与网易云惯例一致：
  // 列表循环→随机播放→单曲循环→顺序播放（播完停）→列表循环。playMode 为唯一状态源，
  // shuffle/repeat/mode 均为其派生（旧逻辑与旧存储键同步保留，仅作兼容）。
  const PLAY_MODES = ['all', 'shuffle', 'one', 'off']
  const PLAY_MODE_LABEL = { all: '列表循环', shuffle: '随机播放', one: '单曲循环', off: '顺序播放' }
  // 第二十四轮模式图标四态重设计：自有语言，与波形同源双色点缀（ic-duo-s 副色描边/
  // ic-duo 副色实点），线宽圆角统一（CSS 1.6 round），形态一眼可辨。
  // 列表循环=双弧闭环（副色下弧）；随机=双曲线交叉（副色下行箭头）；
  // 单曲=单弧+副色数字 1（路径绘，非文字）；顺序=三横线+波形副色圆点（不闭环）。
  const SVG_LOOP_ALL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.1 9.6A8.4 8.4 0 0 0 6.1 5.4"/><path d="M3.9 2.9v3.3h3.3"/><path class="ic-duo-s" d="M3.9 14.4a8.4 8.4 0 0 0 14 4.2"/><path class="ic-duo-s" d="M20.1 21.1v-3.3h-3.3"/></svg>'
  const SVG_LOOP_ONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.3 12a8.3 8.3 0 1 1-2.5-5.9"/><path d="M20.5 3.4v3.6h-3.6"/><path class="ic-duo-s" d="M10.2 10.1 12 8.9v6.2"/></svg>'
  const SVG_SHUFFLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 6.4h2.9c4.6 0 6.1 11.2 10.7 11.2h3.6"/><path d="m17.9 15.1 2.7 2.5-2.7 2.5"/><path class="ic-duo-s" d="M3.4 17.6h2.9c1.9 0 3.2-.9 4.3-2.5"/><path class="ic-duo-s" d="M13.4 8.9c1.1-1.6 2.4-2.5 4.3-2.5h2.9"/><path class="ic-duo-s" d="m17.9 3.9 2.7 2.5-2.7 2.5"/></svg>'
  const PLAY_MODE_ICONS = {
    all: SVG_LOOP_ALL,
    shuffle: SVG_SHUFFLE,
    one: SVG_LOOP_ONE,
    off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.6h8.6M4 12h12.6M4 17.4h8.6"/><circle class="ic-duo" cx="16.4" cy="6.6" r="1.5"/><circle class="ic-duo" cx="19.9" cy="12" r="1.5"/><circle class="ic-duo" cx="16.4" cy="17.4" r="1.5"/></svg>',
  }
  function paintModeBtns() {
    const mode = (window.__playerRef && window.__playerRef.playMode) || 'all'
    const label = PLAY_MODE_LABEL[mode] || PLAY_MODE_LABEL.all
    for (const id of ['btn-mode', 'lf-mode']) {
      const b = document.getElementById(id); if (!b) continue
      b.innerHTML = PLAY_MODE_ICONS[mode] || PLAY_MODE_ICONS.all
      b.classList.toggle('on', mode !== 'off')
      b.title = '播放模式：' + label + '（点击切换）'
      b.setAttribute('aria-label', '播放模式：' + label)
    }
    const qm = document.getElementById('queue-mode')
    if (qm) {
      qm.textContent = label
      qm.classList.toggle('on', mode !== 'off')
      qm.title = '播放模式：' + label + '（点击切换）'
      qm.setAttribute('aria-label', '播放模式：' + label)
    }
  }
  function setModeIcon() { paintModeBtns() }

  // ---------------- 音效（Web Audio 5 段均衡器） ----------------
  // 预设与各频段增益；数值为 dB，滑杆范围 -12 ~ +12。
  const SFX_PRESETS = [
    { id: 'flat', name: '原声', gains: [0, 0, 0, 0, 0] },
    { id: 'pop', name: '流行', gains: [2, 1, 2, 3, 2] },
    { id: 'rock', name: '摇滚', gains: [4, 2, -1, 2.5, 4] },
    { id: 'jazz', name: '爵士', gains: [3, 1.5, 0, 2, 2.5] },
    { id: 'classical', name: '古典', gains: [3.5, 1, -0.5, 2, 3.5] },
    { id: 'vocal', name: '人声', gains: [-1, 1.5, 3.5, 4, 1.5] },
    { id: 'bass', name: '低音增强', gains: [6, 3.5, 0, 1, 2] },
    { id: 'electronic', name: '电子', gains: [4, 1.5, -1, 2, 5] },
  ]
  const SFX_BANDS = [
    { hz: 60, label: '低频 60Hz', type: 'lowshelf' },
    { hz: 230, label: '中低 230Hz', type: 'peaking' },
    { hz: 910, label: '中频 910Hz', type: 'peaking' },
    { hz: 3600, label: '中高 3.6kHz', type: 'peaking' },
    { hz: 14000, label: '高频 14kHz', type: 'highshelf' },
  ]
  const SFX_KEY = 'gusi_sfx'
  const audioFx = {
    ctx: null,
    filters: [],
    enabled: false,
    preset: 'flat',
    gains: [0, 0, 0, 0, 0],
    failed: false,
    load() {
      try {
        const j = JSON.parse(localStorage.getItem(SFX_KEY) || 'null')
        if (!j || typeof j !== 'object') return
        this.enabled = !!j.enabled
        this.preset = SFX_PRESETS.some(p => p.id === j.preset) ? j.preset : (j.preset === 'custom' ? 'custom' : 'flat')
        if (Array.isArray(j.gains) && j.gains.length === SFX_BANDS.length) {
          this.gains = j.gains.map(v => Math.max(-12, Math.min(12, Number(v) || 0)))
        } else {
          const p = SFX_PRESETS.find(x => x.id === this.preset) || SFX_PRESETS[0]
          this.gains = p.gains.slice()
        }
      } catch {}
    },
    save() {
      try { localStorage.setItem(SFX_KEY, JSON.stringify({ enabled: this.enabled, preset: this.preset, gains: this.gains })) } catch {}
    },
    /** 首次需要时才接入 Web Audio：createMediaElementSource 后音频只经 AudioContext 出声，
        没有用户手势就创建会让播放静音，所以只在点击/按键里调用。 */
    ensure() {
      if (this.ctx) return true
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC || !player.audio) { this.failed = true; return false }
      try {
        const ctx = new AC()
        const src = ctx.createMediaElementSource(player.audio)
        let prev = src
        this.filters = SFX_BANDS.map((b) => {
          const f = ctx.createBiquadFilter()
          f.type = b.type
          f.frequency.value = b.hz
          if (f.Q && b.type === 'peaking') f.Q.value = 1.1
          f.gain.value = 0
          prev.connect(f)
          prev = f
          return f
        })
        prev.connect(ctx.destination)
        this.ctx = ctx
        this.failed = false
        return true
      } catch (e) {
        console.warn('[音效] 初始化失败，保持原声', e)
        this.ctx = null
        this.filters = []
        this.failed = true
        return false
      }
    },
    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}) },
    apply() {
      if (!this.ensure()) { paintSfxPanel(); return }
      const on = this.enabled && !this.failed
      this.filters.forEach((f, i) => { f.gain.value = on ? (this.gains[i] || 0) : 0 })
      this.resume()
    },
    applyPreset(id) {
      const p = SFX_PRESETS.find(x => x.id === id) || SFX_PRESETS[0]
      this.preset = p.id
      this.gains = p.gains.slice()
      this.enabled = p.id !== 'flat'
      this.save()
      this.apply()
      paintSfxPanel()
    },
    setGain(i, v) {
      this.gains[i] = Number(v) || 0
      this.preset = 'custom'
      this.enabled = true
      this.save()
      this.apply()
      paintSfxPanel()
    },
    setEnabled(on) {
      this.enabled = !!on
      this.save()
      this.apply()
      paintSfxPanel()
    },
  }
  // E2E 探针：与 window.__player 同风格，供自动化验收读取音效状态
  window.__audioFx = audioFx
  function sfxStateText() {
    if (audioFx.failed) return '当前浏览器不支持音效'
    if (!audioFx.enabled) return '已关闭 · 原声'
    if (audioFx.preset === 'custom') return '自定义均衡'
    const p = SFX_PRESETS.find(x => x.id === audioFx.preset) || SFX_PRESETS[0]
    return p.name
  }
  function paintSfxPanel() {
    const panel = document.getElementById('sfx-panel')
    if (!panel) return
    const on = audioFx.enabled && !audioFx.failed
    panel.classList.toggle('is-off', !on)
    const sw = document.getElementById('sfx-on')
    if (sw) sw.checked = audioFx.enabled
    const state = document.getElementById('sfx-state')
    if (state) state.textContent = sfxStateText()
    document.querySelectorAll('#sfx-presets .sfx-preset').forEach((b) => {
      b.classList.toggle('on', audioFx.enabled && b.dataset.id === audioFx.preset)
    })
    document.querySelectorAll('#sfx-bands input[type=range]').forEach((inp, i) => {
      const v = audioFx.gains[i] || 0
      inp.value = String(v)
      const out = inp.closest('.sfx-band') && inp.closest('.sfx-band').querySelector('output')
      if (out) out.textContent = (v > 0 ? '+' : '') + Math.round(v) + 'dB'
    })
    // v1.0.59：音效入口只在设置页，状态文案同步到入口行（原声/预设名/已关闭）
    const setState = document.getElementById('set-sfx-state')
    if (setState) setState.textContent = sfxStateText()
  }
  function toggleSfxPanel(force) {
    const panel = document.getElementById('sfx-panel')
    if (!panel) return
    const show = force != null ? !!force : panel.hidden
    if (show) {
      // 首次打开时若已保存为开启，借这次点击接入 Web Audio
      if (audioFx.enabled) audioFx.apply()
      paintSfxPanel()
    }
    panel.hidden = !show
  }
  function initSfxUi() {
    audioFx.load()
    const presetBox = document.getElementById('sfx-presets')
    if (presetBox && !presetBox.childElementCount) {
      for (const p of SFX_PRESETS) {
        const b = el('button', 'sfx-preset', p.name)
        b.type = 'button'
        b.dataset.id = p.id
        b.onclick = () => audioFx.applyPreset(p.id)
        presetBox.appendChild(b)
      }
    }
    const bandBox = document.getElementById('sfx-bands')
    if (bandBox && !bandBox.childElementCount) {
      SFX_BANDS.forEach((b, i) => {
        const row = el('div', 'sfx-band')
        row.appendChild(el('label', '', b.label))
        const inp = el('input')
        inp.type = 'range'; inp.min = '-12'; inp.max = '12'; inp.step = '1'; inp.value = '0'
        inp.setAttribute('aria-label', b.label)
        inp.addEventListener('input', () => audioFx.setGain(i, inp.value))
        row.appendChild(inp)
        row.appendChild(el('output', '', '0dB'))
        bandBox.appendChild(row)
      })
    }
    const sw = document.getElementById('sfx-on')
    if (sw) sw.onchange = () => audioFx.setEnabled(sw.checked)
    const reset = document.getElementById('sfx-reset')
    if (reset) reset.onclick = () => audioFx.applyPreset('flat')
    // 设置页音效入口是路由动态渲染的，用委托绑定（v1.0.59 音效进设置）
    document.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('#set-sfx-open')) {
        e.stopPropagation(); toggleSfxPanel()
      }
    })
    const panel = document.getElementById('sfx-panel')
    if (panel) panel.addEventListener('click', (e) => e.stopPropagation())
    document.addEventListener('pointerdown', (e) => {
      if (!panel || panel.hidden) return
      const t = e.target
      if (panel.contains(t)) return
      if (t.closest && t.closest('#set-sfx-open, #np-more, .np-menu')) return
      panel.hidden = true
    })
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && panel && !panel.hidden) panel.hidden = true
    })
    paintSfxPanel()
  }

  // 音量滑块/静音图标跨控件双写（底栏 #vol 与歌词全屏 #lf-vol）
  function setVolume(v) {
    const a = player.audio
    if (!a) return
    v = Math.max(0, Math.min(100, Math.round(v * 100)))
    a.volume = v / 100
    localStorage.setItem('gusi-vol', String(v))
    for (const id of ['vol', 'lf-vol']) {
      const s = document.getElementById(id)
      if (s) s.value = String(v)
    }
    const pct = document.getElementById('lf-vol-pct')
    if (pct) pct.textContent = v + '%'
    if (v > 0 && a.muted) { a.muted = false; syncMuteIcon() }
  }
  function toggleMute() {
    if (!player.audio) return
    player.audio.muted = !player.audio.muted
    syncMuteIcon()
  }
  function syncMuteIcon() {
    const muted = !!(player.audio && player.audio.muted)
    for (const id of ['vol-ico', 'lf-vol-ico']) {
      const b = document.getElementById(id)
      if (b) b.classList.toggle('on', muted)
    }
    const mb = document.getElementById('lf-mute')
    if (mb) {
      mb.classList.toggle('on', muted)
      mb.setAttribute('aria-pressed', muted ? 'true' : 'false')
      mb.title = muted ? '取消静音' : '静音'
    }
  }

  // ---------------- 全局小工具：搜索历史 / 键盘 / 帮助面板 ----------------
  function loadHist(key) { try { return JSON.parse(localStorage.getItem(key) || '[]') } catch { return [] } }
  function saveHist(key, arr) { try { localStorage.setItem(key, JSON.stringify(arr.slice(0, 10))) } catch {} }
  function pushHist(key, v) {
    if (!v) return
    const a = loadHist(key).filter(x => x !== v)
    a.unshift(v)
    saveHist(key, a)
  }
  function histChips(key, onClick, src) {
    let list = loadHist(key)
    if (src) list = list.filter(x => x.indexOf(src + ':') === 0).map(x => x.slice(src.length + 1))
    const wrap = el('div', 's-hist')
    if (!list.length) { wrap.hidden = true; return wrap }
    wrap.appendChild(el('span', 'sh-t', '历史'))
    list.forEach((q) => {
      const c = el('button', 'chip hchip', q)
      c.onclick = () => onClick(q)
      wrap.appendChild(c)
    })
    const clr = el('button', 'chip hchip clr', '清空')
    clr.onclick = (e) => { e.stopPropagation(); saveHist(key, src ? loadHist(key).filter(x => x.indexOf(src + ':') !== 0) : []); wrap.remove() }
    wrap.appendChild(clr)
    return wrap
  }
  function changeVol(delta) {
    const a = player.audio
    if (!a) return
    const v = Math.max(0, Math.min(100, Math.round((a.volume || 0) * 100) + delta))
    setVolume(v / 100)
  }
  const HELP_HTML = '' +
    '<div id="help-panel" class="modal kb-modal" hidden><div class="modal-card kb-card" role="dialog" aria-modal="true" aria-label="键盘快捷键">' +
    '<div class="kb-card-head">' +
    '<div class="kb-card-title"><span class="kb-card-badge" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="2.8" y="6" width="18.4" height="12" rx="2.6"/><path d="M6.5 9.6h.01M10 9.6h.01M13.5 9.6h.01M17 9.6h.01M8.2 13.4h7.6"/></svg></span>' +
    '<div><b>键盘快捷键</b></div></div>' +
    '<button id="help-close" class="iconbtn" title="关闭（Esc）">×</button></div>' +
    '<div class="kb-card-body" id="help-groups"></div>' +
    '</div></div>'
  let helpBound = false
  function ensureHelpPanel() {
    if (document.getElementById('help-panel')) return
    const holder = el('div')
    holder.innerHTML = HELP_HTML
    document.body.appendChild(holder.firstElementChild)
    const groups = document.getElementById('help-groups')
    if (groups) groups.appendChild(renderShortcutBar())
    const panel = document.getElementById('help-panel')
    const close = document.getElementById('help-close')
    if (close) close.onclick = () => { panel.hidden = true }
    // 点遮罩空白处也能关
    if (panel) panel.addEventListener('click', (e) => { if (e.target === panel) panel.hidden = true })
  }
  function toggleHelp() {
    ensureHelpPanel()
    const p = $('#help-panel')
    p.hidden = !p.hidden
  }
  function bindGlobalKeys() {
    document.addEventListener('keydown', (e) => {
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
        if (e.code === 'Escape') t.blur()
        return
      }
      flashKeycaps(e)
      const seekBy = (s) => {
        const a = player.audio
        if (a && a.duration) a.currentTime = Math.max(0, Math.min(a.duration - 0.1, a.currentTime + s))
      }
      switch (e.code) {
        case 'Space':
          e.preventDefault()
          // 空格 = 全局播放/暂停：即使焦点在按钮上也接管，避免误触发按钮原生 click（如焦点在“上一首”时被 prev() 重置回 0 重头播）
          if (e.repeat) break // 长按只切换一次，避免连续 toggle 抖动
          if (t && t.closest && t.closest('button')) t.blur()
          player.toggle()
          break
        case 'ArrowLeft': e.preventDefault(); seekBy(-5); break
        case 'ArrowRight': e.preventDefault(); seekBy(5); break
        case 'ArrowUp': e.preventDefault(); changeVol(5); break
        case 'ArrowDown': e.preventDefault(); changeVol(-5); break
        case 'KeyN': player.next(false); break
        case 'KeyP': player.prev(); break
        case 'KeyL':
          if ($('#player').hidden) return
          e.preventDefault()
          // 第十轮：全屏内 L=歌词显隐（封面点击的键盘等价），全屏外 L=打开播放页
          if (!$('#lyric-full').hidden) toggleLfLyrics()
          else togglePlayPage()
          break
        case 'KeyQ':
          if ($('#player').hidden) return
          e.preventDefault()
          const qpanel = $('#queue')
          if (qpanel.hidden) { qpanel.hidden = false; player.renderQueue() }
          else qpanel.hidden = true
          break
        case 'KeyS':
          if ($('#player').hidden) return
          e.preventDefault()
          $('#btn-mode').click()
          break
        case 'KeyM': toggleMute(); break
        case 'KeyD':
          if ($('#player').hidden) return
          e.preventDefault()
          downloadCurrent()
          break
        case 'Slash': if (e.shiftKey) { e.preventDefault(); toggleHelp() } break
        case 'Escape':
          const hp = $('#help-panel')
          if (hp && !hp.hidden) hp.hidden = true
          const q2 = $('#queue')
          if (q2 && !q2.hidden) q2.hidden = true
          const lp = $('#lyric-full')
          if (lp && !lp.hidden) togglePlayPage(false)
          break
      }
    })
    helpBound = true
  }
  function updateLfBg() {
    const bg = document.getElementById('lf-bg')
    const discCover = document.getElementById('lf-disc-cover')
    const sleeveCover = document.getElementById('lf-sleeve-cover')
    if (!bg && !discCover && !sleeveCover) return
    const t = player.cur
    let url = 'assets/icon.png'
    if (t && t.kind === 'online') url = picProxy(t.pic) || 'assets/icon.png'
    else if (hasCoverOf(t)) url = mediaUrl('cover', t.id)
    if (bg) bg.style.backgroundImage = "url('" + url + "')"
    if (discCover) {
      if (discCover.getAttribute('src') !== url) {
        discCover.classList.remove('lf-disc-cover-swap'); void discCover.offsetWidth
        discCover.classList.add('lf-disc-cover-swap')
      }
      discCover.src = url
      discCover.onerror = () => { discCover.src = 'assets/icon.png' }
    }
    // v1.0.51：封套正面用同一张封面（黑胶只留中心圆标）
    if (sleeveCover) {
      sleeveCover.src = url
      sleeveCover.onerror = () => { sleeveCover.src = 'assets/icon.png' }
    }
    // v1.0.50：全屏播放页的极光背景与转盘环境光按封面取色（chroma OKLab 平均色）
    if (window.GusiGlass && window.GusiGlass.setCover) window.GusiGlass.setCover(url)
  }

  // ---------------- 全屏转盘：JS rAF 驱动旋转 ----------------
  // 不再用 CSS animation：系统「减少动态效果」/省电模式会把 CSS 动画时长压到 0.01ms 直接停住；
  // 这里按 22s/圈 每帧写 transform，无论媒体查询如何都持续转动，暂停播放即停在当前角度。
  const DISC_SPEED = 360 / 22
  let discAngle = 0, discRaf = 0, discLast = 0
  function discFrame(ts) {
    discRaf = 0
    const d = document.getElementById('lf-disc')
    if (!d || !d.classList.contains('playing')) { discLast = 0; return }
    if (!discLast) discLast = ts
    const dt = Math.min(0.12, Math.max(0, (ts - discLast) / 1000))
    discLast = ts
    discAngle = (discAngle + DISC_SPEED * dt) % 360
    d.style.transform = 'rotate(' + discAngle.toFixed(2) + 'deg)'
    discRaf = requestAnimationFrame(discFrame)
  }
  function syncDiscSpin(playing) {
    const d = document.getElementById('lf-disc')
    if (!d) return
    d.classList.toggle('playing', !!playing)
    if (playing && localStorage.getItem('gusi_rotating_cover') !== 'off') {
      if (!discRaf) { discLast = 0; discRaf = requestAnimationFrame(discFrame) }
    } else {
      if (discRaf) { cancelAnimationFrame(discRaf); discRaf = 0 }
      discLast = 0
    }
  }
  window.__discSpin = { angle: () => discAngle, running: () => !!discRaf, sync: syncDiscSpin }

  // v1.0.60 全屏歌词/专辑形态规则（取代 v1.0.59 显隐规则）：
  // 宽屏（≥901px，与舞台双栏断点一致）：专辑+喜欢/不喜欢常显，歌词钮只管歌词列显隐；
  // 窄屏（≤900px 竖屏手机浏览器）：专辑+双钮与全屏歌词二选一。
  // 状态持久化 gusi_lf_lyrics；未手动切换过时默认值按形态（宽屏显示歌词、窄屏显示专辑），
  // resize 跨断点即时重算显隐与文案，已手动选择的状态保留。
  function lfWide() { return window.matchMedia('(min-width: 901px)').matches || window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches } // 第十八轮：车机矮横屏按宽屏形态（歌词默认开、双钮常显）
  function lfLyricsOn() {
    const v = localStorage.getItem('gusi_lf_lyrics')
    if (v === 'on') return true
    if (v === 'off') return false
    return lfWide()
  }
  function applyLfLyrics() {
    const page = $('#lyric-full')
    const on = lfLyricsOn()
    if (page) page.classList.toggle('lf-no-lyrics', !on)
    // 第十轮：歌词钮删除，封面即开关——无障碍状态挂在唱片上
    const disc = document.getElementById('lf-disc')
    if (disc) {
      disc.setAttribute('aria-pressed', on ? 'true' : 'false')
      const label = lfWide() ? (on ? '点封面隐藏歌词' : '点封面显示歌词') : (on ? '点歌词区返回封面' : '点封面看歌词')
      disc.title = label
      disc.setAttribute('aria-label', label)
    }
    return on
  }
  // 第十轮交互代按钮：点封面组合切换歌词（宽屏=歌词列显隐，窄屏=全屏歌词/返回封面），
  // 不再单独占一个歌词钮。L 键与唱片 Enter 保留无障碍入口。
  function toggleLfLyrics() {
    localStorage.setItem('gusi_lf_lyrics', lfLyricsOn() ? 'off' : 'on')
    if (applyLfLyrics()) syncLyric(player, true)
  }
  // 首次进入全屏一次性轻提示「点封面看歌词」，3 秒淡出，之后不再打扰
  let coverHintTimer = 0
  function maybeCoverHint() {
    const hint = document.getElementById('lf-cover-hint')
    if (!hint || localStorage.getItem('gusi_cover_hint_done')) return
    localStorage.setItem('gusi_cover_hint_done', '1')
    hint.hidden = false
    void hint.offsetWidth // 强制回流后加 show，淡入过渡可靠触发（不依赖 rAF 节流）
    hint.classList.add('show')
    clearTimeout(coverHintTimer)
    coverHintTimer = setTimeout(() => {
      hint.classList.remove('show')
      setTimeout(() => { hint.hidden = true }, 320)
    }, 3000)
  }
  window.__lfLyrics = { on: lfLyricsOn, apply: applyLfLyrics, wide: lfWide, toggle: toggleLfLyrics }
  window.addEventListener('resize', () => applyLfLyrics())

  // 打开/关闭播放页（歌词全屏 + CD 旋转）；返回时同步刷新背景
  // 第二十七轮：无返回钮退出路径——打开全屏压一条 history 标记，
  // 手机系统返回/浏览器返回触发 popstate 关全屏（不退站）；Esc 与程序关闭
  // 同步 history.back() 退掉标记。歌手跳转带 skipHistory 避免 back 撤销 hash。
  let lfHistPushed = false
  window.addEventListener('popstate', () => {
    const page = $('#lyric-full')
    if (page && !page.hidden) { lfHistPushed = false; togglePlayPage(false, { fromHistory: true }) }
  })
  function togglePlayPage(force, opts) {
    const page = $('#lyric-full')
    const show = (typeof force === 'boolean') ? force : page.hidden
    const wasHidden = page.hidden
    if (show && wasHidden && !(opts && opts.fromHistory)) {
      try { history.pushState({ gusiLf: 1 }, '', location.href); lfHistPushed = true } catch {}
    }
    if (!show && lfHistPushed && !(opts && (opts.fromHistory || opts.skipHistory))) {
      lfHistPushed = false
      try { history.back() } catch {}
    }
    if (!show && opts && opts.skipHistory) lfHistPushed = false
    page.hidden = !show
    document.body.classList.toggle('lf-open', show)
    if (show) { page.classList.remove('lf-expand'); void page.offsetWidth; page.classList.add('lf-expand') }
    if (show) {
      applyLfLyrics()
      maybeCoverHint()
      updateLfBg()
      if (player.audio && !player.audio.paused) syncDiscSpin(true)
      // 2026-09-17：歌词页关着的时候 syncLyric 不写 DOM（只记行号），所以打开
      // 第一帧必须强制对齐一次 —— 否则屏幕上是上次关页那一刻的高亮，曲子早跑远了，
      // 看着就是「歌词和播放进程没对齐」。force 同时让落点直接定位、不播动画。
      syncLyric(player, true)
      // 保持 CD 播放态：playing 由 setPlayIcon 同步
    }
  }
  { const lfBack = document.getElementById('lf-back'); if (lfBack) lfBack.onclick = () => togglePlayPage(false) }

  /**
   * 把一条「进度轴」做成真能拖的轴（触摸 / 鼠标 / 触控笔统一走 pointer 事件）。
   *
   * 2026-09-17 主人：「安卓 app 全屏播放，进度条无法滑动」。
   * 根因不是样式而是事件 —— 那条轴以前**只挂了 click**：点一下能跳，按住拖完全没反应。
   * 而且触摸下更糟：手指按下后浏览器会把手势判给页面滚动/平移，只发两个 pointermove
   * 就补一个 pointercancel，所以连「拖到哪算哪」的错觉都没有（实测事件计数
   * pointerdown:1 / pointermove:2 / pointercancel:1）。要拖得动就必须在 pointerdown 里
   * preventDefault + setPointerCapture，把这条轴的手势从滚动手里「扣」下来
   * （窄屏顶边那条 #np-seek 一直好使，用的就是这个办法）。
   *
   *   opt.ready()    → 现在能不能拖（时长还没拿到时拖了也没意义）
   *   opt.preview(r) → 拖动中的跟手反馈：只画界面，不写 currentTime
   *                    （在线流反复写 currentTime 会重连，所以松手才真跳）
   *   opt.commit(r)  → 松手落点
   *   opt.end()      → 收尾（撤掉拖动中的临时样式）
   */
  function bindSeekAxis(axis, opt) {
    if (!axis) return
    const ratioAt = (e) => {
      const r = axis.getBoundingClientRect()
      return Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)))
    }
    let dragging = false
    const finish = (e) => {
      if (!dragging) return
      dragging = false
      try { axis.releasePointerCapture(e.pointerId) } catch {}
      if (opt.end) opt.end()
      opt.commit(ratioAt(e))
    }
    axis.addEventListener('pointerdown', (e) => {
      if (!opt.ready()) return
      dragging = true
      opt.preview(ratioAt(e))
      try { axis.setPointerCapture(e.pointerId) } catch {}
      e.preventDefault()          // 不 preventDefault 就会被当成滚动手势（见上文）
    })
    axis.addEventListener('pointermove', (e) => { if (dragging) opt.preview(ratioAt(e)) })
    axis.addEventListener('pointerup', finish)
    // pointercancel：手势被浏览器抢走（该元素没写 touch-action: none 时就会这样，
    // 实测「pointerdown:1 → pointermove:2 → pointercancel:1」）。只收尾、**不落点** ——
    // cancel 带回来的坐标不可信，照它 seek 会当场跳到 0%。
    axis.addEventListener('pointercancel', () => {
      if (!dragging) return
      dragging = false
      if (opt.end) opt.end()
    })
    axis.addEventListener('dragstart', (e) => e.preventDefault())
  }

  const player = {
    audio: null, queue: [], index: -1, mode: 'order', shuffle: false, repeat: 'all',
    playMode: (() => {
      const saved = localStorage.getItem('gusi_play_mode')
      if (PLAY_MODES.includes(saved)) return saved
      if (localStorage.getItem('gusi_shuffle') === 'on' || localStorage.getItem('gusi-mode') === 'shuffle') return 'shuffle'
      if (localStorage.getItem('gusi_repeat') === 'one' || localStorage.getItem('gusi-mode') === 'single') return 'one'
      if (localStorage.getItem('gusi_repeat') === 'off') return 'off'
      return 'all'
    })(),
    cur: null, lyric: null, lyricIdx: -1,
    // FM 电台状态：{ key, name, rate, played:Set<rid>, playedCount, refilling, poolSize }
    // 非 FM 播放（本地曲库/搜索列表）时为 null
    fm: null,
    // 随机播放无放回：已播过的下标，遍历完自动重置（避免连续重复）
    _visited: null,

    init() {
      this.audio = new Audio()
      // E2E 探针：音频元素未挂载 DOM，自动化测试需要读队列/倍速/FM 态（与 window.__onlineArea 同风格）
      window.__player = this
      this.audio.volume = (parseInt(localStorage.getItem('gusi-vol') ?? '80', 10)) / 100
      $('#vol').value = Math.round(this.audio.volume * 100)
      this.audio.addEventListener('timeupdate', () => this.tick())
      // 音效：AudioContext 可能被浏览器挂起，播放时再尝试恢复；保存为开启的音效等首次用户手势接入
      this.audio.addEventListener('play', () => audioFx.resume())
      if (audioFx.enabled) {
        const arm = () => {
          audioFx.apply()
          window.removeEventListener('pointerdown', arm, true)
          window.removeEventListener('keydown', arm, true)
        }
        window.addEventListener('pointerdown', arm, true)
        window.addEventListener('keydown', arm, true)
      }
      this.audio.addEventListener('ended', () => { console.warn('[FM-DIAG] ended', { idx: this.index, dur: this.audio.duration, cur: this.audio.currentTime, qLen: this.queue.length }); this._reportEvent('complete'); this.next(true) })
      this.audio.addEventListener('pause', () => this.setPlayIcon(false))
      this.audio.addEventListener('playing', () => { console.warn('[FM-DIAG] playing', { idx: this.index }); this.setPlayIcon(true); this.applyFmRate(); this.onPlayOk() })
      this.audio.addEventListener('error', () => {
        console.warn('[播放诊断] 音频错误', { index: this.index, source: this.cur?.source, code: this.audio.error?.code })
        this.onPlayError()
      })
      // 断点恢复：元数据就绪后跳回上次位置（仅一次）
      this.audio.addEventListener('loadedmetadata', () => {
        if (this._pendingAt && this.audio.duration && this._pendingAt > 1 && this._pendingAt < this.audio.duration - 1) {
          this.audio.currentTime = this._pendingAt
        }
        this._pendingAt = 0
        this.saveQ(this.audio.currentTime)
      })
      $('#btn-play').onclick = () => this.toggle()
      $('#btn-prev').onclick = () => this.prev()
      $('#btn-next').onclick = () => this.next(false)
      window.__playerRef = this
      this.syncMode = () => {
        this.shuffle = this.playMode === 'shuffle'
        this.repeat = this.playMode === 'one' ? 'one' : this.playMode === 'off' ? 'off' : 'all'
        this.mode = this.playMode === 'shuffle' ? 'shuffle' : this.playMode === 'one' ? 'single' : 'order'
        localStorage.setItem('gusi_play_mode', this.playMode)
        localStorage.setItem('gusi-mode', this.mode)
        localStorage.setItem('gusi_shuffle', this.shuffle ? 'on' : 'off')
        localStorage.setItem('gusi_repeat', this.repeat)
        paintModeBtns()
      }
      $('#btn-mode').onclick = () => this.cycleMode()
      this.syncMode()
      $('#btn-queue').onclick = () => { const q = $('#queue'); q.hidden = !q.hidden; if (!q.hidden) { q.classList.remove('sheet-in'); void q.offsetWidth; q.classList.add('sheet-in') } this.renderQueue() }
      $('#queue-close').onclick = () => { $('#queue').hidden = true }
      // 第十轮：点封面组合（封套+唱片）切换歌词；喜欢/不喜欢双钮不触发。
      // 单击判定用 pointer 位移/时长，拖动与唱片旋转不受影响；按压有辉光反馈。
      {
        const wrap = document.querySelector('.lf-disc-wrap')
        let downAt = 0, downX = 0, downY = 0
        if (wrap) {
          wrap.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button')) return
            downAt = performance.now(); downX = e.clientX; downY = e.clientY
            wrap.classList.add('lf-press')
          })
          const release = () => wrap.classList.remove('lf-press')
          wrap.addEventListener('pointerup', (e) => {
            release()
            if (e.target.closest('button')) return
            const moved = Math.hypot(e.clientX - downX, e.clientY - downY)
            if (downAt && performance.now() - downAt < 500 && moved < 8) toggleLfLyrics()
            downAt = 0
          })
          wrap.addEventListener('pointercancel', release)
          wrap.addEventListener('pointerleave', release)
        }
        // 窄屏歌词态：点歌词区空白（非歌词行，行点击是 seek 跳转）返回封面
        const lfBody = document.getElementById('lf-body')
        if (lfBody) lfBody.addEventListener('click', (e) => {
          if (e.target === lfBody && lfLyricsOn()) toggleLfLyrics()
        })
        const discEl = document.getElementById('lf-disc')
        if (discEl) discEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); toggleLfLyrics() }
        })
      }
      applyLfLyrics()
      // 收藏当前曲目：本地与在线同一份「我喜欢」，只要行内有 source/rid 就能收藏
      const prefPop = (id) => {
        const b = document.getElementById(id)
        if (!b) return
        b.classList.remove('pop')
        void b.offsetWidth
        b.classList.add('pop')
      }
      const loveCur = () => {
        const t = this.cur
        if (!t) return
        toggleLoveOf(t).then(v => {
          toast(v ? '已加入我喜欢' : '已取消喜欢')
          prefPop('lf-love')
          this.renderNp()
        }).catch(e => toast(e.message, true))
      }
      const dislikeCur = () => {
        const t = this.cur
        if (!t) return
        toggleDislikeOf(t).then(v => {
          toast(v ? '已不喜欢，将显著减少推送这首歌' : '已取消不喜欢')
          prefPop('lf-dislike')
          this.renderNp()
        }).catch(e => toast(e.message, true))
      }
      $('#np-love').onclick = loveCur
      // 播放页（歌词全屏）喜欢/不喜欢独立悬浮钮 + 下载：与底栏共用逻辑，状态互斥同步
      $('#lf-love').onclick = loveCur
      const lfDislikeBtn = document.getElementById('lf-dislike')
      if (lfDislikeBtn) lfDislikeBtn.onclick = dislikeCur
      // UPGRADE_0019: 点击底栏封面拉起播放页（CD 旋转 + 歌词）
      const npCover = $('#np-cover')
      if (npCover) {
        npCover.style.cursor = 'pointer'
        npCover.title = '打开播放页'
        npCover.onclick = (e) => { e.stopPropagation(); togglePlayPage() }
        const npArt = npCover.closest('.np-art')
        if (npArt) {
          npArt.style.cursor = 'pointer'
          npArt.onclick = (e) => { e.stopPropagation(); togglePlayPage() }
        }
      }
      $('#vol').oninput = (e) => setVolume(e.target.value / 100)
      $('#vol-ico').onclick = toggleMute
      const seek = $('#seek')
      // 三条进度轴共用一套拖动语义（bindSeekAxis 在上面）：
      //   ① #seek   桌面底栏那条 ② #np-seek 窄屏贴顶边那条 16px 命中区
      //   ③ #lf-seek 歌词全屏的主进度轴 —— 2026-09-17 本轮修的就是它
      const seekTo = (ratio) => {
        const d = this.audio.duration
        if (d) this.audio.currentTime = ratio * d
      }
      const paint = (sel, ratio, curSel) => {
        const fill = $(sel)
        if (fill) fill.style.width = (ratio * 100) + '%'
        const cur = curSel && $(curSel)
        const d = this.audio.duration
        if (cur && d) cur.textContent = fmtDur(ratio * d)
      }
      // 拖动中 tick 不回写（否则每 250ms 把手指按到的位置拉回播放进度）
      const setDragging = (on) => { this._seeking = !!on }
      // ① 桌面底栏
      bindSeekAxis(seek, {
        ready: () => !!this.audio.duration,
        preview: (r) => { setDragging(true); paint('#seek-fill', r, '#t-cur') },
        end: () => setDragging(false),
        commit: seekTo,
      })
      // ② 窄屏底栏贴顶边那条线：命中区是覆盖在线上的一层透明条（#np-seek，宽高见 CSS），
      //    所以线上看到的宽度百分比与命中区的比例天然同源，不用担心 padding 偏移。
      //    2026-09-17 上一轮修的（主人：「播放导航缩小时，歌曲进度条用不了」）：
      //    这条线以前纯粹是反馈，点不动也拖不动 —— 现在按住即定位、拖动跟手、松手才落。
      const npSeek = document.getElementById('np-seek')
      if (npSeek) {
        const pl = document.getElementById('player')
        bindSeekAxis(npSeek, {
          ready: () => !!this.audio.duration,
          preview: (r) => {
            setDragging(true)
            if (pl) pl.classList.add('seeking')
            paint('#np-progress', r)
          },
          end: () => {
            setDragging(false)
            if (pl) pl.classList.remove('seeking')
          },
          commit: seekTo,
        })
      }
      if ('mediaSession' in navigator) {
        navigator.mediaSession.setActionHandler('play', () => this.toggle())
        navigator.mediaSession.setActionHandler('pause', () => this.toggle())
        navigator.mediaSession.setActionHandler('previoustrack', () => this.prev())
        navigator.mediaSession.setActionHandler('nexttrack', () => this.next(false))
      }
      // 0016 移动端：点播放器信息区/封面 → 展开歌词全屏（进度/音量入口在全屏内）；收藏按钮不触发
      document.querySelector('.np').addEventListener('click', (e) => {
        if (e.target.closest('#np-love')) return
        if (window.matchMedia('(max-width: 900px)').matches && this.cur) {
          // 走 togglePlayPage(true)：这里以前是手写 hidden=false + updateLfBg，
          // 绕过了打开时的歌词强制对齐 —— 手机上点底栏进歌词页，第一眼往往就是
          // 上一次关页时的旧高亮（2026-09-17「歌词和播放进程没对齐」的第二个来源）。
          togglePlayPage(true)
        }
      })
      // 0016 歌词全屏控制条：与底栏控制共用同一状态
      // ③ 歌词全屏的主进度轴。以前只挂 click（点一下能跳、按住拖没反应，
      //    触摸下还会被浏览器当成滚动手势补一个 pointercancel →「进度条无法滑动」）。
      //    现在与另外两条走同一套 pointer 拖动；拖动中把线加粗到 7px 做反馈，
      //    命中区仍是 29px（手指位置不会跳），松手复原。
      const lfAxis = $('#lf-seek')
      if (lfAxis) {
        const lfPanel = lfAxis.closest('.lf-ctrls') // r26 修复：.lf-panel 不存在，气泡类挂控制区
        let lfTimesTimer = 0
        // v1.0.58：时长平时隐藏不占位，拖动/键盘调整时浮现「当前 / 全曲」气泡，松手淡出
        const lfShowTimes = (on, autoHide) => {
          if (lfPanel) lfPanel.classList.toggle('scrubbing', !!on)
          clearTimeout(lfTimesTimer)
          // 指针拖动期间常显（静止按住也不熄），仅键盘调整 1.4s 后自动淡出
          if (on && autoHide) lfTimesTimer = setTimeout(() => { if (lfPanel) lfPanel.classList.remove('scrubbing') }, 1400)
        }
        const lfAria = (r) => {
          const d = this.audio.duration || 0
          lfAxis.setAttribute('aria-valuenow', String(Math.round(r * 100)))
          lfAxis.setAttribute('aria-valuetext', fmtDur(r * d) + ' / ' + fmtDur(d))
        }
        bindSeekAxis(lfAxis, {
          ready: () => !!this.audio.duration,
          preview: (r) => { setDragging(true); lfShowTimes(true); lfAria(r); paint('#lf-seek-fill', r, '#lf-t-cur'); const bc = document.getElementById('lf-b-cur'); if (bc) bc.textContent = document.getElementById('lf-t-cur').textContent },
          end: () => { setDragging(false); lfShowTimes(false) },
          commit: seekTo,
        })
        lfAxis.addEventListener('keydown', (e) => {
          const d = this.audio.duration
          if (!d) return
          const stepSec = e.shiftKey ? 30 : 5
          let t = null
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') t = this.audio.currentTime + stepSec
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') t = this.audio.currentTime - stepSec
          else if (e.key === 'Home') t = 0
          else if (e.key === 'End') t = d
          if (t === null) return
          e.preventDefault()
          this.audio.currentTime = Math.min(d, Math.max(0, t))
          lfShowTimes(true, true); lfAria(this.audio.currentTime / d); this.tick()
        })
      }
      const lfMode = document.getElementById('lf-mode')
      if (lfMode) lfMode.onclick = () => this.cycleMode()
      $('#lf-prev').onclick = () => this.prev()
      $('#lf-next').onclick = () => this.next(false)
      $('#lf-play').onclick = () => this.toggle()
      $('#lf-vol').oninput = (e) => setVolume(e.target.value / 100)
      // 第七轮：音量滑杆收进浮层——单击音量钮开/关，桌面 hover 也可开，
      // 点外/Esc 关闭（Esc 只关浮层不退全屏）；静音迁入浮层内 lf-mute
      {
        const volBtn = $('#lf-vol-ico')
        const volPop = document.getElementById('lf-vol-pop')
        const volSlot = volBtn.closest('.lf-vol-slot')
        const muteBtn = document.getElementById('lf-mute')
        if (muteBtn) muteBtn.onclick = toggleMute
        const setVolPop = (open) => {
          if (!volPop) return
          volPop.hidden = !open
          volBtn.setAttribute('aria-expanded', open ? 'true' : 'false')
          if (open) {
            const cur = Math.round((this.audio ? this.audio.volume : 0.8) * 100)
            const pct = document.getElementById('lf-vol-pct')
            if (pct) pct.textContent = cur + '%'
            const slider = document.getElementById('lf-vol')
            if (slider) slider.value = String(cur)
          }
        }
        let volHoverOpened = false
        volBtn.onclick = (e) => {
          e.stopPropagation()
          // hover 已打开时单击是「钉住」而非关掉，再单击才关
          if (volPop && !volPop.hidden && volHoverOpened) { volHoverOpened = false; return }
          volHoverOpened = false
          setVolPop(volPop && volPop.hidden)
        }
        if (volPop) volPop.addEventListener('pointerdown', (e) => e.stopPropagation())
        document.addEventListener('pointerdown', (e) => {
          if (!volPop || volPop.hidden) return
          if (volSlot && volSlot.contains(e.target)) return
          setVolPop(false)
        })
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && volPop && !volPop.hidden) {
            e.stopPropagation(); e.preventDefault(); setVolPop(false); volBtn.focus()
          }
        }, true)
        if (volSlot && window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
          let volHoverTimer = null
          volSlot.addEventListener('mouseenter', () => {
            clearTimeout(volHoverTimer)
            if (volPop && volPop.hidden) { volHoverOpened = true; setVolPop(true) }
          })
          volSlot.addEventListener('mouseleave', () => {
            clearTimeout(volHoverTimer)
            volHoverTimer = setTimeout(() => {
              if (volHoverOpened && volPop && !volPop.contains(document.activeElement)) {
                volHoverOpened = false; setVolPop(false)
              }
            }, 240)
          })
        }
      }
      this.restore()
    },

    // ---------- 队列 / 断点持久化 ----------
    saveQ(atSec) {
      try {
        const slim = this.queue.map(t => ({
          id: t.id, kind: t.kind, source: t.source, rid: t.rid, name: t.name, singer: t.singer,
          album: t.album, interval: t.interval, pic: t.pic, hasCover: hasCoverOf(t),
        }))
        localStorage.setItem('gusi-q', JSON.stringify({ queue: slim, index: this.index, at: atSec || 0, fm: this.fm ? { key: this.fm.key, name: this.fm.name, rate: this.fm.rate } : null }))
      } catch {}
    },
    restore() {
      try {
        const saved = JSON.parse(localStorage.getItem('gusi-q') || 'null')
        if (!saved || !Array.isArray(saved.queue) || !saved.queue.length) return
        this.queue = saved.queue
        this.index = Math.max(0, Math.min(saved.index ?? 0, this.queue.length - 1))
        const t = this.queue[this.index]
        if (!t) return
        this.cur = t
        // FM 队列恢复：频道信息（名称/倍速/已播集合）一并还原，后续续播才知道从哪个频道取
        if (saved.fm && saved.fm.key) {
          this.fm = {
            key: saved.fm.key, name: saved.fm.name || 'FM', rate: Number(saved.fm.rate) || 1,
            played: new Set(this.queue.filter(x => x.kind === 'online' && x.rid).map(x => String(x.rid))),
            playedCount: this.index + 1, refilling: false, poolSize: 0,
          }
        }
        this._pendingAt = Number(saved.at) || 0
        $('#player').hidden = false
        document.body.classList.add('has-player')
        this.renderNp()
        this.renderQueue()
        toast('已恢复上次播放队列 · 共 ' + this.queue.length + ' 首')
      } catch {}
    },

    play(list, idx) {
      this.fm = null // 非 FM 入口：退出电台态（倍速随之复位为 1x）
      this.queue = list.slice()
      this.index = idx
      this._visited = null
      this._errSeq = 0
      this._skips = []
      this.saveQ(0)
      this.start()
      paintFmCurrent()
    },
    enqueue(list) {
      if (!this.queue.length) return this.play(list, 0)
      this.queue.push(...list)
      this.renderQueue()
      this.saveQ(0)
    },
    // ---------- FM 电台 ----------
    /** 开台：接管队列，走 FM 语义（顺序播放 · 队列见底自动续 · 按频道变速） */
    playFm(info, rows) {
      this.fm = {
        key: info.key, name: info.name, rate: Number(info.rate) || 1,
        played: new Set(rows.map(r => String(r.rid))), playedCount: 1,
        refilling: false, poolSize: info.poolSize || 0,
      }
      this.queue = rows.slice()
      this.index = 0
      this._visited = null
      this._errSeq = 0
      this._skips = []
      this.playMode = 'all'; if (this.syncMode) this.syncMode()
      this.saveQ(0)
      this.start()
      paintFmCurrent()
    },
    /** 续播：向服务端要下一批（带 exclude 去重），追加到队列尾部 */
    fmRefill() {
      const fm = this.fm
      if (!fm || fm.refilling) return
      fm.refilling = true
      const ex = Array.from(fm.played).slice(-600).join(',')
      api('/api/fm/next?key=' + encodeURIComponent(fm.key) + '&limit=20&exclude=' + encodeURIComponent(ex))
        .then((d) => {
          if (!this.fm || this.fm.key !== fm.key) return
          if (d.reset) fm.played.clear()
          const rows = asOnlineRows(d.list).filter(r => r.source === 'soda') // FM 汽水单源
          rows.forEach(r => fm.played.add(String(r.rid)))
          if (d.poolSize) fm.poolSize = d.poolSize
          if (!rows.length) { toast('FM 取不到新曲目了（频道池可能已空）', true); return }
          this.queue.push(...rows)
          this.renderQueue()
          this.saveQ(0)
          toast('FM 续播 ' + rows.length + ' 首 · ' + fm.name + (d.reset ? '（已开启新一轮）' : ''))
        })
        .catch((e) => { toast('FM 续播失败：' + (e.message || e), true) })
        .finally(() => { fm.refilling = false })
    },
    /** 频道倍速（沉浸 0.8x = 0.8）；非 FM 时复位 1x */
    applyFmRate() {
      const rate = this.fm ? (Number(this.fm.rate) || 1) : 1
      if (this.audio && this.audio.playbackRate !== rate) {
        this.audio.playbackRate = rate
        this.renderNp()
      }
    },
    // 随机播放：打乱列表从头播，并切换洗牌模式（队列变更重置无放回记录）
    shufflePlay(list) {
      if (!list.length) return
      this.fm = null // 打乱播放属于非电台入口
      const arr = list.slice()
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp
      }
      this.queue = arr
      this.index = 0
      this.playMode = 'shuffle'; if (this.syncMode) this.syncMode()
      this._errSeq = 0
      this._skips = []
      this.saveQ(0)
      this.start()
    },
    // 随机无放取下标：优先未播过；全播完自动重置
    _nextShuffle() {
      const n = this.queue.length
      if (!this._visited || this._visited.size >= n) {
        this._visited = new Set([this.index])
        return this.index
      }
      let next = -1
      const remaining = n - this._visited.size
      if (remaining === 1) {
        for (let i = 0; i < n; i++) if (!this._visited.has(i)) { next = i; break }
      } else {
        let step = Math.floor(Math.random() * remaining) // 修复：下方 step-- 递减抽选，const 会抛 Assignment to constant variable
        for (let i = 0; i < n; i++) {
          if (this._visited.has(i)) continue
          if (step === 0) { next = i; break }
          step--
        }
      }
      if (next < 0) { // 兜底：顺序推进
        next = (this.index + 1) % n
        this._visited = null
      } else {
        this._visited.add(next)
      }
      return next
    },
    insertNext(track) {
      if (this.index < 0) return this.play([track], 0)
      this.queue.splice(this.index + 1, 0, track)
      this._visited = null
      this.renderQueue()
      this.saveQ(0)
    },
    stopAll() {
      clearTimeout(this._startupTimer)
      this.audio.pause()
      this.queue = []
      this.index = -1
      this.cur = null
      this.fm = null
      $('#player').hidden = true
      this.saveQ(0)
      paintFmCurrent()
    },
    // 播放失败自动跳过（VIP/版权在线曲、损坏文件不卡队列）；单曲循环也跳过坏曲
    onPlayError() {
      const t = this.cur
      if (!t) return
      clearTimeout(this._startupTimer)
      console.warn('[FM-DIAG] onPlayError', { name: t.name, kind: t.kind, qLen: this.queue.length, errSeq: this._errSeq, retried: this._errRetry })
      if (!this._skips) this._skips = []
      // 修复③（2026-12-23）：在线曲播不了时不再原地重试同一首，直接跳下一首。
      // 根因：VIP/版权受限的在线曲是确定性不可播（服务端解析链路已快速失败），
      // 原地 audio.load() 重请求同一 URL 只会再等一遍服务端超时、把单曲代价翻倍，
      // 并让队列堵在这一首。偶发网络抖动也由后续 refill 补新批次兜底，无需重试同曲。
      // 第十五轮断流续播：已正常播出一段（>5s）后断流，多为直链过期/上游抖动，
      // 同曲重走服务端解析链（内置优先→洛雪兜底）换一条直链并恢复进度，只试一次；
      // 起播即失败（VIP/版权）仍按修复③直接跳过，不原地重试。
      const playedAt = this.audio.currentTime || 0
      if (t.kind === 'online' && playedAt > 5 && this._stallRetryFor !== t) {
        this._stallRetryFor = t
        this._pendingAt = playedAt
        toast(this.fm ? '播放中断，正在重新接入汽水续播…' : '播放中断，正在换源续播…')
        this.audio.src = BASE + '/web/media/online/' + encodeURIComponent(t.source) + '/' + encodeURIComponent(t.rid) +
          '?k=' + encodeURIComponent(token) + '&r=' + Date.now()
        this.audio.play().catch(() => {})
        return
      }
      this._errRetry = null
      if (this.fm) toast('汽水解析失败，跳下一首汽水：' + t.name, true)
      if (this._skips.length < 6) this._skips.push(t.name)
      if (this.queue.length <= 1) {
        this.audio.pause()
        toast((t.kind === 'online' ? '在线歌曲暂不可播：' : '播放出错：') + t.name, true)
        return
      }
      this.index = (this.index + 1) % this.queue.length
      if (++this._errSeq >= this.queue.length) {
        // 修复②：FM 队列扫完一圈仍无一首可播 → 主动向服务端要新批次，而不是直接暂停卡死。
        // 只有非 FM（普通队列）或 refill 也救不回来时才暂停。
        this._errSeq = 0
        this._skips = []
        if (this.fm && !this.fm.refilling) {
          console.warn('[FM-DIAG] queue exhausted, refilling')
          this.fmRefill()
          // 给 refill 一点时间；若 1.5s 后队列仍无新增且当前曲仍报错，再暂停
          setTimeout(() => {
            if (this._errSeq === 0 && this.audio.error) {
              this.audio.pause()
              toast('FM 暂时取不到可播曲目，请稍后再试', true)
            }
          }, 1500)
          return
        }
        this.audio.pause()
        toast('队列里没有可播放的曲目（已尝试全部）', true)
        return
      }
      this.start()
    },
    onPlayOk() {
      clearTimeout(this._startupTimer)
      if (this._skips && this._skips.length) {
        toast('已跳过不可播 ' + this._skips.length + ' 首：' + this._skips.join('、'))
      }
      this._skips = []
      this._errSeq = 0
    },
    // C1：行为质量事件上报（失败静默，绝不影响播放）。trackKey 用稳定身份：
    // 在线曲 source_rid，本地曲 name|singer（与服务端口味画像口径一致）。
    _eventKey(t) {
      if (!t) return ''
      if (t.kind === 'online' || t.online) return String(t.source || '') + '_' + String(t.rid || '')
      return String(t.name || '') + '|' + String(t.singer || '')
    },
    _reportEvent(event, extra) {
      const t = this.cur
      if (!t) return
      const body = Object.assign({
        trackKey: this._eventKey(t),
        event,
        positionMs: Math.round((this.audio.currentTime || 0) * 1000),
        durationMs: Math.round((this.audio.duration || 0) * 1000),
        recommend: !!(t && t._fromRecommend),
      }, extra || {})
      api('/api/listen-event', { method: 'POST', body }).catch(() => {})
    },
    start() {
      clearTimeout(this._startupTimer)
      const t = this.queue[this.index]
      if (!t) return
      if (this.fm && (t.kind !== 'online' || t.source !== 'soda')) { toast('FM 只播放汽水音乐，已跳过非汽水曲目', true); this.index = (this.index + 1) % this.queue.length; if (this.queue.length > 1) return this.start(); return }
      console.warn('[FM-DIAG] start', { idx: this.index, name: t.name, kind: t.kind, qLen: this.queue.length, fm: !!this.fm })
      this.cur = t
      this._errRetry = null // 保留兼容字段（原地重试逻辑已移除，见 onPlayError 修复③）
      this._lastReportT = 0 // C1：每首曲目重置进度上报节流
      $('#player').hidden = false
      document.body.classList.add('has-player')
      // C1：开始播放记一笔（推荐来源曲目带 recommend 标记，用于推荐收藏率）
      this._reportEvent('play')
      if (t.kind === 'online') {
        // 在线源：经 NAS 中转拉流（第三方直链不暴露给浏览器）
        this.audio.src = BASE + '/web/media/online/' + encodeURIComponent(t.source) + '/' + encodeURIComponent(t.rid) + '?k=' + encodeURIComponent(token) + '&dur=' + encodeURIComponent(String(t.interval || t.intervalMs || 0)) // r33 补 dur：片段判定与预取一致
        // 听在线歌也算口味信号：曲库索引里没有这些曲目，单独记一份给推荐用
        api('/api/played/online', { method: 'POST', body: { source: t.source, rid: t.rid, name: t.name, singer: t.singer, album: t.album } }).catch(() => {})
      } else {
        this.audio.src = mediaUrl('stream', t.id)
        api('/api/played', { method: 'POST', body: { trackId: t.id } }).catch(() => {})
      }
      this.applyFmRate()
      // 普通在线歌单等待上游时给反馈；不把慢响应误判成曲目不可播放。
      if (t.kind === 'online' && !this.fm) {
        this._startupTimer = setTimeout(() => {
          if (this.cur === t && this.audio.readyState < 3 && !this.audio.paused) toast('正在加载在线音频，可点下一首切换')
        }, 5000)
      }
      // 浏览器若拦截自动播放，保留普通播放按钮，不弹浮条。
      const startupTimer = this._startupTimer
      this.audio.play().catch(() => clearTimeout(startupTimer))
      // 切歌延迟根治：当前曲起播后异步预热下一首的服务端解析缓存，
      // 使切歌时的 /web/media/online/... 命中缓存、跳过 5s 级候选探活。
      this._prefetchNext()
      // FM：队列见底前预取下一批（顺序播放看 index 进度，随机播放靠已播计数兜底）
      if (this.fm) {
        this.fm.playedCount = (this.fm.playedCount || 0) + 1
        if (this.fm.playedCount >= this.queue.length - 4) this.fmRefill()
      }
      this.renderNp()
      this.renderQueue()
      this.saveQ(0)
      loadLyric(this, t)
    },
    /** 异步预解析下一首在线曲（失败静默，不阻塞当前播放） */
    _prefetchNext() {
      // 第十五轮：预解析下两首（顺序队列），切歌命中服务端解析缓存无缝衔接；
      // 第二首延后预取，不与当前起播抢带宽。
      ;[1, 2].forEach((off) => {
        const t = this.queue[this.index + off]
        if (!t || t.kind !== 'online' || !t.source || !t.rid) return
        if (!/^[A-Za-z0-9_]{1,16}$/.test(t.source) || !/^[A-Za-z0-9_]{1,48}$/.test(t.rid)) return
        const path = '/api/online/url?source=' + encodeURIComponent(t.source) + '&rid=' + encodeURIComponent(t.rid) +
          '&dur=' + encodeURIComponent(String(t.interval || t.intervalMs || 0))
        setTimeout(() => { api(path).catch(() => {}) }, off === 1 ? 300 : 4000)
      })
    },
    setPlayMode(m, announce) {
      if (!PLAY_MODES.includes(m)) return
      this.playMode = m
      this._visited = null
      if (this.syncMode) this.syncMode()
      if (announce) toast(PLAY_MODE_LABEL[m])
    },
    cycleMode() {
      this.setPlayMode(PLAY_MODES[(PLAY_MODES.indexOf(this.playMode) + 1) % PLAY_MODES.length], true)
    },
    toggle() {
      if (!this.cur) return
      if (!this.audio.src) { this.start(); return }
      if (this.audio.paused) this.audio.play().catch(() => {})
      else this.audio.pause()
    },
    next(auto) {
      if (!this.queue.length) return
      if (this.repeat === 'one' && auto) { this.audio.currentTime = 0; this.audio.play(); return }
      if (auto && !this.shuffle && this.repeat === 'off' && this.index >= this.queue.length - 1 && !this.fm) { this.audio.pause(); return }
      let ni
      if (this.shuffle) ni = this._nextShuffle()
      else ni = (this.index + 1) % this.queue.length
      if (!auto && ni === this.index && this.queue.length === 1) return
      // C1：手动切走且未听完（进度 < 80%）记一次 skip；自动续播(ended)不计
      if (!auto && this.audio.duration && this.audio.currentTime < this.audio.duration * 0.8) {
        this._reportEvent('skip')
      }
      this.index = ni
      this.start()
    },
    prev() {
      if (!this.queue.length) return
      if (this.audio.currentTime > 3) { this.audio.currentTime = 0; return }
      // C1：手动上一首同样视为跳过（进度已 < 3s，仍是中途放弃）
      if (this.audio.duration) this._reportEvent('skip')
      this.index = (this.index - 1 + this.queue.length) % this.queue.length
      this.start()
    },
    setPlayIcon(playing) {
      $('#btn-play').innerHTML = playing ? SVG.pause : SVG.play
      const lfp = document.getElementById('lf-play')
      if (lfp) lfp.innerHTML = playing ? SVG.pause : SVG.play
      const eq = $('#np-eq')
      if (eq) eq.classList.toggle('on', playing)
      // v1.0.51：全屏播放卡右上角的均衡器跟随播放/暂停
      const deq = document.querySelector('.lf-dock-eq')
      if (deq) deq.classList.toggle('is-paused', !playing)
      // UPGRADE_0019: CD 唱片随播放态旋转（v1049 起由 JS 驱动，绕开减少动效限制）
      syncDiscSpin(playing)
    },
    tick() {
      const d = this.audio.duration || 0
      const c = this.audio.currentTime || 0
      // 拖动任意一条进度轴期间，tick 不回写被拖的轴与时间标签：每 250ms 把手指
      // 按到的位置拉回播放进度，手指就永远拖不动（松手后下一拍自动恢复正常）。
      const dragging = !!this._seeking
      if (!dragging) {
        $('#t-cur').textContent = fmtDur(c)
        $('#seek-fill').style.width = (d ? (c / d * 100) : 0) + '%'
      }
      $('#t-dur').textContent = fmtDur(d)
      // v3：移动端底栏没有 seek 轴，用顶栏进度线给反馈（同源百分比）
      // 2026-09-17：这条线现在同时是底栏的进度轴（#np-seek 命中区拖动中）
      const npBar = document.getElementById('np-progress')
      if (npBar && !dragging) npBar.style.width = (d ? (c / d * 100) : 0) + '%'
      const lfFill = document.getElementById('lf-seek-fill')
      if (lfFill && !document.getElementById('lyric-full').hidden) {
        if (!dragging) {
          lfFill.style.width = (d ? (c / d * 100) : 0) + '%'
          document.getElementById('lf-t-cur').textContent = fmtDur(c)
          const bc = document.getElementById('lf-b-cur'); if (bc) bc.textContent = fmtDur(c)
        }
        document.getElementById('lf-t-dur').textContent = fmtDur(d)
        const bd = document.getElementById('lf-b-dur'); if (bd) bd.textContent = fmtDur(d)
        const lfAxisEl = document.getElementById('lf-seek')
        if (lfAxisEl && d && !dragging) {
          lfAxisEl.setAttribute('aria-valuenow', String(Math.round(c / d * 100)))
          lfAxisEl.setAttribute('aria-valuetext', fmtDur(c) + ' / ' + fmtDur(d))
        }
      }
      if ('mediaSession' in navigator && d) {
        try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d) }) } catch {}
      }
      if (!this._lastSaveT || c - this._lastSaveT > 15) { this._lastSaveT = c; this.saveQ(c) }
      // C1：每 15 秒上报一次进度，作为「有效收听」判据（≥30s 或完播）
      if (!this._lastReportT || c - this._lastReportT >= 15) { this._lastReportT = c; this._reportEvent('progress') }
      syncLyric(this)
    },
    renderNp() {
      const t = this.cur
      if (!t) return
      $('#np-name').textContent = t.name
      // FM 播放时在歌手行尾标注频道来源（含倍速），电台态一眼可辨
      const fmTag = this.fm ? ' · FM ' + this.fm.name + (Number(this.fm.rate) !== 1 ? ' ' + this.fm.rate + '×' : '') : ''
      $('#np-singer').textContent = (t.singer || '未知歌手') + fmTag
      // 第七轮：全屏左上角曲名三行层级（曲名/歌手/专辑）随当前曲目同步
      const lfT = document.getElementById('lf-title')
      if (lfT) lfT.textContent = t.name || ''
      const lfA = document.getElementById('lf-artist')
      if (lfA) lfA.textContent = (t.singer || '未知歌手') + fmTag
      const lfAl = document.getElementById('lf-album')
      if (lfAl) lfAl.textContent = (t.album && t.album !== '未知专辑') ? t.album : '' 
      const img = $('#np-cover')
      const npLove = $('#np-love')
      paintQualityBadge(t)
      if (t.kind === 'online') {
        img.src = picProxy(t.pic) || 'assets/icon.png'
        img.onerror = () => { img.src = 'assets/icon.png' }
        // 在线曲目也能收藏（服务端按 source+rid 存进「我喜欢」），只有拿不到 rid 时才禁掉
        const canLove = !!loveKeyOf(t)
        npLove.style.visibility = canLove ? '' : 'hidden'
        npLove.style.pointerEvents = canLove ? '' : 'none'
        npLove.title = canLove ? '加入我喜欢 / 取消喜欢' : '该曲目无法收藏'
      } else {
        if (hasCoverOf(t)) {
          img.src = mediaUrl('cover', t.id)
          img.onerror = () => { img.src = 'assets/icon.png' }
        } else img.src = 'assets/icon.png'
        npLove.style.visibility = ''
        npLove.style.pointerEvents = ''
        npLove.title = '加入我喜欢 / 取消喜欢'
      }
      const loved = isLoved(t)
      $('#np-love').style.color = loved ? 'var(--danger)' : ''
      // 播放页同步：红心状态随底栏；在线/本地同规则显隐
      const lfLove = $('#lf-love')
      const lfDislike = document.getElementById('lf-dislike')
      if (lfLove) {
        const canLove = !!loveKeyOf(t)
        lfLove.classList.toggle('on', loved)
        lfLove.setAttribute('aria-pressed', loved ? 'true' : 'false')
        lfLove.title = loved ? '取消喜欢' : '喜欢'
        lfLove.style.visibility = canLove ? '' : 'hidden'
        lfLove.style.pointerEvents = canLove ? '' : 'none'
      }
      if (lfDislike) {
        const disliked = isDisliked(t)
        lfDislike.classList.toggle('on', disliked)
        lfDislike.setAttribute('aria-pressed', disliked ? 'true' : 'false')
        lfDislike.title = disliked ? '取消不喜欢' : '不喜欢'
      }
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: t.name, artist: t.singer || '', album: t.album || (t.kind === 'online' ? '在线音乐' : '古四音乐'),
            artwork: [{ src: t.kind === 'online' ? (picProxy(t.pic) || 'assets/icon.png') : (hasCoverOf(t) ? mediaUrl('cover', t.id) : 'assets/icon.png'), sizes: '256x256' }],
          })
        } catch {}
      }
      document.title = t.name + ' - 古四音乐'
      updateLfBg()
    },
    renderQueue() {
      $('#queue-count').textContent = this.queue.length ? (this.index + 1) + '/' + this.queue.length : ''
      const body = $('#queue-body')
      body.innerHTML = ''
      if (!this.queue.length) {
        const empty = el('div', 'q-empty')
        empty.textContent = '队列空空 · 去曲库或「在线音乐」添加歌曲'
        body.appendChild(empty)
        return
      }
      this.queue.forEach((t, i) => {
        const r = el('div', 'q-row' + (i === this.index ? ' on' : ''))
        r.appendChild(el('span', 'qn', String(i + 1)))
        const nm = el('span', 'qt', t.name)
        if (t.kind === 'online') nm.appendChild(el('em', 'q-badge', '在线'))
        r.appendChild(nm)
        r.appendChild(el('span', 'qs', t.singer || ''))
        const up = el('button', 'q-move', '↑'); up.title = '上移'; up.disabled = i === 0
        up.onclick = (e) => { e.stopPropagation(); const [it] = this.queue.splice(i, 1); this.queue.splice(i - 1, 0, it); if (this.index === i) this.index--; else if (this.index === i - 1) this.index++; this.renderQueue(); this.saveQ(0) }
        r.appendChild(up)
        const dn = el('button', 'q-move', '↓'); dn.title = '下移'; dn.disabled = i === this.queue.length - 1
        dn.onclick = (e) => { e.stopPropagation(); const [it] = this.queue.splice(i, 1); this.queue.splice(i + 1, 0, it); if (this.index === i) this.index++; else if (this.index === i + 1) this.index--; this.renderQueue(); this.saveQ(0) }
        r.appendChild(dn)
        const x = el('button', 'iconbtn q-x', '×')
        x.title = '从队列移除'
        x.onclick = (e) => {
          e.stopPropagation()
          this.queue.splice(i, 1)
          this._visited = null
          if (this.index > i) this.index--
          else if (this.index === i) { this.index = Math.max(0, i - 1); if (this.queue.length) this.start(); else this.stopAll() }
          this.renderQueue()
          this.saveQ(0)
        }
        r.appendChild(x)
        r.onclick = () => { this.index = i; this.start() }
        body.appendChild(r)
      })
    },
  }
  // ================= 第九轮：openspot 功能/设置吸收（MIT，独立实现） =================
  // 参考 BlackHatDevX/openspot-music-app 功能规格：主题三模式/语言/默认音源/
  // 旋转封面/趋势+地区/快捷操作/最近播放/队列清空移位/加入歌单多选/离线横幅/
  // 已保存媒体/首次引导/检查更新/分享 App/Spotify 公开歌单导入。
  const R9_REGIONS = [['auto', '自动'], ['华语', '华语'], ['欧美', '欧美'], ['日韩', '日韩'], ['粤语', '粤语'], ['民谣', '民谣'], ['电子', '电子']]
  const R9_LANGS = [['zh', '简体中文'], ['en', 'English']]
  const R9_I18N = {
    en: { '首页': 'Home', '歌单': 'Playlists', '在线音乐': 'Online', 'FM 电台': 'FM', '下载中心': 'Downloads', '全部歌曲': 'All Songs', '回收站': 'Trash', '设置': 'Settings', '播放队列': 'Queue', '歌词': 'Lyrics', '加入歌单': 'Add', '下载': 'Download', '分享': 'Share', '队列': 'Queue', '音量': 'Volume', '返回': 'Back' },
  }
  function r9Lang() { return localStorage.getItem('gusi_language') || 'zh' }
  function applyLanguage() {
    const lang = r9Lang()
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
    const dict = R9_I18N[lang] || {}
    document.querySelectorAll('[data-i18n-zh]').forEach(n => { n.textContent = dict[n.dataset.i18nZh] || n.dataset.i18nZh })
    // 侧栏与全屏底部标签：首次记录中文原文，切换时按词典替换（未覆盖文案保持中文）
    document.querySelectorAll('.side nav a, #queue .queue-head b').forEach(n => {
      if (!n.dataset.i18nZh) {
        const t = (n.textContent || '').trim()
        if (R9_I18N.en[t]) n.dataset.i18nZh = t
      }
      if (n.dataset.i18nZh) n.textContent = dict[n.dataset.i18nZh] || n.dataset.i18nZh
    })
  }
  function applyThemeMode(mode) {
    const m = ['light', 'dark', 'auto'].includes(mode) ? mode : (localStorage.getItem('gusi_theme_mode') || 'dark')
    localStorage.setItem('gusi_theme_mode', m)
    if (m === 'auto') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = m
    if (window.GusiGlass && window.GusiGlass.refreshPalette) window.GusiGlass.refreshPalette()
    return m
  }
  function r9Segment(options, current, onPick) {
    const box = el('div', 'set-segment')
    options.forEach(([val, label]) => {
      const b = el('button', val === current ? 'on' : '', label)
      b.type = 'button'
      b.onclick = () => { box.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); onPick(val) }
      box.appendChild(b)
    })
    return box
  }
  function r9Toggle(key, defOn, onChange) {
    const wrap = el('label', 'set-toggle')
    const cb = document.createElement('input'); cb.type = 'checkbox'
    cb.checked = localStorage.getItem(key) != null ? localStorage.getItem(key) !== 'off' : defOn
    cb.onchange = () => { localStorage.setItem(key, cb.checked ? 'on' : 'off'); if (onChange) onChange(cb.checked) }
    wrap.appendChild(cb); wrap.appendChild(el('span', 'set-toggle-track'))
    return wrap
  }
  function r9Row(grid, label, control) {
    grid.appendChild(el('span', 'set-k', label))
    const v = el('span', 'set-v'); v.appendChild(control); grid.appendChild(v)
  }
  function paintR9Settings(v) {
    const sec = el('section', 'set-section')
    sec.appendChild(el('h3', 'set-sec-h', '通用'))
    const grid = el('div', 'set-grid')
    r9Row(grid, '主题模式', r9Segment([['light', '浅色'], ['dark', '深色'], ['auto', '自动']], localStorage.getItem('gusi_theme_mode') || 'dark', (m) => { applyThemeMode(m); toast('主题：' + ({ light: '浅色', dark: '深色', auto: '跟随系统' }[m])) }))
    r9Row(grid, '语言', r9Segment(R9_LANGS, r9Lang(), (val) => { localStorage.setItem('gusi_language', val); applyLanguage(); toast(val === 'en' ? 'Language: English (chrome labels)' : '语言：简体中文') }))
    // 第十四轮：删除「默认音源」——聚合播放器恒为全平台综合召回、失败自动换源，不设单源默认
    r9Row(grid, '旋转封面', r9Toggle('gusi_rotating_cover', true, (on) => { if (!on) syncDiscSpin(false); else if (player.audio && !player.audio.paused) syncDiscSpin(true) }))
    r9Row(grid, '首页趋势', r9Toggle('gusi_trending', true))
    r9Row(grid, '趋势地区', r9Segment(R9_REGIONS, localStorage.getItem('gusi_region') || 'auto', (val) => { localStorage.setItem('gusi_region', val); toast('趋势地区：' + val) }))
    // 第三十四轮：音乐风格（入场多选的设置入口，预选已存、保存后推荐即时换口味）
    const styleBtn = el('button', 'btn', '选择风格')
    styleBtn.type = 'button'
    const paintStyleBtn = (styles) => { styleBtn.textContent = styles && styles.length ? styles.join(' · ') : '未选择 · 点此选择' }
    api('/api/prefs/styles').then(d => paintStyleBtn(d && d.styles)).catch(() => {})
    styleBtn.onclick = async () => {
      let cur = []
      try { const d = await api('/api/prefs/styles'); cur = (d && d.styles) || [] } catch {}
      openStylePicker(cur, (styles) => { paintStyleBtn(styles); toast(styles.length ? '音乐风格：' + styles.join(' · ') : '已清空音乐风格') })
    }
    r9Row(grid, '音乐风格', styleBtn)
    // 第三十四轮追加：绑定邮箱（找回密码用；注册没填的在这里补绑，更换需验当前密码）
    const emailBtn = el('button', 'btn', '加载中…')
    emailBtn.type = 'button'
    const paintEmailBtn = (email, builtin) => {
      emailBtn.textContent = builtin ? '内置账号不支持' : (email ? email + ' · 点此更换' : '未绑定 · 点此绑定')
      emailBtn.disabled = !!builtin
    }
    api('/api/account/email').then(d => paintEmailBtn(d && d.email, d && d.builtin)).catch(() => paintEmailBtn('', false))
    emailBtn.onclick = async () => {
      const email = await prompt2('绑定邮箱（用于找回密码）', '', '下一步')
      if (!email) return
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('邮箱格式不正确', true); return }
      const inp = $('#dlg-input'); inp.type = 'password'
      const password = await prompt2('输入当前密码确认', '', '绑定')
      inp.type = 'text'
      if (!password) return
      try {
        const d = await api('/api/account/email', { method: 'POST', body: { email, password } })
        paintEmailBtn(d.email, false)
        toast('邮箱已绑定：' + d.email)
      } catch (e) { toast(e.message || '绑定失败', true) }
    }
    r9Row(grid, '绑定邮箱', emailBtn)
    const updBtn = el('button', 'btn', '检查更新')
    updBtn.onclick = async () => {
      updBtn.disabled = true
      try {
        const d = await api('/version')
        const r = await fetch(BASE + '/api/app/latest', { cache: 'no-store' }).then(x => x.ok ? x.json() : null).catch(() => null)
        toast('服务端 v' + (d.version || '?') + (r && r.versionName ? ' · 客户端最新 v' + r.versionName : '') + ' · 网页 v1.0.102')
      } catch (e) { toast('检查更新失败：' + e.message, true) }
      updBtn.disabled = false
    }
    r9Row(grid, '版本', updBtn)
    const shareBtn = el('button', 'btn', '分享应用')
    shareBtn.onclick = async () => {
      const text = '古四音乐 · NAS 私人音乐库 ' + location.origin + BASE + '/'
      try {
        if (navigator.share) await navigator.share({ title: '古四音乐', text, url: location.origin + BASE + '/' })
        else { await navigator.clipboard.writeText(text); toast('分享文案已复制') }
      } catch {}
    }
    r9Row(grid, '分享', shareBtn)
    sec.appendChild(grid)
    sec.appendChild(el('p', 'set-hint', '功能规格参考 openspot-music-app（MIT，Copyright Jash Gro），独立实现；语言目前覆盖导航/播放器等界面标签，正文保持中文。'))
    v.appendChild(sec)
  }
  // 第四十轮追加：首页顶部四卡（私人歌单/推荐歌曲/热门潮流趋势/我喜欢）
  // 不再标题下罗列十几首：四张卡片，私人歌单=私人漫游 FM 式直接播放，
  // 推荐/趋势/我喜欢跳歌单式界面选播。
  async function playPrivateRoam(card) {
    if (card) card.classList.add('busy')
    try {
      const d = await api('/api/playlists')
      const mine = (d.playlists || []).filter(pl => pl.id !== 'love')
      const ids = mine.length ? mine.map(pl => pl.id) : ['love']
      const details = await Promise.all(ids.map(id =>
        api('/api/playlists/' + encodeURIComponent(id)).catch(() => ({ tracks: [] }))))
      const seen = new Set(); const tracks = []
      details.forEach(dd => (dd.tracks || []).forEach(tr => {
        if (tr.missing) return
        const k = tr.kind === 'online' ? tr.source + ':' + (tr.rid || tr.id) : 'local:' + tr.id
        if (!seen.has(k)) { seen.add(k); tracks.push(tr) }
      }))
      if (!tracks.length) {
        toast('还没有私人歌单里的歌，先建一个歌单收些歌进来', true)
        location.hash = '#/playlists'
        return
      }
      player.shufflePlay(tracks)
      toast('私人漫游 · ' + tracks.length + ' 首随机播放')
    } catch (e) { toast('私人漫游启动失败：' + e.message, true) }
    finally { if (card) card.classList.remove('busy') }
  }
  function paintHomeTop(v) {
    const box = el('div', 'home-cards')
    v.appendChild(box)
    const mkCard = (cls, glyph, title, sub, action) => {
      const card = el('button', 'home-card ' + cls)
      card.type = 'button'
      const gl=el('span','hc-glyph');gl.innerHTML=glyph;card.appendChild(gl)
      const body = el('span', 'hc-body')
      body.appendChild(el('span', 'hc-title', title))
      const subEl = el('span', 'hc-sub', sub)
      body.appendChild(subEl)
      card.appendChild(body)
      const go=el('span','hc-go');go.innerHTML=cls==='hc-private'?'<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M9 6.2v11.6c0 .8.9 1.3 1.6.9l9-5.8c.6-.4.6-1.4 0-1.8l-9-5.8c-.7-.4-1.6.1-1.6.9Z"/></svg>':'<svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>';card.appendChild(go)
      card.onclick = () => action(card)
      box.appendChild(card)
      return subEl
    }
    const subPrivate = mkCard('hc-private', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2"/><path class="ic-duo-s" d="M12 3.8a8.2 8.2 0 0 1 7.1 4.1"/><path d="M9.5 9.5v5M12 7.8v8.4M14.5 10.2v3.6"/></svg>', '私人歌单', '私人漫游 · 点开就播',
      card => playPrivateRoam(card))
    const subRec = mkCard('hc-rec', '<svg viewBox="0 0 24 24"><path d="M12 3.6c.7 4.6 2.2 6.7 6.8 7.6-4.6.9-6.1 3-6.8 7.6-.7-4.6-2.2-6.7-6.8-7.6C9.8 10.3 11.3 8.2 12 3.6Z"/><circle class="ic-duo" cx="18.6" cy="17.8" r="1.5"/></svg>', '推荐歌曲', '按你的口味生成',
      () => { location.hash = '#/mix/guess' })
    const subTrend = mkCard('hc-trend', '<svg viewBox="0 0 24 24"><path d="M4.5 19.5h15"/><path d="M6 15.5 10 11l3 2.6 5-6.1"/><path class="ic-duo-s" d="M14.6 7.2H18v3.4"/></svg>', '热门潮流趋势', '全平台热门聚合',
      () => { location.hash = '#/trend' })
    const subLove = mkCard('hc-love', '<svg viewBox="0 0 24 24"><path d="M12 20.4s-7.6-4.8-7.6-9.9A4.35 4.35 0 0 1 12 7.7a4.35 4.35 0 0 1 7.6 2.8c0 5.1-7.6 9.9-7.6 9.9Z"/><circle class="ic-duo" cx="17.6" cy="5.4" r="1.5"/></svg>', '我喜欢', '收藏的都在这里',
      () => { location.hash = '#/playlist/love' })
    api('/api/playlists').then(d => {
      const mine = (d.playlists || []).filter(pl => pl.id !== 'love')
      const n = mine.reduce((s, pl) => s + (pl.count || 0), 0)
      if (box.isConnected) subPrivate.textContent = mine.length
        ? mine.length + ' 个歌单 · ' + n + ' 首 · 私人漫游'
        : '私人漫游 · 点开就播'
    }).catch(() => {})
    api('/api/for-you').then(d => {
      const n = ((d.guess && d.guess.tracks) || []).length
      if (box.isConnected && n) subRec.textContent = '为你挑了 ' + n + ' 首'
    }).catch(() => {})
    api('/api/playlists/love').then(d => {
      const n = (d.tracks || []).filter(tr => !tr.missing).length
      if (box.isConnected) subLove.textContent = n ? '已收藏 ' + n + ' 首' : '点歌曲旁的心形收藏'
    }).catch(() => {})
  }
  // 热门潮流趋势：歌单式界面（ hero + 播放全部/随机 + 列表选播 ）
  routes.trend = async () => {
    setActiveNav('home')
    const v = $('#view')
    v.appendChild(skeletonRows(4))
    const region = localStorage.getItem('gusi_region') || 'auto'
    const kw = region === 'auto' ? '热门' : region + ' 热门'
    let tracks = []
    try {
      const d = await api('/api/online/search?source=all&type=song&size=30&q=' + encodeURIComponent(kw))
      tracks = (d.list || []).map(tr => ({ ...tr, online: true, kind: 'online' }))
    } catch {}
    v.querySelectorAll('.sk-wrap').forEach(s => s.remove())
    const hero = el('div', 'fy-hero')
    hero.appendChild(fyCover(tracks, 'fy-cov big'))
    const box = el('div')
    const crumb = el('div', 'crumb', '‹ 首页')
    crumb.onclick = () => { location.hash = '#/home' }
    box.appendChild(crumb)
    box.appendChild(el('h2', null, '热门潮流趋势'))
    box.appendChild(el('div', 'meta', '全平台聚合热门 · ' + tracks.length + ' 首'))
    const btns = el('div', 'btns')
    const pb = el('button', 'btn primary')
    pb.innerHTML = SVG.play + '<span>播放全部</span>'
    pb.onclick = () => player.play(tracks, 0)
    const sb = shuffleBtn('随机播放')
    sb.onclick = () => player.shufflePlay(tracks)
    btns.appendChild(pb); btns.appendChild(sb)
    box.appendChild(btns)
    hero.appendChild(box)
    v.appendChild(hero)
    if (!tracks.length) {
      v.appendChild(el('div', 'empty', '趋势暂时取不到，稍后再来看看。'))
      return
    }
    v.appendChild(mixTable(tracks))
  }
  function paintHomeRecent(v) {
    const box = el('div', 'home-recent')
    v.appendChild(box)
    api('/api/played').then(d => {
      const list = (d.tracks || []).slice(0, 10)
      if (!list.length || !box.isConnected) return
      const head = el('div', 'row-head'); head.appendChild(el('h3', null, '继续收听'))
      box.appendChild(head)
      const row = el('div', 'recent-row')
      list.forEach(t => {
        const c = el('button', 'recent-card')
        const cov = el('div', 'cover')
        cov.appendChild(coverImg(t.hasCover ? t : null, null, (t.singer || '') + (t.name || '')))
        c.appendChild(cov)
        c.appendChild(el('div', 't', t.name || ''))
        c.appendChild(el('div', 's', t.singer || ''))
        c.onclick = () => player.play(list, list.indexOf(t))
        row.appendChild(c)
      })
      box.appendChild(row)
    }).catch(() => {})
  }
  function paintHomeTrending(v) {
    if (localStorage.getItem('gusi_trending') === 'off') return
    const region = localStorage.getItem('gusi_region') || 'auto'
    const box = el('div', 'home-trending')
    v.appendChild(box)
    const kw = region === 'auto' ? '热门' : region + ' 热门'
    api('/api/online/search?source=all&type=song&size=12&q=' + encodeURIComponent(kw)).then(d => {
      const list = (d.list || []).slice(0, 12)
      if (!list.length || !box.isConnected) return
      const head = el('div', 'row-head')
      head.appendChild(el('h3', null, '趋势 · ' + (region === 'auto' ? '热门' : region)))
      box.appendChild(head)
      box.appendChild(sectionTracks(list.map(t => ({ ...t, online: true })), {}))
    }).catch(() => {})
  }
  function paintSavedMedia(area, opt) {
    let saved = []
    try { saved = JSON.parse(localStorage.getItem('gusi_saved_media') || '[]') } catch {}
    if (opt && opt.hideEmpty && !saved.length) return
    const box = el('div', 'saved-media')
    const head = el('div', 'row-head'); head.appendChild(el('h3', null, '已保存'))
    box.appendChild(head)
    if (!saved.length) {
      box.appendChild(el('p', 'hint', '在专辑/歌手详情页点「保存」后会出现在这里。'))
    } else {
      const grid = el('div', 'saved-grid')
      saved.forEach((it, i) => {
        const c = el('button', 'saved-card')
        const cov = el('div', 'cover')
        if (it.pic) { const img = document.createElement('img'); img.src = it.pic; img.alt = ''; cov.appendChild(img) }
        else cov.appendChild(el('div', 'fy-cov-ph', '♪'))
        c.appendChild(cov)
        c.appendChild(el('div', 't', it.name))
        c.appendChild(el('div', 's', it.type === 'album' ? '专辑' : '歌手'))
        const rm = el('span', 'rm', '×'); rm.title = '移除'
        rm.onclick = (e) => { e.stopPropagation(); saved.splice(i, 1); localStorage.setItem('gusi_saved_media', JSON.stringify(saved)); route() }
        c.appendChild(rm)
        c.onclick = () => { location.hash = it.hash }
        grid.appendChild(c)
      })
      box.appendChild(grid)
    }
    area.appendChild(box)
  }
  function saveMedia(item) {
    let saved = []
    try { saved = JSON.parse(localStorage.getItem('gusi_saved_media') || '[]') } catch {}
    if (saved.some(x => x.hash === item.hash)) { toast('已经保存过了'); return }
    saved.unshift(item)
    localStorage.setItem('gusi_saved_media', JSON.stringify(saved.slice(0, 60)))
    toast('已保存到首页「已保存」')
  }
  function paintSpotifyImport(area, presetUrl) {
    const inp = el('input'); inp.type = 'text'; inp.maxLength = 1500
    const btn = el('button', 'btn primary', '导入预览')
    if (!presetUrl) { const bar = el('div', 'dl-search-bar'); bar.appendChild(inp); bar.appendChild(btn); area.appendChild(bar) }
    const result = el('div', 'dl-import-result'); area.appendChild(result)
    btn.onclick = async () => {
      const url = inp.value.trim()
      if (!url) { toast('请先粘贴 Spotify 歌单链接', true); return }
      btn.disabled = true; btn.textContent = '匹配中…'
      result.innerHTML = ''; result.appendChild(el('p', 'hint', '正在读取公开清单并逐首匹配…'))
      try {
        const d = await api('/api/online/import-spotify?url=' + encodeURIComponent(url))
        result.innerHTML = ''
        result.appendChild(el('div', 'coll-name', d.name || 'Spotify 歌单'))
        result.appendChild(el('div', 'coll-sub', '共 ' + d.total + ' 首 · 匹配成功 ' + d.matched + ' 首' + (d.unmatched && d.unmatched.length ? ' · 未匹配 ' + d.unmatched.length + ' 首' : '')))
        const btns = el('div', 'btns')
        const create = el('button', 'btn primary', '建为我的歌单')
        create.onclick = async () => {
          create.disabled = true
          try {
            const name = await prompt2('歌单名称', d.name || 'Spotify 导入', '创建')
            if (!name) return
            const made = await api('/api/playlists', { method: 'POST', body: { name } })
            const id = made.id || made.playlist?.id
            const added = await api('/api/playlists/' + encodeURIComponent(id) + '/add', {
              method: 'POST',
              body: { online: (d.list || []).map(t => ({ source: t.source, rid: t.rid || t.id, name: t.name, singer: t.singer, album: t.album, intervalMs: t.intervalMs, pic: t.pic })) },
            })
            toast('已创建歌单并加入 ' + (added.added ?? d.matched) + ' 首')
            refreshPlaylists()
          } catch (e) { toast(e.message, true) }
          create.disabled = false
        }
        btns.appendChild(create)
        result.appendChild(btns)
        if (d.list && d.list.length) result.appendChild(sectionTracks(d.list.map(t => ({ ...t, online: true })), {}))
        if (d.unmatched && d.unmatched.length) result.appendChild(el('p', 'hint', '未匹配：' + d.unmatched.slice(0, 8).join('；') + (d.unmatched.length > 8 ? '…' : '')))
      } catch (e) {
        result.innerHTML = ''; result.appendChild(el('p', 'hint', '导入失败：' + e.message))
      }
      btn.disabled = false; btn.textContent = '导入预览'
    }
    if (presetUrl) { inp.value = presetUrl; btn.onclick() }
  }
  // 第十一轮：清单文件导入 + 打分确认（LenoMusic 吸收，Apache-2.0 口径独立实现）。
  // CSV/M3U/M3U8/TXT 粘贴文本（不上传文件） → 服务端解析+全源搜索打分分档 → 人工确认
  // （勾选/改选候选）→ 建歌单或入下载队列。高置信默认勾选，其余必须人工勾。
  function paintListImport(area, presetText) {
    const ta = el('textarea', 'li-text')
    ta.rows = 4
    const btn = el('button', 'btn primary', '解析并打分')
    let filename = ''
    if (!presetText) {
      ta.placeholder = '粘贴 CSV / M3U / M3U8 / TXT 清单文本（不接受文件上传）…'
      const bar = el('div', 'dl-search-bar with-textarea')
      bar.appendChild(ta); bar.appendChild(btn)
      area.appendChild(bar)
    }
    const result = el('div', 'dl-import-result li-result')
    area.appendChild(result)
    btn.onclick = async () => {
      const text = ta.value.trim()
      if (!text) { toast('请先粘贴清单文本', true); return }
      btn.disabled = true; btn.textContent = '打分中…'
      result.innerHTML = ''; result.appendChild(el('p', 'hint', '正在解析清单并逐行全源搜索打分…'))
      try {
        const d = await api('/api/online/import-list', { method: 'POST', body: { text, filename } })
        result.innerHTML = ''
        const c = d.counts || {}
        result.appendChild(el('div', 'coll-name', d.playlist || '清单导入确认'))
        result.appendChild(el('div', 'coll-sub',
          '格式 ' + String(d.format || '').toUpperCase() + ' · 共 ' + d.total + ' 行' +
          (d.shown < d.total ? '（仅处理前 ' + d.shown + ' 行）' : '') +
          ' · 高置信 ' + (c.high || 0) + ' / 建议核对 ' + (c.mid || 0) + ' / 低分 ' + (c.low || 0) + ' / 未匹配 ' + (c.none || 0)))
        const rows = d.rows || []
        const state = rows.map(r => ({
          pick: r.candidates && r.candidates.length ? Math.max(0, r.autoPick) : -1,
          checked: r.autoPick >= 0,
        }))
        const list = el('div', 'li-rows')
        rows.forEach((r, i) => {
          const rowEl = el('div', 'li-row tier-' + r.tier)
          const ck = el('input', 'li-ck'); ck.type = 'checkbox'; ck.checked = state[i].checked
          ck.disabled = !(r.candidates && r.candidates.length)
          ck.onchange = () => { state[i].checked = ck.checked; syncCount() }
          const want = el('div', 'li-want')
          want.appendChild(el('div', 'li-title', r.want.title))
          want.appendChild(el('div', 'li-sub', (r.want.artist || '（清单未写歌手）') + (r.want.album ? ' · ' + r.want.album : '')))
          const badge = el('span', 'li-badge tier-' + r.tier, r.tierLabel + ' ' + r.bestScore)
          const sel = el('select', 'li-sel')
          if (!r.candidates || !r.candidates.length) {
            const o = el('option', null, '未找到候选'); o.value = '-1'; sel.appendChild(o); sel.disabled = true
          } else {
            r.candidates.forEach((cand, ci) => {
              const o = el('option', null,
                cand.score + ' 分 · ' + cand.name + ' — ' + cand.singer + '（' + srcName(cand.source) + (cand.album ? ' · ' + cand.album : '') + '）')
              o.value = String(ci); sel.appendChild(o)
            })
            sel.value = String(state[i].pick)
          }
          sel.onchange = () => { state[i].pick = Number(sel.value) }
          rowEl.appendChild(ck); rowEl.appendChild(want); rowEl.appendChild(badge); rowEl.appendChild(sel)
          list.appendChild(rowEl)
        })
        result.appendChild(list)
        const picked = () => rows.map((r, i) => (state[i].checked && state[i].pick >= 0) ? r.candidates[state[i].pick] : null).filter(Boolean)
        const btns = el('div', 'btns li-btns')
        const bCreate = el('button', 'btn primary')
        const bDl = el('button', 'btn', '加入下载队列')
        const syncCount = () => { bCreate.textContent = '建为我的歌单（已勾选 ' + picked().length + ' 首）' }
        syncCount()
        bCreate.onclick = async () => {
          const list2 = picked()
          if (!list2.length) { toast('先勾选要导入的歌曲', true); return }
          bCreate.disabled = true
          try {
            const name = await prompt2('歌单名称', d.playlist || '清单导入', '创建')
            if (!name) return
            const made = await api('/api/playlists', { method: 'POST', body: { name } })
            const id = made.id || made.playlist?.id
            const added = await api('/api/playlists/' + encodeURIComponent(id) + '/add', {
              method: 'POST',
              body: { online: list2.map(t => ({ source: t.source, rid: t.rid || t.id, name: t.name, singer: t.singer, album: t.album, intervalMs: t.intervalMs, pic: t.pic })) },
            })
            toast('已创建歌单并加入 ' + (added.added ?? list2.length) + ' 首')
            refreshPlaylists()
          } catch (e) { toast(e.message, true) }
          bCreate.disabled = false
        }
        bDl.onclick = () => {
          const list2 = picked()
          if (!list2.length) { toast('先勾选要下载的歌曲', true); return }
          askDownload(asOnlineRows(list2), bDl)
        }
        btns.appendChild(bCreate); btns.appendChild(bDl)
        result.appendChild(btns)
      } catch (e) {
        result.innerHTML = ''; result.appendChild(el('p', 'hint', '导入失败：' + e.message))
      }
      btn.disabled = false; btn.textContent = '解析并打分'
    }
    if (presetText) { ta.value = presetText; btn.onclick() }
  }
  async function openAddToPlaylist() {
    const t = player.cur
    if (!t) { toast('还没有正在播放的曲目', true); return }
    await refreshPlaylists()
    const targets = playlistsCache.filter(p => p.id !== 'love')
    const box = $('#addpl-dialog'), listBox = $('#addpl-list')
    listBox.innerHTML = ''
    if (!targets.length) listBox.appendChild(el('p', 'hint', '还没有歌单，先在歌单页新建一个。'))
    const chosen = new Set()
    targets.forEach(pl => {
      const row = el('button', 'addpl-row')
      row.appendChild(el('span', 'ck', ''))
      row.appendChild(el('span', null, pl.name + (pl.count != null ? ' · ' + pl.count + ' 首' : '')))
      row.onclick = () => {
        const on = !chosen.has(pl.id)
        if (on) chosen.add(pl.id); else chosen.delete(pl.id)
        row.classList.toggle('on', on)
        row.querySelector('.ck').textContent = on ? '✓' : ''
      }
      listBox.appendChild(row)
    })
    box.hidden = false
    $('#addpl-cancel').onclick = () => { box.hidden = true }
    $('#addpl-ok').onclick = async () => {
      box.hidden = true
      if (!chosen.size) return
      let added = 0
      for (const id of chosen) {
        try {
          const body = t.kind === 'online'
            ? { online: [{ source: t.source, rid: t.rid || t.id, name: t.name, singer: t.singer, album: t.album, intervalMs: t.intervalMs, pic: t.pic }] }
            : { trackIds: [String(t.id)] }
          const r = await api('/api/playlists/' + encodeURIComponent(id) + '/add', { method: 'POST', body })
          added += r.added || 0
        } catch (e) { toast(e.message, true) }
      }
      toast(added ? '已加入 ' + chosen.size + ' 个歌单' : '歌单中已有这首歌')
      refreshPlaylists()
    }
  }
  function initR9() {
    applyThemeMode()
    applyLanguage()
    const paintOffline = () => { const b = $('#offline-banner'); if (b) b.hidden = navigator.onLine }
    window.addEventListener('online', paintOffline)
    window.addEventListener('offline', paintOffline)
    paintOffline()
    const npMore = document.getElementById('np-more')
    if (npMore) npMore.onclick = (e) => { e.stopPropagation(); openNpMore(npMore) }
    const lfMore = document.getElementById('lf-more')
    if (lfMore) lfMore.onclick = (e) => { e.stopPropagation(); openNpMore(lfMore, true) }
    const artist = document.getElementById('lf-artist')
    if (artist) { artist.style.cursor = 'pointer'; artist.title = '搜索这位歌手'; artist.onclick = () => { const name = (artist.textContent || '').trim(); if (!name) return; togglePlayPage(false, { skipHistory: true }); location.hash = '#/search?q=' + encodeURIComponent(name) } }
    const qc = document.getElementById('queue-clear')
    if (qc) qc.onclick = async () => {
      if (!player.queue.length) return
      if (!(await confirm2('清空队列', '确定清空播放队列？'))) return
      player.queue = []; player.index = -1; player._visited = null
      if (player.stopAll) player.stopAll()
      player.renderQueue(); player.saveQ(0)
      toast('队列已清空')
    }
    const qm = document.getElementById('queue-mode')
    if (qm) qm.onclick = () => player.cycleMode()
  }

  initSfxUi()
  player.init()
  initR9()

  // ---------------- 歌词 ----------------
  /**
   * LRC 时间标签 → 秒（**必须与 audio.currentTime 同单位**）。
   *
   * 2026-09-17 主人：「歌词和播放进程没对齐」。
   * 根因就在这一行：`分钟×60 + 秒` 算出来的是**秒**，却把小数部分
   * `Number('0.'+m[3]) * 1000` 当**毫秒**往秒上加了。于是任何带小数的时间标签
   * 都被放大上千倍 —— `[00:12.50]` 变成 512（本该 12.5 秒亮的句子排到 8 分半），
   * 而 `[01:02.00]` 这种小数位为 0 的碰巧没事。更糟的是随后按这个假时间排序，
   * 整篇歌词被**打乱**：原本 12.5s 的第一句排到了 62s 的第三句后面，
   * 表现就是「高亮乱跳、和进度条对不上」。
   *
   * 现在统一按秒算：小数位补足三位当毫秒（`.5` / `.50` / `.500` 都是 500ms，
   * `.005` 是 5ms），与服务端写内嵌歌词那份 parseLrc（server/src/downloads/tags.ts）
   * 口径一致 —— 同一条 LRC 在界面、在内嵌标签里必须是同一个时间轴。
   */
  function parseLrc(text) {
    const lines = []
    for (const raw of String(text || '').split(/\r?\n/)) {
      const times = [...raw.matchAll(/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)]
      if (!times.length) continue
      const content = raw.replace(/\[[^\]]*\]/g, '').trim()
      if (!content) continue
      for (const m of times) {
        const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0   // 补足三位＝毫秒数
        lines.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac / 1000, text: content })
      }
    }
    return lines.sort((a, b) => a.t - b.t)
  }

  // 主歌词行 → 最近时间戳（±300ms 内）的翻译文本
  function matchTr(lines, tlText) {
    const trs = parseLrc(tlText)
    if (!trs.length) return {}
    const map = {}
    const used = new Array(trs.length).fill(false)
    for (let i = 0; i < lines.length; i++) {
      let best = -1
      let bestD = 301
      for (let j = 0; j < trs.length; j++) {
        if (used[j]) continue
        const d = Math.abs(trs[j].t - lines[i].t)
        if (d < bestD) { bestD = d; best = j }
      }
      if (best >= 0) { used[best] = true; map[i] = trs[best].text }
    }
    return map
  }

  async function loadLyric(pl, track) {
    pl.lyric = null
    pl.lyricIdx = -1
    $('#lf-title').textContent = track.name || ''
    const lfArtist = document.getElementById('lf-artist')
    if (lfArtist) lfArtist.textContent = track.singer || '未知歌手'
    const lfAlbum = document.getElementById('lf-album')
    if (lfAlbum) lfAlbum.textContent = (track.album && track.album !== '未知专辑') ? track.album : '' 
    const body = $('#lf-body')
    body.innerHTML = ''
    let d
    if (track.kind === 'online') {
      // 第十一轮：酷我补上歌词通道（含 lrcx 逐字），与 wy/mg/kg/soda 一起走
      // 服务端 /api/online/lyric；源不支持时服务端回空文本，下面显示空态。
      try {
        d = await api('/api/online/lyric?source=' + encodeURIComponent(track.source) + '&rid=' + encodeURIComponent(track.rid))
      } catch {
        d = null
      }
    } else {
      try {
        d = await api('/media/lyric/' + encodeURIComponent(track.id))
      } catch {
        d = null
      }
    }
    if (pl.cur !== track) return
    if (!d) { body.appendChild(el('p', 'none', '♪ 暂无歌词 ♪')); return }
    // 第十一轮逐字：服务端 wordLines（含可信逐字 words 与内嵌译文 tr）优先；
    // 无逐字数据自动退回 parseLrc 逐行，不报错。译文并行保留（tr 或 tlyric 匹配）。
    const wordLines = Array.isArray(d.wordLines) ? d.wordLines : []
    const lines = wordLines.length
      ? wordLines.map(l => ({ t: l.t, text: l.text, words: l.words || null, tr: l.tr || '' }))
      : parseLrc(d.lyric)
    if (!lines.length) { body.appendChild(el('p', 'none', '♪ 暂无歌词 ♪')); return }
    pl.lyric = lines
    const trMap = matchTr(lines, d.tlyric || '')
    lines.forEach((ln, i) => {
      const p = el('p', ln.words ? 'wl' : null)
      if (ln.words) {
        ln.words.forEach((w, wi) => {
          const sp = el('span', 'w', w.text)
          sp.dataset.t = String(w.t)
          const next = ln.words[wi + 1]
          sp.dataset.d = String(w.d > 0 ? w.d : (next ? Math.max(0.12, next.t - w.t) : 0.4))
          p.appendChild(sp)
        })
        // 逐字文本与整行文本不一致（空格等）时补齐尾巴，避免丢字
        const joined = ln.words.map(w => w.text).join('')
        if (ln.text.startsWith(joined) && ln.text.length > joined.length) {
          p.appendChild(document.createTextNode(ln.text.slice(joined.length)))
        }
      } else {
        p.textContent = ln.text
      }
      p.dataset.i = String(i)
      p.onclick = () => { pl.audio.currentTime = ln.t }
      body.appendChild(p)
      const trText = ln.tr || trMap[i]
      if (trText) {
        const tp = el('p', 'tr', trText)
        tp.dataset.i = String(i)
        tp.onclick = () => { pl.audio.currentTime = ln.t }
        body.appendChild(tp)
      }
    })
  }

  /**
   * 把当前行滚到歌词区正中。
   *
   * 不用 `scrollIntoView` 有两个原因：
   *   ① 它会连带滚动所有可滚动祖先（页面也跟着走）；
   *   ② `.lf-body` 上有 `scroll-behavior: smooth`，快歌 1~2 秒就换行，容器还在
   *      上一段动画里就被下一行叫走 —— 视觉上就是「高亮在第 20 行，屏幕中间
   *      还停在第 18 行」，也就是主人说的对不上。
   * 所以自己算落点、自己给两种走法：相邻换行走平滑，跳转（拖进度条 / 刚打开
   * 歌词页 / 上一行与当前行隔着好几行）**立即**落位 —— 平滑动画横跨半首歌毫无意义，
   * 而且落位期间读到的位置是半路的（实测差 24px，「看着就是没对齐」）。
   * 注意 behavior 只能写 'instant'：写 'auto' 等于「用 CSS 里那个值」，
   * 而 .lf-body 上正是 `scroll-behavior: smooth`，等于没改。
   */
  function centerLyric(body, el, instant) {
    const br = body.getBoundingClientRect()
    const er = el.getBoundingClientRect()
    const top = body.scrollTop + (er.top + er.height / 2) - (br.top + br.height / 2)
    body.scrollTo({ top: Math.max(0, top), behavior: instant ? 'instant' : 'smooth' })
  }

  function syncLyric(pl, force) {
    if (!pl.lyric || !pl.lyric.length) return
    const t = pl.audio.currentTime
    let idx = -1
    for (let i = 0; i < pl.lyric.length; i++) {
      if (pl.lyric[i].t <= t + 0.2) idx = i
      else break
    }
    const prev = pl.lyricIdx
    const body = $('#lf-body')
    // 歌词页关着的时候不写 DOM，但要把行号记住；重新打开时靠 force 再对齐一次
    if ($('#lyric-full').hidden) { pl.lyricIdx = idx; return }
    // 第十一轮：同一行内也要随播放进度推进逐字刷色（timeupdate 约 4Hz 驱动）
    if (idx === prev && !force) { paintKaraoke(body, idx, t); return }
    pl.lyricIdx = idx
    // 只点亮主歌词行：翻译行（.tr）与主行共用一个 data-i，以前一起被点亮，
    // 于是「当前行的译文」也被套上 20px/650 的当前行样式，比主行还显眼。
    // 译文该有的样子是 `.lf-body p.on + p.tr` 那条规则（跟随主行变亮），不是抢主行的字号。
    body.querySelectorAll('p:not(.tr)').forEach(p => p.classList.toggle('on', Number(p.dataset.i) === idx))
    const on = body.querySelector('p:not(.tr)[data-i="' + idx + '"]')
    paintKaraoke(body, idx, t)
    // 隔行跳转（拖了进度条）或首次对齐：别播动画，直接落到那条
    if (on) centerLyric(body, on, !!force || idx - prev > 1 || idx < prev)
  }

  // 第十一轮卡拉 OK 逐字刷色：当前行每个字按 (now-起点)/时长 算填充比例 --wp，
  // CSS 用霓虹双色渐变 background-clip:text 填充；正在唱的字加 .cur 高亮辉光。
  // 无逐字数据的行没有 .w span，本函数自然无操作（退回逐行高亮）。
  function paintKaraoke(body, idx, t) {
    const on = body.querySelector('p.wl[data-i="' + idx + '"]')
    if (!on) return
    on.querySelectorAll('.w').forEach(sp => {
      const wt = Number(sp.dataset.t), wd = Math.max(0.05, Number(sp.dataset.d) || 0.4)
      const p = Math.min(1, Math.max(0, (t - wt) / wd))
      sp.style.setProperty('--wp', p.toFixed(3))
      sp.classList.toggle('cur', p > 0 && p < 1)
      sp.classList.toggle('sung', p >= 1)
    })
  }
  window.__r11 = { paintKaraoke }

  // ---------------- 启动 ----------------
  /**
   * 冷启动「连不上服务器」的界面。
   *
   * 2026-09-17 主人：「每次关闭后台再打开，还要输入账号密码」。
   * 旧写法把「/me 抛错」一律当成没登录（`catch { showLogin() }`），而冷启动那一两秒里
   * 请求失败太常见了（Wi‑Fi 刚醒、服务端在忙、安卓壳刚把 WebView 拉起来），
   * 于是每次打开都被踢到登录页 —— 看着就是「又要重新输账号密码」。
   * 现在只有服务端明确回 401（会话真的没了）才回登录页；连不上就给这个界面，
   * **不清 token**：网络一恢复点「重试」就进去了。
   */
  function showOffline(msg) {
    $('#login').hidden = true
    $('#shell').hidden = true
    $('#net-err').hidden = false
    $('#net-err-detail').textContent = msg || '请检查手机与 NAS 是否在同一网络'
  }
  $('#net-retry').onclick = () => { $('#net-err').hidden = true; boot() }
  // 兜底出口：万一这个 token 在服务端已经不认了（但没回 401），别把人锁在这屏
  $('#net-login').onclick = () => { $('#net-err').hidden = true; showLogin() }

  async function boot() {
    // PWA：Service Worker 注册（外部脚本，不受 CSP script-src 限制；失败静默）
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {})
    }
    if (resetToken) return showLogin()
    if (!token) return showLogin()
    // 冷启动重试：只有 401 才算「会话过期」（api() 已经顺手清掉 token），
    // 其它错（fetch 直接抛的网络错误、5xx、超时）退避重试，重试完还不行就
    // 给「连不上 + 重试」界面，而不是登录页。理由见 showOffline 的注释。
    const waits = [0, 400, 1000, 2200]
    for (let i = 0; i < waits.length; i++) {
      if (waits[i]) await new Promise((r) => setTimeout(r, waits[i]))
      try {
        const d = await api('/me')
        me = { name: d.name }
        $('#net-err').hidden = true
        return enterApp()
      } catch (e) {
        if (e && e.auth) return showLogin()
        if (i === waits.length - 1) {
          // 服务端明确回了个错（5xx…）就照实说；fetch 直接抛（网络层）时它给的
          // 是「Failed to fetch」这种英文，不如换成主人自己能动手查的一句
          return showOffline(e && e.status ? e.message : '看下手机和 NAS 是不是同一个网络、fnOS 里这个应用还在不在运行')
        }
      }
    }
  }
  bindGlobalKeys()
  boot()
})()
