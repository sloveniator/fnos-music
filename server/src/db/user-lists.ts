// ---------------------------------------------------------------------------
// A4：歌单/收藏当前状态的原子权威（SQLite）
//   - 每用户一行：latest_key + list_data（列表内容）+ snapshots + clients + time。
//   - 快照内容文件 snapshot_<md5> 是内容寻址的不可变投影，协议拉取仍走文件；
//     但「哪一份是最新」这一事实以本表为准，写入用事务提交，杜绝
//     throttle 异步写 latest 指针在强杀时丢失最新歌单。
//   - 本模块只管 SQLite，不管旧 JSON 文件路径；旧 data 的一次性导入由
//     modules/list/snapshotDataManage.ts 负责（它知道 userDir）。
// ---------------------------------------------------------------------------
import { getDb, withTransaction } from './index'

type Row = {
  revision: number
  latest_key: string | null
  list_data: string
  snapshots: string
  clients: string
  updated_at: number
}

export interface ListState {
  revision: number
  latestKey: string | null
  listData: LX.Sync.List.ListData
  snapshots: string[]
  clients: Record<string, unknown>
  time: number
}

const EMPTY_LIST = (): LX.Sync.List.ListData => ({ defaultList: [], loveList: [], userList: [] })

const parse = <T>(text: string, fallback: T): T => {
  try { return JSON.parse(text) as T } catch { return fallback }
}

export const loadUserListState = (userName: string): ListState | undefined => {
  const row = getDb().prepare('SELECT revision, latest_key, list_data, snapshots, clients, updated_at FROM user_list_state WHERE user_name = ?').get(userName) as Row | undefined
  if (!row) return undefined
  return {
    revision: row.revision,
    latestKey: row.latest_key,
    listData: parse<LX.Sync.List.ListData>(row.list_data, EMPTY_LIST()),
    snapshots: parse<string[]>(row.snapshots, []),
    clients: parse<Record<string, unknown>>(row.clients, {}),
    time: row.updated_at,
  }
}

/** 一次性导入旧快照数据；已存在则不覆盖（防已删内容复活）。 */
export const seedUserListState = (userName: string, listData: LX.Sync.List.ListData, info: {
  latest: string | null, list: string[], clients: Record<string, unknown>, time: number
}): boolean => withTransaction(() => {
  const exists = getDb().prepare('SELECT 1 FROM user_list_state WHERE user_name = ?').get(userName)
  if (exists) return false
  getDb().prepare(`INSERT INTO user_list_state
    (user_name, revision, latest_key, list_data, snapshots, clients, updated_at)
    VALUES (?, 1, ?, ?, ?, ?, ?)`).run(
    userName, info.latest, JSON.stringify(listData), JSON.stringify(info.list),
    JSON.stringify(info.clients), info.time || Date.now(),
  )
  return true
})

/** createSnapshot 用：内容文件已落盘后，在一个事务里整体提交列表内容与元数据，revision+1。 */
export const commitSnapshot = (userName: string, listData: LX.Sync.List.ListData, info: {
  latest: string | null, list: string[], clients: Record<string, unknown>, time: number
}): void => withTransaction(() => {
  getDb().prepare(`INSERT INTO user_list_state
    (user_name, revision, latest_key, list_data, snapshots, clients, updated_at)
    VALUES (?, 1, ?, ?, ?, ?, ?)
    ON CONFLICT(user_name) DO UPDATE SET
      revision = revision + 1,
      latest_key = excluded.latest_key,
      list_data = excluded.list_data,
      snapshots = excluded.snapshots,
      clients = excluded.clients,
      updated_at = excluded.updated_at`).run(
    userName, info.latest, JSON.stringify(listData), JSON.stringify(info.list),
    JSON.stringify(info.clients), info.time || Date.now(),
  )
})

/** 只更新元数据（设备 snapshot key、快照历史裁剪），不动 list_data 与 revision。 */
export const persistInfo = (userName: string, info: {
  latest: string | null, list: string[], clients: Record<string, unknown>, time: number
}): void => withTransaction(() => {
  getDb().prepare(`INSERT INTO user_list_state
    (user_name, latest_key, snapshots, clients, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_name) DO UPDATE SET
      latest_key = excluded.latest_key,
      snapshots = excluded.snapshots,
      clients = excluded.clients,
      updated_at = excluded.updated_at`).run(
    userName, info.latest, JSON.stringify(info.list), JSON.stringify(info.clients), info.time || Date.now(),
  )
})

export const clearUserListState = (userName: string): void => {
  getDb().prepare('DELETE FROM user_list_state WHERE user_name = ?').run(userName)
}
