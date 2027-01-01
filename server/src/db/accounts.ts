// ---------------------------------------------------------------------------
// A4：账户原子权威（SQLite）
//   - 旧 users.json 一次性只读导入；原件保留，不删除、不改写。
//   - 所有 read-modify-write 在同一 SQLite 事务内完成，消除 register.ts 中
//     「readAll -> await scrypt -> writeAll(旧快照)」跨 await 的覆盖竞态。
//   - 对外形状与 user/register.ts 的 RegisteredUser 完全一致，API 不变。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { getDb, withTransaction } from './index'

export interface RegisteredUser {
  name: string
  passwordHash: string
  salt: string
  email?: string
  createdAt: number
  registrationYear: number
  maxGb?: number
}

const FILE = (): string => path.join(global.lx.dataPath, 'users.json')
const MIGRATION = 'accounts_v1'

type AccountRow = {
  name: string
  password_hash: string
  salt: string
  email: string
  created_at: number
  registration_year: number
  max_gb: number | null
}

const toUser = (row: AccountRow): RegisteredUser => {
  const user: RegisteredUser = {
    name: row.name,
    passwordHash: row.password_hash,
    salt: row.salt,
    createdAt: row.created_at,
    registrationYear: row.registration_year,
  }
  if (row.email) user.email = row.email
  if (row.max_gb !== null) user.maxGb = row.max_gb
  return user
}

/**
 * 旧 users.json 读取：兼容历史/测试中的残缺行（旧版 register.ts 的 readAll 很宽容，
 * 只有 name 的行也算有效账户）。仅当整份文件结构非法时才停止迁移，等人工修复。
 * 缺字段用安全默认值补齐，避免账户丢失或迁移中止。
 */
const parseLegacy = (text: string): RegisteredUser[] => {
  const j = JSON.parse(text)
  if (!j || !Array.isArray(j.users)) throw new Error('users.json 结构非法，账户迁移中止')
  return j.users
    .filter((u: any) => u && typeof u.name === 'string' && u.name !== '')
    .map((u: any): RegisteredUser => ({
      name: u.name,
      passwordHash: typeof u.passwordHash === 'string' ? u.passwordHash : '',
      salt: typeof u.salt === 'string' ? u.salt : '',
      email: typeof u.email === 'string' ? u.email : undefined,
      createdAt: Number.isSafeInteger(u.createdAt) ? u.createdAt : 0,
      registrationYear: Number.isSafeInteger(u.registrationYear) ? u.registrationYear : new Date().getFullYear(),
      ...(typeof u.maxGb === 'number' ? { maxGb: u.maxGb } : {}),
    }))
}

/** 一次性导入旧 users.json；已导入或导入失败都不重复写。必须在事务外先读文件。 */
export const ensureAccountsMigrated = (): void => {
  const db = getDb()
  const done = db.prepare('SELECT name FROM a4_migrations WHERE name = ?').get(MIGRATION)
  if (done) return

  let legacy: RegisteredUser[] = []
  if (fs.existsSync(FILE())) {
    legacy = parseLegacy(fs.readFileSync(FILE(), 'utf8'))
  }

  withTransaction(() => {
    // 事务内再检一次，避免两个进程/调用同时导入
    if (db.prepare('SELECT name FROM a4_migrations WHERE name = ?').get(MIGRATION)) return
    const insert = db.prepare(`INSERT OR IGNORE INTO accounts
      (name, password_hash, salt, email, created_at, registration_year, max_gb)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const u of legacy) {
      insert.run(u.name, u.passwordHash, u.salt, u.email ?? '', u.createdAt, u.registrationYear, u.maxGb ?? null)
    }
    db.prepare('INSERT INTO a4_migrations (name) VALUES (?)').run(MIGRATION)
  })
}

export const listAccounts = (): RegisteredUser[] => {
  ensureAccountsMigrated()
  const rows = getDb().prepare('SELECT * FROM accounts ORDER BY created_at ASC').all() as AccountRow[]
  return rows.map(toUser)
}

export const findAccount = (name: string): RegisteredUser | undefined => {
  ensureAccountsMigrated()
  const row = getDb().prepare('SELECT * FROM accounts WHERE name = ?').get(name) as AccountRow | undefined
  return row ? toUser(row) : undefined
}

export const countAccounts = (): number => {
  ensureAccountsMigrated()
  const row = getDb().prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }
  return row.n
}

export const emailTaken = (email: string, exceptName = ''): boolean => {
  ensureAccountsMigrated()
  if (!email) return false
  const row = getDb().prepare('SELECT name FROM accounts WHERE lower(email) = lower(?) AND name <> ?').get(email, exceptName)
  return !!row
}

/** 原子插入；唯一约束（name 主键 / email 索引）由数据库保证并发安全。 */
export const insertAccount = (user: RegisteredUser): boolean => {
  ensureAccountsMigrated()
  try {
    withTransaction(() => {
      getDb().prepare(`INSERT INTO accounts
        (name, password_hash, salt, email, created_at, registration_year, max_gb)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
        user.name, user.passwordHash, user.salt, user.email ?? '', user.createdAt,
        user.registrationYear, user.maxGb ?? null,
      )
    })
    return true
  } catch {
    return false
  }
}

export const updateAccountPassword = (name: string, passwordHash: string, salt: string): boolean => {
  ensureAccountsMigrated()
  return withTransaction(() => {
    const info = getDb().prepare('UPDATE accounts SET password_hash = ?, salt = ? WHERE name = ?').run(passwordHash, salt, name)
    return info.changes > 0
  })
}

export const updateAccountMaxGb = (name: string, maxGb: number | undefined): RegisteredUser | undefined => {
  ensureAccountsMigrated()
  return withTransaction(() => {
    const info = getDb().prepare('UPDATE accounts SET max_gb = ? WHERE name = ?').run(maxGb ?? null, name)
    if (info.changes === 0) return undefined
    return findAccount(name)
  })
}

export const removeAccount = (name: string): boolean => {
  ensureAccountsMigrated()
  return withTransaction(() => {
    const info = getDb().prepare('DELETE FROM accounts WHERE name = ?').run(name)
    return info.changes > 0
  })
}

export const findAccountByEmail = (email: string): RegisteredUser | undefined => {
  ensureAccountsMigrated()
  if (!email) return undefined
  const row = getDb().prepare('SELECT * FROM accounts WHERE lower(email) = lower(?)').get(email) as AccountRow | undefined
  return row ? toUser(row) : undefined
}

/** 绑定/更换邮箱（设置页补绑）。唯一索引冲突（邮箱已被别人用）返回 false。 */
export const updateAccountEmail = (name: string, email: string): boolean => {
  ensureAccountsMigrated()
  try {
    return withTransaction(() => {
      const info = getDb().prepare('UPDATE accounts SET email = ? WHERE name = ?').run(email, name)
      return info.changes > 0
    })
  } catch {
    return false
  }
}
