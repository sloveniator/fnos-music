/* ============================================================
 * 古四音乐 · 管理后台
 * 零构建原生三件套（index.html + admin.css + admin.js）
 * 认证：POST /admin/login → token → X-Admin-Token 头
 * 说明：CSP script-src 'self'，全部逻辑在本文件；'$' 是
 * document.querySelector 的简写，check-ids.js 用它核对静态 id。
 * ============================================================ */
'use strict'

const $ = (s) => document.querySelector(s)
const $$ = (s) => Array.from(document.querySelectorAll(s))

// 皮肤（v1.0.55）：8 款霓虹系与 Android/消费者端同步，共享 localStorage gusi_skin，浅/深色仍由系统自动切换。
// 默认霓虹电光 neon 无 data-skin；旧 5 款 id 按迁移映射转换并写回，不重置用户选择。
;(function () {
  const LEGACY_SKINS = { vinyl: 'neon', klein: 'blue', burgundy: 'red', mint: 'green', coral: 'pink', aurora: 'violet', teal: 'green', blue: 'blue', indigo: 'violet', rose: 'red', amber: 'neon' }
  const raw = localStorage.getItem('gusi_skin')
  const s = LEGACY_SKINS[raw] || raw
  if (s !== raw) localStorage.setItem('gusi_skin', s)
  if (['green', 'red', 'blue', 'pink', 'obsidian', 'violet', 'ice'].includes(s)) document.documentElement.dataset.skin = s
})()

// 网关前缀自适应：后台可能部署在 <base>/admin/ 下
//   直连端口  '/admin/'                 → BASE = ''
//   fnOS 网关 '/app/gusi-music/admin/'  → BASE = '/app/gusi-music'
// 所有请求 URL 都必须经 withBase 拼接：否则经网关访问会打到网关根路径（如 /admin/login）、
// 网关没有该路由 → HTTP 404（消费者端 ui/app/assets/app.js 的 BASE 同理）
const BASE = location.pathname.replace(/\/admin(\/.*)?$/, '')
const withBase = (p) => (p && p.charAt(0) === '/' ? BASE + p : p)

// ---------------- 状态 ----------------
let TOKEN = localStorage.getItem('gusi-admin-token') || ''
let STREAM_TOKEN = ''
// Tab 深链：/admin/#sources 直接落到「音源与代理」（消费者端 FM 的「去管理后台开启」就指这里）
const TAB_IDS = ['overview', 'users', 'library', 'tenants', 'downloads', 'sources', 'shares']
const tabFromHash = () => {
  const h = (location.hash || '').replace(/^#/, '')
  return TAB_IDS.indexOf(h) >= 0 ? h : 'overview'
}
let CURRENT_TAB = tabFromHash()

// 曲库页状态
let lib = { q: '', page: 1, size: 50, total: 0, tracks: [], sel: new Set(), settings: null, dirs: [] }
// 下载页状态
let dlTargets = []
let dlTasks = []
// 用户/租户
let userList = []
let tenantData = []

const SOURCE_NAMES = { kw: '酷我', wy: '网易云', mg: '咪咕', kg: '酷狗', tx: 'QQ音乐', soda: '汽水音乐' }
const PROXY_ALL = ['wy', 'kw', 'tx', 'kg', 'mg']
// 在线源勾选清单：正常由 /admin/api/library/online-sources（服务端 registry）下发，
// 这里的数组只是接口不可用时的兜底。硬编码曾经漏掉汽水音乐 → FM 提示「源未启用」
// 而后台没有开关可点（0029 修复）；新增内置源请改 server/src/online/index.ts 的 REGISTRY。
const ONLINE_ALL = ['kw', 'wy', 'mg', 'soda', 'kg']

// ---------------- 工具 ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fmtBytes = (n) => {
  const b = Number(n) || 0
  if (b <= 0) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = Math.floor(Math.log(b) / Math.log(1024))
  i = Math.min(i, u.length - 1)
  return (b / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + u[i]
}
const fmtTime = (t) => {
  if (!t) return '--:--'
  const s = Math.floor(Number(t) || 0)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
const fmtDate = (ts) => {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } }

// ---------------- Toast ----------------
let toastTimer = null
const toast = (msg, ms = 2600) => {
  const el = $('#toast')
  el.textContent = msg
  el.hidden = false
  if (window.GusiMotion) window.GusiMotion.springOpen(el)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.hidden = true }, ms)
  return msg
}

// ---------------- Modal ----------------
let modalState = null // { onOpen, onClose }
const openModal = (title, html, onOpen) => {
  $('#modal-title').textContent = title
  $('#modal-body').innerHTML = html
  $('#modal').hidden = false
  modalState = { onOpen }
  if (onOpen) onOpen($('#modal-body'))
}
const closeModal = () => {
  $('#modal').hidden = true
  $('#modal-body').innerHTML = ''
  if (modalState?.onClose) modalState.onClose()
  modalState = null
}
$('#modal-close').addEventListener('click', closeModal)
$('#modal').addEventListener('click', (e) => { if (e.target === $('#modal')) closeModal() })

// ---------------- API ----------------
const api = async (path, opts = {}) => {
  const requestToken = TOKEN
  const headers = { 'X-Admin-Token': requestToken, ...(opts.headers || {}) }
  const options = { ...opts, headers }
  if (opts.body !== undefined && !(opts.body instanceof FormData) && typeof opts.body != 'string') {
    options.body = JSON.stringify(opts.body)
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(withBase(path), options)
  if (res.status === 401) {
    // token 过期/失效 → 退出到登录
    if (!path.endsWith('/admin/login')) {
      if (TOKEN === requestToken) doLogout(false)
      throw new Error('未登录或会话过期')
    }
  }
  let data = null
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) {
    data = await res.json().catch(() => null)
  } else {
    data = await res.text().catch(() => '')
  }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message)) || ('HTTP ' + res.status)
    throw new Error(msg)
  }
  // admin API 统一为 {code:0,data} 包装（或纯对象）；解包 data 字段供调用方直接使用
  const payload = (data && typeof data === 'object' && 'code' in data && 'data' in data) ? data.data : data
  return { status: res.status, data: payload }
}

// ---------------- 登录 ----------------
const doLogin = async (password) => {
  const r = await api('/admin/login', { method: 'POST', body: { password } })
  TOKEN = r.data.token
  localStorage.setItem('gusi-admin-token', TOKEN)
  $('#login').hidden = true
  $('#shell').hidden = false
  $('#login-err').textContent = ''
  $('#who').textContent = r.data.serverName || '管理后台'
  switchTab(tabFromHash())
}

const doLogout = (manual = true) => {
  TOKEN = ''
  localStorage.removeItem('gusi-admin-token')
  $('#login-pass').value = ''
  $('#login-err').textContent = ''
  $('#shell').hidden = true
  $('#login').hidden = false
  if (manual) toast('已退出登录')
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const btn = $('#login-btn')
  btn.disabled = true
  btn.textContent = '登录中…'
  try {
    await doLogin($('#login-pass').value.trim())
  } catch (err) {
    $('#login-err').textContent = err.message
  } finally {
    btn.disabled = false
    btn.textContent = '登 录'
  }
})
$('#logout').addEventListener('click', () => doLogout(true))

// ---------------- Tab ----------------
const switchTab = (name, initialStatus) => {
  CURRENT_TAB = name
  // 地址栏同步（replaceState 不留历史，不影响后退）；深链进来切 tab 后刷新仍停在当前页
  const want = '#' + name
  if (location.hash !== want) history.replaceState(null, '', location.pathname + location.search + want)
  $$('.nav .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name))
  $$('.tab-page').forEach(p => { p.hidden = p.id !== 'tab-' + name })
  if (window.GusiMotion) window.GusiMotion.observeView(document.getElementById('tab-' + name))
  if (name === 'overview') loadOverview(initialStatus)
  if (name === 'users') loadUsers()
  if (name === 'library') loadLibrary()
  if (name === 'tenants') loadTenants()
  if (name === 'downloads') loadDownloads()
  if (name === 'sources') loadSources()
  if (name === 'shares') loadShares()
}
$$('.nav .tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)))
// ==================== 分享 ====================
const SHARE_TYPE_NAMES = { track: '单曲', playlist: '歌单', album: '专辑', artist: '歌手' }
const loadShares = async () => {
  let d
  try {
    d = await api('/admin/api/shares', { method: 'GET' })
  } catch (err) { toast(err.message); return }
  const list = d.shares || []
  const t = d.totals || {}
  $('#share-totals').textContent = '共 ' + (t.all || 0) + ' 条 · 有效 ' + (t.active || 0) + ' 条 · 已过期 '
    + (t.expired || 0) + ' 条 · 累计访问 ' + (t.visits || 0) + ' 次'
  const tb = $('#share-tbody')
  if (!list.length) {
    tb.innerHTML = '<tr><td colspan="10" class="empty">还没有分享。用户在网页端（歌曲行菜单 / 专辑页 / 歌手页 / 歌单页）点「分享」后，链接会出现在这里。</td></tr>'
    return
  }
  tb.innerHTML = list.map(s => `<tr${s.expired ? ' style="opacity:.55"' : ''}>
    <td>${esc(s.title)}${s.subtitle ? '<div class="muted-note">' + esc(s.subtitle) + '</div>' : ''}</td>
    <td>${esc(s.owner)}</td>
    <td>${esc(SHARE_TYPE_NAMES[s.type] || s.type)}</td>
    <td>${s.count}</td>
    <td>${s.expiresAt ? fmtDate(s.expiresAt) + (s.expired ? ' <span class="muted-note">已过期</span>' : '') : '永久有效'}</td>
    <td>${s.hasPassword ? '有' : '—'}</td>
    <td>${s.allows ? '允许' : '禁止'}</td>
    <td>${s.visits}${s.lastVisitAt ? '<div class="muted-note">' + fmtDate(s.lastVisitAt) + '</div>' : ''}</td>
    <td><code class="share-code">${esc(s.code)}</code> <button class="btn mini sh-copy" data-url="/s/${esc(s.code)}">复制</button></td>
    <td><button class="btn mini danger sh-del" data-code="${esc(s.code)}">撤销</button></td>
  </tr>`).join('')
  tb.querySelectorAll('.sh-copy').forEach(b => b.addEventListener('click', async () => {
    const url = location.origin + withBase(b.dataset.url)
    try { await navigator.clipboard.writeText(url); toast('链接已复制') } catch { toast(url) }
  }))
  tb.querySelectorAll('.sh-del').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('撤销分享 ' + b.dataset.code + '？\n撤销后该链接立刻失效，已拿到链接的人也听不了。')) return
    try {
      await api('/admin/api/shares/remove', { method: 'POST', body: { codes: [b.dataset.code] } })
      toast('已撤销')
      loadShares()
    } catch (err) { toast(err.message) }
  }))
}
$('#btn-share-refresh').addEventListener('click', loadShares)

// ==================== 概览 ====================
const loadOverview = async (initialStatus) => {
  try {
    const [st, stats] = await Promise.all([
      initialStatus || api('/admin/api/status', { method: 'GET' }),
      api('/admin/api/library/stats', { method: 'GET' }),
    ])
    const s = st.data
    const d = stats.data
    // 服务状态卡片
    $('#status-cards').innerHTML = [
      statCard('服务状态', esc(s.status || '—'), 'status'),
      statCard('运行时长', Math.floor((s.uptime || 0) / 60) + ' 分钟', 'up'),
      statCard('服务地址', esc(s.address || '—'), 'addr'),
      statCard('连接设备', String(s.connections ?? 0) + ' 台', 'conn'),
      statCard('用户', String(s.users ?? 0) + ' 个', 'users'),
    ].join('')
    // 曲库统计卡片
    $('#lib-cards').innerHTML = [
      statCard('曲目', String(d.tracks ?? 0), 'tracks'),
      statCard('歌手', String(d.artists ?? 0), 'artists'),
      statCard('专辑', String(d.albums ?? 0), 'albums'),
      statCard('占用空间', fmtBytes(d.bytes), 'bytes'),
      statCard('令牌前缀', esc(d.tokenPreview || '—') + '…', 'token'),
    ].join('')
    // 扫描状态卡片
    const scan = d.scan || {}
    const pct = scan.total ? Math.round(100 * (scan.done || 0) / scan.total) : 0
    $('#scan-cards').innerHTML = [
      statCard('扫描状态', scan.scanning ? '扫描中 ' + pct + '%' : (scan.error ? '出错' : '空闲'), 'scan'),
      statCard('本次进度', String(scan.done || 0) + ' / ' + String(scan.total || 0), 'progress'),
      statCard('上次入库', fmtDate(d.scannedAt), 'scanned'),
    ].join('')
    // HTTPS 提示（非 localhost 明文 HTTP）
    const host = location.hostname
    const isLocal = host === 'localhost' || host.startsWith('127.') || host === '::1'
    const warn = $('#https-warn')
    if (location.protocol === 'http:' && !isLocal) {
      warn.hidden = false
      warn.innerHTML = '⚠️ 你正通过 <b>非 HTTPS</b> 地址访问。若需公网 / 跨网段访问，务必在服务前加 HTTPS 反向代理（Caddy / Nginx 示例见 README），并透传 WebSocket 与 Range 请求。'
    } else {
      warn.hidden = true
    }
  } catch (err) {
    toast('概览加载失败: ' + err.message)
  }
}

const statCard = (label, value, cls) =>
  '<div class="stat"><span>' + esc(label) + '</span><b class="st-' + cls + '">' + value + '</b></div>'

// ==================== 用户（同步 / 网页注册） ====================
const loadUsers = async () => {
  try {
    const r = await api('/admin/api/users', { method: 'GET' })
    userList = r.data.users || []
    renderUsers()
  } catch (err) {
    toast('用户加载失败: ' + err.message)
  }
}

const renderUsers = () => {
  const tb = $('#user-tbody')
  if (!userList.length) {
    tb.innerHTML = '<tr><td colspan="4" class="empty">暂无用户。点击右上「新建用户」创建（用户名 + 密码），网页端用户可在首页自行注册（账号 + 密码 + 邮箱）。</td></tr>'
    return
  }
  tb.innerHTML = userList.map(u => `
    <tr data-user="${esc(u.name)}">
      <td><span class="t-name">${esc(u.name)}</span>
        ${u.source === 'web' ? '<span class="t-badge">网页注册</span>' : ''}
        ${u.email ? '<span class="t-sub">' + esc(u.email) + '</span>' : ''}</td>
      <td>${u.deviceCount ?? 0} 台</td>
      <td class="u-quota">—</td>
      <td>
        <div class="row-acts">
          <button class="btn mini act-quota">配额</button>
          <button class="btn mini act-devices">设备</button>
          <button class="btn mini act-pwd">重置密码</button>
          <button class="btn mini danger act-del">删除</button>
        </div>
      </td>
    </tr>`).join('')
  // 逐个拉配额
  userList.forEach(async (u) => {
    try {
      const r = await api('/admin/api/users/' + encodeURIComponent(u.name) + '/quota', { method: 'GET' })
      const q = r.data.quota
      const cell = tb.querySelector('tr[data-user="' + CSS.escape(u.name) + '"] .u-quota')
      if (cell) cell.textContent = (q?.maxGb != null ? q.maxGb + ' GB' : '自动') + (r.data.registered ? '' : '（内置）')
    } catch { /* ignore */ }
  })
}

const selectedUserName = (ev) => {
  const tr = ev.target.closest('tr')
  return tr ? tr.dataset.user : null
}

$('#user-tbody').addEventListener('click', async (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const name = selectedUserName(e)
  if (!name) return
  if (btn.classList.contains('act-del')) {
    const c = confirm('删除用户 ' + name + '？\n其同步数据将无法再登录。')
    if (!c) return
    try {
      await api('/admin/api/users/' + encodeURIComponent(name) + '?purge=1', { method: 'DELETE' })
      toast('已删除用户 ' + name)
      loadUsers()
    } catch (err) { toast(err.message) }
  } else if (btn.classList.contains('act-pwd')) {
    openModal('重置密码：' + name, `
      <label>新密码（至少 6 位）<input type="text" id="m-new-pwd" autocomplete="off"></label>
      <div class="btns"><button class="btn" data-close>取消</button><button class="btn primary" id="m-pwd-ok">保存</button></div>
    `, (body) => {
      body.querySelector('#m-pwd-ok').addEventListener('click', async () => {
        const pwd = body.querySelector('#m-new-pwd').value.trim()
        if (pwd.length < 6) return toast('密码至少 6 位')
        try {
          await api('/admin/api/users/' + encodeURIComponent(name) + '/password', { method: 'POST', body: { password: pwd } })
          toast('密码已更新')
          closeModal()
        } catch (err) { toast(err.message) }
      })
    })
  } else if (btn.classList.contains('act-devices')) {
    try {
      const r = await api('/admin/api/users/' + encodeURIComponent(name) + '/devices', { method: 'GET' })
      const devs = r.data.devices || []
      openModal('设备列表：' + name, `
        <table class="table">
          <thead><tr><th>设备名</th><th>ID</th><th>操作</th></tr></thead>
          <tbody>${devs.length ? devs.map(d => `
            <tr data-cid="${esc(d.clientId || '')}">
              <td>${esc(d.name || '—')}</td>
              <td style="font-size:11px;color:var(--muted)">${esc(d.clientId || '')}</td>
              <td><button class="btn mini danger dev-kick">移除</button></td>
            </tr>`).join('') : '<tr><td colspan="3" class="empty">无已连接设备</td></tr>'}
          </tbody>
        </table>
        <div class="btns"><button class="btn" data-close>关闭</button></div>
      `, (body) => {
        body.querySelectorAll('.dev-kick').forEach(b => b.addEventListener('click', async () => {
          const tr = b.closest('tr')
          const cid = tr.dataset.cid
          if (!confirm('移除该设备？')) return
          try {
            await api('/admin/api/users/' + encodeURIComponent(name) + '/devices/' + encodeURIComponent(cid), { method: 'DELETE' })
            tr.remove(); toast('设备已移除')
          } catch (err) { toast(err.message) }
        }))
      })
    } catch (err) { toast(err.message) }
  } else if (btn.classList.contains('act-quota')) {
    try {
      const r = await api('/admin/api/users/' + encodeURIComponent(name) + '/quota', { method: 'GET' })
      const q = r.data.quota
      openModal('网盘配额：' + name, `
        <p class="muted-note">${r.data.registered ? '该用户为运行时注册用户，可调整网盘配额。' : '该用户为内置用户，不支持调整配额。'}</p>
        <label>最大容量（GB，留空 / 0 = 自动计算）<input type="number" id="m-quota" min="0" step="0.1" value="${q?.maxGb ?? ''}" ${r.data.registered ? '' : 'disabled'}></label>
        <div class="btns"><button class="btn" data-close>取消</button><button class="btn primary" id="m-quota-ok" ${r.data.registered ? '' : 'disabled'}>保存</button></div>
      `, (body) => {
        body.querySelector('#m-quota-ok').addEventListener('click', async () => {
          const raw = body.querySelector('#m-quota').value
          const val = raw === '' ? null : Number(raw)
          try {
            await api('/admin/api/users/' + encodeURIComponent(name) + '/quota', { method: 'POST', body: { maxGb: val } })
            toast('配额已更新'); closeModal(); loadUsers()
          } catch (err) { toast(err.message) }
        })
      })
    } catch (err) { toast(err.message) }
  }
})

$('#btn-user-add').addEventListener('click', () => {
  openModal('新建用户', `
    <label>用户名（登录名 = 手机端连接账号）<input type="text" id="m-user-name" autocomplete="off"></label>
    <label>密码（至少 6 位，手机端同步登录用）<input type="text" id="m-user-pwd" autocomplete="off"></label>
    <div class="btns"><button class="btn" data-close>取消</button><button class="btn primary" id="m-user-ok">创建</button></div>
  `, (body) => {
    body.querySelector('#m-user-ok').addEventListener('click', async () => {
      const name = body.querySelector('#m-user-name').value.trim()
      const pwd = body.querySelector('#m-user-pwd').value.trim()
      if (!name || !pwd) return toast('用户名与密码不能为空')
      if (pwd.length < 6) return toast('密码至少 6 位')
      try {
        await api('/admin/api/users', { method: 'POST', body: { name, password: pwd } })
        toast('用户 ' + name + ' 已创建')
        closeModal(); loadUsers()
      } catch (err) { toast(err.message) }
    })
  })
})

// ==================== 音乐库 ====================
const loadLibrary = async () => {
  try {
    const r = await api('/admin/api/library/stats', { method: 'GET' })
    const d = r.data
    lib.settings = d.settings || {}
    lib.dirs = (d.settings?.dirs) || []
    STREAM_TOKEN = d.tokenPreview || ''
    // 完整 token（预览只有前 8 位）
    try {
      const tr = await api('/admin/api/library/stream-token', { method: 'GET' })
      if (tr.data?.token) STREAM_TOKEN = tr.data.token
    } catch { /* ignore */ }
    renderLibStats(d)
    renderDirs()
    renderToken()
    renderScan(d.scan)
    await loadSystemDirs()
    await loadTracks()
    await loadTrash()
  } catch (err) {
    toast('音乐库加载失败: ' + err.message)
  }
}

const renderLibStats = (d) => {
  $('#lib-stats').innerHTML = [
    statCard('曲目', String(d.tracks ?? 0), 'tracks'),
    statCard('歌手', String(d.artists ?? 0), 'artists'),
    statCard('专辑', String(d.albums ?? 0), 'albums'),
    statCard('占用', fmtBytes(d.bytes), 'bytes'),
  ].join('')
}

const renderDirs = () => {
  const ul = $('#dir-list')
  if (!lib.dirs.length) {
    ul.innerHTML = '<li class="empty">尚未添加扫描目录</li>'
    return
  }
  ul.innerHTML = lib.dirs.map((d, i) => `
    <li><span>${esc(d)}</span><button class="x" data-idx="${i}" title="移除">×</button></li>`).join('')
}

$('#dir-list').addEventListener('click', (e) => {
  const x = e.target.closest('.x')
  if (!x) return
  lib.dirs.splice(Number(x.dataset.idx), 1)
  saveDirs()
})

$('#btn-dir-add').addEventListener('click', () => {
  const val = $('#dir-input').value.trim()
  if (!val) return toast('请输入目录路径')
  if (lib.dirs.includes(val)) return toast('目录已存在')
  lib.dirs.push(val)
  $('#dir-input').value = ''
  saveDirs()
})
$('#dir-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-dir-add').click() })

const saveDirs = async () => {
  try {
    await api('/admin/api/library/settings', { method: 'POST', body: { dirs: lib.dirs } })
    renderDirs()
    toast('目录已保存')
  } catch (err) { toast(err.message) }
}

// 系统授权目录（点选快捷填入）
const loadSystemDirs = async () => {
  try {
    const r = await api('/admin/api/library/system-dirs', { method: 'GET' })
    const dirs = r.data?.dirs || []
    const box = $('#sys-dirs')
    if (!dirs.length) { box.hidden = true; return }
    box.hidden = false
    box.innerHTML = dirs.map(d => `<span class="chip sys-dir" title="点击填入">${esc(d)}</span>`).join('')
    box.querySelectorAll('.sys-dir').forEach(chip => chip.addEventListener('click', () => {
      const d = chip.textContent
      if (!lib.dirs.includes(d)) { lib.dirs.push(d); saveDirs() }
    }))
  } catch { /* ignore */ }
}

const renderToken = () => {
  $('#token-view').value = STREAM_TOKEN ? STREAM_TOKEN.substring(0, 12) + '…' : '—'
}

$('#btn-token-reset').addEventListener('click', async () => {
  if (!confirm('重置流媒体令牌？重置后所有已生成的音源脚本将失效，需重新下发。')) return
  try {
    const r = await api('/admin/api/library/stream-token/reset', { method: 'POST' })
    STREAM_TOKEN = r.data.token
    renderToken()
    toast('令牌已重置，请重新生成音源脚本')
  } catch (err) { toast(err.message) }
})

// 扫描
let scanTimer = null
const renderScan = (scan) => {
  const s = scan || {}
  const pct = s.total ? Math.min(100, Math.round(100 * (s.done || 0) / s.total)) : 0
  $('#scan-info').textContent = s.scanning
    ? '扫描中 ' + (s.done || 0) + ' / ' + (s.total || 0) + '（' + pct + '%）'
    : (s.error ? '扫描出错：' + s.error : (s.total ? ('上次扫描完成 ' + (s.done || 0) + ' 个文件 @ ' + fmtDate(s.finishedAt)) : '未开始'))
  $('#scan-bar').style.width = pct + '%'
  $('#scan-meta').textContent = '曲目总数：' + String(s.trackCount ?? '—') + ' · 设备扫描中请稍候'
  $('#btn-scan').disabled = !!s.scanning
  if (s.scanning && !scanTimer) {
    scanTimer = setInterval(async () => {
      try {
        const r = await api('/admin/api/library/stats', { method: 'GET' })
        renderScan(r.data.scan)
        if (!r.data.scan.scanning) { clearInterval(scanTimer); scanTimer = null; loadLibrary() }
      } catch { /* ignore */ }
    }, 1500)
  }
  if (!s.scanning && scanTimer) { clearInterval(scanTimer); scanTimer = null }
}

$('#btn-scan').addEventListener('click', async () => {
  try {
    await api('/admin/api/library/scan', { method: 'POST' })
    toast('扫描已启动')
    loadLibrary()
  } catch (err) { toast(err.message) }
})

// 曲目列表
const loadTracks = async () => {
  try {
    const qs = new URLSearchParams({ q: lib.q, page: String(lib.page), size: String(lib.size) })
    const r = await api('/admin/api/library/tracks?' + qs.toString(), { method: 'GET' })
    const d = r.data
    lib.total = d.total
    lib.tracks = d.tracks || []
    renderTracks()
  } catch (err) {
    toast('曲目加载失败: ' + err.message)
  }
}

const renderTracks = () => {
  const tb = $('#track-tbody')
  $('#page-info').textContent = '第 ' + lib.page + ' 页 / 共 ' + lib.total + ' 首'
  const all = $('#chk-all')
  all.checked = lib.tracks.length > 0 && lib.tracks.every(t => lib.sel.has(t.id))
  if (!lib.tracks.length) {
    tb.innerHTML = '<tr><td colspan="7" class="empty">' + (lib.q ? '无匹配曲目' : '曲库为空，请先添加扫描目录并扫描') + '</td></tr>'
  } else {
    tb.innerHTML = lib.tracks.map(t => `
      <tr class="${lib.sel.has(t.id) ? 'sel' : ''}" data-id="${esc(t.id)}">
        <td class="chk"><input type="checkbox" class="row-select" ${lib.sel.has(t.id) ? 'checked' : ''}></td>
        <td class="cov">${t.hasCover ? `<img class="cov-img" loading="lazy" src="${apiCover(t.id)}" alt="">` : '<span class="cov-img" style="display:block"></span>'}</td>
        <td><span class="t-name">${esc(t.name)}</span><div class="t-sub">${t.interval ? fmtTime(t.interval) : ''} ${esc(t.ext || '')}</div></td>
        <td>${esc(t.singer || '—')}</td>
        <td>${esc(t.album || '—')}</td>
        <td>${fmtTime(t.interval)}</td>
        <td>
          <div class="row-acts">
            <button class="btn mini act-dl">下载</button>
            <button class="btn mini act-play">试听</button>
            <button class="btn mini act-del danger">删除</button>
          </div>
        </td>
      </tr>`).join('')
  }
  const n = lib.sel.size
  $('#sel-count').textContent = '已选 ' + n + ' 项'
  $('#batch-bar').hidden = !n
  $('#page-prev').disabled = lib.page <= 1
  $('#page-next').disabled = lib.page * lib.size >= lib.total
  if (!STREAM_TOKEN) $('#btn-export').disabled = true
}

// 媒体类端点（封面/试听/下载）由标签直接发起，带不了 X-Admin-Token 头，
// 所以走 ?k= 传 token（服务端只对这三个只读端点放行 query token）
const apiCover = (id) => withBase('/admin/api/library/cover/' + encodeURIComponent(id) + '?k=' + encodeURIComponent(TOKEN))
const apiPreview = (id) => withBase('/admin/api/library/preview/' + encodeURIComponent(id) + '?k=' + encodeURIComponent(TOKEN))
const apiDownload = (id) => withBase('/admin/api/library/download/' + encodeURIComponent(id) + '?k=' + encodeURIComponent(TOKEN))

$('#track-tbody').addEventListener('click', (e) => {
  const row = e.target.closest('tr')
  if (!row) return
  const id = row.dataset.id
  if (e.target.closest('.act-play')) {
    const a = $('#preview-audio')
    a.src = apiPreview(id)
    a.play().catch(() => toast('试听失败（音频解码错误？）'))
    return
  }
  if (e.target.closest('.act-dl')) {
    const a = document.createElement('a')
    a.href = apiDownload(id)
    a.download = ''
    document.body.appendChild(a)
    a.click()
    a.remove()
    return
  }
  if (e.target.closest('.act-del')) {
    removeTracks([id])
    return
  }
  const cb = e.target.closest('.row-select')
  if (cb) {
    if (cb.checked) lib.sel.add(id); else lib.sel.delete(id)
    row.classList.toggle('sel', cb.checked)
    renderTracks()
  }
})
$('#chk-all').addEventListener('change', (e) => {
  if (e.target.checked) lib.tracks.forEach(t => lib.sel.add(t.id))
  else lib.tracks.forEach(t => lib.sel.delete(t.id))
  renderTracks()
})
$('#btn-track-search').addEventListener('click', () => {
  lib.q = $('#track-q').value.trim()
  lib.page = 1
  loadTracks()
})
$('#track-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-track-search').click() })
$('#page-prev').addEventListener('click', () => { if (lib.page > 1) { lib.page--; loadTracks() } })
$('#page-next').addEventListener('click', () => { if (lib.page * lib.size < lib.total) { lib.page++; loadTracks() } })
$('#btn-clear-sel').addEventListener('click', () => { lib.sel.clear(); renderTracks() })

// ==================== 删除（软删除 → 回收站） ====================
// 删除不是 rm：文件移到扫描目录下的 .gusi-trash/，可恢复（AGENTS.md：trash > rm）。
// 二次确认里写清这一点，避免管理员以为"删除 = 永久删除"而不敢用。
const removeTracks = async (ids) => {
  const list = (ids || []).filter(Boolean)
  if (!list.length) return
  const ok = confirm('删除选中的 ' + list.length + ' 首曲目？\n\n'
    + '文件会移动到扫描目录下的 .gusi-trash/，不是永久删除，可在本页「回收站」恢复。')
  if (!ok) return
  try {
    const r = await api('/admin/api/library/remove', { method: 'POST', body: { ids: list } })
    const d = r.data || {}
    lib.sel.clear()
    let msg = '已删除 ' + (d.removed ?? 0) + ' 首（已移入回收站）'
    if (d.failed?.length) msg += '，跳过 ' + d.failed.length + ' 首'
    toast(msg)
    if (d.failed?.length) console.warn('[曲库删除] 跳过的条目：', d.failed)
    await loadTracks()
    await loadTrash()
    try { renderLibStats((await api('/admin/api/library/stats', { method: 'GET' })).data) } catch { /* 统计刷新失败不影响删除结果 */ }
  } catch (err) { toast('删除失败: ' + err.message) }
}
$('#btn-remove-sel').addEventListener('click', () => removeTracks([...lib.sel]))

// ==================== 回收站 ====================
const trash = { list: [], sel: new Set() }

const loadTrash = async () => {
  try {
    const r = await api('/admin/api/library/trash', { method: 'GET' })
    trash.list = r.data.list || []
    // 已恢复/已彻底删除的条目要从选择集里剔掉，否则计数虚高
    const alive = new Set(trash.list.map(e => e.relPath))
    for (const p of [...trash.sel]) if (!alive.has(p)) trash.sel.delete(p)
    renderTrash()
  } catch (err) {
    toast('回收站加载失败: ' + err.message)
  }
}

const renderTrash = () => {
  const tb = $('#trash-tbody')
  $('#trash-all').checked = trash.list.length > 0 && trash.list.every(e => trash.sel.has(e.relPath))
  tb.innerHTML = trash.list.length
    ? trash.list.map(e => `
      <tr class="${trash.sel.has(e.relPath) ? 'sel' : ''}" data-path="${esc(e.relPath)}">
        <td class="chk"><input type="checkbox" class="trash-select" ${trash.sel.has(e.relPath) ? 'checked' : ''}></td>
        <td><span class="t-name">${esc(e.name)}</span></td>
        <td>${esc(e.singer || '—')}</td>
        <td>${esc(e.album || '—')}</td>
        <td>${fmtBytes(e.size)}</td>
        <td>${fmtDate(e.mtime)}</td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="empty">回收站是空的</td></tr>'
  $('#trash-count').textContent = '已选 ' + trash.sel.size + ' 项'
  $('#trash-bar').hidden = !trash.sel.size
}

const trashRestore = async (paths) => {
  if (!paths.length) return
  if (!confirm('把选中的 ' + paths.length + ' 项恢复回原位置？')) return
  try {
    const r = await api('/admin/api/library/trash/restore', { method: 'POST', body: { paths } })
    const d = r.data || {}
    trash.sel.clear()
    toast('已恢复 ' + (d.ok ?? 0) + ' 项' + (d.failed?.length ? '，失败 ' + d.failed.length + ' 项' : '') + '，曲库正在重新扫描…')
    await loadTrash()
    // 恢复只是把文件搬回原位置，索引要等服务端重扫（异步）才更新：
    // 立刻刷新曲目表只会看到空表，管理员会以为恢复失败、文件丢了。这里轮询等它回到索引。
    await loadTracks()
    for (let i = 0; i < 15 && lib.total < (d.ok ?? 0); i++) {
      await new Promise(res => setTimeout(res, 1000))
      await loadTracks()
    }
  } catch (err) { toast('恢复失败: ' + err.message) }
}

const trashPurge = async (paths) => {
  if (!paths.length) return
  const all = paths.length === 1 && paths[0] === '*'
  const tip = all
    ? '清空回收站：里面的文件会被真正删除，不可撤销。\n\n确定继续？'
    : '彻底删除选中的 ' + paths.length + ' 项？文件会被真正删除，不可撤销。'
  if (!confirm(tip)) return
  try {
    const r = await api('/admin/api/library/trash/purge', { method: 'POST', body: { paths } })
    const d = r.data || {}
    trash.sel.clear()
    toast('已彻底删除 ' + (d.ok ?? 0) + ' 项' + (d.failed?.length ? '，失败 ' + d.failed.length + ' 项' : ''))
    await loadTrash()
  } catch (err) { toast('彻底删除失败: ' + err.message) }
}

$('#trash-tbody').addEventListener('click', (e) => {
  const row = e.target.closest('tr')
  if (!row || !row.dataset.path) return
  const cb = e.target.closest('.trash-select')
  if (!cb) return
  if (cb.checked) trash.sel.add(row.dataset.path); else trash.sel.delete(row.dataset.path)
  row.classList.toggle('sel', cb.checked)
  renderTrash()
})
$('#trash-all').addEventListener('change', (e) => {
  if (e.target.checked) trash.list.forEach(x => trash.sel.add(x.relPath))
  else trash.sel.clear()
  renderTrash()
})
$('#btn-trash-refresh').addEventListener('click', () => { loadTrash(); toast('回收站已刷新') })
$('#btn-trash-restore').addEventListener('click', () => trashRestore([...trash.sel]))
$('#btn-trash-purge-sel').addEventListener('click', () => trashPurge([...trash.sel]))
$('#btn-trash-purge-all').addEventListener('click', () => trashPurge(['*']))
$('#btn-trash-clear-sel').addEventListener('click', () => { trash.sel.clear(); renderTrash() })

// 导出 .lxmc
const exportIds = async (ids) => {
  try {
    const r = await api('/admin/api/library/export', { method: 'POST', body: { ids, name: '古四音乐' } })
    const blob = new Blob([JSON.stringify(r.data)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = '古四音乐.lxmc'
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
    toast('已导出 ' + ids.length + ' 首')
  } catch (err) { toast(err.message) }
}
$('#btn-export').addEventListener('click', async () => {
  if (!lib.total) return toast('曲库为空')
  try {
    // 全量导出：拉取全部曲目 id（分页拉）
    const all = []
    let page = 1
    for (;;) {
      const r = await api('/admin/api/library/tracks?q=' + encodeURIComponent(lib.q) + '&page=' + page + '&size=200', { method: 'GET' })
      all.push(...(r.data.tracks || []).map(t => t.id))
      if (all.length >= r.data.total || page > 100) break
      page++
    }
    await exportIds(all)
  } catch (err) { toast(err.message) }
})
$('#btn-export-sel').addEventListener('click', () => { if (lib.sel.size) exportIds([...lib.sel]) })

// ==================== 用户曲库（0020 租户） ====================
const loadTenants = async () => {
  try {
    const r = await api('/admin/api/library/users', { method: 'GET' })
    tenantData = r.data.users || []
    renderTenants()
  } catch (err) {
    toast('用户曲库加载失败: ' + err.message)
  }
}

const renderTenants = () => {
  const box = $('#tenant-list')
  if (!tenantData.length) {
    box.innerHTML = '<div class="card"><p class="muted-note" style="margin:0">暂无用户。在「用户」页创建（或让用户在网页首页自行注册）后，即可为每个用户配置独立曲库目录。</p></div>'
    return
  }
  box.innerHTML = tenantData.map(u => {
    const st = u.stats || {}
    const sc = u.scan || {}
    const pct = sc.total ? Math.round(100 * (sc.done || 0) / sc.total) : 0
    return `
    <div class="tenant-box" data-user="${esc(u.name)}">
      <div class="tenant-head">
        <div>
          <div class="u-name">${esc(u.name)}${u.source === 'web' ? ' <span class="muted-note" style="font-weight:400;font-size:12px">网页注册</span>' : ''}</div>
          <div class="u-meta">${st.tracks || 0} 首 · ${st.artists || 0} 位歌手 · ${st.albums || 0} 张专辑 · ${fmtBytes(st.bytes)}${st.scannedAt ? ' · 扫描于 ' + fmtDate(st.scannedAt) : ''}</div>
        </div>
        <div class="user-acts">
          <button class="btn mini ten-sc">${sc.scanning ? '扫描中 ' + pct + '%' : '扫描'}</button>
          <button class="btn mini ten-dirs">目录</button>
        </div>
      </div>
      <div class="tenant-body">
        <p class="muted-note">该用户 Web 端曲目来自以下独立目录；修改目录后需触发扫描。</p>
        <ul class="dir-list tdir-list"></ul>
        <div class="in-row">
          <input class="tdir-input" placeholder="/volume1/music …">
          <button class="btn primary tdir-add">添加</button>
        </div>
        <div class="scan-info tscan-info">${sc.error ? '出错：' + esc(sc.error) : (sc.scanning ? '扫描中 ' + (sc.done || 0) + ' / ' + (sc.total || 0) : '空闲')}</div>
        <div class="progress"><i class="progress-i" style="width:${pct}%"></i></div>
      </div>
    </div>`
  }).join('')
  // 事件委托
  box.querySelectorAll('.tenant-box').forEach(async (boxEl) => {
    const name = boxEl.dataset.user
    const r = await api('/admin/api/library/user-settings/' + encodeURIComponent(name), { method: 'GET' }).catch(() => null)
    const dirs = r?.data?.settings?.dirs || []
    const ul = boxEl.querySelector('.tdir-list')
    ul.innerHTML = dirs.length ? dirs.map((d, i) => `<li><span>${esc(d)}</span><button class="x tdir-del" data-idx="${i}">×</button></li>`).join('') : '<li class="empty">尚未配置目录</li>'
    boxEl.querySelector('.ten-dirs').addEventListener('click', () => {
      boxEl.classList.toggle('open')
    })
    boxEl.querySelector('.tdir-add').addEventListener('click', async () => {
      const val = boxEl.querySelector('.tdir-input').value.trim()
      if (!val) return
      const cur = dirs
      if (cur.includes(val)) return toast('目录已存在')
      cur.push(val)
      await saveTenantDirs(name, cur)
      loadTenants()
    })
    boxEl.querySelectorAll('.tdir-del').forEach(x => x.addEventListener('click', async (ev) => {
      ev.stopPropagation()
      dirs.splice(Number(x.dataset.idx), 1)
      await saveTenantDirs(name, dirs)
      loadTenants()
    }))
    boxEl.querySelector('.ten-sc').addEventListener('click', async () => {
      try {
        await api('/admin/api/library/user-scan/' + encodeURIComponent(name), { method: 'POST' })
        toast('已触发 ' + name + ' 的扫描')
        loadTenants()
      } catch (err) { toast(err.message) }
    })
  })
}

const saveTenantDirs = async (name, dirs) => {
  try {
    await api('/admin/api/library/user-settings/' + encodeURIComponent(name), { method: 'POST', body: { dirs } })
    toast('已保存 ' + name + ' 的目录')
  } catch (err) { toast(err.message) }
}

// ==================== 下载中心 ====================
const loadDownloads = async () => {
  try {
    const [tr, ts] = await Promise.all([
      api('/admin/api/library/targets', { method: 'GET' }),
      api('/admin/api/library/downloads', { method: 'GET' }),
    ])
    dlTargets = tr.data.targets || []
    dlTasks = ts.data.tasks || []
    $('#btn-dl-clear').disabled = !dlTasks.some(t => ['done', 'error', 'cancelled'].includes(t.status))
    renderTargets()
    renderTasks()
    loadUsage()
  } catch (err) {
    toast('下载中心加载失败: ' + err.message)
  }
}

const loadUsage = async () => {
  try {
    const r = await api('/admin/api/library/targets/usage', { method: 'GET' })
    const usage = r.data.usage || {}
    Object.entries(usage).forEach(([id, u]) => {
      const el = document.querySelector('.target-item[data-id="' + CSS.escape(id) + '"] .t-usage')
      if (el) el.textContent = '剩余 ' + (u.free != null ? fmtBytes(u.free) : '—') + ' / ' + (u.total != null ? fmtBytes(u.total) : '—')
    })
  } catch { /* ignore */ }
}

const renderTargets = () => {
  const box = $('#target-list')
  if (!dlTargets.length) {
    box.innerHTML = '<div class="card"><p class="muted-note" style="margin:0">暂无下载目标。新建本地目录或 WebDAV 目标后即可接收下载。</p></div>'
    return
  }
  box.innerHTML = dlTargets.map(t => `
    <div class="target-item" data-id="${esc(t.id)}">
      <div>
        <div class="t-name">${esc(t.name)} <span class="chip">${t.type === 'webdav' ? 'WebDAV' : '本地'}</span></div>
        <div class="t-meta">${t.type === 'webdav' ? esc(t.url || '') + (t.username ? ' · ' + esc(t.username) : '') : esc(t.path || '')}</div>
        <div class="t-usage">剩余 —</div>
      </div>
      <div class="user-acts">
        <button class="btn mini targ-edit">编辑</button>
        <button class="btn mini danger targ-del">删除</button>
      </div>
    </div>`).join('')
}

$('#target-list').addEventListener('click', async (e) => {
  const box = e.target.closest('.target-item')
  if (!box) return
  const id = box.dataset.id
  const target = dlTargets.find(t => t.id === id)
  if (!target) return
  if (e.target.closest('.targ-del')) {
    if (!confirm('删除目标 ' + target.name + '？')) return
    try {
      saveTargetList(dlTargets.filter(t => t.id !== id))
      toast('已删除目标')
    } catch (err) { toast(err.message) }
  } else if (e.target.closest('.targ-edit')) {
    openTargetModal(target)
  }
})

$('#btn-target-add').addEventListener('click', () => openTargetModal(null))

const openTargetModal = (target) => {
  const isWebdav = target?.type === 'webdav'
  openModal(target ? '编辑目标：' + target.name : '新建下载目标', `
    <label>名称<input type="text" id="tg-name" value="${esc(target?.name || '')}" placeholder="如：音乐下载、网盘"></label>
    <label>类型
      <select id="tg-type">
        <option value="local" ${isWebdav ? '' : 'selected'}>本地目录（含已挂载 WebDAV/网盘）</option>
        <option value="webdav" ${isWebdav ? 'selected' : ''}>WebDAV 服务器（直传）</option>
      </select>
    </label>
    <div id="tg-local"><label>本地路径<input type="text" id="tg-path" value="${esc(target?.path || '')}" placeholder="/volume1/music"></label></div>
    <div id="tg-webdav" ${isWebdav ? '' : 'hidden'}>
      <label>WebDAV 地址<input type="text" id="tg-url" value="${esc(target?.url || '')}" placeholder="https://dav.example.com/dav"></label>
      <label>用户名<input type="text" id="tg-user" value="${esc(target?.username || '')}" autocomplete="off"></label>
      <label>密码（留空保留原值）<input type="password" id="tg-pass" autocomplete="new-password"></label>
    </div>
    <div class="btns"><button class="btn" data-close>取消</button><button class="btn primary" id="tg-ok">保存</button></div>
  `, (body) => {
    const typeSel = body.querySelector('#tg-type')
    const sync = () => {
      const wv = typeSel.value === 'webdav'
      body.querySelector('#tg-local').hidden = wv
      body.querySelector('#tg-webdav').hidden = !wv
    }
    typeSel.addEventListener('change', sync)
    sync()
    body.querySelector('#tg-ok').addEventListener('click', async () => {
      const name = body.querySelector('#tg-name').value.trim()
      const type = typeSel.value
      if (!name) return toast('请输入名称')
      const item = { id: target?.id, name, type }
      if (type === 'local') {
        const p = body.querySelector('#tg-path').value.trim()
        if (!p) return toast('请输入本地路径')
        item.path = p
      } else {
        const u = body.querySelector('#tg-url').value.trim()
        const user = body.querySelector('#tg-user').value.trim()
        const pass = body.querySelector('#tg-pass').value
        if (!/^https?:\/\/.+/.test(u)) return toast('WebDAV 地址格式不正确')
        item.url = u
        item.username = user
        if (pass) item.password = pass
      }
      try {
        saveTargetList(target ? dlTargets.map(t => t.id === target.id ? item : t) : [...dlTargets, item])
        closeModal()
        toast('目标已保存')
      } catch (err) { toast(err.message) }
    })
  })
}

const saveTargetList = async (list) => {
  await api('/admin/api/library/targets', { method: 'POST', body: { targets: list } })
  loadDownloads()
}

const renderTasks = () => {
  const tb = $('#dl-tbody')
  if (!dlTasks.length) {
    tb.innerHTML = '<tr><td colspan="5" class="empty">暂无下载任务</td></tr>'
    return
  }
  tb.innerHTML = dlTasks.map(t => {
    const pct = t.total ? Math.min(100, Math.round(100 * (t.received || 0) / t.total)) : (t.status === 'done' ? 100 : 0)
    return `
    <tr data-task="${esc(t.id)}">
      <td><span class="t-name">${esc(t.filename)}</span><div class="t-sub">${esc(t.source4 || '')}</div></td>
      <td>${esc(t.targetName || '—')}${t.subdir ? '<div class="t-sub">' + esc(t.subdir) + '</div>' : ''}</td>
      <td><span class="dl-status ${t.status}">${statusText(t.status)}</span></td>
      <td>
        <div class="dl-bar"><i style="width:${pct}%"></i></div>
        <div class="t-sub" style="margin-top:3px">${fmtBytes(t.received || 0)}${t.total ? ' / ' + fmtBytes(t.total) : ''}</div>
        ${t.error ? '<div class="t-sub" style="color:var(--danger)">' + esc(t.error) + '</div>' : ''}
      </td>
      <td>
        <div class="row-acts">
          ${['queued', 'running'].includes(t.status) ? '<button class="btn mini danger dl-cancel">取消</button>' : '<button class="btn mini dl-remove">移除</button>'}
        </div>
      </td>
    </tr>`
  }).join('')
}

const statusText = (s) => ({ queued: '排队中', running: '下载中', done: '完成', error: '失败', cancelled: '已取消' }[s] || s)

$('#dl-tbody').addEventListener('click', async (e) => {
  const tr = e.target.closest('tr')
  if (!tr) return
  const id = tr.dataset.task
  if (e.target.closest('.dl-cancel')) {
    try { await api('/admin/api/library/downloads/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }); toast('已取消'); loadDownloads() } catch (err) { toast(err.message) }
  } else if (e.target.closest('.dl-remove')) {
    try { await api('/admin/api/library/downloads/' + encodeURIComponent(id), { method: 'DELETE' }); loadDownloads() } catch (err) { toast(err.message) }
  }
})
$('#btn-dl-refresh').addEventListener('click', loadDownloads)
$('#btn-dl-clear').addEventListener('click', async () => {
  try { const r = await api('/admin/api/library/downloads/clear', { method: 'POST' }); toast('已清除 ' + (r.data.removed ?? 0) + ' 条'); loadDownloads() } catch (err) { toast(err.message) }
})

// ==================== 音源与代理 ====================
let sourceState = { proxySources: [], onlineSources: [], userSources: [], srcFilter: 'all' }

const loadSources = async () => {
  try {
    const r = await api('/admin/api/library/settings', { method: 'GET' })
    const s = r.data || {}
    sourceState.proxySources = s.proxySources || []
    sourceState.onlineSources = s.onlineSources || []
    // 在线源勾选项来自服务端 registry（名称一并发下），避免前端清单与服务端漂移
    let onlineAll = ONLINE_ALL
    try {
      const o = await api('/admin/api/library/online-sources', { method: 'GET' })
      const list = Array.isArray(o.data) ? o.data : []
      if (list.length) {
        list.forEach((x) => { if (x && x.id) SOURCE_NAMES[x.id] = x.name || SOURCE_NAMES[x.id] || x.id })
        onlineAll = list.map((x) => x.id)
      }
    } catch (err) {
      console.warn('在线源清单接口不可用，改用内置兜底清单：' + err.message)
    }
    renderChips($('#online-sources'), onlineAll, sourceState.onlineSources)
    await loadUserSources()
    // 合并列表：先读本地缓存的公开清单渲染，缓存没有再抓一次（后台打开即见全量）
    await loadRegistry(false)
    await loadAutoUpdateState()
  } catch (err) {
    toast('音源配置加载失败: ' + err.message)
  }
}

// 后台自动更新状态与开关（服务每 4 小时自动：刷新全网源 → 六平台真实测评 → 启用最优 6 个）
const loadAutoUpdateState = async () => {
  try {
    const r = await api('/admin/api/library/auto-update')
    const s = (r.data && r.data.state) || {}
    const cb = $('#au-enabled')
    if (cb) cb.checked = !!s.enabled
    const fmt = (t) => t ? new Date(t).toLocaleString('zh-CN') : '—'
    const set = (id, text) => { const el = $(id); if (el) el.textContent = text }
    set('#au-count', '运行次数：' + (s.runCount || 0) + ' 轮')
    set('#au-last', '上次运行：' + (s.lastRunAt ? fmt(s.lastRunAt) : '尚未运行（启动后 30 秒内首轮）'))
    set('#au-next', '下次运行：' + (s.enabled ? (s.nextRunAt ? fmt(s.nextRunAt) : '约 4 小时后') : '已暂停'))
    set('#au-running', !s.enabled ? '已暂停' : (s.running ? '正在测评中…' : (s.lastError ? '上次失败：' + s.lastError : '运行正常 · 每 4 小时刷新 → 测评 → 启用最优 6 个')))
    const dt = $('#au-detail')
    if (!dt) return
    if (!s.lastRunAt) { dt.textContent = '启动后 30 秒内自动执行首轮，之后每 4 小时一轮'; return }
    const parts = []
    if (s.lastResult) {
      const lr = s.lastResult
      parts.push('上轮：导入 ' + (lr.imported || 0) + ' / 升级 ' + (lr.upgraded || 0) + ' / 启用 ' + ((lr.kept && lr.kept.length) || 0) + ' / 删除失效 ' + ((lr.removed && lr.removed.length) || 0))
    }
    if (typeof s.lastDurationMs === 'number') parts.push('耗时 ' + (s.lastDurationMs / 1000).toFixed(1) + 's')
    dt.textContent = parts.join(' · ') || '等待首轮结果'
  } catch (err) {
    const dt = $('#au-detail')
    if (dt) dt.textContent = '状态读取失败：' + err.message
  }
}

$('#au-enabled').addEventListener('change', async (e) => {
  const enabled = e.target.checked
  try {
    await api('/admin/api/library/auto-update/enable', { method: 'POST', body: { enabled } })
    toast(enabled ? '后台每 4 小时自动更新已开启' : '后台自动更新已关闭')
    await loadAutoUpdateState()
  } catch (err) {
    e.target.checked = !enabled
    toast('开关设置失败: ' + err.message, true)
  }
})

const renderChips = (el, all, selected, onToggle) => {
  el.innerHTML = all.map(k => `<span class="chip tog ${selected.includes(k) ? 'on' : ''}" data-k="${k}">${SOURCE_NAMES[k] || k}</span>`).join('')
  el.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
    const k = c.dataset.k
    const i = selected.indexOf(k)
    if (i >= 0) selected.splice(i, 1); else selected.push(k)
    c.classList.toggle('on')
    if (onToggle) onToggle(selected)
    saveSourceConfig()
  }))
}

const saveSourceConfig = () => {
  debounce(async () => {
    try {
      await api('/admin/api/library/settings', {
        method: 'POST',
        body: {
          proxySources: [...sourceState.proxySources],
          onlineSources: [...sourceState.onlineSources],
        },
      })
      toast('音源配置已保存')
    } catch (err) { toast(err.message) }
  }, 500)()
}

// 音源脚本：固定代理全部平台，手机装一次即可；服务端一键更新后手机取链自动用新源
const buildScript = (download = false) => {
  const qs = new URLSearchParams({ proxy: PROXY_ALL.join(',') })
  if (download) qs.set('download', '1')
  return '/admin/api/library/source-script?' + qs.toString()
}
$('#btn-script-download').addEventListener('click', () => {
  const a = document.createElement('a')
  a.href = withBase(buildScript(true))
  a.download = 'gusi-user-source.js'
  document.body.appendChild(a); a.click(); a.remove()
})

// 第三方 JS 音源（本地已装脚本）
const loadUserSources = async () => {
  try {
    const r = await api('/admin/api/library/user-sources', { method: 'GET' })
    sourceState.userSources = r.data.list || []
    renderSourcesTable()
  } catch (err) { toast(err.message) }
}

// ==================== 音源合并列表 ====================
// 三个列表合并后的唯一渲染入口：本地已装脚本（手机导入 / 一键更新入库 / 手动添加 / 网页下载）
// 与公开仓库清单（未装）合在一张表里。行分两类：
//   data-us    → 已装行，操作列是 启用/停用·测活·编辑·删除
//   data-reg   → 未装行，操作列是 入库（勾选后可用「导入 / 升级所选」批量处理）
const renderSourcesTable = () => {
  const tb = $('#src-tbody')
  if (!tb) return
  const local = sourceState.userSources || []
  const remote = regState.list || []
  const localKeys = new Set(local.map(s => s.id))
  const statusMap = { ready: '就绪', boot: '启动中', dead: '异常', cold: '未启动' }
  const rows = []
  // —— 已装行（全部本地脚本：仓库导入 origin=仓库/目录，手动/网页添加 origin 为空）
  for (const s of local) {
    const capKeys = Object.keys(s.capabilities || {}).filter(k => SOURCE_NAMES[k])
    const caps = capKeys.map(k => `<span class="chip">${SOURCE_NAMES[k]}</span>`).join('')
    rows.push(`
    <tr data-us="${esc(s.id)}" data-caps="${esc(capKeys.join(','))}">
      <td></td>
      <td><span class="t-name">${esc(s.name)}</span>
        <div class="t-sub">${esc(s.id)} · ${fmtBytes(s.bytes)} · 更新 ${fmtDate(s.updatedAt)}</div>
        ${s.lastError ? '<div class="t-sub" style="color:var(--danger)">' + esc(s.lastError) + '</div>' : ''}
        ${s.lastAlert?.log ? '<div class="t-sub" style="color:var(--gold)">⚠ ' + esc(s.lastAlert.log) + '</div>' : ''}</td>
      <td><span class="t-sub">${s.origin ? '公开仓库 · ' + esc(s.origin) : (s.origin === '' ? '手动添加' : esc(s.origin || '手动添加'))}</span>${caps ? '<div style="margin-top:4px">' + caps + '</div>' : ''}</td>
      <td>${s.version ? 'v' + esc(s.version) : '<span class="t-sub">未标注</span>'}</td>
      <td><span class="dl-status ${s.enabled ? 'done' : 'queued'}">${s.enabled ? '启用' : '停用'} · ${statusMap[s.status] || s.status}</span></td>
      <td>
        <div class="row-acts">
          <button class="btn mini us-toggle">${s.enabled ? '停用' : '启用'}</button>
          <button class="btn mini us-test">测活</button>
          <button class="btn mini us-edit">编辑</button>
          <button class="btn mini danger us-del">删除</button>
        </div>
      </td>
    </tr>`)
  }
  // —— 未装行（仓库清单里本地还没有的；state=new 可入库，其余仅展示）
  for (const s of remote) {
    if (localKeys.has(s.key)) continue
    const st = REG_STATE[s.state] || { txt: s.state, cls: '' }
    const inst = s.installed
    rows.push(`
    <tr data-reg="${esc(s.key)}">
      <td>${s.state === 'new' || s.state === 'upgrade' || s.state === 'changed' ? `<input type="checkbox" class="reg-ck" data-key="${esc(s.key)}" title="勾选后可用「导入 / 升级所选」批量处理">` : ''}</td>
      <td><span class="t-name">${esc(s.name)}</span>
        <div class="t-sub">${esc(s.key)}${s.author ? ' · ' + esc(s.author) : ''}</div>
        ${s.description ? '<div class="t-sub">' + esc(s.description).substring(0, 90) + '</div>' : ''}</td>
      <td><span class="t-sub">${esc(s.registryName || s.registry || '')}${s.repo ? ' · ' + esc(s.repo) : ''}</span></td>
      <td><span class="t-sub">${esc(s.versionRaw || '未标注')}</span></td>
      <td><span class="reg-pill ${st.cls}">${st.txt}</span></td>
      <td>
        <div class="row-acts">
          <button class="btn mini reg-inst" ${s.state === 'new' ? '' : 'disabled'}>入库</button>
          <button class="btn mini danger reg-del">删除</button>
        </div>
      </td>
    </tr>`)
  }
  if (!rows.length) {
    tb.innerHTML = '<tr><td colspan="6" class="empty">还没有任何音源。点右上「⚡ 一键更新」自动导入，或「＋ 添加脚本」手动添加，或在「高级选项」里勾选仓库音源入库。</td></tr>'
    return
  }
  tb.innerHTML = rows.join('')
  applySrcFilter()
}

// 按渠道归类：点 chip 只显示声明了该 source 能力的已装行；仓库未装行始终显示。
const applySrcFilter = () => {
  const tb = $('#src-tbody')
  if (!tb) return
  const f = sourceState.srcFilter || 'all'
  for (const tr of tb.querySelectorAll('tr[data-us]')) {
    const caps = String(tr.dataset.caps || '').split(',').filter(Boolean)
    const show = f === 'all' || caps.includes(f)
    tr.style.display = show ? '' : 'none'
  }
}
$('#src-filter')?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-src-filter]')
  if (!chip) return
  sourceState.srcFilter = chip.dataset.srcFilter
  $('#src-filter').querySelectorAll('[data-src-filter]').forEach(c => c.classList.toggle('on', c === chip))
  applySrcFilter()
})

$('#src-tbody').addEventListener('click', async (e) => {
  const tr = e.target.closest('tr')
  if (!tr) return
  // 已装行：data-us = 本地脚本 id
  const id = tr.dataset.us
  if (id) {
    const src = sourceState.userSources.find(x => x.id === id)
    if (!src) return
    if (e.target.closest('.us-toggle')) {
      try {
        await api('/admin/api/library/user-sources/enable', { method: 'POST', body: { id, enabled: !src.enabled } })
        toast(src.enabled ? '已停用' : '已启用（后台预热中）')
        loadUserSources()
      } catch (err) { toast(err.message) }
    } else if (e.target.closest('.us-test')) {
      openModal('测活：' + src.name, `
        <label>源平台<select id="us-t-source"><option value="wy">网易云</option><option value="kw">酷我</option><option value="mg">咪咕</option><option value="kg">酷狗</option><option value="tx">QQ音乐</option></select></label>
        <label>歌曲 ID<input type="text" id="us-t-id" placeholder="例如 1842025914（晴天）"></label>
        <div class="btns"><button class="btn" data-close>取消</button><button class="btn primary" id="us-t-ok">测活</button></div>
        <p class="muted-note" id="us-t-res" style="margin-top:12px"></p>
      `, (body) => {
        body.querySelector('#us-t-ok').addEventListener('click', async () => {
          const resEl = body.querySelector('#us-t-res')
          resEl.textContent = '测活中…'
          try {
            const r = await api('/admin/api/library/user-sources/test', {
              method: 'POST',
              body: { id, probe: { source: body.querySelector('#us-t-source').value, id: body.querySelector('#us-t-id').value.trim() || '1842025914', type: '128k' } },
            })
            const d = r.data
            resEl.innerHTML = d.ok ? '<span style="color:var(--ok)">✅ 成功</span> ' + esc(d.url || '') + '（' + (d.ms || '—') + 'ms）' : '<span style="color:var(--danger)">❌ ' + esc(d.error || '失败') + '</span>'
          } catch (err) { resEl.textContent = '测活失败: ' + err.message }
        })
      })
    } else if (e.target.closest('.us-edit')) {
      try {
        const r = await api('/admin/api/library/user-sources/' + encodeURIComponent(id), { method: 'GET' })
        openUserSourceModal(r.data)
      } catch (err) { toast(err.message) }
    } else if (e.target.closest('.us-del')) {
      if (!confirm('删除音源 ' + src.name + '？')) return
      try {
        await api('/admin/api/library/user-sources/' + encodeURIComponent(id), { method: 'DELETE' })
        toast('已删除')
        loadUserSources()
        loadRegistry(false)
      } catch (err) { toast(err.message) }
    }
    return
  }
  // 未装行：data-reg = 仓库目录名（key）
  const key = tr.dataset.reg
  if (!key) return
  const rs = regState.list.find(x => x.key === key)
  if (!rs) return
  if (e.target.closest('.reg-inst')) {
    try {
      const r = await api('/admin/api/library/source-registries/apply', { method: 'POST', body: { keys: [key], enable: true, refresh: false } })
      const act = (r.data.results || [])[0]
      if (!act || act.action === 'fail') throw new Error(act?.error || '入库失败')
      toast(act.action === 'upgrade' ? '已升级' : '已入库并启用')
      await loadUserSources()
      loadRegistry(false)
    } catch (err) { toast(err.message) }
  } else if (e.target.closest('.reg-del')) {
    if (!confirm('删除仓库音源 ' + rs.name + '？（本地未装，仅从列表移除）')) return
    try {
      const r = await api('/admin/api/library/source-registries/apply', { method: 'POST', body: { action: 'remove', id: rs.registry, refresh: false } })
      const d = r.data || {}
      if (d.removed === false) throw new Error('仓库不存在或不可移除')
      toast('已移除仓库')
      regState.list = []
      loadRegistry(true)
    } catch (err) { toast(err.message) }
  }
})

$('#btn-us-add').addEventListener('click', () => openUserSourceModal(null))

const openUserSourceModal = (src) => {
  openModal(src ? '编辑音源：' + src.name : '添加第三方 JS 音源', `
    <label>名称<input type="text" id="us-name" value="${esc(src?.name || '')}" placeholder="如：Flower 音源"></label>
    <div style="display:flex;gap:8px;align-items:flex-end;margin-bottom:14px">
      <label style="flex:1;margin:0">① 从网址导入（.js 直链）<input type="text" id="us-url" placeholder="https://raw.githubusercontent.com/…/source.js"></label>
      <button class="btn" id="us-fetch" style="flex:0 0 auto">导入</button>
    </div>
    <label>② 或上传本地脚本文件（.js / .mjs / .txt）<input type="file" id="us-file" accept=".js,.mjs,.txt,text/javascript,application/javascript"></label>
    <label>③ 脚本内容（.js，可粘贴 / 编辑）<textarea id="us-script" placeholder="可直接粘贴，或用上方网址 / 文件导入">${esc(src?.script || '')}</textarea></label>
    <p class="muted-note" id="us-info"></p>
    <div class="btns">
      <button class="btn" data-close>取消</button>
      <button class="btn" id="us-save-no">保存（不启用）</button>
      <button class="btn primary" id="us-save-on">保存并启用</button>
    </div>
  `, (body) => {
    const infoEl = body.querySelector('#us-info')
    const scriptEl = body.querySelector('#us-script')
    const nameEl = body.querySelector('#us-name')
    const setInfo = (text, kind) => {
      const color = kind === 'ok' ? 'var(--ok, #22c55e)' : kind === 'err' ? 'var(--danger, #ef4444)' : 'inherit'
      infoEl.innerHTML = text ? '<span style="color:' + color + '">' + esc(text) + '</span>' : ''
    }
    const applyScript = (text, suggestName, label) => {
      if (!text || !text.trim()) return setInfo('内容为空，未导入', 'err')
      scriptEl.value = text
      if (suggestName && !nameEl.value.trim()) nameEl.value = suggestName
      setInfo('✅ ' + label + ' · ' + (new TextEncoder().encode(text).length / 1024).toFixed(1) + 'KB', 'ok')
    }
    // —— 网址导入：交给服务端代取（浏览器直连会被 CORS 拦下）
    const fetchBtn = body.querySelector('#us-fetch')
    const urlEl = body.querySelector('#us-url')
    const doFetch = async () => {
      const url = urlEl.value.trim()
      if (!url) return toast('请填写脚本直链')
      fetchBtn.disabled = true
      setInfo('⏳ 正在下载…', '')
      try {
        const r = await api('/admin/api/library/user-sources/fetch', { method: 'POST', body: { url } })
        applyScript(String(r?.data?.script ?? ''), String(r?.data?.name ?? ''), '已从网址导入')
      } catch (err) {
        setInfo('❌ ' + err.message, 'err')
      } finally {
        fetchBtn.disabled = false
      }
    }
    fetchBtn.addEventListener('click', doFetch)
    urlEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doFetch() } })
    // —— 本地文件上传：读为文本填入编辑框，可先过目再保存
    body.querySelector('#us-file').addEventListener('change', (ev) => {
      const f = ev.target.files && ev.target.files[0]
      if (!f) return
      const rd = new FileReader()
      rd.onload = () => applyScript(String(rd.result || ''), f.name.replace(/\.(js|mjs|txt)$/i, ''), '已读取 ' + f.name)
      rd.onerror = () => setInfo('❌ 读取文件失败', 'err')
      rd.readAsText(f)
    })
    const save = async (enabled) => {
      const name = nameEl.value.trim()
      const script = scriptEl.value
      if (!name || !script.trim()) return toast('名称与脚本不能为空')
      try {
        await api('/admin/api/library/user-sources', { method: 'POST', body: { id: src?.id, name, script, enabled } })
        toast('已保存')
        closeModal()
        loadUserSources()
      } catch (err) { toast(err.message) }
    }
    body.querySelector('#us-save-no').addEventListener('click', () => save(false))
    body.querySelector('#us-save-on').addEventListener('click', () => save(true))
  })
}
// ==================== 公开源仓库（批量抓取 / 升级） ====================
// 清单来自服务端 /admin/api/library/source-registries：
//   服务端负责列目录 + 逐镜像下载 + 解析脚本头 @version，前端只负责挑和点。
const regState = { list: [], registries: [], fetchedAt: 0, cached: false, loading: false }

const REG_STATE = {
  new: { txt: '未安装', cls: 'new' },
  upgrade: { txt: '可升级', cls: 'up' },
  changed: { txt: '内容有变', cls: 'chg' },
  same: { txt: '已是最新', cls: 'same' },
  older: { txt: '本地更新', cls: 'older' },
}

const regSelectable = (s) => s.state === 'new' || s.state === 'upgrade' || s.state === 'changed'

const renderRegistries = () => {
  const el = $('#reg-repos')
  if (!regState.registries.length) {
    el.innerHTML = '<span class="muted-note">还没有配置仓库</span>'
    return
  }
  el.innerHTML = regState.registries.map(r => `<span class="chip reg-repo ${r.ok ? '' : 'bad'}" data-id="${esc(r.id)}" title="${esc(r.repo)}${r.error ? ' · ' + esc(r.error) : ''}">
    <a href="https://github.com/${esc(r.repo)}" target="_blank" rel="noopener">${esc(r.name)}</a>
    <em>${r.ok ? r.count + ' 个' : '抓取失败'}</em>
    ${r.builtin ? '' : '<button class="reg-repo-del" title="移除该仓库">×</button>'}
  </span>`).join('')
}

const renderRegistry = () => {
  renderRegistries()
  renderSourcesTable()
  updateRegApply()
  const list = regState.list || []
  const localCnt = (sourceState.userSources || []).length
  const when = regState.fetchedAt ? new Date(regState.fetchedAt).toLocaleString('zh-CN') : '—'
  const canCnt = list.filter(regSelectable).length
  $('#reg-note').innerHTML = list.length
    ? `已装 ${localCnt} 个 · 公开仓库共 ${list.length} 个音源（其中 ${canCnt} 个未装可入库）· 抓取时间 ${esc(when)}${regState.cached ? '（本地缓存）' : ''}`
    : ''
}

// 高级勾选：合并表里 data-reg 行带 reg-ck 复选框（未装且可入库/升级/有变才可选）
const updateRegApply = () => {
  const n = document.querySelectorAll('#src-tbody input.reg-ck:checked').length
  const btn = $('#btn-reg-apply')
  if (!btn) return
  btn.disabled = !n || regState.loading
  btn.textContent = n ? `导入 / 升级所选（${n}）` : '导入 / 升级所选'
}

const loadRegistry = async (refresh) => {
  if (regState.loading) return
  regState.loading = true
  const btn = $('#btn-reg-refresh')
  const oldTxt = btn.textContent
  btn.disabled = true
  btn.textContent = '抓取中…'
  $('#reg-note').textContent = refresh ? '正在从公开仓库抓取清单…（首次 10~30 秒）' : '正在读取清单…'
  try {
    const r = await api('/admin/api/library/source-registries' + (refresh ? '?refresh=1' : ''), { method: 'GET' })
    regState.list = r.data.list || []
    regState.registries = r.data.registries || []
    regState.fetchedAt = r.data.fetchedAt || 0
    regState.cached = !!r.data.cached
    renderRegistry()
  } catch (err) {
    $('#reg-note').innerHTML = '<span style="color:var(--danger)">❌ ' + esc(err.message) + '</span>'
  } finally {
    regState.loading = false
    btn.disabled = false
    btn.textContent = oldTxt
    updateRegApply()
  }
}

$('#btn-reg-refresh').addEventListener('click', () => loadRegistry(true))

// ⤓ 一键导入全部：把公开仓库里所有未装（或可升级/有变）的第三方音源一次性下载入库并启用，
// 不需要在「高级选项」里逐个勾选；已完成/已是最新的跳过，不重复下载。
$('#btn-reg-import-all')?.addEventListener('click', async () => {
  const btn = $('#btn-reg-import-all')
  if (!btn || btn.disabled || regState.loading) return
  btn.disabled = true
  const oldTxt = btn.textContent
  btn.textContent = '导入中…'
  try {
    if (!regState.list.length) await loadRegistry(true)
    const localKeys = new Set((sourceState.userSources || []).map((s) => s.id))
    const keys = (regState.list || []).filter((s) => !localKeys.has(s.key) || s.state === 'upgrade' || s.state === 'changed').map((s) => s.key)
    if (!keys.length) {
      toast('全部音源都已安装，无需导入')
      $('#reg-note').textContent = '✅ 全部第三方音源已安装，无需导入'
      return
    }
    if (!confirm(`将一键下载并导入全部 ${keys.length} 个第三方音源（新入库的源会自动启用），继续？`)) return
    $('#reg-note').textContent = `⤓ 正在一键导入全部 ${keys.length} 个音源（下载 → 入库 → 后台预热）…`
    const r = await api('/admin/api/library/source-registries/apply', {
      method: 'POST',
      body: { keys, enable: true, refresh: false },
    })
    const sum = r.data.summary || {}
    const fails = (r.data.results || []).filter((x) => x.action === 'fail')
    const summary = `入库/升级 ${sum.done || 0} · 跳过 ${sum.skipped || 0}${sum.failed ? ' · 失败 ' + sum.failed : ''}`
    toast('一键导入完成：' + summary, 4200)
    $('#reg-note').textContent = '✅ 一键导入全部完成：' + summary + ' · ' + new Date().toLocaleString('zh-CN')
    if (fails.length) {
      openModal('部分音源导入失败', '<ul class="fail-list">' + fails.map((f) => `<li><b>${esc(f.key)}</b>：${esc(f.error || '未知错误')}</li>`).join('') + '</ul><div class="btns"><button class="btn" data-close>知道了</button></div>')
    }
    await loadUserSources()
    await loadRegistry(false)
    await loadAutoUpdateState()
  } catch (err) {
    $('#reg-note').innerHTML = '<span style="color:var(--danger)">❌ ' + esc(err.message) + '</span>'
    toast('一键导入失败: ' + err.message, 4200)
  } finally {
    btn.disabled = false
    btn.textContent = oldTxt
    updateRegApply()
  }
})

// ⚡ 一键更新：调用后端 auto-update/run，自动完成 刷新清单→升级已装→导入候选并启用→探活筛选→删除失效源。
// 该接口含逐源探活（每源最多 12s、并发 4），全程可能 10~40 秒，按钮置灰防重复点击。
$('#btn-reg-auto').addEventListener('click', async () => {
  const btn = $('#btn-reg-auto')
  if (btn.disabled) return
  btn.disabled = true
  const oldTxt = btn.textContent
  btn.textContent = '更新中…'
  $('#reg-note').textContent = '⚡ 正在一键更新：刷新清单 → 升级已装 → 导入候选 → 探活筛选…（约 10~40 秒）'
  try {
    const r = await api('/admin/api/library/auto-update/run', { method: 'POST' })
    const d = r.data || {}
    if (d.ok === false) {
      $('#reg-note').innerHTML = '<span style="color:var(--danger)">❌ ' + esc(d.error || '更新失败') + '</span>'
      toast('一键更新失败: ' + (d.error || '未知错误'), 4200)
    } else {
      const res = d.result || {}
      const parts = []
      if (res.imported) parts.push('导入 ' + res.imported)
      if (res.upgraded) parts.push('升级 ' + res.upgraded)
      if (res.removed && res.removed.length) parts.push('删除失效 ' + res.removed.length)
      if (res.kept) parts.push('保留可用 ' + res.kept.length)
      const summary = parts.length ? parts.join(' · ') : '源已是最新，无需变更'
      toast('一键更新完成：' + summary, 4200)
      $('#reg-note').innerHTML = '✅ ' + esc(summary) + ' · ' + new Date().toLocaleString('zh-CN')
      // 合并列表刷新：优先用 run 结果自带的已装快照（一次网络往返），再拉清单
      if (Array.isArray(res.list) && res.list.length) {
        sourceState.userSources = res.list
        renderSourcesTable()
      }
      await loadUserSources()
      await loadRegistry(false)
      await loadAutoUpdateState()
    }
  } catch (err) {
    $('#reg-note').innerHTML = '<span style="color:var(--danger)">❌ ' + esc(err.message) + '</span>'
    toast('一键更新失败: ' + err.message, 4200)
  } finally {
    btn.disabled = false
    btn.textContent = oldTxt
  }
})

$('#src-tbody').addEventListener('change', (e) => {
  if (e.target.classList.contains('reg-ck')) updateRegApply()
})

$('#reg-repos').addEventListener('click', async (e) => {
  const btn = e.target.closest('.reg-repo-del')
  if (!btn) return
  const chip = btn.closest('.reg-repo')
  const id = chip.dataset.id
  if (!confirm('移除仓库 ' + id + '？（已入库的脚本不受影响）')) return
  try {
    await api('/admin/api/library/source-registries/remove', { method: 'POST', body: { id } })
    toast('已移除仓库')
    regState.list = []
    loadRegistry(true)
  } catch (err) { toast(err.message) }
})

$('#btn-reg-add').addEventListener('click', async () => {
  const input = $('#reg-add-repo')
  const repo = input.value.trim()
  if (!repo) return toast('请填写 owner/repo 或 GitHub 仓库地址')
  const btn = $('#btn-reg-add')
  btn.disabled = true
  try {
    await api('/admin/api/library/source-registries/add', { method: 'POST', body: { repo } })
    input.value = ''
    toast('已添加仓库，正在抓取…')
    regState.list = []
    loadRegistry(true)
  } catch (err) { toast(err.message) } finally { btn.disabled = false }
})

$('#btn-reg-apply').addEventListener('click', async () => {
  const keys = [...document.querySelectorAll('#src-tbody input.reg-ck:checked')].map((x) => x.dataset.key)
  if (!keys.length) return toast('请先勾选要处理的音源')
  const upd = keys.filter((k) => {
    const s = regState.list.find((x) => x.key === k)
    return s && (s.state === 'upgrade' || s.state === 'changed')
  })
  const label = upd.length === keys.length ? '升级' : (upd.length ? '入库 / 升级' : '入库')
  if (!confirm(`将下载并${label} ${keys.length} 个脚本：\n${keys.join(', ')}\n\n升级会覆盖本地同名脚本（保留启用状态）。`)) return
  const btn = $('#btn-reg-apply')
  btn.disabled = true
  const oldTxt = btn.textContent
  btn.textContent = '下载中…'
  try {
    const r = await api('/admin/api/library/source-registries/apply', {
      method: 'POST',
      body: { keys, enable: $('#reg-enable').checked, refresh: false },
    })
    const sum = r.data.summary || {}
    const fails = (r.data.results || []).filter((x) => x.action === 'fail')
    toast(`完成：入库/升级 ${sum.done || 0} · 已是最新跳过 ${sum.skipped || 0}${sum.failed ? ' · 失败 ' + sum.failed : ''}`, 4200)
    if (fails.length) {
      openModal('部分音源处理失败', '<ul class="fail-list">' + fails.map((f) => `<li><b>${esc(f.key)}</b>：${esc(f.error || '未知错误')}</li>`).join('') + '</ul><div class="btns"><button class="btn" data-close>知道了</button></div>')
    }
    $('#reg-enable').checked = false
    await loadUserSources()
    await loadRegistry(false)
  } catch (err) {
    toast('处理失败: ' + err.message)
  } finally {
    btn.textContent = oldTxt
    updateRegApply()
  }
})

// ==================== 上传 ====================
$('#btn-upload').addEventListener('click', () => {
  openModal('上传音频到曲库', `
    <label>选择音频（mp3 / flac / wav / m4a / aac / ogg / opus / ape / wma）<input type="file" id="up-file" accept="audio/*,.ape,.wma"></label>
    <label>子目录（可选，如 歌手/专辑）<input type="text" id="up-dir" placeholder="周杰伦/范特西"></label>
    <div class="btns"><button class="btn" data-close>取消</button><button class="btn primary" id="up-ok">上传</button></div>
    <p class="muted-note" id="up-res" style="margin-top:12px"></p>
  `, (body) => {
    body.querySelector('#up-ok').addEventListener('click', async () => {
      const file = body.querySelector('#up-file').files[0]
      if (!file) return toast('请选择文件')
      const qs = new URLSearchParams({ name: file.name, dir: body.querySelector('#up-dir').value.trim() || '' })
      const resEl = body.querySelector('#up-res')
      resEl.textContent = '上传中…'
      try {
        const resp = await fetch(withBase('/admin/api/library/upload?' + qs.toString()), {
          method: 'PUT',
          headers: { 'X-Admin-Token': TOKEN },
          body: file,
        })
        const d = await resp.json().catch(() => null)
        if (!resp.ok) throw new Error(d?.msg || d?.message || ('HTTP ' + resp.status))
        resEl.innerHTML = '<span style="color:var(--ok)">✅ 已上传</span> ' + esc(d.data?.filePath || '')
        toast('上传成功，已触发自动扫描')
      } catch (err) { resEl.innerHTML = '<span style="color:var(--danger)">❌ ' + esc(err.message) + '</span>' }
    })
  })
})

// ==================== 初始化 ====================
// 自动恢复会话
;(async () => {
  if (!TOKEN) { $('#login').hidden = false; return }
  const savedToken = TOKEN
  try {
    const cfg = await api('/admin/api/status', { method: 'GET', signal: AbortSignal.timeout(6000) })
    if (TOKEN !== savedToken) return
    if (!cfg.data || typeof cfg.data !== 'object') throw new Error('后台接口返回异常')
    $('#who').textContent = cfg.data.serverName || '管理后台'
    $('#login').hidden = true
    $('#shell').hidden = false
    switchTab(CURRENT_TAB, cfg)
  } catch (err) {
    if (TOKEN && TOKEN !== savedToken) return
    $('#shell').hidden = true
    $('#login').hidden = false
    $('#login-err').textContent = TOKEN ? '无法恢复后台会话，请重试登录：' + err.message : ''
  }
})()
