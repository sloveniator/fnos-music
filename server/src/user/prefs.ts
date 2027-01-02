import fs from 'node:fs'
import path from 'node:path'
import { getUserDirname } from './data'

/**
 * 账号级偏好（第三十四轮入场流程）：目前只存「音乐风格」多选。
 *
 * 存储：per-user JSON 文件 <userPath>/<getUserDirname(userName)>/prefs.json，
 * 与 user/data.ts 的用户目录口径一致，账号之间互不串。
 * 语义三态（前端入场流程靠它区分）：
 *   - null  = 从未选过（文件不存在 / 无 styles 字段）→ 登录后弹全屏多选；
 *   - []    = 主动跳过（也算 chosen，不再弹）；
 *   - [...] = 已选风格（白名单内、去重）。
 */

/** 风格白名单（14，第三十八轮只留常见曲风）：前端胶囊与服务端校验共用这一份口径 */
export const STYLE_WHITELIST = [
  '流行', '摇滚', '民谣', '电子', '嘻哈', '爵士',
  '古典', '国风', '粤语', '欧美', '日韩', '轻音乐',
  'R&B', '金属',
] as const

/** 第三十七轮曾上架、第三十八轮下架的抽象标签：旧偏好含它们时静默过滤、不报错 */
export const LEGACY_STYLES = ['乡村', '蓝调', '新世纪', '影视原声', '儿歌', '戏曲'] as const

export type StylePref = typeof STYLE_WHITELIST[number]

const STYLE_SET = new Set<string>(STYLE_WHITELIST)

/** 只保留白名单内字符串、去重，保持传入顺序 */
export const sanitizeStyles = (input: unknown): string[] => {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const x of input) {
    if (typeof x == 'string' && STYLE_SET.has(x) && !out.includes(x)) out.push(x)
  }
  return out
}

/** 输入里是否有白名单外的项（API 层据此回 400，而不是静默吞掉） */
const LEGACY_SET = new Set<string>(LEGACY_STYLES)
export const hasInvalidStyle = (input: unknown): boolean =>
  !Array.isArray(input) || input.some(x => typeof x != 'string' || (!STYLE_SET.has(x) && !LEGACY_SET.has(x)))

const prefsFilePath = (userName: string): string =>
  path.join(global.lx.userPath, getUserDirname(userName), 'prefs.json')

/**
 * 读风格偏好：null = 未选过；[] = 跳过；[...] = 已选。
 * 文件损坏/字段异常按「未选过」处理（宁可再问一次，不拿脏数据喂推荐）。
 */
export const getStylePrefs = (userName: string): string[] | null => {
  try {
    const raw = fs.readFileSync(prefsFilePath(userName), 'utf8')
    const data = JSON.parse(raw)
    if (!data || !Array.isArray(data.styles)) return null
    return sanitizeStyles(data.styles)
  } catch {
    return null
  }
}

/** 保存风格偏好（空数组 = 跳过，同样落盘算 chosen）。返回落盘后的数组。 */
export const saveStylePrefs = (userName: string, styles: unknown): string[] => {
  const clean = sanitizeStyles(styles)
  const file = prefsFilePath(userName)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // 先写临时文件再改名：写一半崩掉不会留下半截 JSON 把偏好打回「未选过」
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ styles: clean, updatedAt: Date.now() }), 'utf8')
  fs.renameSync(tmp, file)
  return clean
}
