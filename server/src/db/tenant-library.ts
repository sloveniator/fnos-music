import fs from 'node:fs'
import path from 'node:path'
import type { TrackInfo } from '@/library/scan'
import type { TenantSettings } from '@/library/tenant'
import { getDb, withTransaction } from './index'

export interface TenantLibrarySnapshot {
  revision: number
  scannedAt: number
  settings: TenantSettings
  tracks: TrackInfo[]
}

type Row = { revision: number, scanned_at: number, settings: string, tracks: string }
type LegacyIndex = { version?: number, scannedAt?: number, tracks: TrackInfo[] }

const readLegacy = (file: string): unknown => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw new Error(`无法读取旧租户曲库文件 ${file}，迁移未提交`, { cause: err })
  }
}

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(v => typeof v === 'string' && v.trim() !== '')

const isSettings = (value: unknown): value is TenantSettings => {
  if (!value || typeof value !== 'object') return false
  const { dirs, adminAuthorizedDirs, coverAuto } = value as Partial<TenantSettings>
  return isStringList(dirs) && (adminAuthorizedDirs === undefined || isStringList(adminAuthorizedDirs)) &&
    (coverAuto === undefined || typeof coverAuto === 'boolean')
}

const isIndex = (value: unknown): value is LegacyIndex => {
  if (!value || typeof value !== 'object') return false
  const { version, scannedAt, tracks } = value as Partial<LegacyIndex>
  return (version === undefined || version === 1) &&
    (scannedAt === undefined || (Number.isSafeInteger(scannedAt) && scannedAt >= 0)) &&
    Array.isArray(tracks) && tracks.every(track => track && typeof track.id === 'string' && track.id !== '' &&
      typeof track.filePath === 'string' && path.isAbsolute(track.filePath) &&
      typeof track.name === 'string' && typeof track.singer === 'string' && typeof track.album === 'string')
}

const encodeTracks = (tracks: TrackInfo[]): string =>
  JSON.stringify(tracks.map(({ coverCache: _runtimeFlag, ...track }) => track))

/** A row's existence marks the one-time import. The INSERT also works inside quota's write transaction. */
export const readTenantLibrary = (userName: string, safeUser: string): TenantLibrarySnapshot => {
  const db = getDb()
  const select = db.prepare('SELECT revision, scanned_at, settings, tracks FROM tenant_libraries WHERE user_name = ?')
  let row = select.get(userName) as Row | undefined
  if (!row) {
    const dir = path.join(global.lx.dataPath, 'libraries', safeUser)
    const settingsFile = path.join(dir, 'library-settings.json')
    const indexFile = path.join(dir, 'library.json')
    const settings = readLegacy(settingsFile)
    const index = readLegacy(indexFile)
    if (settings !== undefined && !isSettings(settings)) throw new Error(`旧租户曲库设置无效：${settingsFile}，迁移未提交`)
    if (index !== undefined && !isIndex(index)) throw new Error(`旧租户曲库索引无效：${indexFile}，迁移未提交`)
    db.prepare(`INSERT INTO tenant_libraries (user_name, scanned_at, settings, tracks) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_name) DO NOTHING`)
      .run(userName, index?.scannedAt ?? 0, JSON.stringify(settings ?? { dirs: [] }), encodeTracks(index?.tracks ?? []))
    row = select.get(userName) as Row
  }
  return { revision: row.revision, scannedAt: row.scanned_at, settings: JSON.parse(row.settings), tracks: JSON.parse(row.tracks) }
}

export const commitTenantSettings = (userName: string, revision: number, settings: TenantSettings): void => {
  const payload = JSON.stringify(settings)
  withTransaction(() => {
    const result = getDb().prepare(`UPDATE tenant_libraries SET revision = revision + 1, settings = ?
      WHERE user_name = ? AND revision = ?`).run(payload, userName, revision)
    if (result.changes !== 1) throw new Error('曲库设置或索引已变更，请重新操作')
  })
}

export const commitTenantTracks = (userName: string, revision: number, tracks: TrackInfo[], scannedAt: number): void => {
  const payload = encodeTracks(tracks)
  withTransaction(() => {
    const result = getDb().prepare(`UPDATE tenant_libraries SET revision = revision + 1, scanned_at = ?, tracks = ?
      WHERE user_name = ? AND revision = ?`).run(scannedAt, payload, userName, revision)
    if (result.changes !== 1) throw new Error('曲库设置或索引已变更，请重新操作')
  })
}

/** Remember explicit purge so an undeleted legacy snapshot cannot be imported again. */
export const clearTenantLibrary = (userName: string): void => {
  withTransaction(() => {
    getDb().prepare(`INSERT INTO tenant_libraries (user_name) VALUES (?) ON CONFLICT(user_name) DO UPDATE SET
      revision = revision + 1, scanned_at = 0, settings = '{"dirs":[]}', tracks = '[]'`).run(userName)
  })
}
