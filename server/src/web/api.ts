import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import { serveAudio } from '@/library/stream'
import { extractCover } from '@/library/metadata'
import { tenantGroupingSeed, listTenantTracks, getTenantTrack, getTenantTracks, tenantLibraryStats, getTenantScanState, getTenantSettings, saveTenantSettings, safeUserName, refreshCoverFlags, startTenantScan, removeTenantTracks, renameTenantTrack, updateTenantTrackTags,
  listTenantTrash, restoreTenantTrash, purgeTenantTrash, validateTenantDirs, isTenantPathAuthorized,
  lockTenantTrackMeta, unlockTenantTrackMeta, getTenantTrackMetaOverride, getTenantTrackMetaCandidates } from '@/library/tenant'
import { coverCacheStats, readCachedCover, clearCoverCache } from '@/library/cover-cache'
import { runCoverBackfill, cancelCoverBackfill, coverBackfillState, subscribeCoverBackfill } from '@/library/cover-backfill'
import {
  tenantListAlbums, tenantListArtists, tenantAlbumTracks, tenantArtistAlbums, tenantArtistTracks,
} from './grouping'
import {
  loginBlocked, loginFail, loginSuccess, createSession, verifySession, destroySession, dropUserSessions,
} from './session'
import {
  createPlaylist, renamePlaylist, removePlaylists, addTrackIds, addSharedTracks, addOnlineTracks, removeMusicIds,
  clearPlaylist, toggleLove, toggleLoveOnline, addLoveTrackIds, recordPlayed, recordPlayedOnline, getPlayed, overwritePlaylistOrder, migrateTrackRefs, dropTrackRefs,
  getListDataStable, recordListenEvent,
} from './playlists'
import { getEvaluation, clearListenEvents } from '@/db/listen-events'
import { getUserSpace } from '@/user'
import { getStylePrefs, saveStylePrefs, hasInvalidStyle } from '@/user/prefs'
import { forYou, dropForYouCache } from '@/library/for-you'
import { LIST_IDS } from '@/constants'
import { lyricWithFallback } from '@/online/lyric-fallback'
import { fmChannels, fmNext, onlineSearchAll } from '@/online'
import { fmEnabledSources } from '@/online/fm'
import { findSodaShare, previewSodaShare } from '@/online/share-link'
import { previewSpotifyPlaylist } from '@/online/spotify-import'
import { enrichLyric } from '@/online/word-lyric'
import { parseListText, matchScore, matchTier } from '@/online/list-import'
import { sodaAuthStatus, verifyAndSaveSodaCookie, clearSodaCookie, enterSodaUser, probeSodaVip } from '@/online/soda-auth'
import { sodaTier } from '@/online/soda'
import { sodaQrCreate, sodaQrPoll, sodaQrStatus, sodaQrLogout } from '@/online/soda-qr'
import { onlineSources, onlineSearch, onlineSearchAlbums, onlineSearchPlaylists, onlineSearchArtists, onlineCollection, importOnlineUrl, onlineResolvePlayUrl, onlineInvalidatePlayUrl, isOnlineSource, onlineLyric, onlineBoards, onlineBoardList, onlineRecPlaylists, onlineRecHint, onlineAudioExt, onlineStreamReferer, onlineUrlNeedsDecrypt, onlineDecryptStream } from '@/online'
import { pipeHttpStream, fetchWholeBuffer } from '@/utils/httpPipe'
import { accessLog } from '@/utils/log4js'
import { auditDestructive } from '@/utils/audit'
import { resolveCover, fetchLyricFor, writeAudioTags, saveUrlToFile, ensureDirSync } from '@/downloads/tags'
import {
  enqueue, enqueueMany, listTasks, getTask, removeTask, retryTask, pauseTask, resumeTask, batchOperate, parsePlaylistText,
  stats as downloadStats, subscribe as subscribeDownload, searchForDownload, kickDownloads,
} from '@/downloads/queue'
import { PATH_PRESETS, NAME_PRESETS, previewPath, normalizeDownloadSettings } from '@/downloads/template'
import { getDownloadSettings } from '@/library/tenant'
import { dedupReportFor, startUpgrade, getUpgradeJob } from '@/library/governance'
import {
  isRegisterOpen, registerUser, findRegisteredUser, verifyPassword,
  regBlocked, regFail, regSuccess, countRegisteredUsers,
  findUserByEmail, bindUserEmail, setRegisteredPassword,
} from '@/user/register'
import { mailConfigured, issueResetToken, consumeResetToken, sendMail, resetLink } from '@/user/password-reset'
import { getQuota, canAcceptBytes } from '@/user/quota'
import {
  createShare, updateShare, removeShares, getShare, listSharesByOwner, isExpired as isShareExpired,
  type ShareRecord, type ShareType,
} from '@/share/store'

const SHARE_TYPE_TEXT: Record<ShareType, string> = { track: '单曲分享', playlist: '歌单分享', album: '专辑分享', artist: '歌手分享' }

// ---------------------------------------------------------------------------
// /web/* — 消费者音乐应用 API（会话鉴权）
//   POST /web/login|logout   GET /web/me
//   GET  /web/api/*          曲库浏览/搜索/统计/歌单/最近播放
//   POST /web/api/*          歌单增删改/收藏切换/播放记录
//   GET  /web/media/*        流/封面/歌词/下载（token 可走 ?k= 供 <audio>/<img> 用）
// ---------------------------------------------------------------------------

const json = (res: http.ServerResponse, code: number, data: unknown): void => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
const ok = (res: http.ServerResponse, data: unknown): void => json(res, 200, { code: 0, data })
const fail = (res: http.ServerResponse, code: number, msg: string): void => json(res, code, { code: -1, msg })

const cloudSafeName = (s: string, max = 120): string =>
  (s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().substring(0, max)

const readBody = (req: http.IncomingMessage): Promise<string> => new Promise((resolve, reject) => {
  const chunks: Buffer[] = []
  let size = 0
  req.on('data', (chunk: Buffer) => {
    size += chunk.length
    if (size > 256 * 1024) {
      reject(new Error('body too large'))
      req.destroy()
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  req.on('error', reject)
})

const clientIp = (req: http.IncomingMessage): string => {
  if (global.lx.config['proxy.enabled']) {
    const fwd = req.headers[global.lx.config['proxy.header']]
    const ip = Array.isArray(fwd) ? fwd[0] : fwd
    if (ip) return ip.split(',')[0].trim()
  }
  return req.socket.remoteAddress ?? 'unknown'
}

/** 审计用操作者信息：谁 + 从哪来（IP / UA），供删除、恢复、彻底删除三条路径复用 */
const auditActor = (req: http.IncomingMessage, user: string) =>
  ({ user, ip: clientIp(req), ua: String(req.headers['user-agent'] ?? '') })

const parseJson = (raw: string): any => {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

// ---------------- 不喜欢（dislike 规则，v1.0.57 网页全屏播放） ----------------
// 规则逐行「歌名@歌手」（modules/dislike，filterRules 归一化为小写、@ 转义为 #），
// 推荐负反馈由 library/for-you 的 parseDislikeSet/isDisliked 消费；此处只做增删与查询。
const dislikeNorm = (v: unknown): string =>
  String(v ?? '').replaceAll('@', '#').toLocaleLowerCase().trim()
const dislikeRuleOf = (name: unknown, singer: unknown): string => {
  const n = dislikeNorm(name)
  const sg = dislikeNorm(singer)
  return sg ? `${n}@${sg}` : n
}
/** 冷启动时 DislikeDataManage 异步加载快照：有快照但规则未就绪时短等，避免覆盖已有规则 */
const loadDislikeRulesStable = async(userName: string): Promise<string> => {
  const manage = getUserSpace(userName).dislikeManage
  let rules = await manage.getDislikeRules()
  if (!rules) {
    let hasSnapshot = false
    try { hasSnapshot = !!(await manage.snapshotDataManage.getSnapshotInfo()).latest } catch {}
    const tries = hasSnapshot ? 40 : 5
    for (let i = 0; i < tries && !rules; i++) {
      await new Promise(r => setTimeout(r, 50))
      rules = await manage.getDislikeRules()
    }
  }
  return rules || ''
}
const dislikeRuleLines = (rules: string): string[] =>
  rules.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
/** 切换一条 dislike 规则并落快照；返回切换后是否不喜欢 */
const toggleDislikeRule = async(userName: string, name: unknown, singer: unknown): Promise<boolean> => {
  const target = dislikeRuleOf(name, singer)
  if (!dislikeNorm(name)) throw new Error('曲目信息不完整，无法标记不喜欢')
  const manage = getUserSpace(userName).dislikeManage
  const lines = dislikeRuleLines(await loadDislikeRulesStable(userName))
  const exists = lines.some(l => dislikeRuleOf(l.split('@')[0], l.split('@').slice(1).join('@')) == target)
  const next = exists
    ? lines.filter(l => dislikeRuleOf(l.split('@')[0], l.split('@').slice(1).join('@')) != target)
    : [...lines, target]
  await manage.dislikeDataManage.overwirteDislikeInfo(next.join('\n'))
  await manage.createSnapshot()
  return !exists
}
/** 喜欢与不喜欢互斥：点喜欢时清掉同曲 dislike 规则（无规则时零写入） */
const clearDislikeRule = async(userName: string, name: unknown, singer: unknown): Promise<void> => {
  if (!dislikeNorm(name)) return
  const target = dislikeRuleOf(name, singer)
  const manage = getUserSpace(userName).dislikeManage
  const lines = dislikeRuleLines(await loadDislikeRulesStable(userName))
  const next = lines.filter(l => dislikeRuleOf(l.split('@')[0], l.split('@').slice(1).join('@')) != target)
  if (next.length == lines.length) return
  await manage.dislikeDataManage.overwirteDislikeInfo(next.join('\n'))
  await manage.createSnapshot()
}

/**
 * MusicInfo → 带 NAS trackId 的 Web 视图（前端据此取封面/流）
 * missing：source=local 但曲库里已经没有这个 id（文件被删/改名/外部移动后重扫）。
 * 这类是「死引用」，前端要把它显示成不可播放的幽灵行、只给「从歌单移除」，
 * 否则用户点「删除」只会得到「曲目不存在」。
 */
const toWebMusic = (userName: string, m: any) => {
  const trackId = m.source == 'local' && typeof m.id == 'string' && m.id.startsWith('local_') ? m.id.substring(6) : null
  return {
    ...m,
    trackId,
    missing: m.source == 'local' && !(trackId && getTenantTrack(userName, trackId)),
  }
}

const playlistSummary = async(userName: string) => {
  // 走稳定读取：刚启动/刚建用户空间时 getListData() 可能读到空列表，
  // 会让侧栏歌单数显示 0、点进去「一首都没有」
  const data = await getListDataStable(userName)
  return [
    { id: LIST_IDS.DEFAULT, name: '我的歌单', count: data.defaultList.length, fixed: true },
    { id: LIST_IDS.LOVE, name: '我喜欢', count: data.loveList.length, fixed: true },
    ...data.userList.map(l => ({ id: l.id, name: l.name, count: (l.list as unknown[]).length, fixed: false })),
  ]
}

// ---------------- 在线封面代理（图片直连第三方） ----------------
const PIC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
// 白名单防 SSRF：只允许已知音源图床
const PIC_HOST_ALLOW = [
  /(^|\.)music\.126\.net$/, /(^|\.)126\.net$/, /(^|\.)music\.163\.com$/,
  /(^|\.)kuwo\.cn$/, /(^|\.)migu\.cn$/, /(^|\.)qq\.com$/, /(^|\.)gtimg\.cn$/,
  /(^|\.)douyinpic\.com$/, // 汽水音乐图床（p3/p6-luna.douyinpic.com）
  /(^|\.)kugou\.com$/, // 酷狗图床 imge.kugou.com（第五十八轮补：此前漏白名单致酷狗封面全被代理 403）
]
const PIC_TTL = 6 * 60 * 60 * 1000
const picCache = new Map<string, { ct: string, buf: Buffer, ts: number }>()
// 忘记密码申请限流（内存滑动窗）：防拿重置邮件轰炸别人邮箱
const forgotHits = new Map<string, number[]>()

export const handleWebRequest = async(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> => {
  const p = url.pathname
  const method = req.method ?? 'GET'
  if (!p.startsWith('/web/')) return false

  // ---------------- 登录状态（无需鉴权，前端启动时调用以决定 UI 分支） ----------------
  if (method == 'GET' && p == '/web/login-state') {
    // firstRun：还没有任何账号（内置 + 网页注册都为 0）—— 此时前端直接进注册表单
    const firstRun = countRegisteredUsers() === 0 && (global.lx.config.users || []).length === 0
    ok(res, { registerOpen: isRegisterOpen(), firstRun, mailConfigured: mailConfigured() })
    return true
  }

  // ---------------- 注册（无需鉴权，仅 registerOpen 时开放） ----------------
  if (method == 'POST' && p == '/web/register') {
    if (!isRegisterOpen()) return fail(res, 403, '注册模式已关闭'), true
    const ip = 'reg:' + clientIp(req)
    if (regBlocked(ip)) return fail(res, 429, '注册失败次数过多，请 15 分钟后再试'), true
    let body: any
    try { body = parseJson(await readBody(req)) }
    catch { return fail(res, 400, '请求体异常'), true }
    const name = String(body?.name ?? '').trim()
    const password = String(body?.password ?? '')
    const confirm = String(body?.confirm ?? '')
    const email = String(body?.email ?? '').trim()
    if (password !== confirm) return fail(res, 400, '两次输入的密码不一致'), true
    const r = await registerUser(name, password, email)
    if (!r.ok) { regFail(ip); return fail(res, 400, r.reason), true }
    regSuccess(ip)
    // 注册成功后自动登录
    const token = createSession(r.user.name)
    ok(res, { token, name: r.user.name })
    return true
  }


  // ---------------- 忘记密码（第三十四轮追加：邮箱重置链接） ----------------
  // 防枚举：无论邮箱是否注册，统一回同一句话；只有真有账号才真发信。
  // 邮件未配置时诚实说未配置（同样与邮箱是否存在无关），不假装已发送。
  if (method == 'POST' && p == '/web/forgot') {
    let body: any
    try { body = parseJson(await readBody(req)) }
    catch { return fail(res, 400, '请求体异常'), true }
    const email = String(body?.email ?? '').trim()
    if (!mailConfigured()) {
      ok(res, { configured: false, message: '邮件服务尚未配置，暂时无法发送重置链接，请联系管理员在管理后台配置 SMTP 后再试。' })
      return true
    }
    const uniform = '若该邮箱已注册，重置链接已发送到邮箱，请在 30 分钟内打开链接设置新密码（没收到请检查垃圾邮件）。'
    // 限流：同 IP / 同邮箱每小时各限次，超限也回统一提示（不暴露、不真发）
    const ip = clientIp(req)
    const now = Date.now()
    const hit = (key: string, limit: number): boolean => {
      const arr = (forgotHits.get(key) ?? []).filter((t) => now - t < 3600_000)
      arr.push(now)
      forgotHits.set(key, arr)
      return arr.length > limit
    }
    const limited = hit('ip:' + ip, 10) || hit('em:' + email.toLowerCase(), 3)
    const user = !limited && email ? findUserByEmail(email) : undefined
    if (user && user.email) {
      try {
        const token = issueResetToken(user.name, user.email)
        const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() || 'http'
        const origin = String(req.headers.origin ?? '') || `${proto}://${String(req.headers.host ?? '')}`
        const link = resetLink(origin, token)
        await sendMail(user.email, '古四音乐 · 重置密码',
          `你好 ${user.name}：\n\n有人（希望是你）申请重置古四音乐账号密码。打开下面链接设置新密码，链接 30 分钟内有效、只能用一次：\n\n${link}\n\n如果不是你申请的，忽略这封邮件即可，你的密码不会被改动。\n`)
      } catch (err: any) {
        // 发信失败只记日志，对外仍统一提示（不暴露邮箱是否存在/服务端细节）
        accessLog.warn('忘记密码发信失败: ' + (err?.message ?? String(err)))
      }
    }
    ok(res, { configured: true, message: uniform })
    return true
  }

  // 重置页提交：token 一次性消费 → 改密码 → 旧会话全部失效
  if (method == 'POST' && p == '/web/reset-password') {
    let body: any
    try { body = parseJson(await readBody(req)) }
    catch { return fail(res, 400, '请求体异常'), true }
    const token = String(body?.token ?? '')
    const password = String(body?.password ?? '')
    const confirm = String(body?.confirm ?? '')
    if (password !== confirm) return fail(res, 400, '两次输入的密码不一致'), true
    if (password.length < 6 || password.length > 128) return fail(res, 400, '密码需 6-128 位'), true
    const name = consumeResetToken(token)
    if (!name) return fail(res, 400, '重置链接无效或已过期，请重新申请'), true
    const done = await setRegisteredPassword(name, password)
    if (!done) return fail(res, 400, '重置链接无效或已过期，请重新申请'), true
    dropUserSessions(name)
    ok(res, { name })
    return true
  }

  // ---------------- 登录（双通道：config.users → users.json） ----------------
  if (method == 'POST' && p == '/web/login') {
    const ip = clientIp(req)
    if (loginBlocked(ip)) return fail(res, 429, '失败次数过多，请 5 分钟后再试'), true
    let body: any
    try { body = parseJson(await readBody(req)) }
    catch { return fail(res, 400, '请求体异常'), true }
    const name = String(body?.name ?? '').trim()
    const password = String(body?.password ?? '')
    let authenticated = false
    let authName = ''
    // 通道 1：config.js 预置用户
    const cfgUser = global.lx.config.users.find(u => u.name == name)
    if (cfgUser && cfgUser.password == password) {
      authenticated = true
      authName = name
    } else {
      // 通道 2：运行时注册用户（scrypt 校验）
      const regUser = findRegisteredUser(name)
      if (regUser) {
        try {
          const good = await verifyPassword(password, regUser.salt, regUser.passwordHash)
          if (good) { authenticated = true; authName = name }
        } catch { /* 校验异常按失败处理 */ }
      }
    }
    if (!authenticated) {
      loginFail(ip)
      return fail(res, 401, '用户名或密码错误'), true
    }
    loginSuccess(ip)
    const token = createSession(authName)
    ok(res, { token, name: authName })
    return true
  }

  // ---------------- 会话鉴权 ----------------
  const session = verifySession(req.headers['x-web-token'] as string ?? url.searchParams.get('k'))
  if (!session) return fail(res, 401, '未登录或会话已过期'), true
  const userName = session.name
  // 第五十二轮：汽水登录按本站账号隔离，深层 soda/fm 调用取当前账号各自登录态
  enterSodaUser(userName)

  if (method == 'POST' && p == '/web/logout') {
    destroySession((req.headers['x-web-token'] as string) ?? url.searchParams.get('k') ?? '')
    ok(res, {})
    return true
  }

  let seg: RegExpExecArray | null

  // ---------------- 媒体（<audio>/<img> 用 ?k= 查询参数） ----------------
  // 在线源代理流：解析第三方直链后由 NAS 中转（Range 透传，供 seek）
  //   ?dl=1       走下载模式（附加 Content-Disposition: attachment，不带 Range）
  //   ?name=...   下载文件名（可选，未提供时从上游 URL / Content-Type 推断）
  if (method == 'GET' && (seg = /^\/web\/media\/online\/([\w-]{1,16})\/([A-Za-z0-9_]{1,48})$/.exec(p))) {
    const [, oSource, oRid] = seg
    if (!isOnlineSource(oSource)) return fail(res, 400, '未知的在线源：' + oSource), true
    const asDownload = url.searchParams.get('dl') == '1'
    const fileName = (url.searchParams.get('name') ?? '').substring(0, 180)
    // 容器扩展名按源声明（汽水 m4a）；上游 Content-Type 不可信——汽水返回 video/mp4，
    // 既不合适给 <audio>，也会让下载文件名被补成 .mp3，这里统一覆盖成音频 MIME
    const oExt = onlineAudioExt(oSource)
    const oCt = oExt == 'm4a' ? 'audio/mp4' : oExt == 'flac' ? 'audio/flac' : oExt == 'aac' ? 'audio/aac' : undefined

    // 下载模式且容器为 mp3：先把上游整包落到临时文件，写好封面与歌词再回传。
    // 直接 pipe 是「裸流转发」，用户拿到的文件没有封面也没有歌词（此前行为）。
    // 多花一次落盘 + 几秒，换来下载文件在任意播放器里都带图带词。
    if (asDownload && oExt == 'mp3') {
      const tmpFile = path.join(global.lx.dataPath, 'tmp', 'dl-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.mp3')
      const cleanup = (): void => { try { fs.unlinkSync(tmpFile) } catch {} }
      try {
        ensureDirSync(path.dirname(tmpFile))
        const meta = {
          name: (url.searchParams.get('title') ?? '').substring(0, 180) || fileName.replace(/\.[A-Za-z0-9]{2,5}$/, ''),
          singer: (url.searchParams.get('singer') ?? '').substring(0, 120),
          album: (url.searchParams.get('album') ?? '').substring(0, 120),
          duration: Number(url.searchParams.get('dur')) || 0,
          source: oSource,
          rid: oRid,
        }
        const playUrl = await onlineResolvePlayUrl(oSource, oRid, undefined, { expectedDurationMs: meta.duration, cache: true })
        await saveUrlToFile(playUrl, { Referer: onlineStreamReferer(oSource) }, tmpFile)
        // 封面地址由客户端带过来，必须过图床白名单——否则等于给了一个任意 URL 取回口子
        const pic = (url.searchParams.get('pic') ?? '').substring(0, 600)
        let picAllowed = false
        try { picAllowed = !!pic && PIC_HOST_ALLOW.some((re) => re.test(new URL(pic).hostname)) } catch { picAllowed = false }
        const [cover, lyric] = await Promise.all([
          resolveCover(meta, picAllowed ? pic : ''),
          fetchLyricFor(meta),
        ])
        const tr = writeAudioTags(tmpFile, meta, cover, lyric)
        if (tr.error) accessLog.warn('下载标签写入失败：' + tmpFile + ' ' + tr.error)
        // 回传结束（含客户端中途断开）后清临时文件；出错路径在 catch 里清
        res.on('close', cleanup)
        const att = fileName || meta.name || 'download'
        await serveAudio(req, res, tmpFile, { attachment: /\.[A-Za-z0-9]{2,5}$/.test(att) ? att : att + '.mp3' })
      } catch (e) {
        cleanup()
        if (!res.headersSent) fail(res, 502, (e as Error).message)
        else { try { res.end() } catch {} }
      }
      return true
    }

    const onlineStarted = performance.now()
    const expectedDurMs = Number(url.searchParams.get('dur')) || 0
    void onlineResolvePlayUrl(oSource, oRid, undefined, { expectedDurationMs: expectedDurMs, cache: true }).then(async (playUrl) => {
      if (res.destroyed) return
      // 加密流（汽水 PlayAuth 非空）必须整包拉取后解密，无法流式透传：
      // 解密要解析 moov 样本表 + senc 逐样本还原，且解密后字节变化，上游的
      // Content-Length / Content-Range 不再可信。落盘临时文件后复用 serveAudio，
      // 让 Range/seek/attachment 走成熟的文件流路径，避免整包 buffer 常驻内存。
      // 2026-12-20 起此分支对 VIP 曲真实可达：L2（track_v2 + bdms 签名）产出带
      // PlayAuth 的整曲加密流（web 路径 PlayAuth 恒空，仍走下方流式透传）。
      if (onlineUrlNeedsDecrypt(oSource, playUrl)) {
        const { buf, contentType } = await fetchWholeBuffer(playUrl, { Referer: onlineStreamReferer(oSource) })
        const plain = onlineDecryptStream(buf, playUrl, (msg) => accessLog.warn(msg))
        const tmpFile = path.join(global.lx.dataPath, 'tmp', 'dec-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.' + oExt)
        ensureDirSync(path.dirname(tmpFile))
        await fs.promises.writeFile(tmpFile, plain)
        res.on('close', () => { try { fs.unlinkSync(tmpFile) } catch {} })
        const att = asDownload ? (fileName || ('online-' + oRid + '.' + oExt)) : undefined
        await serveAudio(req, res, tmpFile, att ? { attachment: att } : {})
        return
      }
      pipeHttpStream(
        req, res, playUrl,
        { Referer: onlineStreamReferer(oSource) },
        {
          ...(asDownload ? { download: true, filename: fileName } : {}),
          ...(oCt ? { contentType: oCt } : {}),
          onUpstream(status, type, ms) {
            const detail = `在线中转：source=${oSource} status=${status ?? 'network-error'} type=${type || 'no-ct'} upstreamMs=${ms} totalMs=${Math.round(performance.now() - onlineStarted)}`
            if (status === 200 || status === 206) accessLog.info(detail)
            else {
              // 上游明确拒绝（403/404/410 等）→ 直链已失效，清解析缓存避免下次切歌继续命中坏地址
              onlineInvalidatePlayUrl(oSource, oRid)
              accessLog.warn(detail)
            }
          },
        },
      )
    }).catch((e) => {
      if (!res.destroyed && !res.headersSent) fail(res, 502, (e as Error).message)
      else if (!res.destroyed) res.destroy()
    })
    return true
  }
  // 在线封面代理：/web/media/pic?u=<encodeURIComponent(url)>
  // 第三方图床多为 http（部分域名 https 不可达），由 NAS 取回再回传，
  // 规避浏览器对 http 图片的拦截；命中本地缓存直接返回
  if (method == 'GET' && p == '/web/media/pic') {
    const raw = url.searchParams.get('u') ?? ''
    let target: URL | null = null
    try { target = new URL(raw) } catch { target = null }
    if (!target || (target.protocol != 'http:' && target.protocol != 'https:')) return fail(res, 400, '图片地址非法'), true
    const picUrl: URL = target
    if (!PIC_HOST_ALLOW.some((re) => re.test(picUrl.hostname))) return fail(res, 403, '图片来源不在白名单内'), true
    const hit = picCache.get(picUrl.href)
    if (hit && Date.now() - hit.ts < PIC_TTL) {
      res.writeHead(200, {
        'Content-Type': hit.ct, 'Content-Length': String(hit.buf.length),
        'Cache-Control': 'public, max-age=86400', 'X-Pic-Cache': 'hit',
      })
      res.end(hit.buf)
      return true
    }
    try {
      const r = await fetch(picUrl.href, {
        signal: AbortSignal.timeout(12_000),
        headers: { 'User-Agent': PIC_UA, Referer: picUrl.origin + '/' },
      })
      if (!r.ok) return fail(res, 502, '上游返回 ' + r.status), true
      const ct = String(r.headers.get('content-type') ?? '').split(';')[0].trim() || 'image/jpeg'
      if (!/^image\//.test(ct)) return fail(res, 502, '上游不是图片'), true
      const buf = Buffer.from(await r.arrayBuffer())
      if (!buf.length || buf.length > 6 * 1024 * 1024) return fail(res, 502, '图片为空或过大'), true
      picCache.set(picUrl.href, { ct, buf, ts: Date.now() })
      if (picCache.size > 150) picCache.delete(String(picCache.keys().next().value))
      res.writeHead(200, {
        'Content-Type': ct, 'Content-Length': String(buf.length), 'Cache-Control': 'public, max-age=86400',
      })
      res.end(buf)
    } catch (e) {
      return fail(res, 502, '取图失败：' + (e as Error).message), true
    }
    return true
  }
  // 在线源封面已在 media 段最前处理（pic 分支必须先于 online/{source} 匹配）
  if (method == 'GET' && (seg = /^\/web\/media\/stream\/([\w-]{1,64})$/.exec(p))) {
    const track = getTenantTrack(userName, seg[1])
    if (!track) return fail(res, 404, '曲目不存在（可能已重新扫描）'), true
    await serveAudio(req, res, track.filePath)
    return true
  }
  if (method == 'GET' && (seg = /^\/web\/media\/download\/([\w-]{1,64})$/.exec(p))) {
    const track = getTenantTrack(userName, seg[1])
    if (!track) return fail(res, 404, '曲目不存在'), true
    await serveAudio(req, res, track.filePath, { attachment: `${track.name}${path.extname(track.filePath)}` })
    return true
  }
  if (method == 'GET' && (seg = /^\/web\/media\/cover\/([\w-]{1,64})$/.exec(p))) {
    const track = getTenantTrack(userName, seg[1])
    if (!track) {
      res.writeHead(404)
      res.end()
      return true
    }
    const sendPic = (pic: { mime: string, data: Buffer }) => {
      res.writeHead(200, { 'Content-Type': pic.mime, 'Content-Length': String(pic.data.length), 'Cache-Control': 'private, max-age=86400' })
      res.end(pic.data)
    }
    const send404 = () => { res.writeHead(404); res.end() }
    // 无内嵌封面的曲目：回退到在线回填缓存（covers/<trackId>.jpg）
    if (!track.hasCover) {
      const cached = readCachedCover(safeUserName(userName), track.id)
      if (cached) sendPic(cached)
      else send404()
      return true
    }
    void extractCover(track.filePath).then(pic => {
      if (pic) return sendPic(pic)
      const cached = readCachedCover(safeUserName(userName), track.id)
      if (cached) return sendPic(cached)
      send404()
    }).catch(() => {
      const cached = readCachedCover(safeUserName(userName), track.id)
      if (cached) return sendPic(cached)
      res.writeHead(500)
      res.end()
    })
    return true
  }
  if (method == 'GET' && (seg = /^\/web\/media\/lyric\/([\w-]{1,64})$/.exec(p))) {
    const track = getTenantTrack(userName, seg[1])
    if (!track) return fail(res, 404, '曲目不存在'), true
    // 歌词兜底：NAS 内嵌/.lrc 优先，未命中按「歌名+歌手」跨源（酷狗/QQ 免费歌词通道）检索
    // 传入已解析的租户 track，避免跨租户查找全局曲库
    void lyricWithFallback(seg[1], track).then(r => {
      // 第十一轮：NAS 内嵌/.lrc 若是 lrcx 逐字文本，解析出 wordLines 一并下发；
      // 普通 LRC 则 wordLineCount=0、lxlyric=null，前端自动退回逐行。
      const e = enrichLyric({ lyric: r.lyric ?? '' })
      ok(res, { lyric: e.lyric, tlyric: e.tlyric || null, rlyric: null, lxlyric: e.lxlyric, wordLines: e.wordLines, wordLineCount: e.wordLineCount, provider: r.provider })
    }).catch(() => fail(res, 500, '歌词读取失败'))
    return true
  }

  // ---------------- 曲库浏览 ----------------
  if (method == 'GET' && p == '/web/me') {
    ok(res, { name: userName, serverName: global.lx.config['serverName'] ?? '' })
    return true
  }
  if (method == 'GET' && p == '/web/api/stats') {
    // 自愈式补扫：已配扫描目录但从未扫过（注册后管理员/用户直接往云盘目录放文件，
    // 或目录配置晚于放文件）时补一次。scannedAt 只在扫描结果落地后写入，故正常情况下只触发一次。
    try {
      const t = getTenantSettings(userName)
      const sc = getTenantScanState(userName)
      if (t.dirs.length && !sc.scannedAt && !sc.scanning) startTenantScan(userName)
    } catch { /* 补扫失败不影响统计返回 */ }
    ok(res, { ...tenantLibraryStats(userName), scan: getTenantScanState(userName) })
    return true
  }
  // 用户容量配额（下载中心/设置页可独立调用）
  if (method == 'GET' && p == '/web/api/quota') {
    ok(res, getQuota(userName))
    return true
  }
  // ---------------- 下载目录（下载中心专用） ----------------
  // 用户注册时自动分配专属目录 dataPath/library/<username>，无需手动设置
  if (method == 'GET' && p == '/web/api/downloads/dir') {
    const t = getTenantSettings(userName)
    const userDir = path.join(global.lx.dataPath, 'library', userName)
    ok(res, {
      current: t.dirs[0] || userDir,
      dirs: t.dirs,
      authed: [],
      userDir,          // 用户专属目录
      autoAssigned: true, // 标记为自动分配
    })
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/dir') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const dir = String(body?.dir ?? '').trim()
    if (!dir) return fail(res, 400, '目录不能为空'), true
    // 限制长度 & 只允许常见路径字符
    if (dir.length > 512) return fail(res, 400, '路径过长'), true
    if (!/^[A-Za-z]:[\\/].+$|^[\\/].+$|^~\//.test(dir)) return fail(res, 400, '路径格式非法'), true
    // 校验现存路径必须位于用户专属库或 fnOS 明确授权目录内；普通用户不得借 API 写入任意服务器路径。
    let authorized: string[]
    try { authorized = validateTenantDirs(userName, [dir]) }
    catch (e: any) { return fail(res, 403, e?.message || '目录未获授权'), true }
    try { fs.accessSync(authorized[0], fs.constants.W_OK) }
    catch (e: any) { return fail(res, 400, '目录不可写：' + (e?.message || 'unknown')), true }
    ok(res, { current: authorized[0], settings: saveTenantSettings(userName, { dirs: authorized }) })
    return true
  }
  // ---------------- 在线源（Web 在线搜索 / 代理播放，方案 B） ----------------
  // sources = 在线音乐源开关状态（供在线搜索/播放用）；
  // fmSources = FM 内容源栈（2026-12-20 架构修正：FM 独立于在线源开关，恒定汽水优先+酷我兜底）
  if (method == 'GET' && p == '/web/api/online/sources') {
    ok(res, { sources: onlineSources(), fmSources: fmEnabledSources() })
    return true
  }
  // ---------------- 汽水音乐登录（扫码优先，Cookie 兜底）----------------
  if (method == 'GET' && p == '/web/api/online/soda-auth') {
    await probeSodaVip(userName).catch(() => null)
    ok(res, { ...sodaAuthStatus(userName), qr: sodaQrStatus(userName), tier: sodaTier() })
    return true
  }
  if (method == 'POST' && p == '/web/api/online/soda-auth/qrcode') {
    try { ok(res, await sodaQrCreate(userName)) } catch (e) { fail(res, 502, (e as Error).message) }
    return true
  }
  if (method == 'POST' && p == '/web/api/online/soda-auth/qrcode/status') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    try { ok(res, await sodaQrPoll(String(body?.token ?? ''), userName)) } catch (e) { fail(res, 400, (e as Error).message) }
    return true
  }
  if (method == 'POST' && p == '/web/api/online/soda-auth') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const cookie = String(body?.cookie ?? '').trim()
    if (!cookie) return fail(res, 400, '请粘贴汽水 Cookie'), true
    if (cookie.length > 64 * 1024) return fail(res, 400, 'Cookie 过长（>64KB）'), true
    const status = await verifyAndSaveSodaCookie(cookie, userName)
    if (!status.verified?.ok) return fail(res, 400, status.verified?.error ?? '校验失败'), true
    ok(res, status)
    return true
  }
  if (method == 'DELETE' && p == '/web/api/online/soda-auth') {
    clearSodaCookie(userName)
    sodaQrLogout(userName)
    ok(res, sodaAuthStatus(userName))
    return true
  }
  if (method == 'GET' && p == '/web/api/online/search') {
    const source = url.searchParams.get('source') ?? 'kw'
    const keyword = (url.searchParams.get('q') ?? '').trim()
    const type = url.searchParams.get('type') ?? 'song'
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1)
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') ?? '20', 10) || 20))
    if (!keyword || keyword.length > 100) return fail(res, 400, '请输入搜索关键词'), true
    if (source === 'all') {
      if (type !== 'song' && type !== 'playlist') return fail(res, 400, '全源搜索仅支持单曲和歌单'), true
      const raw = url.searchParams.get('cursor')
      let cursor: Record<string, number> | undefined
      if (raw != null) {
        if (!/^[a-z]+:[1-9]\d{0,3}(,[a-z]+:[1-9]\d{0,3}){0,3}$/.test(raw)) return fail(res, 400, '搜索分页参数非法'), true
        cursor = Object.fromEntries(raw.split(',').map(entry => {
          const [id, n] = entry.split(':'); return [id, Number(n)]
        }))
      }
      ok(res, await onlineSearchAll(type, keyword, Math.min(page, 9999), Math.min(size, 30), cursor))
      return true
    }
    if (!isOnlineSource(source)) return fail(res, 400, '未知的在线源：' + source), true
    try {
      if (type === 'album') ok(res, await onlineSearchAlbums(source, keyword, page, size))
      else if (type === 'playlist') ok(res, await onlineSearchPlaylists(source, keyword, page, size))
      else if (type === 'artist') ok(res, await onlineSearchArtists(source, keyword, page, size))
      else ok(res, await onlineSearch(source, keyword, page, size))
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // /web/api/online/collection?source=&type=album|playlist&id= —— 专辑/歌单曲目展开
  if (method == 'GET' && p == '/web/api/online/collection') {
    const source = url.searchParams.get('source') ?? ''
    const type = url.searchParams.get('type') ?? ''
    const id = url.searchParams.get('id') ?? ''
    if (!isOnlineSource(source)) return fail(res, 400, '未知的在线源：' + source), true
    if (type !== 'album' && type !== 'playlist') return fail(res, 400, 'type 必须是 album/playlist'), true
    if (!/^[A-Za-z0-9_\-]{1,48}$/.test(id)) return fail(res, 400, 'id 非法'), true
    try {
      ok(res, await onlineCollection(source, type, id))
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // /web/api/online/import?url= —— 粘贴分享链接导入歌单/专辑（自动识别平台与类型）
  if (method == 'GET' && p == '/web/api/online/import') {
    const raw = url.searchParams.get('url') ?? ''
    if (!raw || raw.length > 1500) return fail(res, 400, '请粘贴有效的分享链接'), true
    try {
      const imported = await importOnlineUrl(raw)
      ok(res, imported)
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // /web/api/online/import-spotify?url= —— Spotify 公开歌单导入预览（第九轮）：
  // 读官方 embed 公开清单，逐首在本应用在线源全源搜索匹配，返回可入歌单的在线快照。
  if (method == 'GET' && p == '/web/api/online/import-spotify') {
    const raw = url.searchParams.get('url') ?? ''
    if (!raw || raw.length > 1500) return fail(res, 400, '请粘贴 Spotify 公开歌单链接'), true
    try {
      const preview = await previewSpotifyPlaylist(raw)
      const list: any[] = []
      const unmatched: string[] = []
      const queue = preview.tracks.slice()
      const worker = async () => {
        while (queue.length) {
          const t = queue.shift()!
          try {
            const r = await onlineSearchAll('song', (t.name + ' ' + t.singer).trim(), 1, 5)
            const hit: any = (r.list as any[])[0]
            if (hit) list.push({ ...hit, spotifyName: t.name })
            else unmatched.push(t.name + (t.singer ? ' · ' + t.singer : ''))
          } catch { unmatched.push(t.name + (t.singer ? ' · ' + t.singer : '')) }
        }
      }
      await Promise.all([worker(), worker(), worker(), worker(), worker()])
      const order = new Map(preview.tracks.map((t, i) => [t.name, i]))
      list.sort((a, b) => (order.get(a.spotifyName) ?? 0) - (order.get(b.spotifyName) ?? 0))
      ok(res, { name: preview.name, total: preview.tracks.length, matched: list.length, list, unmatched })
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // /web/api/online/import-list —— 清单文件导入打分确认（第十一轮，LenoMusic 吸收）：
  //   POST {text, filename?, format?} CSV/M3U/M3U8/TXT 粘贴文本（不允许上传文件）→ 服务端解析 →
  //   逐行全源批量搜索（onlineSearchAll）→ matchScore 打分分档（高/中/低/未匹配，
  //   无歌手/并列最佳不自动勾）→ 前端人工确认（勾选/改选候选）后建歌单或入下载队列。
  //   只做解析+打分预览，不写歌单不下载；上限 100 行、每行候选最多 8 个。
  if (method == 'POST' && p == '/web/api/online/import-list') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const text = String(body?.text ?? '')
    if (!text.trim()) return fail(res, 400, '请粘贴清单内容（不接受文件上传）'), true
    if (text.length > 200000) return fail(res, 400, '清单过长（>200000 字符）'), true
    const filename = String(body?.filename ?? '').slice(0, 200)
    const format = ['csv', 'm3u', 'm3u8', 'txt'].includes(String(body?.format)) ? String(body.format) : ''
    const parsed = parseListText(text, filename, format)
    if (!parsed.rows.length) return fail(res, 400, '没有解析到歌曲行（检查格式：CSV 表头歌名/歌手，或 M3U #EXTINF，或 TXT 一行一首）'), true
    const rows = parsed.rows.slice(0, 100)
    const results: any[] = new Array(rows.length)
    let cursor = 0
    const worker = async () => {
      while (cursor < rows.length) {
        const idx = cursor++
        const want = rows[idx]
        const keyword = (want.title + ' ' + want.artist).trim()
        let cands: any[] = []
        try {
          const r = await onlineSearchAll('song', keyword, 1, 10)
          cands = (r.list as any[]).map((hit: any) => {
            let score = matchScore(
              { title: want.title, artist: want.artist, album: want.album, durationSec: want.durationSec },
              { title: hit.name, artist: hit.singer, album: hit.album, durationSec: Math.round((hit.intervalMs || 0) / 1000) },
            )
            // 清单带平台 id 且同源同 id：强证据 +10（封顶 100）
            if (want.platform && want.platformId && hit.source === want.platform &&
                String(hit.id).replace(/^MUSIC_/, '') === want.platformId.replace(/^MUSIC_/, '')) {
              score = Math.min(100, score + 10)
            }
            return { ...hit, score }
          }).sort((a, b) => b.score - a.score).slice(0, 8)
        } catch { cands = [] }
        const best = cands[0]?.score ?? 0
        const tie = cands.length > 1 && cands[1].score === best && best > 0
        const tier = matchTier(best, !!want.artist, tie)
        results[idx] = {
          want, candidates: cands, bestScore: tier.score, tier: tier.tier, tierLabel: tier.tierLabel,
          // 高置信才默认勾选最佳候选；其余分档必须人工确认（绝不默认取第一条）
          autoPick: tier.tier === 'high' ? 0 : -1,
        }
      }
    }
    await Promise.all([worker(), worker(), worker(), worker(), worker()])
    const counts = { high: 0, mid: 0, low: 0, none: 0 } as Record<string, number>
    for (const r of results) counts[r.tier]++
    ok(res, {
      format: parsed.format, total: parsed.rows.length, shown: rows.length,
      playlist: rows.find(r => r.playlist)?.playlist || '', counts, rows: results,
    })
    return true
  }
  // /web/api/online/url —— 直链查询（播放器换源）
  if (method == 'GET' && p == '/web/api/online/url') {
    const source = url.searchParams.get('source') ?? ''
    const rid = url.searchParams.get('rid') ?? ''
    if (!isOnlineSource(source) || !/^[A-Za-z0-9_]{1,48}$/.test(rid)) return fail(res, 400, '参数非法'), true
    try {
      const expectedDurationMs = Number(url.searchParams.get('dur')) || 0
      const playUrl = await onlineResolvePlayUrl(source, rid, undefined, { expectedDurationMs, cache: true })
      ok(res, { url: playUrl })
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // /web/api/online/rec-playlists?source=wy&limit=12&batch=0 —— 平台歌单（音源首页默认视图）
  if (method == 'GET' && p == '/web/api/online/rec-playlists') {
    const source = url.searchParams.get('source') ?? 'all'
    const limit = parseInt(url.searchParams.get('limit') ?? '12', 10) || 12
    const batch = Math.max(0, parseInt(url.searchParams.get('batch') ?? '0', 10) || 0)
    if (source !== 'all' && !isOnlineSource(source)) return fail(res, 400, '参数非法'), true
    try {
      ok(res, { list: await onlineRecPlaylists(source, limit, batch), hint: onlineRecHint(source) })
    } catch (e: any) { fail(res, 500, '获取平台歌单失败：' + (e?.message || e)) }
    return true
  }

  // /web/api/online/boards?source= —— 榜单目录
  if (method == 'GET' && p == '/web/api/online/boards') {
    const source = url.searchParams.get('source') ?? ''
    if (!isOnlineSource(source)) return fail(res, 400, '参数非法'), true
    ok(res, { list: onlineBoards(source) })
    return true
  }
  // /web/api/online/board?source=&bid= —— 榜单曲目
  if (method == 'GET' && p == '/web/api/online/board') {
    const source = url.searchParams.get('source') ?? ''
    const bid = url.searchParams.get('bid') ?? ''
    const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10) || 50, 200)
    if (!isOnlineSource(source) || !/^[A-Za-z0-9_]{1,48}$/.test(bid)) return fail(res, 400, '参数非法'), true
    try {
      ok(res, await onlineBoardList(source, bid, limit))
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // /web/api/online/lyric?source=&rid= —— 在线歌词（LRC 明文；源不支持时 lyric=''）
  if (method == 'GET' && p == '/web/api/online/lyric') {
    const source = url.searchParams.get('source') ?? ''
    const rid = url.searchParams.get('rid') ?? ''
    if (!isOnlineSource(source) || !/^[A-Za-z0-9_]{1,48}$/.test(rid)) return fail(res, 400, '参数非法'), true
    const r = await onlineLyric(source, rid)
    ok(res, r)
    return true
  }
  // ---------------- FM 电台（汽水听歌模式 → 自动续播频道） ----------------
  // GET /web/api/fm/modes —— 频道目录（实时拉汽水「听歌模式」，含频道说明/播放速率）
  if (method == 'GET' && p == '/web/api/fm/modes') {
    try {
      ok(res, { list: await fmChannels() })
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // GET /web/api/fm/next?key=&limit=&exclude= —— 取下一批频道曲目（前端队列见底时续播）
  //   exclude 为客户端已播曲目 id（逗号分隔），服务端据此避开重复；池子跑完一圈自动重开
  if (method == 'GET' && p == '/web/api/fm/next') {
    const key = (url.searchParams.get('key') ?? '').trim()
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') ?? '20', 10) || 20, 1), 50)
    const exclude = (url.searchParams.get('exclude') ?? '')
      .split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_\-]{1,48}$/.test(s)).slice(0, 800)
    if (!/^[a-z0-9_]{1,48}$/.test(key)) return fail(res, 400, '参数非法'), true
    try {
      ok(res, await fmNext(key, exclude, limit))
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }
  // ---------------- 在线下载队列（MVP，移植 daoyin 下载能力的最小内核） ----------------
  // 保存到云盘：把本地曲目复制进用户网盘目录（默认 dataPath/library/<user>，受配额约束）
  //   POST /web/api/cloud/save { trackIds: string[] }
  //   落盘结构与下载中心一致：<网盘根>/<歌手>/<专辑>/<曲名>.<ext>
  if (method == 'POST' && p == '/web/api/cloud/save') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const ids: string[] = Array.isArray(body?.trackIds)
      ? body.trackIds.map((x: unknown) => String(x)).filter(Boolean).slice(0, 300)
      : []
    if (!ids.length) return fail(res, 400, '未指定曲目'), true
    // 云盘目录固定为用户专属网盘（自动创建，独立于曲库扫描目录），受 1GB 配额约束
    const dir = path.join(global.lx.dataPath, 'library', userName)
    try {
      fs.mkdirSync(dir, { recursive: true })
      if (!isTenantPathAuthorized(userName, dir)) return fail(res, 403, '云盘目录未获授权'), true
    } catch (e: any) { return fail(res, 500, '云盘目录不可写：' + (e?.message || '')), true }
    let remaining = getQuota(userName).remainingBytes
    const out = { saved: 0, skipped: 0, missing: 0, failed: 0, bytes: 0, full: false, reason: '' }
    for (const id of ids) {
      const tr = getTenantTrack(userName, id)
      if (!tr) { out.missing++; continue }
      const ext = path.extname(tr.filePath) || '.mp3'
      const dest = path.join(dir, cloudSafeName(tr.singer), cloudSafeName(tr.album), cloudSafeName(tr.name) + ext)
      // 已在网盘内的同一文件 → 跳过，避免自我复制
      if (path.resolve(tr.filePath) === path.resolve(dest)) { out.skipped++; continue }
      try { if (fs.statSync(dest).size > 0) { out.skipped++; continue } } catch { /* 不存在则继续 */ }
      let size = 0
      try { size = fs.statSync(tr.filePath).size } catch { out.failed++; continue }
      if (size > remaining) {
        out.full = true
        out.reason = '云盘剩余空间不足（剩 ' + (remaining / 1048576).toFixed(1) + ' MB）'
        break
      }
      try {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.copyFileSync(tr.filePath, dest)
        remaining -= size
        out.saved++
        out.bytes += size
      } catch { out.failed++ }
    }
    // 有新文件落地才触发增量扫描，让保存的曲目立即出现在曲库中
    if (out.saved > 0) { try { startTenantScan(userName) } catch { /* 扫描失败不影响保存结果 */ } }
    ok(res, out)
    return true
  }

  if (method == 'GET' && p == '/web/api/downloads/stats') {
    ok(res, downloadStats(userName))
    return true
  }
  if (method == 'GET' && p == '/web/api/downloads/tasks') {
    const filter = url.searchParams.get('status') ?? ''
    let list = listTasks(userName)
    if (filter) list = list.filter(t => t.status === filter)
    ok(res, { tasks: list, stats: downloadStats(userName) })
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/enqueue') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const items = Array.isArray(body?.items) ? body.items : (body?.source && body?.id ? [body] : [])
    if (!items.length) return fail(res, 400, 'items 缺失'), true
    if (items.length > 50) return fail(res, 400, '批量上限 50 项'), true
    const r = await enqueueMany(userName, items)
    ok(res, { accepted: r.accepted, skipped: r.skipped, reasons: r.reasons })
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/retry') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!/^[a-f0-9]{16}$/.test(id)) return fail(res, 400, 'id 非法'), true
    const t = getTask(id)
    if (!t || t.userName !== userName) return fail(res, 404, '任务不存在'), true
    if (!retryTask(id)) return fail(res, 409, '任务正在排队或下载，或该曲目已有活跃任务'), true
    ok(res, { id })
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/remove') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!/^[a-f0-9]{16}$/.test(id)) return fail(res, 400, 'id 非法'), true
    const t = getTask(id)
    if (!t || t.userName !== userName) return fail(res, 404, '任务不存在'), true
    const ok2 = removeTask(id)
    if (!ok2) return fail(res, 400, '下载中的任务不可删除'), true
    ok(res, { id })
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/batch') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const ids = Array.isArray(body?.ids) ? body.ids.map(String).filter((x: string) => /^[a-f0-9]{16}$/.test(x)) : []
    const op = String(body?.op ?? 'remove')
    if (!op || !['remove', 'retry', 'delete-file', 'pause', 'resume'].includes(op)) return fail(res, 400, 'op 必须是 remove/retry/delete-file/pause/resume'), true
    if (ids.length === 0) return fail(res, 400, '未选择任何任务'), true
    if (ids.length > 100) return fail(res, 400, '一次最多 100 条'), true
    const r = batchOperate(ids, op as any, userName)
    ok(res, r)
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/parse-text') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const text = String(body?.text ?? '')
    if (!text.trim()) return fail(res, 400, '歌单文本为空'), true
    if (text.length > 20000) return fail(res, 400, '文本过长（>20000 字符）'), true
    const source = ['kw', 'wy', 'mg'].includes(String(body?.source)) ? String(body.source) : 'kw'
    const maxLines = Math.min(50, Math.max(1, parseInt(String(body?.maxLines ?? '50'), 10) || 50))
    try {
      const r = await parsePlaylistText(userName, text, source, { maxLines })
      ok(res, r)
    } catch (e: any) {
      fail(res, 502, (e?.message || '解析失败'))
    }
    return true
  }
  // SSE：实时推送下载状态
  if (method == 'GET' && p == '/web/api/downloads/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    })
    res.write('retry: 5000\r\n\r\n')
    const unsubscribe = subscribeDownload(t => {
      if (t.userName !== userName) return
      res.write('event: task\r\ndata: ' + JSON.stringify(t) + '\r\n\r\n')
    })
    req.on('close', () => unsubscribe())
    return true
  }
  if (method == 'GET' && p == '/web/api/downloads/search') {
    // 不分平台：默认并发查全部已启用源并合并去重；带 source 时仅查该源（兼容/调试）
    const only = (url.searchParams.get('source') ?? '').trim()
    const keyword = (url.searchParams.get('q') ?? '').trim()
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') ?? '20', 10) || 20))
    if (!keyword || keyword.length > 100) return fail(res, 400, '请输入搜索关键词'), true
    if (only && !isOnlineSource(only)) return fail(res, 400, '未知的在线源：' + only), true
    try {
      ok(res, await searchForDownload(keyword, size, only || undefined))
    } catch (e) {
      fail(res, 502, (e as Error).message)
    }
    return true
  }

  // ---------------- 下载设置（第十二轮：模板/冲突/并行数，服务端持久化真生效） ----------------
  if (method == 'GET' && p == '/web/api/downloads/settings') {
    const settings = getDownloadSettings(userName)
    ok(res, { settings, pathPresets: PATH_PRESETS, namePresets: NAME_PRESETS, preview: previewPath(settings) })
    return true
  }
  if (method == 'POST' && p == '/web/api/downloads/settings') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    let settings
    try { settings = normalizeDownloadSettings(body?.settings ?? body) }
    catch (e: any) { return fail(res, 400, e?.message || '模板非法'), true }
    saveTenantSettings(userName, { download: settings })
    kickDownloads() // 并行数调大立即调度
    ok(res, { settings, preview: previewPath(settings) })
    return true
  }
  // 暂停/继续（断点保留，继续时 Range 续传）
  if (method == 'POST' && (p == '/web/api/downloads/pause' || p == '/web/api/downloads/resume')) {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!/^[a-f0-9]{16}$/.test(id)) return fail(res, 400, 'id 非法'), true
    const t = getTask(id)
    if (!t || t.userName !== userName) return fail(res, 404, '任务不存在'), true
    const r = p.endsWith('/pause') ? pauseTask(id) : resumeTask(id)
    if (!r) return fail(res, 409, p.endsWith('/pause') ? '当前状态不可暂停' : '当前状态不可继续'), true
    ok(res, { id, status: r.status })
    return true
  }

  // ---------------- 曲库治理（第十二轮：查重报告/清理/音质升级） ----------------
  if (method == 'GET' && p == '/web/api/library/dedup-report') {
    ok(res, dedupReportFor(userName))
    return true
  }
  if (method == 'POST' && p == '/web/api/library/dedup-clean') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    if (body?.confirm !== true) return fail(res, 400, '需要二次确认（confirm=true）'), true
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map((x: unknown) => String(x)).slice(0, 500) : []
    if (!ids.length) return fail(res, 400, '未指定要清理的副本'), true
    // 服务端复核：只允许移走重复组里的非保留项，保留项（最高音质）绝不经此接口进回收站
    const report = dedupReportFor(userName)
    const removable = new Set(report.groups.flatMap(g => g.items.filter(i => !i.keep).map(i => i.id)))
    const allowed = ids.filter(id => removable.has(id))
    const refused = ids.filter(id => !removable.has(id))
    const r = allowed.length ? removeTenantTracks(userName, allowed) : { removed: 0, removedIds: [] as string[], failed: [], total: report.total, trashDir: '.gusi-trash' }
    auditDestructive('library.dedup-clean', auditActor(req, userName), {
      requested: ids.length, removed: r.removed, refused, ids: r.removedIds,
      failed: r.failed.map((f: any) => ({ id: f.id, name: f.name, reason: f.reason })),
    })
    const playlists = r.removedIds.length
      ? await dropTrackRefs(userName, r.removedIds).catch(() => [] as string[])
      : []
    ok(res, { ...r, refused, playlists })
    return true
  }
  if (method == 'POST' && p == '/web/api/library/upgrade') {
    let body: any
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!id) return fail(res, 400, '请提供曲目'), true
    try {
      const job = startUpgrade(userName, id)
      auditDestructive('library.upgrade', auditActor(req, userName), { trackId: id, jobId: job.id, name: job.name })
      ok(res, { job })
    } catch (e: any) { return fail(res, 400, e?.message || '升级启动失败'), true }
    return true
  }
  if (method == 'GET' && p == '/web/api/library/upgrade') {
    const job = getUpgradeJob(String(url.searchParams.get('job') ?? ''), userName)
    if (!job) return fail(res, 404, '升级任务不存在'), true
    // 升级替换后 id 可能变化（扩展名变）：歌单/收藏引用迁移到新 id（幂等）
    if (job.status === 'done' && job.result === 'upgraded' && job.newTrackId && job.newTrackId !== job.trackId) {
      await migrateTrackRefs(userName, job.trackId, job.newTrackId).catch(() => [] as string[])
    }
    ok(res, { job })
    return true
  }

  if (method == 'GET' && p == '/web/api/tracks') {
    ok(res, listTenantTracks(userName, {
      q: url.searchParams.get('q') ?? undefined,
      page: parseInt(url.searchParams.get('page') ?? '1', 10),
      size: parseInt(url.searchParams.get('size') ?? '50', 10),
    }))
    return true
  }
  // 删除曲目：软删除，文件移入曲库根下 .gusi-trash/（扫描器跳过点目录，不会回流索引）
  if (method == 'POST' && p == '/web/api/tracks/delete') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map((x: unknown) => String(x)) : []
    if (!ids.length) return fail(res, 400, '请提供要删除的曲目'), true
    if (ids.length > 500) return fail(res, 400, '单次最多删除 500 首'), true
    const r = removeTenantTracks(userName, ids)
    // 审计：软删除也动真实文件（搬进 .gusi-trash/），谁在什么时候删了什么必须留痕
    auditDestructive('tracks.delete', auditActor(req, userName), {
      requested: ids.length,
      removed: r.removed,
      remaining: r.total,
      trashDir: r.trashDir,
      ids: r.removedIds,
      failed: r.failed.map((f) => ({ id: f.id, name: f.name, reason: f.reason })),
    })
    // 曲目没了，歌单/收藏里的 local_<id> 就是死引用，必须一并摘掉：
    // 否则歌单里会留一行「看着能点、点了只会报曲目不存在」的幽灵曲目。
    const playlists = r.removedIds.length
      ? await dropTrackRefs(userName, r.removedIds)
        .catch((err: any) => { console.error('drop track refs error:', err?.message); return [] as string[] })
      : []
    ok(res, { ...r, playlists })
    return true
  }

  // 回收站：软删除后的文件在这里可见、可恢复、可彻底删除
  if (method == 'GET' && p == '/web/api/trash') {
    const list = listTenantTrash(userName)
    ok(res, { list, count: list.length, bytes: list.reduce((s, x) => s + x.size, 0) })
    return true
  }

  if (method == 'POST' && p == '/web/api/trash/restore') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const paths: string[] = Array.isArray(body?.paths) ? body.paths.map((x: unknown) => String(x)) : []
    if (!paths.length) return fail(res, 400, '请选择要恢复的文件'), true
    if (paths.length > 500) return fail(res, 400, '单次最多恢复 500 个'), true
    const rr = restoreTenantTrash(userName, paths)
    auditDestructive('trash.restore', auditActor(req, userName), {
      requested: paths.length,
      ok: rr.ok,
      paths,
      failed: rr.failed,
    })
    ok(res, rr)
    return true
  }

  if (method == 'POST' && p == '/web/api/trash/purge') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const paths: string[] = Array.isArray(body?.paths) ? body.paths.map((x: unknown) => String(x)) : []
    if (!paths.length) return fail(res, 400, '请选择要删除的文件'), true
    if (paths.length > 500) return fail(res, 400, '单次最多删除 500 个'), true
    const pr = purgeTenantTrash(userName, paths)
    // 彻底删除不可恢复，这一行是唯一的追责依据
    auditDestructive('trash.purge', auditActor(req, userName), {
      requested: paths.length,
      ok: pr.ok,
      clearAll: paths.some((x) => String(x) === '*'),
      paths,
      failed: pr.failed,
    })
    ok(res, pr)
    return true
  }

  // 重命名曲目文件。曲目 id 由相对路径决定，改完文件名 id 就变了，所以歌单/
  // 我喜欢/最近播放里存的 local_<id> 必须一并迁移，否则这些引用会变成失效项。
  if (method == 'POST' && p == '/web/api/tracks/rename') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    const name = String(body?.name ?? '')
    if (!id) return fail(res, 400, '请提供曲目'), true
    if (!name.trim()) return fail(res, 400, '请提供新的文件名'), true
    let r: ReturnType<typeof renameTenantTrack>
    try { r = renameTenantTrack(userName, id, name) } catch (e: any) { return fail(res, 400, e?.message || '重命名失败'), true }
    const playlists = await migrateTrackRefs(userName, r.oldId, r.newId)
      .catch((err: any) => { console.error('migrate track refs error:', err?.message); return [] as string[] })
    ok(res, {
      track: { ...r.track, filePath: undefined },
      renamed: r.renamed,
      tagUpdated: r.tagUpdated,
      warning: r.warning,
      playlists,
    })
    return true
  }
  // 编辑标签：node-id3 的 update 是合并式写入，未提交的字段（含内嵌封面）原样保留
  if (method == 'POST' && p == '/web/api/tracks/tags') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!id) return fail(res, 400, '请提供曲目'), true
    const tags = body?.tags && typeof body.tags == 'object' ? body.tags : {}
    let r: ReturnType<typeof updateTenantTrackTags>
    try { r = updateTenantTrackTags(userName, id, tags) } catch (e: any) { return fail(res, 400, e?.message || '保存失败'), true }
    ok(res, { track: { ...r.track, filePath: undefined } })
    return true
  }
  // B1 候选预览：多来源（目录/文件名/内嵌标签）只读候选，不改文件、不写索引
  if (method == 'GET' && p == '/web/api/tracks/meta-candidates') {
    const id = url.searchParams.get('id') ?? ''
    if (!id) return fail(res, 400, '请提供曲目'), true
    try { ok(res, { candidates: await getTenantTrackMetaCandidates(userName, id) }) }
    catch (e: any) { return fail(res, 400, e?.message || '读取候选失败'), true }
    return true
  }
  // B1 读取当前锁定值（无锁定返回 null）
  if (method == 'GET' && p == '/web/api/tracks/meta-lock') {
    const id = url.searchParams.get('id') ?? ''
    if (!id) return fail(res, 400, '请提供曲目'), true
    ok(res, { override: getTenantTrackMetaOverride(userName, id) })
    return true
  }
  // B1 锁定元数据：SQLite 权威 + 尽力写回 mp3 标签；重扫不再覆盖
  if (method == 'POST' && p == '/web/api/tracks/meta-lock') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!id) return fail(res, 400, '请提供曲目'), true
    const fields = body?.fields && typeof body.fields == 'object' ? body.fields : {}
    const patch: Record<string, unknown> = {}
    for (const k of ['name', 'singer', 'album', 'year', 'trackNum']) {
      if (fields[k] !== undefined) patch[k] = fields[k]
    }
    if (!Object.keys(patch).length) return fail(res, 400, '没有需要锁定的字段'), true
    try {
      const r = await lockTenantTrackMeta(userName, id, patch as any)
      ok(res, { track: { ...r.track, filePath: undefined }, override: r.override, tagWrite: r.tagWrite, warning: r.warning })
    } catch (e: any) { return fail(res, 400, e?.message || '锁定失败'), true }
    return true
  }
  // B1 解除锁定：删除权威记录，下次重扫回到解析值
  if (method == 'POST' && p == '/web/api/tracks/meta-unlock') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const id = String(body?.id ?? '')
    if (!id) return fail(res, 400, '请提供曲目'), true
    ok(res, { removed: unlockTenantTrackMeta(userName, id) })
    return true
  }
  if (method == 'GET' && p == '/web/api/albums') {
    const seed = tenantGroupingSeed(userName)
    ok(res, tenantListAlbums(userName, seed.tracks, seed.scannedAt, seed.maxMtime, {
      q: url.searchParams.get('q') ?? undefined,
      page: parseInt(url.searchParams.get('page') ?? '1', 10),
      size: parseInt(url.searchParams.get('size') ?? '60', 10),
    }))
    return true
  }
  if (method == 'GET' && p == '/web/api/artists') {
    const seed = tenantGroupingSeed(userName)
    ok(res, tenantListArtists(userName, seed.tracks, seed.scannedAt, seed.maxMtime, {
      q: url.searchParams.get('q') ?? undefined,
      page: parseInt(url.searchParams.get('page') ?? '1', 10),
      size: parseInt(url.searchParams.get('size') ?? '60', 10),
    }))
    return true
  }
  if (method == 'GET' && p == '/web/api/album') {
    const seed = tenantGroupingSeed(userName)
    const singer = url.searchParams.get('singer') ?? ''
    const album = url.searchParams.get('album') ?? ''
    ok(res, { singer, album, tracks: tenantAlbumTracks(userName, seed.tracks, seed.scannedAt, seed.maxMtime, singer, album).map(t => ({ ...t, filePath: undefined })) })
    return true
  }
  if (method == 'GET' && p == '/web/api/artist') {
    const seed = tenantGroupingSeed(userName)
    const singer = url.searchParams.get('singer') ?? ''
    ok(res, { singer, albums: tenantArtistAlbums(userName, seed.tracks, seed.scannedAt, seed.maxMtime, singer), tracks: tenantArtistTracks(userName, seed.tracks, seed.scannedAt, seed.maxMtime, singer).map(t => ({ ...t, filePath: undefined })) })
    return true
  }

  // ---------------- 为你推荐（按账户听歌喜好） ----------------
  // 旧实现是「今日推荐 = 按日期随机洗牌」「猜你喜欢 = 只看最近播放的歌手」，
  // 跟账户口味基本无关；现在改成真正的口味画像（library/for-you.ts）：
  //   播放历史（近因加权）+ 我喜欢 + 自建歌单 + 在线播放记录 → 歌手/专辑权重
  //   → 本地投票选题 + 按画像头部歌手去在线源补「你还没有的」新歌。
  // 结果按用户缓存 5 分钟，今日推荐用「日期+用户名」做种子（当天稳定、次日自动换）；
  // 第三方超时或失败自动退化为纯本地，首页不会因为在线源挂了而空掉。
  if (method == 'GET' && p == '/web/api/for-you') {
    ok(res, await forYou(userName))
    return true
  }

  // ---------------- 最近播放 ----------------
  if (method == 'GET' && p == '/web/api/played') {
    ok(res, { tracks: getPlayed(userName).map(t => ({ ...t, filePath: undefined })) })
    return true
  }
  if (method == 'POST' && p == '/web/api/played') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    recordPlayed(userName, String(body?.trackId ?? ''))
    ok(res, {})
    return true
  }

  // 在线曲目播放记录：在线曲目不在曲库索引里，走不了上面那条，
  // 但「听的是谁」是口味画像的关键信号，单独记一份（不参与同步）。
  if (method == 'POST' && p == '/web/api/played/online') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    const source = String(body?.source ?? '')
    const rid = String(body?.rid ?? '')
    if (!source || !rid) return fail(res, 400, '缺少 source/rid'), true
    recordPlayedOnline(userName, {
      source,
      rid,
      name: String(body?.name ?? ''),
      singer: String(body?.singer ?? ''),
      album: String(body?.album ?? ''),
    })
    ok(res, {})
    return true
  }

  // C1 质量事件：progress/complete/skip/recommend_play/recommend_love。
  // trackKey 优先用客户端给的稳定键（在线 source_rid / 本地 name|singer），
  // 否则回退 trackId 查库。写入失败不影响播放，静默 ok。
  if (method == 'POST' && p == '/web/api/listen-event') {
    let body: any = {}
    try { body = parseJson(await readBody(req)) } catch { return fail(res, 400, '请求体异常'), true }
    recordListenEvent(userName, {
      trackId: body?.trackId,
      trackKey: body?.trackKey,
      event: body?.event,
      positionMs: body?.positionMs,
      durationMs: body?.durationMs,
      recommend: body?.recommend,
    })
    ok(res, {})
    return true
  }
  // C1 评估：四项指标按窗口聚合（默认 30 天；days=0 表示全量）
  if (method == 'GET' && p == '/web/api/evaluation') {
    const days = parseInt(url.searchParams.get('days') ?? '30', 10)
    ok(res, getEvaluation(userName, Number.isFinite(days) ? days : 30))
    return true
  }

  // ---------------- 歌单 ----------------
  if (method == 'GET' && p == '/web/api/playlists') {
    ok(res, { playlists: await playlistSummary(userName) })
    return true
  }
  if (method == 'GET' && (seg = /^\/web\/api\/playlists\/([\w-]{1,64})$/.exec(p))) {
    const listId = seg[1]
    const data = await getListDataStable(userName)
    let musics: any[] | null = null
    let name = ''
    if (listId == LIST_IDS.DEFAULT) {
      musics = data.defaultList
      name = '我的歌单'
    } else if (listId == LIST_IDS.LOVE) {
      musics = data.loveList
      name = '我喜欢'
    } else {
      const target = data.userList.find(l => l.id == listId)
      if (target) {
        musics = target.list as any[]
        name = target.name
      }
    }
    if (!musics) return fail(res, 404, '歌单不存在'), true
    ok(res, { id: listId, name, tracks: musics.map(m => toWebMusic(userName, m)) })
    return true
  }
  if (method == 'POST' && p == '/web/api/playlists') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const name = String(body?.name ?? '').trim().substring(0, 60)
    if (!name) return fail(res, 400, '歌单名不能为空'), true
    try {
      const id = await createPlaylist(userName, name)
      ok(res, { id })
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }
  if (method == 'POST' && (seg = /^\/web\/api\/playlists\/([\w-]{1,64})\/rename$/.exec(p))) {
    const listId = seg[1]
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const name = String(body?.name ?? '').trim().substring(0, 60)
    if (!name) return fail(res, 400, '歌单名不能为空'), true
    try {
      await renamePlaylist(userName, listId, name)
      ok(res, {})
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }
  if (method == 'POST' && p == '/web/api/playlists/remove') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const ids = (Array.isArray(body?.ids) ? body.ids : []).map(String).filter((id: string) => id != LIST_IDS.DEFAULT && id != LIST_IDS.LOVE)
    if (!ids.length) return fail(res, 400, '没有可删除的歌单'), true
    await removePlaylists(userName, ids)
    ok(res, {})
    return true
  }
  if (method == 'POST' && (seg = /^\/web\/api\/playlists\/([\w-]{1,64})\/add$/.exec(p))) {
    const listId = seg[1]
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    if (typeof body?.shareUrl === 'string') {
      try {
        const input = body.shareUrl.length <= 1500 ? findSodaShare(body.shareUrl) : null
        if (!input) return fail(res, 400, '请提供汽水官方分享链接'), true
        const preview = await previewSodaShare(input)
        if (preview.unavailable || !preview.list.length) return fail(res, 422, '未读取到可导入的公开曲目，未修改歌单'), true
        // 预览与确认间若内容有变，不把未经用户预览的曲目写入歌单。
        const ids: unknown = body.trackIds
        if (!Array.isArray(ids) || ids.length !== preview.list.length || preview.list.some((track, i) => track.id !== ids[i])) {
          return fail(res, 409, '分享曲目已变化，请重新预览'), true
        }
        ok(res, { added: await addSharedTracks(userName, listId, preview.list) })
      } catch (err: any) { fail(res, 400, err?.message ?? String(err)) }
      return true
    }
    if (Array.isArray(body?.online) && body.online.length) {
      try {
        ok(res, { added: await addOnlineTracks(userName, listId, body.online) })
      } catch (err: any) {
        fail(res, 400, err?.message ?? String(err))
      }
      return true
    }
    const trackIds = (Array.isArray(body?.trackIds) ? body.trackIds : []).map(String).slice(0, 500)
    if (!trackIds.length) return fail(res, 400, '请选择曲目'), true
    try {
      const added = await addTrackIds(userName, listId, trackIds)
      ok(res, { added })
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }
  if (method == 'POST' && (seg = /^\/web\/api\/playlists\/([\w-]{1,64})\/remove$/.exec(p))) {
    const listId = seg[1]
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const musicIds = (Array.isArray(body?.musicIds) ? body.musicIds : []).map(String).slice(0, 500)
    if (!musicIds.length) return fail(res, 400, '请选择曲目'), true
    await removeMusicIds(userName, listId, musicIds)
    ok(res, {})
    return true
  }
  if (method == 'POST' && (seg = /^\/web\/api\/playlists\/([\w-]{1,64})\/clear$/.exec(p))) {
    await clearPlaylist(userName, seg[1])
    ok(res, {})
    return true
  }
  // 歌单内排序（musicIds 为完整新顺序）
  if (method == 'POST' && (seg = /^\/web\/api\/playlists\/([\w-]{1,64})\/order$/.exec(p))) {
    const listId = seg[1]
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const musicIds = (Array.isArray(body?.musicIds) ? body.musicIds : []).map(String)
    if (!musicIds.length) return fail(res, 400, '缺少排序数据'), true
    try {
      await overwritePlaylistOrder(userName, listId, musicIds)
      ok(res, {})
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }

  // ---------------- 分享（对外链接，免登录可听） ----------------
  // 免登录直接听；默认 7 天有效期；提取码可选；粒度：单曲 / 歌单 / 专辑 / 歌手；默认允许下载
  const shareLink = (req: http.IncomingMessage, code: string): string => {
    const host = String(req.headers.host ?? ('localhost:' + (process.env.PORT || '23330')))
    const proto = (req.socket as any)?.encrypted ? 'https' : ((String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim()) || 'http')
    const base = (process.env.GS_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '')
    return `${proto}://${host}${base}/s/${code}`
  }
  const shareView = (req: http.IncomingMessage, s: ShareRecord) => ({
    code: s.code,
    type: s.type,
    typeText: SHARE_TYPE_TEXT[s.type] ?? '分享',
    title: s.title,
    subtitle: s.subtitle,
    count: s.ids.length,
    visits: s.visits || 0,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    expired: isShareExpired(s),
    allowDownload: s.allowDownload,
    hasPassword: !!s.passHash,
    url: shareLink(req, s.code),
  })
  if (method == 'GET' && p == '/web/api/share/list') {
    const now = Date.now()
    const mine = listSharesByOwner(userName)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(s => shareView(req, s))
    ok(res, { shares: mine, now })
    return true
  }
  if (method == 'POST' && p == '/web/api/share/create') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const type = String(body?.type ?? 'track') as ShareType
    if (!['track', 'playlist', 'album', 'artist'].includes(type)) return fail(res, 400, '不支持的分享类型'), true
    const days = Math.max(0, Math.min(3650, Number.isFinite(+body?.days) ? Math.floor(+body.days) : 7))
    const password = String(body?.password ?? '').trim()
    if (password && (password.length < 4 || password.length > 16)) return fail(res, 400, '提取码需 4-16 位'), true
    const allowDownload = body?.allowDownload !== false
    // 解析曲目 id 快照；只分享云盘（本地曲库）曲目，在线曲目没有可稳定的文件
    const ids: string[] = []
    const seen = new Set<string>()
    let skipped = 0
    let listName = ''
    const push = (id: string) => {
      const key = String(id)
      if (!key || seen.has(key)) return
      if (!getTenantTrack(userName, key)) { skipped++; return }
      seen.add(key)
      ids.push(key)
    }
    if (type === 'track') {
      for (const id of (Array.isArray(body?.ids) ? body.ids : []).slice(0, 500)) push(String(id).replace(/^local_/, ''))
    } else if (type === 'playlist') {
      const listId = String(body?.listId ?? '')
      const data = await getListDataStable(userName)
      let musics: any[] | null = null
      if (listId == LIST_IDS.DEFAULT) { musics = data.defaultList; listName = '我的歌单' }
      else if (listId == LIST_IDS.LOVE) { musics = data.loveList; listName = '我喜欢' }
      else {
        const l = data.userList.find((x: any) => x.id === listId)
        if (l) { musics = l.list as any[]; listName = l.name }
      }
      if (!musics) return fail(res, 404, '歌单不存在'), true
      for (const m of musics) {
        const mid = String(m?.id ?? '')
        if (m?.source === 'local' && mid.startsWith('local_')) push(mid.substring(6))
        else skipped++
      }
    } else {
      const tracks = getTenantTracks(userName)
      const album = String(body?.album ?? '').trim()
      const artist = String(body?.artist ?? '').trim()
      // 标签可能为空：界面把空专辑/空歌手显示为「单曲 / 未知专辑 / 未知歌手」，
      // 这里必须做同样的归一，否则从专辑页、歌手页发起分享会「没有可分享的曲目」
      const emptyAlbum = (a: string) => !a || a === '单曲' || a === '未知专辑'
      const emptySinger = (s: string) => !s || s === '未知歌手' || s === '未知'
      const matched = tracks.filter(t => {
        if (album) {
          const okAlbum = emptyAlbum(album) ? emptyAlbum(t.album) : t.album === album
          const okArtist = !artist || (emptySinger(artist) ? emptySinger(t.singer) : t.singer === artist)
          return okAlbum && okArtist
        }
        return emptySinger(artist) ? emptySinger(t.singer) : t.singer === artist
      }).sort((a, b) => ((a.trackNum ?? 0) - (b.trackNum ?? 0)) || a.name.localeCompare(b.name, 'zh'))
      for (const t of matched.slice(0, 500)) push(t.id)
    }
    if (!ids.length) return fail(res, 400, '没有可分享的曲目（只支持云盘曲目）'), true
    const first = getTenantTrack(userName, ids[0])!
    let title = String(body?.title ?? '').trim()
    let subtitle = String(body?.subtitle ?? '').trim()
    if (!title) {
      if (type === 'track') title = first.name
      else if (type === 'playlist') title = listName || '我的歌单'
      else if (type === 'album') title = first.album || '未知专辑'
      else title = first.singer || '未知歌手'
    }
    if (!subtitle) {
      if (type === 'track') subtitle = first.singer
      else if (type === 'album') subtitle = first.singer
    }
    const coverTrack = ids.map(id => getTenantTrack(userName, id)).find(t => t?.hasCover)
    let rec: ShareRecord
    try {
      rec = await createShare({
        owner: userName, type, title, subtitle, ids,
        coverId: (coverTrack ?? first).id,
        days, password, allowDownload,
      })
    } catch (err: any) {
      return fail(res, 500, '创建分享失败：' + (err?.message ?? String(err))), true
    }
    auditDestructive('share.create', auditActor(req, userName), {
      code: rec.code, type, title: rec.title, count: ids.length, days, password: !!password, allowDownload,
    })
    ok(res, { ...shareView(req, rec), skipped })
    return true
  }
  if (method == 'POST' && p == '/web/api/share/update') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const code = String(body?.code ?? '')
    const mine = getShare(code)
    if (!mine || mine.owner !== userName) return fail(res, 404, '分享不存在'), true
    const password = typeof body?.password === 'string' ? body.password.trim() : undefined
    if (password && (password.length < 4 || password.length > 16)) return fail(res, 400, '提取码需 4-16 位'), true
    const rec = await updateShare(code, {
      days: body?.days === undefined ? undefined : Math.max(0, Math.min(3650, Math.floor(+body.days) || 0)),
      allowDownload: typeof body?.allowDownload == 'boolean' ? body.allowDownload : undefined,
      password,
      clearPassword: body?.clearPassword === true,
    })
    if (!rec) return fail(res, 404, '分享不存在'), true
    auditDestructive('share.update', auditActor(req, userName), {
      code, days: body?.days, allowDownload: body?.allowDownload, passwordChanged: !!password, clearPassword: body?.clearPassword === true,
    })
    ok(res, shareView(req, rec))
    return true
  }
  if (method == 'POST' && p == '/web/api/share/remove') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const codes = (Array.isArray(body?.codes) ? body.codes : []).map(String).slice(0, 200)
    if (!codes.length) return fail(res, 400, '请选择要撤销的分享'), true
    const gone = removeShares(codes, userName)
    auditDestructive('share.remove', auditActor(req, userName), {
      codes: gone.map(g => g.code), count: gone.length,
    })
    ok(res, { removed: gone.length })
    return true
  }

  // ---------------- 版本信息 ----------------
  if (method == 'GET' && p == '/web/version') {
    let version = 'dev'
    try {
      version = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version || version
    } catch {}
    ok(res, { version })
    return true
  }

  // ---------------- 收藏（「我喜欢」） ----------------
  // 本地曲目：{ trackId }
  // 在线曲目：{ source, rid, name, singer, album, intervalMs, pic }
  //   在线曲目没有本地文件，按洛雪 MusicInfo 快照入列表（与手机端同步进歌单同形状），
  //   播放时再由 source + rid 解析直链；快照里的 name/singer 是给离线展示用的。
  // 无论哪种，都由服务端权威判定 toggle 后的状态，前端不猜。
  if (method == 'POST' && p == '/web/api/love/toggle') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    try {
      const online = body?.source !== undefined && body?.source !== ''
      const loved = online
        ? await toggleLoveOnline(userName, body)
        : await toggleLove(userName, String(body?.trackId ?? ''))
      // 喜欢/不喜欢单值互斥（与 Android preference 语义一致）：喜欢成立即清同曲 dislike
      if (loved) {
        const track = online ? null : getTenantTrack(userName, String(body?.trackId ?? ''))
        await clearDislikeRule(userName, online ? body?.name : track?.name, online ? body?.singer : track?.singer)
      }
      ok(res, { loved, disliked: false })
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }
  // 批量收藏本地曲目（列表页多选 →「喜欢选中」）；已在列表里的跳过
  if (method == 'POST' && p == '/web/api/love/add') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    const ids = (Array.isArray(body?.trackIds) ? body.trackIds : []).map((x: any) => String(x)).slice(0, 1000)
    if (!ids.length) return fail(res, 400, '请先选择曲目'), true
    try {
      ok(res, { added: await addLoveTrackIds(userName, ids) })
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }
  // ---------------- 不喜欢（全屏播放独立按钮，v1.0.57） ----------------
  // POST { name, singer, loveId? } 切换 dislike 规则；成立时同步移出「我喜欢」（互斥）。
  if (method == 'POST' && p == '/web/api/dislike/toggle') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    try {
      const disliked = await toggleDislikeRule(userName, body?.name, body?.singer)
      let loved: boolean | undefined
      if (disliked && typeof body?.loveId == 'string' && body.loveId) {
        await removeMusicIds(userName, LIST_IDS.LOVE, [body.loveId])
        loved = false
      }
      ok(res, { disliked, loved })
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }
  // 当前用户全部 dislike 规则行，前端据此判定当前曲目按钮初始态
  if (method == 'GET' && p == '/web/api/dislike-rules') {
    const rules = await loadDislikeRulesStable(userName)
    ok(res, { rules: dislikeRuleLines(rules) })
    return true
  }
  if (method == 'GET' && p == '/web/api/love-ids') {
    // 同样走稳定读取：否则冷启动时返回空集合，收藏心形会全部显示成未收藏
    const data = await getListDataStable(userName)
    ok(res, { ids: data.loveList.map(m => m.id) })
    return true
  }

  // ---------------- 绑定邮箱（第三十四轮追加：设置页补绑/更换，找回密码用） ----------------
  if (method == 'GET' && p == '/web/api/account/email') {
    const u = findRegisteredUser(userName)
    ok(res, { email: u?.email ?? '', builtin: !u, mailConfigured: mailConfigured() })
    return true
  }
  if (method == 'POST' && p == '/web/api/account/email') {
    let body: any
    try { body = parseJson(await readBody(req)) }
    catch { return fail(res, 400, '请求体异常'), true }
    const u = findRegisteredUser(userName)
    if (!u) return fail(res, 400, '内置账号不支持绑定邮箱'), true
    // 改绑定邮箱等于改找回密码的钥匙：必须验当前密码，防会话被借用后偷换邮箱
    const good = await verifyPassword(String(body?.password ?? ''), u.salt, u.passwordHash).catch(() => false)
    if (!good) return fail(res, 401, '当前密码不正确'), true
    const r = bindUserEmail(userName, String(body?.email ?? ''))
    if (!r.ok) return fail(res, 400, r.reason), true
    ok(res, { email: r.email })
    return true
  }

  // ---------------- 音乐风格偏好（第三十四轮入场流程） ----------------
  // GET → { styles, chosen }：chosen=false 表示从未选过，登录后弹全屏多选；
  // POST { styles:[...] } 白名单校验后保存，空数组 = 跳过（同样算 chosen）。
  if (method == 'GET' && p == '/web/api/prefs/styles') {
    const styles = getStylePrefs(userName)
    ok(res, { styles: styles ?? [], chosen: styles != null })
    return true
  }
  if (method == 'POST' && p == '/web/api/prefs/styles') {
    let body: any
    try {
      body = parseJson(await readBody(req))
    } catch {
      return fail(res, 400, '请求体异常'), true
    }
    if (hasInvalidStyle(body?.styles)) return fail(res, 400, '风格不在可选范围内'), true
    try {
      const styles = saveStylePrefs(userName, body.styles)
      // 风格参与推荐生成：存完立刻让该用户推荐缓存失效，下一次首页就是新口味
      dropForYouCache(userName)
      ok(res, { styles, chosen: true })
    } catch (err: any) {
      fail(res, 400, err?.message ?? String(err))
    }
    return true
  }

  fail(res, 404, 'not found')
  return true
}
