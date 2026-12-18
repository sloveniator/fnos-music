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
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try { db.exec('ROLLBACK') } catch { /* 事务可能已回滚 */ }
    throw err
  }
}
