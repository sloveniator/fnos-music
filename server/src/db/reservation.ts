// ---------------------------------------------------------------------------
// 下载容量预占（第二阶段 A1）
//   问题：入队时「检查剩余配额」与「任务实际落盘」之间有时间差，并发请求会
//   同时看到同一份剩余空间而全部通过，导致超额。
//   方案：把预估容量以「预占」形式持久化到 SQLite，检查与预占在同一事务内完成。
//   预占不是计量：真实用量仍由 quota 按磁盘文件计算（quota 会叠加有效预占）。
//   任务终结（done/failed/skipped/删除）后释放预占；重启时清理孤儿预占。
// ---------------------------------------------------------------------------

import { getDb, withTransaction } from './index'

export interface ReserveResult {
  ok: boolean
  reason?: string
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** 某用户当前所有有效预占字节数。 */
export const usedReserved = (userName: string): number => {
  const row = getDb().prepare('SELECT COALESCE(SUM(bytes), 0) AS total FROM reservations WHERE user_name = ?').get(userName) as { total?: unknown } | undefined
  return num(row?.total)
}

/** 某任务是否持有预占。 */
export const hasReservation = (taskId: string): boolean =>
  !!getDb().prepare('SELECT 1 FROM reservations WHERE task_id = ?').get(taskId)

/** 底层插入预占（不做配额判断）。供测试注入或内部事务调用。 */
export const reserveBytes = (taskId: string, userName: string, bytes: number): void => {
  getDb().prepare('INSERT OR REPLACE INTO reservations (task_id, user_name, bytes, created_at) VALUES (?, ?, ?, ?)')
    .run(taskId, userName, Math.max(0, Math.floor(bytes)), Date.now())
}

/**
 * 事务性预占：在同一原子操作内检查「磁盘真实用量 + 已有预占 + 本次预估」是否
 * 超过配额上限，通过则插入预占。重复 taskId（幂等重试）视为已预占、直接成功。
 * @param diskUsedBytes 磁盘上已落盘的真实用量（由 quota 提供）
 * @param effectiveBytes 该用户当前配额上限字节数
 */
export const reservedBytesForTask = (taskId: string): number => {
  const row = getDb().prepare('SELECT bytes FROM reservations WHERE task_id = ?').get(taskId)
  return num(row?.bytes)
}

/** 由调用者持有写事务。更新额度时从合计中扣除该任务原有的预占。 */
export const setReservationWithinTransaction = (
  taskId: string,
  userName: string,
  bytes: number,
  diskUsedBytes: number,
  effectiveBytes: number,
): ReserveResult => {
  const reserved = usedReserved(userName) - reservedBytesForTask(taskId)
  const estimate = Math.max(0, Math.floor(bytes))
  if (!Number.isSafeInteger(estimate) || diskUsedBytes + reserved + estimate > effectiveBytes) {
    return { ok: false, reason: '网盘容量不足（含正在下载的任务）' }
  }
  reserveBytes(taskId, userName, estimate)
  return { ok: true }
}

export const deleteReservationWithinTransaction = (taskId: string): boolean =>
  getDb().prepare('DELETE FROM reservations WHERE task_id = ?').run(taskId).changes > 0

/** 释放某任务的预占；返回是否确实删掉了一条。 */
export const releaseReservation = (taskId: string): boolean =>
  withTransaction(() => deleteReservationWithinTransaction(taskId))

/**
 * 重启后清理孤儿预占：只保留 activeTaskIds 中仍存在的任务。
 * 返回清理条数。传空集合表示无活跃任务。
 */
export const reconcile = (activeTaskIds: Set<string>): number => withTransaction(() => {
  const rows = getDb().prepare('SELECT task_id FROM reservations').all() as Array<{ task_id: string }>
  let removed = 0
  const stmt = getDb().prepare('DELETE FROM reservations WHERE task_id = ?')
  for (const row of rows) {
    if (!activeTaskIds.has(row.task_id)) removed += Number(stmt.run(row.task_id).changes)
  }
  return removed
})

/** 调试/测试：列出仍在预占的任务 id。 */
export const listReservationIds = (): string[] =>
  (getDb().prepare('SELECT task_id FROM reservations').all() as Array<{ task_id: string }>).map(r => r.task_id)
