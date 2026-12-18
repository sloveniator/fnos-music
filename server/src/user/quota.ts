// ---------------------------------------------------------------------------
// 用户网盘容量计算
//
//  容量策略：
//    - 起始（注册当年）：1 GB
//    - 每满一年 +2 GB（按 registrationYear 相对当前年份计算）
//    - 上限 10 GB
//    - 管理员可用 maxGb 手工覆盖（写入 users.json）
//
//  扫描目标：
//    - dataPath/library/<user>/**  （下载目录）
//    - SQLite 租户索引中仍存在且获授权的曲库文件
//    - 两处引用同一实际路径时，仅计量一次
//
//  返回：
//    { limitGb, effectiveGb, usedBytes, remainingBytes, note }
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { findRegisteredUser } from './register'
import { getTenantQuotaPaths } from '@/library/tenant'
import { usedReserved } from '@/db/reservation'
import { downloadFilesFor } from '@/db/downloads'

export interface QuotaInfo {
  limitGb: number         // 上限 10
  effectiveGb: number     // 依据规则算出的可容量（含 maxGb 覆盖）
  usedBytes: number
  remainingBytes: number
  note: string            // 说明文字，如 "第 3 年 / 上限 10GB / 已用 1.2GB"
}

const GB = 1024 * 1024 * 1024
const CAP_GB = 10
const BASE_GB = 1
const INCREMENT_GB = 2

export const QUOTA_RULE = {
  baseGb: BASE_GB,
  incrementGb: INCREMENT_GB,
  capGb: CAP_GB,
} as const

/** 计算某个用户的有效容量（GB） */
export const computeEffectiveGb = (
  registrationYear: number,
  maxGb: number | undefined,
  currentYear: number = new Date().getFullYear(),
): number => {
  if (maxGb !== undefined && maxGb > 0) {
    return Math.min(CAP_GB, maxGb)
  }
  const years = Math.max(0, currentYear - registrationYear)
  const gb = BASE_GB + years * INCREMENT_GB
  return Math.min(CAP_GB, gb)
}

/** 遍历下载目录，不进入符号链接目录或统计临时文件。 */
const visitDownloadFiles = (root: string, visit: (file: string) => void): void => {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(root, { withFileTypes: true }) }
  catch { return }
  for (const ent of entries) {
    const full = path.join(root, ent.name)
    if (ent.isDirectory()) visitDownloadFiles(full, visit)
    else if (ent.isFile()) visit(full)
  }
}

/** 磁盘上已落盘的真实用量（不含预占）。供容量预占事务单独读取。 */
export const getDiskUsedBytes = (userName: string): number => {
  const seen = new Set<string>()
  let total = 0
  const addFile = (file: string): void => {
    if (!path.isAbsolute(file)) return
    try {
      const real = fs.realpathSync.native(file)
      const name = path.basename(real)
      if (seen.has(real) || /\.part$/i.test(name) || (name.startsWith('.') && name !== '.gitkeep')) return
      const stat = fs.statSync(real)
      if (!stat.isFile()) return
      seen.add(real)
      total += stat.size
    } catch { /* 下载清理或重扫期间，文件可能已经不存在 */ }
  }

  visitDownloadFiles(path.join(global.lx.dataPath, 'library', userName), addFile)
  for (const file of getTenantQuotaPaths(userName)) addFile(file)
  for (const file of downloadFilesFor(userName)) addFile(file)
  return total
}

/** 主入口：获取用户配额信息 */
export const getQuota = (userName: string): QuotaInfo => {
  const reg = findRegisteredUser(userName)
  // 未注册用户（config.js 内置用户）也给出默认配额，避免前端拿到 undefined
  const effectiveGb = reg
    ? computeEffectiveGb(reg.registrationYear, reg.maxGb)
    : BASE_GB
  const limitGb = CAP_GB

  // 真实落盘用量 + 已入队但未落盘的预占，二者共同决定剩余空间，避免并发超额。
  const usedBytes = getDiskUsedBytes(userName) + usedReserved(userName)
  const remainingBytes = Math.max(0, effectiveGb * GB - usedBytes)

  const note = reg
    ? `第 ${new Date().getFullYear() - reg.registrationYear + 1} 年 / 上限 ${limitGb}GB / 当前配额 ${effectiveGb}GB / 已用 ${(usedBytes / GB).toFixed(2)}GB`
    : `内置用户 / 配额 ${effectiveGb}GB / 已用 ${(usedBytes / GB).toFixed(2)}GB`

  return { limitGb, effectiveGb, usedBytes, remainingBytes, note }
}

/** 供下载入队前使用的快捷判断：是否可以再放入 maxSizeBytes 的文件 */
export const canAcceptBytes = (userName: string, maxSizeBytes: number): boolean => {
  const q = getQuota(userName)
  return q.remainingBytes >= maxSizeBytes
}
