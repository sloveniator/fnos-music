import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import tls from 'node:tls'
import { getDb, withTransaction } from '@/db/index'
import path from 'node:path'
import { ensureAccountsMigrated } from '@/db/accounts'

/**
 * 忘记密码（第三十四轮追加）：邮箱重置链接全链。
 *
 * 安全口径：
 *   - token 32 字节随机，库里只存 SHA-256 哈希，明文只出现在邮件链接里；
 *   - 30 分钟时效、一次性（used_at 落戳即废）、同账号新申请作废旧的未用 token；
 *   - 申请接口防枚举：邮箱存不存在回同一句话（见 web/api.ts）；
 *   - 重置成功后调用方踢掉该账号全部旧会话（dropUserSessions）。
 *
 * 邮件发送：服务端原本没有邮件能力。配置位走环境变量，配齐才真发：
 *   GS_SMTP_HOST / GS_SMTP_PORT(默认 587) / GS_SMTP_SECURE(1=465 隐式 TLS，
 *   否则 587 STARTTLS) / GS_SMTP_USER / GS_SMTP_PASS / GS_SMTP_FROM
 *   GS_PUBLIC_BASE_URL（重置链接站点根，如 https://music.example.com；
 *   不配则按请求 Host 推导）
 * 未配置时 mailConfigured()=false，接口诚实提示联系管理员配置，绝不假装已发送。
 * GS_MAIL_CAPTURE_FILE：显式设置时把邮件以 JSONL 追加写到该文件代替真发
 * （本地/演练捕获验证 token 链用；生产不要设，设了等于把重置链接落盘）。
 */

export const RESET_TTL_MS = 30 * 60 * 1000

// 第三十五轮：SMTP 配置以管理员后台保存的 data/smtp-settings.json 为主，
// env（GS_SMTP_*）为兜底——后台没配过时沿用 env，后台配了以后台为准。
export interface SmtpConfig { host: string, port: number, secure: boolean, user: string, pass: string, from: string }
const smtpFile = () => path.join(global.lx.dataPath, 'smtp-settings.json')
const readSmtpFile = (): Partial<SmtpConfig> => {
  try { return JSON.parse(fs.readFileSync(smtpFile(), 'utf8')) as Partial<SmtpConfig> } catch { return {} }
}
/** 当前生效配置（后台文件优先，env 兜底）。capture 仅 env（演练捕获，不进后台）。 */
export const getSmtpConfig = (): SmtpConfig & { capture: string, source: 'admin' | 'env' | 'none' } => {
  const f = readSmtpFile()
  const env = {
    host: String(process.env.GS_SMTP_HOST ?? '').trim(),
    port: Number(process.env.GS_SMTP_PORT ?? 587) || 587,
    secure: ['1', 'true', 'yes'].includes(String(process.env.GS_SMTP_SECURE ?? '').trim().toLowerCase()),
    user: String(process.env.GS_SMTP_USER ?? '').trim(),
    pass: String(process.env.GS_SMTP_PASS ?? ''),
    from: String(process.env.GS_SMTP_FROM ?? '').trim(),
  }
  const hasFile = typeof f.host == 'string' && !!f.host.trim()
  const base = hasFile ? {
    host: String(f.host).trim(),
    port: Number(f.port) || 587,
    secure: !!f.secure,
    user: String(f.user ?? '').trim(),
    pass: String(f.pass ?? ''),
    from: String(f.from ?? '').trim(),
  } : env
  return { ...base, capture: String(process.env.GS_MAIL_CAPTURE_FILE ?? '').trim(), source: hasFile ? 'admin' : (env.host ? 'env' : 'none') }
}
/** 后台保存（密码留空=不改已存密码；host 清空=删除后台配置回退 env）。文件 600。 */
export const saveSmtpConfig = (patch: Partial<SmtpConfig>): ReturnType<typeof getSmtpConfig> => {
  const cur = readSmtpFile()
  const next: SmtpConfig = {
    host: String(patch.host ?? '').trim().substring(0, 255),
    port: Math.min(65535, Math.max(1, Number(patch.port) || 587)),
    secure: !!patch.secure,
    user: String(patch.user ?? '').trim().substring(0, 255),
    pass: patch.pass ? String(patch.pass) : String(cur.pass ?? ''),
    from: String(patch.from ?? '').trim().substring(0, 255),
  }
  if (!next.host) { try { fs.unlinkSync(smtpFile()) } catch {} }
  else {
    const tmp = smtpFile() + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 })
    fs.renameSync(tmp, smtpFile())
    try { fs.chmodSync(smtpFile(), 0o600) } catch {}
  }
  return getSmtpConfig()
}
const smtpEnv = () => getSmtpConfig()

export const mailConfigured = (): boolean => {
  const e = smtpEnv()
  return !!e.capture || (!!e.host && !!e.from)
}

const hashToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex')

/** 为账号签发重置 token（明文只返回给发信方拼链接，不落盘）。 */
export const issueResetToken = (userName: string, email: string): string => {
  ensureAccountsMigrated()
  const token = crypto.randomBytes(32).toString('hex')
  const now = Date.now()
  withTransaction(() => {
    const db = getDb()
    // 新申请作废旧的未用 token：邮箱里躺着多条链接时只有最新一条能用
    db.prepare('UPDATE password_resets SET used_at = ? WHERE user_name = ? AND used_at IS NULL').run(now, userName)
    db.prepare('INSERT INTO password_resets (token_hash, user_name, email, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)')
      .run(hashToken(token), userName, email, now + RESET_TTL_MS, now)
    // 顺手清过期行，表不无限长
    db.prepare('DELETE FROM password_resets WHERE expires_at < ?').run(now - RESET_TTL_MS)
  })
  return token
}

/**
 * 消费 token：有效且未过期未用过 → 原子落 used_at 并返回账号名；否则 null。
 * 原子性靠单条 UPDATE 的 WHERE 条件（并发双击/重放只有一个能成功）。
 */
export const consumeResetToken = (token: string): string | null => {
  if (!/^[a-f0-9]{64}$/.test(String(token ?? ''))) return null
  ensureAccountsMigrated()
  const now = Date.now()
  return withTransaction(() => {
    const db = getDb()
    const row = db.prepare('SELECT user_name FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
      .get(hashToken(token), now) as { user_name: string } | undefined
    if (!row) return null
    const info = db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
      .run(now, hashToken(token))
    return info.changes > 0 ? row.user_name : null
  })
}

// ---------------- 邮件发送（零依赖 SMTP 客户端） ----------------

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')

const buildMessage = (from: string, to: string, subject: string, text: string): string => [
  `From: ${from}`,
  `To: ${to}`,
  `Subject: =?UTF-8?B?${b64(subject)}?=`,
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: base64',
  '',
  b64(text).replace(/(.{76})/g, '$1\r\n'),
  '',
].join('\r\n')

/** 极简 SMTP 会话：EHLO → (STARTTLS) → AUTH LOGIN → MAIL/RCPT/DATA。 */
const smtpSend = (to: string, subject: string, text: string): Promise<void> => new Promise((resolve, reject) => {
  const e = smtpEnv()
  const fromAddr = (e.from.match(/<([^>]+)>/)?.[1] ?? e.from).trim()
  let sock: net.Socket = e.secure
    ? tls.connect({ host: e.host, port: e.port, servername: e.host })
    : net.connect({ host: e.host, port: e.port })
  let buf = ''
  let step = 0
  let upgraded = e.secure
  const timer = setTimeout(() => { sock.destroy(); reject(new Error('SMTP 超时')) }, 20000)
  const done = (err?: Error) => { clearTimeout(timer); try { sock.end() } catch {} err ? reject(err) : resolve() }
  const send = (line: string) => sock.write(line + '\r\n')
  const onData = (chunk: Buffer) => {
    buf += chunk.toString('utf8')
    // 等完整响应（最后一行 "NNN " 开头，非 "NNN-"）
    const lines = buf.split('\r\n').filter(Boolean)
    const last = lines[lines.length - 1] ?? ''
    if (!/^\d{3} /.test(last)) return
    const code = Number(last.slice(0, 3))
    const resp = buf
    buf = ''
    try {
      if (step === 0) { // greeting
        if (code !== 220) return done(new Error('SMTP 握手失败 ' + code))
        step = 1; send('EHLO gusi-music')
      } else if (step === 1) { // EHLO
        if (code !== 250) return done(new Error('SMTP EHLO 失败 ' + code))
        if (!upgraded && /STARTTLS/i.test(resp)) {
          step = 2; send('STARTTLS')
        } else { step = 3; authOrMail() }
      } else if (step === 2) { // STARTTLS 应答后升级
        if (code !== 220) return done(new Error('SMTP STARTTLS 失败 ' + code))
        const plain = sock
        plain.removeListener('data', onData)
        sock = tls.connect({ socket: plain, servername: e.host }, () => { step = 1; upgraded = true; send('EHLO gusi-music') })
        sock.on('data', onData)
        sock.on('error', (err) => done(err))
      } else if (step === 3) { // AUTH LOGIN 用户名应答
        if (code !== 334) return done(new Error('SMTP AUTH 失败 ' + code))
        step = 4; send(b64(e.user))
      } else if (step === 4) { // AUTH LOGIN 密码应答
        if (code !== 334) return done(new Error('SMTP AUTH 失败 ' + code))
        step = 5; send(b64(e.pass))
      } else if (step === 5) { // AUTH 结果
        if (code !== 235) return done(new Error('SMTP 认证失败 ' + code))
        step = 6; send(`MAIL FROM:<${fromAddr}>`)
      } else if (step === 6) {
        if (code !== 250) return done(new Error('SMTP MAIL FROM 失败 ' + code))
        step = 7; send(`RCPT TO:<${to}>`)
      } else if (step === 7) {
        if (code !== 250 && code !== 251) return done(new Error('SMTP RCPT 失败 ' + code))
        step = 8; send('DATA')
      } else if (step === 8) {
        if (code !== 354) return done(new Error('SMTP DATA 失败 ' + code))
        step = 9; sock.write(buildMessage(e.from, to, subject, text) + '\r\n.\r\n')
      } else if (step === 9) {
        if (code !== 250) return done(new Error('SMTP 投递失败 ' + code))
        step = 10; send('QUIT')
      } else {
        done()
      }
    } catch (err: any) { done(err) }
  }
  const authOrMail = () => {
    if (e.user) { step = 3; send('AUTH LOGIN') }
    else { step = 6; send(`MAIL FROM:<${fromAddr}>`) }
  }
  sock.on('data', onData)
  sock.on('error', (err) => done(err))
})

/** 发一封纯文本邮件。未配置时抛错，调用方据 mailConfigured() 先行诚实提示。 */
export const sendMail = async (to: string, subject: string, text: string): Promise<void> => {
  const e = smtpEnv()
  if (e.capture) {
    fs.appendFileSync(e.capture, JSON.stringify({ to, subject, text, at: Date.now() }) + '\n', { mode: 0o600 })
    return
  }
  if (!e.host || !e.from) throw new Error('邮件服务未配置（请在管理员后台配置 SMTP）')
  await smtpSend(to, subject, text)
}

/** 拼重置链接：优先 GS_PUBLIC_BASE_URL，否则用请求推导的 origin。 */
export const resetLink = (origin: string, token: string): string => {
  const base = String(process.env.GS_PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, '') || origin.replace(/\/+$/, '')
  return `${base}/?reset=${token}`
}

/** 管理员后台「测试发送」：用当前生效配置发一封测试邮件，失败抛错带原因。 */
export const sendTestMail = async (to: string): Promise<void> => {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('测试收件邮箱格式不正确')
  await sendMail(to, '古四音乐 · SMTP 测试邮件', '这是一封测试邮件：SMTP 配置已生效，忘记密码的重置链接将通过此邮箱发送。')
}
