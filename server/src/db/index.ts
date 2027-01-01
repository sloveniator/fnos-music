// ---------------------------------------------------------------------------
// SQLite 事务基础设施（第二阶段 A1）
//   - 使用 Node 内置 node:sqlite，零原生依赖，符合保留单体架构的目标
//   - WAL + synchronous=FULL：已提交事务在断电后不丢失
//   - 所有模块共享一个数据库单例，路径 <dataPath>/gusi.db
// 说明：node:sqlite 自 Node 22.5 可用。fnOS 上服务端使用随包分发的捆绑 Node
// （见 README，目标 v22.24.0）；系统 Node 16 不参与运行。低于 22.5 时明确报错，
// 不静默降级到非事务存储，避免「以为有事务保证、实际没有」的假象。
// ---------------------------------------------------------------------------

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const MIN_MAJOR = 22
const MIN_MINOR = 5

let instance: DatabaseSync | null = null
let transactionDepth = 0

/** 当前是否处于 withTransaction 事务内（供可能被事务内调用的迁移函数判断）。 */
export const isInTransaction = (): boolean => transactionDepth > 0

/** 启动时校验运行时是否支持 node:sqlite；不允许静默降级。 */
export const assertSqliteAvailable = (): void => {
  const [major, minor] = process.versions.node.split('.').map(n => parseInt(n, 10))
  if (major < MIN_MAJOR || (major === MIN_MAJOR && (minor ?? 0) < MIN_MINOR)) {
    throw new Error(
      `SQLite 事务需要 Node >= ${MIN_MAJOR}.${MIN_MINOR}.0，当前为 ${process.version}；` +
      '若使用捆绑运行时，请按 README 重新下载 node-v22.24.0 tarball 并重装；' +
      '若回退到了系统 node，请改用捆绑运行时或升级系统 Node。'
    )
  }
}

const migrate = (db: DatabaseSync): void => {
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = FULL')
  db.exec('PRAGMA busy_timeout = 5000')
  db.exec(`
    CREATE TABLE IF NOT EXISTS reservations (
      task_id TEXT PRIMARY KEY,
      user_name TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reservations_user ON reservations(user_name);
    CREATE TABLE IF NOT EXISTS download_migrations (
      name TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS download_tasks (
      id TEXT PRIMARY KEY,
      user_name TEXT NOT NULL,
      source TEXT NOT NULL,
      rid TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'downloading', 'done', 'failed', 'skipped')),
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_download_tasks_user ON download_tasks(user_name, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_download_tasks_active ON download_tasks(user_name, source, rid)
      WHERE status IN ('pending', 'downloading');
    CREATE TABLE IF NOT EXISTS download_publications (
      task_id TEXT PRIMARY KEY,
      temp_path TEXT NOT NULL,
      target_path TEXT NOT NULL,
      size INTEGER NOT NULL,
      warning TEXT
    );
    CREATE TABLE IF NOT EXISTS download_files (
      user_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      PRIMARY KEY (user_name, file_path)
    );
    CREATE TABLE IF NOT EXISTS tenant_libraries (
      user_name TEXT PRIMARY KEY NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0,
      scanned_at INTEGER NOT NULL DEFAULT 0,
      settings TEXT NOT NULL DEFAULT '{"dirs":[]}',
      tracks TEXT NOT NULL DEFAULT '[]'
    );
    -- A4：歌单/收藏当前状态的原子权威。每用户一行；快照内容文件是内容寻址的
    -- 不可变投影（协议拉取用），latest_key 指向已落盘的 snapshot_<md5>。
    CREATE TABLE IF NOT EXISTS user_list_state (
      user_name TEXT PRIMARY KEY NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0,
      latest_key TEXT,
      list_data TEXT NOT NULL DEFAULT '{"defaultList":[],"loveList":[],"userList":[]}',
      snapshots TEXT NOT NULL DEFAULT '[]',
      clients TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    -- A4：账户原子权威。name 主键 + email 唯一（老化用例外跳过空邮箱）。
    CREATE TABLE IF NOT EXISTS accounts (
      name TEXT PRIMARY KEY NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      registration_year INTEGER NOT NULL,
      max_gb REAL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_email ON accounts(email) WHERE email <> '';
    -- 一次性导入标记：旧 JSON 只读导入一次后不再复活已删内容。
    CREATE TABLE IF NOT EXISTS a4_migrations (
      name TEXT PRIMARY KEY
    );
    -- 第三阶段 B1：人工确认的元数据字段（每曲目一行，按锁定字段覆盖解析值）。
    -- 以本表为权威，重扫不覆盖；尽力写回 mp3 ID3（非 mp3 仅索引生效）。
    CREATE TABLE IF NOT EXISTS track_meta_overrides (
      user_name TEXT NOT NULL,
      track_id TEXT NOT NULL,
      fields TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_name, track_id)
    );
    -- 第三阶段 C1：行为事件流水。event_type ∈ play|progress|complete|skip|recommend_play|recommend_love。
    -- recommend_flag 标记该曲是否来自推荐（用于推荐收藏率）；position/duration 为毫秒。
    CREATE TABLE IF NOT EXISTS listen_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_name TEXT NOT NULL,
      track_key TEXT NOT NULL,
      event_type TEXT NOT NULL,
      position_ms INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      recommend_flag INTEGER NOT NULL DEFAULT 0,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_listen_events_user_at ON listen_events(user_name, at);
    -- 第三十四轮追加：忘记密码重置 token（只存 SHA-256 哈希，30 分钟时效、一次性）。
    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY NOT NULL,
      user_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_name);
  `)
}

/** 获取共享数据库单例（懒加载，便于测试中设置 global.lx.dataPath）。 */
export const getDb = (): DatabaseSync => {
  if (instance) return instance
  assertSqliteAvailable()
  const dataPath = global.lx?.dataPath
  if (!dataPath) throw new Error('dataPath 未初始化，无法打开 SQLite')
  fs.mkdirSync(dataPath, { recursive: true })
  const dbPath = path.join(dataPath, 'gusi.db')
  const db = new DatabaseSync(dbPath)
  migrate(db)
  instance = db
  return db
}

/** 关闭数据库（仅进程退出/测试清理时调用）。 */
export const closeDb = (): void => {
  if (!instance) return
  try { instance.close() } catch { /* ignore */ }
  instance = null
}

/**
 * 立即事务：BEGIN IMMEDIATE 抢占写锁，保证「检查 + 预留」在并发下原子执行。
 * 回调内只能做同步的数据库操作；抛错时回滚。
 */
export const withTransaction = <T>(fn: () => T): T => {
  const db = getDb()
  // 重入：已在事务内时直接执行回调，不嵌套 BEGIN IMMEDIATE（SQLite 不支持嵌套事务）。
  // 外层事务提交时一并提交这里的写入；若这里抛错，错误会冒泡到外层触发回滚。
  if (transactionDepth > 0) {
    transactionDepth++
    try { return fn() } finally { transactionDepth-- }
  }
  db.exec('BEGIN IMMEDIATE')
  transactionDepth = 1
  try {
    const result = fn()
    db.exec('COMMIT')
    transactionDepth = 0
    return result
  } catch (err) {
    try { db.exec('ROLLBACK') } catch { /* 事务可能已回滚 */ }
    transactionDepth = 0
    throw err
  }
}
