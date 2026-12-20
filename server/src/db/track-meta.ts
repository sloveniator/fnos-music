// ---------------------------------------------------------------------------
// 第三阶段 B1：人工确认的元数据锁定（SQLite 权威）
//   - 每用户每曲目一行，fields 为被锁定的字段子集（name/singer/album/year/trackNum）。
//   - 重扫合并时，锁定字段覆盖路径/标签解析值 → 「重扫不覆盖人工确认值」成立。
//   - 写回 mp3 ID3 是尽力而为（见 library/metadata.ts），本表始终是权威。
//   - 纯 SQLite 读写，无文件路径依赖，便于隔离回归。
// ---------------------------------------------------------------------------
import { getDb, withTransaction } from './index'

export const LOCKABLE_FIELDS = ['name', 'singer', 'album', 'year', 'trackNum'] as const
export type LockableField = typeof LOCKABLE_FIELDS[number]

/** 可锁定的元数据值；字段均为可选，只存用户显式确认过的字段。 */
export type MetaOverride = {
  name?: string
  singer?: string
  album?: string
  year?: string | null
  trackNum?: number | null
}

type Row = { fields: string, updated_at: number }

const isField = (k: string): k is LockableField => (LOCKABLE_FIELDS as readonly string[]).includes(k)

const normalize = (raw: unknown): MetaOverride => {
  const out: MetaOverride = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isField(k)) continue
    if (k === 'trackNum') {
      out.trackNum = typeof v === 'number' && Number.isFinite(v) ? v : (v == null ? null : out.trackNum)
    } else if (k === 'year') {
      out.year = v == null ? null : String(v).substring(0, 40)
    } else {
      if (typeof v === 'string') out[k] = v.substring(0, 500)
    }
  }
  return out
}

/** 合并式写入：只更新本次显式传入的字段，其余锁定字段保留。 */
export const setOverride = (userName: string, trackId: string, patch: MetaOverride): MetaOverride => withTransaction(() => {
  const db = getDb()
  const row = db.prepare('SELECT fields FROM track_meta_overrides WHERE user_name = ? AND track_id = ?').get(userName, trackId) as Pick<Row, 'fields'> | undefined
  const prev = row ? normalize(JSON.parse(row.fields)) : {}
  const next = { ...prev, ...normalize(patch) }
  db.prepare(`INSERT INTO track_meta_overrides (user_name, track_id, fields, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_name, track_id) DO UPDATE SET fields = excluded.fields, updated_at = excluded.updated_at`).run(
    userName, trackId, JSON.stringify(next), Date.now(),
  )
  return next
})

export const getOverride = (userName: string, trackId: string): MetaOverride | undefined => {
  const row = getDb().prepare('SELECT fields FROM track_meta_overrides WHERE user_name = ? AND track_id = ?').get(userName, trackId) as Pick<Row, 'fields'> | undefined
  return row ? normalize(JSON.parse(row.fields)) : undefined
}

export const listOverrides = (userName: string): Record<string, MetaOverride> => {
  const rows = getDb().prepare('SELECT track_id, fields FROM track_meta_overrides WHERE user_name = ?').all(userName) as Array<{ track_id: string, fields: string }>
  const out: Record<string, MetaOverride> = {}
  for (const r of rows) out[r.track_id] = normalize(JSON.parse(r.fields))
  return out
}

export const removeOverride = (userName: string, trackId: string): boolean =>
  getDb().prepare('DELETE FROM track_meta_overrides WHERE user_name = ? AND track_id = ?').run(userName, trackId).changes > 0

/** 删除该用户全部元数据锁定（删号 purge 用）。 */
export const clearOverrides = (userName: string): void => {
  getDb().prepare('DELETE FROM track_meta_overrides WHERE user_name = ?').run(userName)
}

/**
 * 重扫合并：把用户的全部锁定值覆盖到解析后的曲目上，返回新数组（不改入参、不改磁盘）。
 * 只覆盖被显式锁定的字段；未锁定字段沿用解析值。
 */
export const applyOverrides = <T extends MetaOverride & { id: string }>(tracks: T[], overrides: Record<string, MetaOverride>): T[] => {
  const ids = Object.keys(overrides)
  if (!ids.length) return tracks
  return tracks.map(t => {
    const ov = overrides[t.id]
    if (!ov || !Object.keys(ov).length) return t
    const next: T = { ...t }
    for (const f of LOCKABLE_FIELDS) {
      if (ov[f] !== undefined) (next as MetaOverride)[f] = ov[f] as never
    }
    return next
  })
}
