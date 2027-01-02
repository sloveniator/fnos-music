// ---------------------------------------------------------------------------
// 汽水扫码登录（抖音扫一扫授权）—— 第四十九轮
//
// 路径：车机开放平台 OAuth（open.douyin.com/oauth/get_qrcode），用抖音 App
// 扫码确认，换 access_code → bd-ticket-guard 票据 → 开放平台账号接口。
// 二维码同时带 aweme://authorizedy 深链：安卓同机点按即可跳抖音授权，
// 即「APK 授权登录」的等价形态（无需汽水 App 本体参与）。
// 协议参考 guowenye/qishui-api（MIT）与 qishui-car（MIT），独立实现；
// CSR 用 Node crypto 手工 DER 编码，零新增依赖。
// 会话按本站账号隔离持久化 data/soda-qr-session.<账号哈希>.json（0600，第五十二轮）：私钥 JWK + 票据 + access_code，
// 过期自动 refresh 换票。Cookie 粘贴方式保留兜底（soda-auth.ts）。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { createHash, generateKeyPairSync, randomBytes, randomInt, sign as cryptoSign, createPrivateKey, X509Certificate } from 'node:crypto'
import { accessLog } from '@/utils/log4js'
import { SODA_LEGACY_OWNER, currentSodaUser } from './soda-auth'

const OPEN = 'https://open.douyin.com'
const PLATFORM = '/api/luna/v1/platform'
const ACCESS = 'https://open.qishui.com' + PLATFORM + '/access/code/'
const TICKET_URL = 'https://open-client.douyin.com/passport/open/get_access_ticket/'
const UA = 'LunaOpenSDK/1.0.10'
const SCOPE = 'user_info,luna.openapi.platform.interaction,luna.openapi.platform.me_tab,luna.commerce.openapi_platform.vip_info'
// 车机开放平台公开客户端标识（公开 client_key/包名/证书指纹，非密钥）
const CLIENT_KEY = 'aw4bbxfujo741d09'
const PACKAGE_NAME = 'com.luna.music.car'
const SIGNATURE = 'cf9024ea72d9c71813238b13ea107a3d'
const QR_TTL = 300
const now = () => Math.floor(Date.now() / 1000)
const opaque = () => randomBytes(32).toString('base64url')
const valid = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0

// 第五十二轮：扫码会话按本站账号隔离（此前全局单文件，所有用户共享同一汽水账号、
// 任一用户退出清全站）。旧全局文件归属站长 Slceleto，首次读取迁移。
const legacySessionFile = (): string => path.join(global.lx.dataPath, 'soda-qr-session.json')
const sessionFile = (user: string): string => {
  const file = path.join(global.lx.dataPath,
    `soda-qr-session.${createHash('sha256').update(user).digest('hex').slice(0, 16)}.json`)
  if (user === SODA_LEGACY_OWNER && !fs.existsSync(file) && fs.existsSync(legacySessionFile())) {
    try { fs.renameSync(legacySessionFile(), file) } catch { /* 迁移失败按未登录 */ }
  }
  return file
}
const resolveUser = (user?: string): string => (user ?? currentSodaUser()).trim()

export interface SodaQrProfile { id: string; nickname: string; isVip: boolean; avatarUrl?: string }
interface SodaQrSession {
  privateJwk: Record<string, unknown>
  ticket: string
  tsSign: string
  certificate: string
  accessCode: string
  openId: string
  deviceId: string
  expires: number
  profile: SodaQrProfile
}

const sessions = new Map<string, SodaQrSession | null>()
const loadSession = (user: string): SodaQrSession | null => {
  if (!user) return null
  if (!sessions.has(user)) {
    try { sessions.set(user, JSON.parse(fs.readFileSync(sessionFile(user), 'utf8')) as SodaQrSession) }
    catch { sessions.set(user, null) }
  }
  return sessions.get(user) ?? null
}
const saveSession = (user: string, s: SodaQrSession | null): void => {
  if (!user) return
  sessions.set(user, s)
  const file = sessionFile(user)
  if (!s) { try { fs.unlinkSync(file) } catch { /* ignore */ } return }
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 })
  fs.renameSync(tmp, file)
  try { fs.chmodSync(file, 0o600) } catch { /* ignore */ }
}

export const sodaQrStatus = (user?: string): { loggedIn: boolean; profile: SodaQrProfile | null; expires: number } => {
  const s = loadSession(resolveUser(user))
  return { loggedIn: !!s, profile: s?.profile ?? null, expires: s?.expires ?? 0 }
}
export const sodaQrLogout = (user?: string): void => saveSession(resolveUser(user), null)

// ------------------------------ CSR（手工 DER）------------------------------
const derLen = (n: number): Buffer => {
  if (n < 128) return Buffer.from([n])
  const bytes: number[] = []
  let v = n
  while (v > 0) { bytes.unshift(v & 0xff); v >>= 8 }
  return Buffer.from([0x80 | bytes.length, ...bytes])
}
const tlv = (tag: number, body: Buffer): Buffer => Buffer.concat([Buffer.from([tag]), derLen(body.length), body])
const seq = (...parts: Buffer[]): Buffer => tlv(0x30, Buffer.concat(parts))
const setOf = (...parts: Buffer[]): Buffer => tlv(0x31, Buffer.concat(parts))
const oid = (nums: number[]): Buffer => {
  const out = [nums[0] * 40 + nums[1]]
  for (const n of nums.slice(2)) {
    const stack = [n & 0x7f]
    let v = n >> 7
    while (v > 0) { stack.unshift(0x80 | (v & 0x7f)); v >>= 7 }
    out.push(...stack)
  }
  return tlv(0x06, Buffer.from(out))
}
const utf8 = (s: string): Buffer => tlv(0x0c, Buffer.from(s, 'utf8'))
const rdn = (oidNums: number[], value: string): Buffer => setOf(seq(oid(oidNums), utf8(value)))

/** 生成 P-256 密钥对 + PKCS#10 CSR（CN=bd-ticket-guard, OU=, O=） */
const makeCsr = (): { privateJwk: Record<string, unknown>; csrPem: string } => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const spki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer
  const subject = seq(rdn([2, 5, 4, 3], 'bd-ticket-guard'), rdn([2, 5, 4, 11], ''), rdn([2, 5, 4, 10], ''))
  const cri = seq(tlv(0x02, Buffer.from([0])), subject, spki, tlv(0xa0, Buffer.alloc(0)))
  const algId = seq(oid([1, 2, 840, 10045, 4, 3, 2])) // ecdsa-with-SHA256
  const signature = cryptoSign('sha256', cri, privateKey)
  const csr = seq(cri, algId, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])))
  const b64 = csr.toString('base64').replace(/(.{64})/g, '$1\n')
  return {
    privateJwk: privateKey.export({ format: 'jwk' }) as Record<string, unknown>,
    csrPem: `-----BEGIN CERTIFICATE REQUEST-----\n${b64}\n-----END CERTIFICATE REQUEST-----\n`,
  }
}

// ------------------------------ HTTP 基础 ------------------------------
const reqJson = async (url: string, init: RequestInit = {}): Promise<{ body: any; headers: Headers }> => {
  const resp = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000), redirect: 'error' })
  const body: any = await resp.json().catch(() => null)
  if (!body || typeof body !== 'object') throw new Error('上游响应异常')
  for (const code of [body.err_no, body.error_code, body.data?.error_code]) {
    if (code != null && code !== 0 && code !== '0') throw new Error(`上游拒绝（${code}）`)
  }
  return { body, headers: resp.headers }
}

const platformParams = (deviceId: string): Record<string, string> => ({
  aid: '765213', app_id: '765213', app_name: 'byte_autoservice_lite',
  version_code: '100010', version_name: '1.0.10', channel: 'bydSong',
  sdk_aid: '753999', caller_name: 'luna_open_sdk', sdk_version_code: '100000100',
  sdk_version_name: '0.0.1', sdk_channel: 'Test',
  device_id: deviceId, did: deviceId, iid: deviceId, vehicle_id: 'qishui-' + deviceId,
  vehicle_type: 'BYD', device_brand: 'BYD', device_type: 'BYD',
  device_platform: 'android', resolution: '1920x1080', os_version: '13', ac: 'wifi',
  _timestamp: String(now()), _nonce: String(randomInt(65536)),
})
const newDeviceId = (): string => '7' + Array.from({ length: 18 }, () => randomInt(10)).join('')

const oauthUrl = (stage: string, state: string, token?: string): string => {
  const params = new URLSearchParams({
    aid: '1128', client_key: CLIENT_KEY, scope: SCOPE,
    ...(token ? { token, timestamp: String(Date.now()) } : {}),
    state, next: '', jump_type: 'native', optional_scope_check: '', optional_scope_uncheck: '',
    customize_params: JSON.stringify({ source: 'pc_auth', not_skip_confirm: 'true' }),
    source_from: 'native', device_platform: 'android',
    app_identity: createHash('md5').update(PACKAGE_NAME).digest('hex'), signature: SIGNATURE,
  })
  return `${OPEN}/oauth/${stage}/?${params}`
}

// ------------------------------ 票据与账号接口 ------------------------------
const accountHeaders = (s: SodaQrSession, reqPath: string): Record<string, string> => {
  const timestamp = now()
  const message = Buffer.from(`ticket=${s.ticket}&path=${reqPath}&timestamp=${timestamp}`)
  const key = createPrivateKey({ key: s.privateJwk as any, format: 'jwk' })
  const signature = cryptoSign('sha256', message, key)
  const clientData = Buffer.from(JSON.stringify({
    ts_sign: s.tsSign, req_content: 'ticket,path,timestamp',
    req_sign: signature.toString('base64'), timestamp,
  })).toString('base64')
  return {
    'access-token': s.ticket,
    'bd-ticket-guard-version': '1',
    'bd-ticket-guard-client-cert': s.certificate,
    'bd-ticket-guard-client-data': clientData,
  }
}

/** 带票据调用开放平台接口（供 FM/账号读取）；无会话返回 null */
export const sodaQrPlatform = async (reqPath: string, body?: Record<string, unknown>, user?: string): Promise<any> => {
  const s = await ensureSession(resolveUser(user))
  if (!s) return null
  const url = new URL(OPEN + reqPath)
  url.search = new URLSearchParams(platformParams(s.deviceId)).toString()
  const { body: respBody } = await reqJson(url.href, {
    method: body ? 'POST' : 'GET',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', ...accountHeaders(s, url.pathname) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return respBody.data ?? respBody
}

/** 第五十四轮：扫码票据头供播放解析链（track_v2）使用；无会话/刷新失败返回 null */
export const sodaQrTicketHeaders = async (reqPath: string, user?: string): Promise<Record<string, string> | null> => {
  const s = await ensureSession(resolveUser(user))
  return s ? accountHeaders(s, reqPath) : null
}

const fetchProfile = async (s: SodaQrSession): Promise<SodaQrProfile> => {
  const url = new URL(OPEN + PLATFORM + '/me/info/')
  url.search = new URLSearchParams(platformParams(s.deviceId)).toString()
  const { body } = await reqJson(url.href, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', ...accountHeaders(s, url.pathname) },
    body: JSON.stringify({ common_params: s.profile?.id ? { user_id: s.profile.id } : {} }),
  })
  const user = body.data?.my_info
  if (!valid(user?.id) || user.id === '0') throw new Error('未取到账号信息')
  const avatarRaw = user.larger_avatar_url || user.medium_avatar_url || user.avatar_url || user.thumb_avatar_url
  const avatar = typeof avatarRaw === 'string' ? avatarRaw
    : Array.isArray(avatarRaw?.urls) && avatarRaw.uri ? String(avatarRaw.urls[0]).replace(/\/?$/, '/') + avatarRaw.uri : ''
  return {
    id: String(user.id),
    nickname: typeof user.nickname === 'string' ? user.nickname : '',
    isVip: [true, 1, '1'].includes(user.is_vip),
    ...(typeof avatar === 'string' && /^https:\/\//.test(avatar) ? { avatarUrl: avatar } : {}),
  }
}

/** auth_code/access_code 换票据会话 */
const exchange = async (code: string | null, previous?: SodaQrSession): Promise<SodaQrSession> => {
  const deviceId = previous?.deviceId ?? newDeviceId()
  const accessUrl = new URL(ACCESS + (previous ? 'refresh/' : 'get/'))
  accessUrl.search = new URLSearchParams({
    ...(previous ? { access_code: previous.accessCode } : { auth_code: code ?? '' }),
    ...platformParams(deviceId),
  }).toString()
  const { body: accessBody } = await reqJson(accessUrl.href, { headers: { 'User-Agent': UA } })
  const data = accessBody.data ?? accessBody
  const openId = data.open_id || data.open_uid || previous?.openId || ''
  if (!valid(data.access_code) || !valid(openId)) throw new Error('换取 access_code 失败')

  let privateJwk: Record<string, unknown>
  let ticketHeaders: Record<string, string>
  if (previous) {
    privateJwk = previous.privateJwk
    ticketHeaders = { 'bd-ticket-guard-version': '1', 'bd-ticket-guard-client-cert': previous.certificate }
  } else {
    const made = makeCsr()
    privateJwk = made.privateJwk
    ticketHeaders = {
      'bd-ticket-guard-version': '1',
      'bd-ticket-guard-client-csr': Buffer.from(made.csrPem).toString('base64'),
    }
  }
  const ticketUrl = new URL(TICKET_URL)
  ticketUrl.search = new URLSearchParams({ aid: '1128', client_key: CLIENT_KEY, device_platform: 'android' }).toString()
  const { body: ticketBody, headers } = await reqJson(ticketUrl.href, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', ...ticketHeaders },
    body: new URLSearchParams({ access_code: data.access_code, open_id: openId }).toString(),
  })
  if (ticketBody.message != null && ticketBody.message !== 'success') throw new Error('票据换取失败')
  const encoded = headers.get('bd-ticket-guard-server-data')
  if (!encoded) throw new Error('票据响应缺失')
  const raw = encoded.startsWith('{') ? encoded : Buffer.from(encoded, 'base64').toString('utf8')
  const parsed = JSON.parse(raw) as { ticket?: string; ts_sign?: string; client_cert?: string }
  const clientCert = parsed.client_cert || previous?.certificate || ''
  if (!valid(parsed.ticket) || !valid(parsed.ts_sign) || !valid(clientCert)) throw new Error('票据不完整')
  const certificate = clientCert.startsWith('-----BEGIN') ? Buffer.from(clientCert).toString('base64') : clientCert
  const cert = new X509Certificate(Buffer.from(certificate, 'base64'))
  const certExpiry = Math.floor(Date.parse(cert.validTo) / 1000)
  const rawExpiry = Number(data.expires_time ?? 21600)
  const expiry = rawExpiry > 1e10 ? Math.floor(rawExpiry / 1000) : rawExpiry > 1e9 ? rawExpiry : now() + rawExpiry
  const draft: SodaQrSession = {
    privateJwk, ticket: parsed.ticket, tsSign: parsed.ts_sign, certificate,
    accessCode: data.access_code, openId, deviceId,
    expires: Math.min(expiry, certExpiry, now() + 3600),
    profile: previous?.profile ?? { id: '', nickname: '', isVip: false },
  }
  draft.profile = await fetchProfile(draft)
  return draft
}

const refreshing = new Map<string, Promise<SodaQrSession | null>>()
const ensureSession = async (user: string): Promise<SodaQrSession | null> => {
  const s = loadSession(user)
  if (!s) return null
  if (s.expires > now() + 60) return s
  let job = refreshing.get(user)
  if (!job) {
    job = exchange(null, s)
      .then(next => { saveSession(user, next); return next })
      .catch(() => null)
      .finally(() => { refreshing.delete(user) })
    refreshing.set(user, job)
  }
  return job
}

// ------------------------------ 二维码流程 ------------------------------
interface Pending { owner: string; state: string; token?: string; expires: number; poll?: Promise<any> }
const pending = new Map<string, Pending>()

export const sodaQrCreate = async (user?: string): Promise<{ token: string; qrcode: string; deepLink: string; expireTime: number }> => {
  const owner = resolveUser(user)
  if (!owner) throw new Error('请先登录本站账号')
  for (const [k, v] of pending) if (v.expires <= now()) pending.delete(k)
  if (pending.size >= 32) throw new Error('登录请求过多，请稍后重试')
  const token = opaque()
  const entry: Pending = { owner, state: opaque(), expires: now() + QR_TTL }
  pending.set(token, entry)
  try {
    const { body } = await reqJson(oauthUrl('get_qrcode', entry.state), { headers: { 'User-Agent': UA } })
    const data = body.data ?? body
    if (!valid(data.qrcode) || !valid(data.token)) throw new Error('取码失败')
    const png = data.qrcode.replace(/^data:image\/png;base64,/, '').replace(/\s/g, '')
    if (!/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(png)) throw new Error('二维码数据异常')
    entry.token = data.token
    if (Number.isSafeInteger(data.expire_time) && data.expire_time > now()) {
      entry.expires = Math.min(entry.expires, data.expire_time)
    }
    let deepLink = ''
    try {
      const u = new URL(String(data.qrcode_index_url ?? ''))
      if (u.protocol === 'aweme:' && u.hostname === 'authorizedy') deepLink = u.href
    } catch { /* 无深链 */ }
    return { token, qrcode: 'data:image/png;base64,' + png, deepLink, expireTime: entry.expires }
  } catch (e) {
    pending.delete(token)
    throw e
  }
}

export const sodaQrPoll = async (token: string, user?: string): Promise<{ status: string; profile?: SodaQrProfile }> => {
  const entry = pending.get(token)
  // 二维码只归申请它的本站账号：他人拿 token 轮询也拿不到会话
  if (!entry || entry.owner !== resolveUser(user)) throw new Error('二维码已失效或已使用，请重新申请')
  if (entry.expires <= now()) { pending.delete(token); return { status: 'expired' } }
  if (!entry.poll) {
    entry.poll = (async () => {
      const { body } = await reqJson(oauthUrl('check_qrcode', entry.state, entry.token), { headers: { 'User-Agent': UA } })
      const data = body.data ?? body
      if (data.state != null && data.state !== entry.state) throw new Error('状态校验失败')
      const status = String(data.status ?? '')
      if (status === 'new' || status === 'scanned') return { status }
      pending.delete(token)
      if (status === 'expired' || status === 'refused') return { status }
      const code = data.code || data.auth_code
      if (status !== 'confirmed' || !valid(code)) throw new Error('授权未完成')
      const s = await exchange(code)
      saveSession(entry.owner, s)
      accessLog.info(`汽水扫码登录成功（本站账号 ${entry.owner}）：${s.profile.nickname || '未知'}${s.profile.isVip ? '（VIP）' : ''}`)
      return { status: 'confirmed', profile: s.profile }
    })().finally(() => { delete entry.poll })
  }
  return entry.poll
}
