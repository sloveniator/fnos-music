// ---------------------------------------------------------------------------
// 运行时注册用户（网页端自助注册 / 无预置用户时首个用户注册）
//   - 密码用 node:crypto.scrypt 加盐哈希（N=16384, r=8, p=1, keylen=64）
//   - A4：账户权威已迁入 SQLite（见 db/accounts.ts）；旧 users.json 一次性只读
//     导入后原件保留。所有 read-modify-write 在 SQLite 事务内完成，消除
//     「readAll -> await scrypt -> writeAll(旧快照)」跨 await 的覆盖竞态。
//   - 与 config.js 预置用户并存：login 先查 config，未命中再查此表
//   - 注册默认开放（首个用户注册即可用）；需要关闭时设 GS_REGISTER_DISABLED=1
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { saveTenantSettings, safeUserName } from '@/library/tenant'
import {
  type RegisteredUser,
  listAccounts, findAccount, countAccounts,
  emailTaken as dbEmailTaken, insertAccount, findAccountByEmail, updateAccountEmail,
  updateAccountMaxGb as dbUpdateAccountMaxGb,
  updateAccountPassword, removeAccount as dbRemoveAccount,
} from '@/db/accounts'

export type { RegisteredUser } from '@/db/accounts'

const SCRYPT_PARAMS = { cost: 16384, blockSize: 8, parallelization: 1, keylen: 64 } as const

export const hashPassword = (password: string, salt: string): Promise<string> => new Promise((resolve, reject) => {
  crypto.scrypt(password, salt, SCRYPT_PARAMS.keylen, SCRYPT_PARAMS, (err, key) => {
    if (err) return reject(err)
    resolve(key.toString('hex'))
  })
})

export const verifyPassword = async (password: string, salt: string, hash: string): Promise<boolean> => {
  const got = await hashPassword(password, salt)
  // 使用 timingSafeEqual 防时序攻击
  const a = Buffer.from(got, 'hex')
  const b = Buffer.from(hash, 'hex')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export const listRegisteredUsers = (): RegisteredUser[] => listAccounts()

export const findRegisteredUser = (name: string): RegisteredUser | undefined => findAccount(name)

export const countRegisteredUsers = (): number => countAccounts()

/**
 * 注册模式是否开放。
 * 默认**一直开放**（自助注册：账号 + 密码 + 邮箱，注册后自动登录、各自独立曲库与配额）；
 * 想关掉就设环境变量 GS_REGISTER_DISABLED=1 / true / yes（NAS 只给自己用时可关）。
 */
export const isRegisterOpen = (): boolean => {
  const off = String(process.env.GS_REGISTER_DISABLED ?? '').trim().toLowerCase()
  return !(off === '1' || off === 'true' || off === 'yes' || off === 'on')
}

const NAME_RE = /^[A-Za-z0-9_]{1,32}$/
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

// 注册速率限制：每 IP 3 次失败封禁 15 分钟
const REG_FAIL_LIMIT = 3
const REG_FAIL_WINDOW = 15 * 60 * 1000
const regFails = new Map<string, { count: number, first: number }>()

export const regBlocked = (ip: string): boolean => {
  const rec = regFails.get(ip)
  if (!rec) return false
  if (Date.now() - rec.first > REG_FAIL_WINDOW) {
    regFails.delete(ip)
    return false
  }
  return rec.count >= REG_FAIL_LIMIT
}

export const regFail = (ip: string): void => {
  const rec = regFails.get(ip)
  if (!rec || Date.now() - rec.first > REG_FAIL_WINDOW) {
    regFails.set(ip, { count: 1, first: Date.now() })
    return
  }
  rec.count++
}

export const regSuccess = (ip: string): void => {
  regFails.delete(ip)
}

/** 邮箱是否已被别的账号占用（老数据可能没邮箱，跳过） */
export const emailTaken = (email: string, exceptName = ''): boolean => dbEmailTaken(email, exceptName)

export const registerUser = async (
  name: string,
  password: string,
  email = '',
): Promise<{ ok: true, user: RegisteredUser } | { ok: false, reason: string }> => {
  // 只在开放模式允许
  if (!isRegisterOpen()) return { ok: false, reason: '注册模式已关闭' }
  // 校验
  if (!NAME_RE.test(name)) return { ok: false, reason: '用户名需为 1-32 位字母、数字或下划线' }
  // 密码规范：只要求 6 位以上（上限 128 位仅为哈希/传输的工程边界），不强制大小写/数字/符号组合
  if (password.length < 6 || password.length > 128) return { ok: false, reason: '密码需 6-128 位' }
  email = email.trim()
  // 第三十四轮追加：邮箱改可选填（填了用于找回密码；没填的之后在设置里补绑）
  if (email && (email.length > 128 || !EMAIL_RE.test(email))) return { ok: false, reason: '邮箱格式不正确' }
  // 与 config 用户/已注册用户冲突
  const cfgUsers = global.lx.config.users || []
  if (cfgUsers.some(u => u.name === name)) return { ok: false, reason: '用户名已被占用' }
  if (findRegisteredUser(name)) return { ok: false, reason: '用户名已被占用' }
  if (email && emailTaken(email)) return { ok: false, reason: '该邮箱已被注册' }

  const salt = crypto.randomBytes(16).toString('hex')
  const passwordHash = await hashPassword(password, salt)
  const now = Date.now()
  const user: RegisteredUser = {
    name,
    passwordHash,
    salt,
    email,
    createdAt: now,
    registrationYear: new Date(now).getFullYear(),
  }

  // 原子插入：name 主键与 email 唯一索引在事务内保证并发查重与写入一致
  if (!insertAccount(user)) return { ok: false, reason: '用户名或邮箱已被占用' }

  // 预创建用户数据目录
  try {
    fs.mkdirSync(path.join(global.lx.dataPath, 'libraries', safeUserName(name)), { recursive: true, mode: 0o700 })
    fs.mkdirSync(path.join(global.lx.dataPath, 'library', name), { recursive: true, mode: 0o700 })
  } catch { /* ignore */ }

  // 开箱即用：把专属下载目录登记为该用户的曲库扫描目录。
  //   不登记的话「下载到云盘」只会落盘（配额照算），文件永远进不了索引 ——
  //   网页端曲库为空、听不了、也管不了，而且此前网页端与后台都没有配这个目录的入口。
  try {
    saveTenantSettings(name, { dirs: [path.join(global.lx.dataPath, 'library', name)] })
  } catch { /* ignore: 目录配置失败不影响注册本身，后台仍可补配 */ }

  return { ok: true, user }
}

export const updateUserMaxGb = (name: string, maxGb: number | undefined): RegisteredUser | undefined =>
  dbUpdateAccountMaxGb(name, maxGb)

/** 管理后台重置已注册用户的密码（重新加盐哈希，明文不落盘）。
 *  先算哈希再按 name 单条 UPDATE，不再整表覆盖：并发删号后 UPDATE 影响 0 行即返回 false，
 *  不会让被删账号复活（A4 账户根因修复）。 */
export const setRegisteredPassword = async (name: string, password: string): Promise<boolean> => {
  if (!findRegisteredUser(name)) return false
  const salt = crypto.randomBytes(16).toString('hex')
  const passwordHash = await hashPassword(password, salt)
  return updateAccountPassword(name, passwordHash, salt)
}

export const removeRegisteredUser = (name: string): boolean => dbRemoveAccount(name)

/** 按邮箱找账号（忘记密码申请时用；大小写不敏感） */
export const findUserByEmail = (email: string): RegisteredUser | undefined =>
  findAccountByEmail(String(email ?? '').trim())

/** 设置页绑定/更换邮箱：格式与唯一性校验后落库。 */
export const bindUserEmail = (
  name: string,
  email: string,
): { ok: true, email: string } | { ok: false, reason: string } => {
  email = String(email ?? '').trim()
  if (!findRegisteredUser(name)) return { ok: false, reason: '内置账号不支持绑定邮箱' }
  if (!email || email.length > 128 || !EMAIL_RE.test(email)) return { ok: false, reason: '邮箱格式不正确' }
  if (emailTaken(email, name)) return { ok: false, reason: '该邮箱已被其他账号使用' }
  if (!updateAccountEmail(name, email)) return { ok: false, reason: '该邮箱已被其他账号使用' }
  return { ok: true, email }
}
