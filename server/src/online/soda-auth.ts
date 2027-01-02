// ---------------------------------------------------------------------------
// 汽水音乐登录态（Cookie）管理 —— 第七阶段：只做「粘贴 Cookie + 校验」
//
// 为什么不做扫码（2026-12-19 实测）：
//   passport/web/get_qrcode 的 GET/POST、aid=6383 三种参数变体全部返回
//   error_code 4031「网站存在安全风险，已阻止此次访问」——扫码协议路当前被
//   passport verify_center 风控拦截（与 xvanyiyi/qsmusic 结论一致），故本批
//   只支持手动粘贴 Cookie（从已登录的汽水 PC 客户端或浏览器 DevTools 复制）。
//
// 存储：按本站账号隔离 data/soda-cookie.<账号哈希>.json（0600，原子写，第五十二轮）。Cookie 等同密码，不落日志、不回显原文。
// 校验：GET https://api.qishui.com/luna/pc/me（免签名，实测无 Cookie 返回 1000016）。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { accessLog } from '@/utils/log4js'

const PC_UA = 'LunaPC/3.5.1(3050100)'
const ME_URL = 'https://api.qishui.com/luna/pc/me'
/** 校验 /luna/pc/me 所需的最小公共参数（与业务接口同一套 aid/app_name） */
const ME_PARAMS = 'aid=386088&app_name=luna_pc&device_platform=windows&version_code=3050100&version_name=3.5.1'

// 第五十二轮：汽水登录按本站账号隔离。此前是服务器全局单文件——任一用户登录后
// 所有用户共享其 VIP/Cookie、任一用户退出会清掉全站。现每账号独立文件
// data/soda-cookie.<账号哈希>.json，互不可见；无本站登录上下文（后台任务等）
// 一律按未登录处理、走免登录池，绝不借用他人登录态。
// 旧全局文件归属站长账号 Slceleto，首次读取时迁移改名。
export const SODA_LEGACY_OWNER = 'Slceleto'
const sodaUserAls = new AsyncLocalStorage<string>()
/** Web 请求鉴权后注入当前本站账号，供 soda.ts/fm.ts 深层调用取各自登录态 */
export const enterSodaUser = (user: string): void => { sodaUserAls.enterWith(user) }
export const currentSodaUser = (): string => sodaUserAls.getStore() ?? ''
const userKey = (user: string): string => createHash('sha256').update(user).digest('hex').slice(0, 16)
const legacyCookieFile = (): string => path.join(global.lx.dataPath, 'soda-cookie.json')
const cookieFile = (user: string): string => {
  const file = path.join(global.lx.dataPath, `soda-cookie.${userKey(user)}.json`)
  if (user === SODA_LEGACY_OWNER && !fs.existsSync(file) && fs.existsSync(legacyCookieFile())) {
    try { fs.renameSync(legacyCookieFile(), file) } catch { /* 迁移失败则按未登录，旧文件保留待人工处理 */ }
  }
  return file
}
const resolveUser = (user?: string): string => (user ?? currentSodaUser()).trim()

export interface SodaAuthStatus {
  /** 是否已保存 Cookie（不代表当前有效） */
  saved: boolean
  /** 最近一次校验结果；saved=false 时为 null */
  verified: { ok: boolean; nickname?: string; isVip?: boolean; vipStage?: string; error?: string; checkedAt: number } | null
  /** 会员有效性缓存（同步读；未探测时保守为 true） */
  isVip: boolean
  /** 最近一次探测时间（ms 时间戳，0=未探测） */
  checkedAt: number
}

const readCookie = (user?: string): string => {
  const u = resolveUser(user)
  if (!u) return ''
  try {
    const raw = JSON.parse(fs.readFileSync(cookieFile(u), 'utf8')) as { cookie?: string }
    return typeof raw.cookie === 'string' ? raw.cookie : ''
  } catch { return '' }
}

/** 当前账号已保存的 Cookie 原文；未登录/无账号上下文返回空串 */
export const getSodaCookie = (user?: string): string => readCookie(user)

/** 保存 Cookie（原子写 + 0600）；空串等于清除。无账号上下文时拒绝落盘 */
export const saveSodaCookie = (cookie: string, user?: string): void => {
  const u = resolveUser(user)
  if (!u) return
  const c = String(cookie ?? '').trim()
  const file = cookieFile(u)
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ cookie: c, updatedAt: Date.now() }, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
  try { fs.chmodSync(file, 0o600) } catch { /* ignore */ }
}

export const clearSodaCookie = (user?: string): void => {
  const u = resolveUser(user)
  if (!u) return
  try { fs.unlinkSync(cookieFile(u)) } catch { /* ignore */ }
  vipStates.delete(u)
  lastVerifiedMap.delete(u)
}

export interface SodaVerifyResult {
  ok: boolean
  nickname?: string
  isVip?: boolean
  vipStage?: string
  error?: string
  /** 网络/解析异常（区别于业务明确拒绝）：业务拒绝应视为登录态失效，网络异常应保守保留上次结论 */
  network?: boolean
}

/**
 * 用 Cookie 调 /luna/pc/me 校验登录态。
 * 只返回结果，不自动落盘——由调用方决定是否保存（避免校验失败把已存 Cookie 冲掉）。
 */
export const verifySodaCookie = async (cookie?: string, user?: string): Promise<SodaVerifyResult> => {
  const c = String(cookie ?? readCookie(user)).trim()
  if (!c) return { ok: false, error: '未保存汽水 Cookie' }
  try {
    const resp = await fetch(`${ME_URL}?${ME_PARAMS}`, {
      signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': PC_UA, Accept: 'application/json', cookie: c },
    })
    const j: any = await resp.json().catch(() => null)
    const code = Number(j?.status_code ?? -1)
    if (code !== 0) {
      const msg = String(j?.status_info?.status_msg ?? `HTTP ${resp.status} / code ${code}`)
      return { ok: false, error: msg }
    }
    const me = j?.data?.my_info ?? j?.my_info ?? {}
    const nickname = String(me.nickname ?? me.name ?? '').trim()
    const isVip = me.is_vip === true || me.vip_info?.is_vip === true
    const vipStage = String(me.vip_stage ?? me.vip_info?.vip_stage ?? '')
    if (!nickname && !isVip && !me.id) return { ok: false, error: '响应中未找到用户信息（Cookie 可能不完整）' }
    return { ok: true, nickname: nickname || undefined, isVip: isVip || undefined, vipStage: vipStage || undefined }
  } catch (e) {
    return { ok: false, error: (e as Error).message, network: true }
  }
}

/** 管理后台状态：是否已保存 + 最近一次校验缓存（不落盘，重启即失） */
const lastVerifiedMap = new Map<string, SodaAuthStatus['verified']>()

// ------------------------------ 会员有效性缓存 ------------------------------
//
// 为什么需要：搜索/列表的 keepVip 是同步判定（mapItems 同步），不能 await 网络校验。
// 会员到期后 Cookie 文件仍在，若只判文件存在，VIP 曲会「可见但只能播 60s」。
// 方案：同步读缓存（vipActive）+ 异步探测刷新（probeSodaVip），由调用方在搜索/列表
// 入口「触发但不等待」探测，下一次请求即可用上新结果。
//
// 保守策略（避免误隐藏）：
//   - 从未探测 / Cookie 内容已变更 → 视为可用（true），等探测结论。
//   - 探测遇网络异常（network=true）→ 保留上次结论，不改缓存。
//   - 仅当「业务明确拒绝」或「明确非会员」→ 缓存 isVip=false，VIP 曲隐藏。
const VIP_TTL_MS = 30 * 60 * 1000
const vipStates = new Map<string, { cookie: string; isVip: boolean; checkedAt: number }>()
const vipProbing = new Set<string>()

/** 同步读取当前账号会员有效性（供搜索/列表 keepVip 使用）；无账号上下文=false（免登录池） */
export const vipActive = (user?: string): boolean => {
  const u = resolveUser(user)
  if (!u) return false
  const cookie = readCookie(u)
  if (!cookie) return false
  const st = vipStates.get(u)
  if (!st) return true
  if (st.cookie !== cookie) return true
  return st.isVip
}

/**
 * 异步探测会员有效性并刷新缓存（TTL 内跳过、并发去重）。
 * 触发方无需 await；失败不抛错、不误隐藏。返回探测后的缓存快照供测试/后台断言。
 */
export const probeSodaVip = async (user?: string): Promise<{ isVip: boolean; checkedAt: number; probed: boolean }> => {
  const u = resolveUser(user)
  if (!u) return { isVip: false, checkedAt: 0, probed: false }
  const cookie = readCookie(u)
  if (!cookie) {
    vipStates.delete(u)
    return { isVip: false, checkedAt: 0, probed: false }
  }
  const st = vipStates.get(u)
  if (vipProbing.has(u)) return { isVip: vipActive(u), checkedAt: st?.checkedAt ?? 0, probed: false }
  if (st && st.cookie === cookie && Date.now() - st.checkedAt < VIP_TTL_MS) {
    return { isVip: st.isVip, checkedAt: st.checkedAt, probed: false }
  }
  vipProbing.add(u)
  try {
    const r = await verifySodaCookie(cookie, u)
    if (r.ok) {
      vipStates.set(u, { cookie, isVip: !!r.isVip, checkedAt: Date.now() })
    } else if (!r.network) {
      vipStates.set(u, { cookie, isVip: false, checkedAt: Date.now() })
    }
  } catch {
    /* 探测异常一律保守保留 */
  } finally {
    vipProbing.delete(u)
  }
  return { isVip: vipActive(u), checkedAt: vipStates.get(u)?.checkedAt ?? 0, probed: true }
}

export const sodaAuthStatus = (user?: string): SodaAuthStatus => {
  const u = resolveUser(user)
  return {
    saved: !!u && !!readCookie(u),
    verified: u ? (lastVerifiedMap.get(u) ?? null) : null,
    isVip: vipActive(u),
    checkedAt: u ? (vipStates.get(u)?.checkedAt ?? 0) : 0,
  }
}

/** 校验并（成功时）落盘到当前账号；返回最终状态供 API 回显 */
export const verifyAndSaveSodaCookie = async (cookie: string, user?: string): Promise<SodaAuthStatus> => {
  const u = resolveUser(user)
  const r = await verifySodaCookie(cookie, u)
  if (u) lastVerifiedMap.set(u, { ...r, checkedAt: Date.now() })
  if (r.ok && u) {
    saveSodaCookie(cookie, u)
    accessLog.info(`汽水登录成功（本站账号 ${u}）：${r.nickname ?? '未知'}${r.isVip ? '（VIP）' : ''}`)
  }
  return sodaAuthStatus(u)
}
