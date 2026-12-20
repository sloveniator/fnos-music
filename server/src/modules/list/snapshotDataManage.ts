import fs from 'node:fs'
import path from 'node:path'
import { syncLog } from '@/utils/log4js'
import { checkAndCreateDirSync } from '@/utils'
import { getUserConfig, type UserDataManage } from '@/user/data'
import { File } from '@/constants'
import { loadUserListState, seedUserListState, persistInfo } from '@/db/user-lists'

/** 重启后读取 SQLite 中已提交的列表内容（A4 权威源）。 */
export const getAuthoritativeListData = (userName: string): LX.Sync.List.ListData | null => {
  const state = loadUserListState(userName)
  return state?.listData ?? null
}

interface SnapshotInfo {
  latest: string | null
  time: number
  list: string[]
  clients: Record<string, LX.Sync.List.ListInfo>
}
export class SnapshotDataManage {
  userDataManage: UserDataManage
  listDir: string
  snapshotDir: string
  snapshotInfoFilePath: string
  snapshotInfo: SnapshotInfo
  clientSnapshotKeys: string[]

  /** 把当前内存中的 snapshotInfo 原子提交到 SQLite（替代旧的 throttle 异步写文件）。 */
  private readonly commit = () => {
    persistInfo(this.userDataManage.userName, this.snapshotInfo)
  }

  isIncluedsDevice = (key: string) => {
    return this.clientSnapshotKeys.includes(key)
  }

  clearOldSnapshot = async() => {
    if (!this.snapshotInfo) return
    const snapshotList = this.snapshotInfo.list.filter(key => !this.isIncluedsDevice(key))
    // console.log(snapshotList.length, lx.config.maxSnapshotNum)
    const userMaxSnapshotNum = getUserConfig(this.userDataManage.userName).maxSnapshotNum
    let requiredSave = snapshotList.length > userMaxSnapshotNum
    while (snapshotList.length > userMaxSnapshotNum) {
      const name = snapshotList.pop()
      if (name) {
        await this.removeSnapshot(name)
        this.snapshotInfo.list.splice(this.snapshotInfo.list.indexOf(name), 1)
      } else break
    }
    if (requiredSave) this.saveSnapshotInfo(this.snapshotInfo)
  }

  updateDeviceSnapshotKey = async(clientId: string, key: string) => {
    // console.log('updateDeviceSnapshotKey', key)
    let client = this.snapshotInfo.clients[clientId]
    if (!client) client = this.snapshotInfo.clients[clientId] = { snapshotKey: '', lastSyncDate: 0 }
    if (client.snapshotKey) this.clientSnapshotKeys.splice(this.clientSnapshotKeys.indexOf(client.snapshotKey), 1)
    client.snapshotKey = key
    client.lastSyncDate = Date.now()
    this.clientSnapshotKeys.push(key)
    this.commit()
  }

  getDeviceCurrentSnapshotKey = async(clientId: string) => {
    // console.log('updateDeviceSnapshotKey', key)
    const client = this.snapshotInfo.clients[clientId]
    return client?.snapshotKey
  }

  getSnapshotInfo = async(): Promise<SnapshotInfo> => {
    return this.snapshotInfo
  }

  saveSnapshotInfo = (info: SnapshotInfo) => {
    this.snapshotInfo = info
    this.commit()
  }

  removeSnapshotInfo = (clientId: string) => {
    let client = this.snapshotInfo.clients[clientId]
    if (!client) return
    if (client.snapshotKey) this.clientSnapshotKeys.splice(this.clientSnapshotKeys.indexOf(client.snapshotKey), 1)
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete this.snapshotInfo.clients[clientId]
    this.commit()
  }

  getSnapshot = async(name: string) => {
    const filePath = path.join(this.snapshotDir, `snapshot_${name}`)
    let listData: LX.Sync.List.ListData
    try {
      listData = JSON.parse((await fs.promises.readFile(filePath)).toString('utf-8'))
    } catch (err) {
      syncLog.warn(err)
      return null
    }
    return listData
  }

  saveSnapshot = async(name: string, data: string) => {
    syncLog.info('saveSnapshot', this.userDataManage.userName, name)
    const filePath = path.join(this.snapshotDir, `snapshot_${name}`)
    try {
      // 内容寻址投影：原子写（tmp + rename），避免正文写一半被读到
      const tmp = filePath + '.tmp'
      fs.writeFileSync(tmp, data)
      fs.renameSync(tmp, filePath)
    } catch (err) {
      syncLog.error(err)
      throw err
    }
  }

  removeSnapshot = async(name: string) => {
    syncLog.info('removeSnapshot', this.userDataManage.userName, name)
    const filePath = path.join(this.snapshotDir, `snapshot_${name}`)
    try {
      fs.unlinkSync(filePath)
    } catch (err) {
      syncLog.error(err)
    }
  }

  constructor(userDataManage: UserDataManage) {
    this.userDataManage = userDataManage

    this.listDir = path.join(userDataManage.userDir, File.listDir)
    checkAndCreateDirSync(this.listDir)

    this.snapshotDir = path.join(this.listDir, File.listSnapshotDir)
    checkAndCreateDirSync(this.snapshotDir)

    this.snapshotInfoFilePath = path.join(this.listDir, File.listSnapshotInfoJSON)

    // A4：SQLite 是 latest/clients 的权威。首次运行时把旧 snapshotInfo.json
    // （配合 latest 快照内容）一次性只读导入；原件保留不删。
    const state = loadUserListState(userDataManage.userName)
    if (state) {
      this.snapshotInfo = {
        latest: state.latestKey,
        time: state.time,
        list: state.snapshots,
        clients: state.clients as SnapshotInfo['clients'],
      }
    } else {
      let legacy: SnapshotInfo = { latest: null, time: 0, list: [], clients: {} }
      try {
        if (fs.existsSync(this.snapshotInfoFilePath)) {
          legacy = JSON.parse(fs.readFileSync(this.snapshotInfoFilePath, 'utf8')) as SnapshotInfo
        }
      } catch (err) {
        syncLog.warn('读取旧 snapshotInfo.json 失败，按空状态导入', err)
      }
      this.snapshotInfo = legacy
      // 一次性导入：把列表内容也写进 SQLite，作为重启后的权威来源。
      // 读取失败时按空列表导入，不影响服务启动。
      let listData: LX.Sync.List.ListData = { defaultList: [], loveList: [], userList: [] }
      if (legacy.latest) {
        const p = path.join(this.snapshotDir, `snapshot_${legacy.latest}`)
        try {
          listData = JSON.parse(fs.readFileSync(p, 'utf8')) as LX.Sync.List.ListData
        } catch { /* 旧正文缺失/损坏按空列表处理 */ }
      }
      seedUserListState(userDataManage.userName, listData, legacy)
    }

    this.clientSnapshotKeys = Object.values(this.snapshotInfo.clients).map(device => device.snapshotKey).filter(k => k)
  }
}
