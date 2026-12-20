// ---------------------------------------------------------------------------
// 汽水音乐登录态（Cookie）管理 —— 第七阶段：只做「粘贴 Cookie + 校验」
//
// 为什么不做扫码（2026-12-19 实测）：
//   passport/web/get_qrcode 的 GET/POST、aid=6383 三种参数变体全部返回
//   error_code 4031「网站存在安全风险，已阻止此次访问」——扫码协议路当前被
//   passport verify_center 风控拦截（与 xvanyiyi/qsmusic 结论一致），故本批
//   只支持手动粘贴 Cookie（从已登录的汽水 PC 客户端或浏览器 DevTools 复制）。
//
// 存储：data/soda-cookie.json（0600，原子写）。Cookie 等同密码，不落日志、不回显原文。
// 校验：GET https://api.qishui.com/luna/pc/me（免签名，实测无 Cookie 返回 1000016）。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { accessLog } from '@/utils/log4js'

const PC_UA = 'LunaPC/3.5.1(3050100)'
const ME_URL = 'https://api.qishui.com/luna/pc/me'
/** 校验 /luna/pc/me 所需的最小公共参数（与业务接口同一套 aid/app_name） */
const ME_PARAMS = 'aid=386088&app_name=luna_pc&device_platform=windows&version_code=3050100&version_name=3.5.1'

const cookieFile = (): string => path.join(global.lx.dataPath, 'soda-cookie.json')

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

const readCookie = (): string => {
  try {
    const raw = JSON.parse(fs.readFileSync(cookieFile(), 'utf8')) as { cookie?: string }
    return typeof raw.cookie === 'string' ? raw.cookie : ''
  } catch { return '' }
}

/** 当前已保存的 Cookie 原文；未登录返回空串 */
export const getSodaCookie = (): string => readCookie()

/** 保存 Cookie（原子写 + 0600）；空串等于清除 */
export const saveSodaCookie = (cookie: string): void => {
  const c = String(cookie ?? '').trim()
  const file = cookieFile()
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ cookie: c, updatedAt: Date.now() }, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
  try { fs.chmodSync(file, 0o600) } catch { /* ignore */ }
}

export const clearSodaCookie = (): void => {
  try { fs.unlinkSync(cookieFile()) } catch { /* ignore */ }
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
export const verifySodaCookie = async (cookie?: string): Promise<SodaVerifyResult> => {
  const c = String(cookie ?? readCookie()).trim()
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
let lastVerified: SodaAuthStatus['verified'] = null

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
let vipState: { cookie: string; isVip: boolean; checkedAt: number } | null = null
let vipProbing = false

/** 同步读取当前会员有效性（供搜索/列表 keepVip 使用） */
export const vipActive = (): boolean => {
  const cookie = readCookie()
  if (!cookie) return false
  if (!vipState) return true
  if (vipState.cookie !== cookie) return true
  return vipState.isVip
}

/**
 * 异步探测会员有效性并刷新缓存（TTL 内跳过、并发去重）。
 * 触发方无需 await；失败不抛错、不误隐藏。返回探测后的缓存快照供测试/后台断言。
 */
export const probeSodaVip = async (): Promise<{ isVip: boolean; checkedAt: number; probed: boolean }> => {
  const cookie = readCookie()
  if (!cookie) {
    vipState = null
    return { isVip: false, checkedAt: 0, probed: false }
  }
  if (vipProbing) return { isVip: vipActive(), checkedAt: vipState?.checkedAt ?? 0, probed: false }
  if (vipState && vipState.cookie === cookie && Date.now() - vipState.checkedAt < VIP_TTL_MS) {
    return { isVip: vipState.isVip, checkedAt: vipState.checkedAt, probed: false }
  }
  vipProbing = true
  try {
    const r = await verifySodaCookie(cookie)
    if (r.ok) {
      vipState = { cookie, isVip: !!r.isVip, checkedAt: Date.now() }
    } else if (!r.network) {
      // 业务明确拒绝（登录态失效 / 风控）：会员身份不可信 → 隐藏 VIP 曲
      vipState = { cookie, isVip: false, checkedAt: Date.now() }
    }
    // 网络异常：保留上次结论，不误隐藏
  } catch {
    /* 探测异常一律保守保留 */
  } finally {
    vipProbing = false
  }
  return { isVip: vipActive(), checkedAt: vipState?.checkedAt ?? 0, probed: true }
}

export const sodaAuthStatus = (): SodaAuthStatus => ({
  saved: !!readCookie(),
  verified: lastVerified,
  isVip: vipActive(),
  checkedAt: vipState?.checkedAt ?? 0,
})

/** 校验并（成功时）落盘；返回最终状态供 API 回显 */
export const verifyAndSaveSodaCookie = async (cookie: string): Promise<SodaAuthStatus> => {
  const r = await verifySodaCookie(cookie)
  lastVerified = { ...r, checkedAt: Date.now() }
  if (r.ok) {
    saveSodaCookie(cookie)
    accessLog.info(`汽水登录成功：${r.nickname ?? '未知'}${r.isVip ? '（VIP）' : ''}`)
  }
  return sodaAuthStatus()
}
