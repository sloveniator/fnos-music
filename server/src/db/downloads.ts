import fs from 'node:fs'
import path from 'node:path'
import type { DownloadTask } from '@/downloads/queue'
import { getDb, withTransaction } from './index'

const legacyMigration = 'downloads-json-v1'
const statuses = new Set(['pending', 'downloading', 'paused', 'done', 'failed', 'skipped'])
type LegacyTask = Partial<DownloadTask> & Pick<DownloadTask, 'id' | 'userName' | 'source' | 'rid' | 'status'>
const isLegacyTask = (task: any): task is LegacyTask => task != null &&
  ['id', 'userName', 'source', 'rid'].every(key => typeof task[key] === 'string' && task[key] !== '') &&
  statuses.has(task.status)

type TaskRow = { payload: string }
const decode = (row: TaskRow): DownloadTask => JSON.parse(row.payload)

export const storeTask = (task: DownloadTask): void => {
  getDb().prepare(`INSERT INTO download_tasks (id, user_name, source, rid, status, created_at, payload)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status=excluded.status, payload=excluded.payload`)
    .run(task.id, task.userName, task.source, task.rid, task.status, task.createdAt, JSON.stringify(task))
}

export const findTask = (id: string): DownloadTask | undefined => {
  const row = getDb().prepare('SELECT payload FROM download_tasks WHERE id = ?').get(id) as TaskRow | undefined
  return row && decode(row)
}

export const readTasks = (userName?: string): DownloadTask[] => {
  const rows = userName === undefined
    ? getDb().prepare('SELECT payload FROM download_tasks ORDER BY created_at DESC, rowid DESC').all()
    : getDb().prepare('SELECT payload FROM download_tasks WHERE user_name = ? ORDER BY created_at DESC, rowid DESC').all(userName)
  return (rows as TaskRow[]).map(decode)
}

export const activeTaskExists = (user: string, source: string, rid: string): boolean => !!getDb()
  .prepare("SELECT 1 FROM download_tasks WHERE user_name = ? AND source = ? AND rid = ? AND status IN ('pending', 'downloading', 'paused')")
  .get(user, source, rid)

export const deleteTask = (id: string): void => {
  getDb().prepare('DELETE FROM download_tasks WHERE id = ?').run(id)
}

export interface Publication {
  task_id: string
  temp_path: string
  target_path: string
  size: number
  warning: string | null
}

export const savePublication = (p: Publication): void => {
  getDb().prepare(`INSERT INTO download_publications VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(task_id) DO UPDATE SET temp_path=excluded.temp_path, target_path=excluded.target_path,
      size=excluded.size, warning=excluded.warning`)
    .run(p.task_id, p.temp_path, p.target_path, p.size, p.warning)
}

export const getPublication = (id: string): Publication | undefined =>
  getDb().prepare('SELECT * FROM download_publications WHERE task_id = ?').get(id) as Publication | undefined

export const deletePublication = (id: string): void => {
  getDb().prepare('DELETE FROM download_publications WHERE task_id = ?').run(id)
}

// Completed media stays chargeable even after its download history is removed.
export const recordDownloadFile = (userName: string, filePath: string): void => {
  getDb().prepare('INSERT OR IGNORE INTO download_files VALUES (?, ?)').run(userName, filePath)
}

export const downloadFilesFor = (userName: string): string[] =>
  (getDb().prepare('SELECT file_path FROM download_files WHERE user_name = ?').all(userName) as { file_path: string }[])
    .map(row => row.file_path)

let migratedDb: ReturnType<typeof getDb> | undefined
export const importLegacyDownloads = (): void => {
  const db = getDb()
  if (migratedDb === db) return
  withTransaction(() => {
    if (db.prepare('SELECT 1 FROM download_migrations WHERE name = ?').get(legacyMigration)) return
    let text: string | undefined
    try { text = fs.readFileSync(path.join(global.lx.dataPath, 'downloads.json'), 'utf8') }
    catch (err: any) { if (err.code !== 'ENOENT') throw err }
    const rows: unknown = text === undefined ? [] : JSON.parse(text)
    if (!Array.isArray(rows) || !rows.every(isLegacyTask) || new Set(rows.map(t => t.id)).size !== rows.length) {
      throw new Error('downloads.json 包含无效或重复 ID 的下载记录，迁移未提交')
    }
    for (const row of rows.slice().reverse().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
      const task = {
        name: '', singer: '', album: '', duration: 0, pic: '', size: 0, bytes: 0, attempts: 0,
        maxAttempts: 3, retryAt: 0, createdAt: 0, startedAt: 0, finishedAt: 0,
        ...row,
      } as DownloadTask
      if ((task.status === 'pending' || task.status === 'downloading') && activeTaskExists(task.userName, task.source, task.rid)) {
        task.status = 'skipped'
        task.finishedAt = Date.now()
        task.error = '迁移时发现同一曲目已有活跃下载'
      }
      storeTask(task)
      if (task.status === 'done' && typeof task.filePath === 'string' && path.isAbsolute(task.filePath)) {
        recordDownloadFile(task.userName, task.filePath)
      }
    }
    db.prepare('INSERT INTO download_migrations VALUES (?)').run(legacyMigration)
  })
  migratedDb = db
}
