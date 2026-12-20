import { type UserDataManage } from '@/user'
import { SnapshotDataManage } from './snapshotDataManage'
import { ListDataManage } from './listDataManage'
import { toMD5 } from '@/utils'
import { commitSnapshot } from '@/db/user-lists'

export class ListManage {
  snapshotDataManage: SnapshotDataManage
  listDataManage: ListDataManage

  constructor(userDataManage: UserDataManage) {
    this.snapshotDataManage = new SnapshotDataManage(userDataManage)
    this.listDataManage = new ListDataManage(this.snapshotDataManage)
  }

  createSnapshot = async() => {
    const listDataJson = JSON.stringify(await this.getListData())
    const md5 = toMD5(listDataJson)
    const snapshotInfo = await this.snapshotDataManage.getSnapshotInfo()
    console.log(md5, snapshotInfo.latest)
    if (snapshotInfo.latest == md5) return md5

    // A4 提交顺序（崩溃安全）：
    //   1) 先把快照正文原子落盘（内容寻址投影，写一半也不影响权威）；
    //   2) 再在一个 SQLite 事务里整体提交 list_data + latest + 列表历史 + 客户端映射；
    //   3) 事务成功后才向调用方返回 key —— 返回即已持久化，杜绝「客户端收到成功
    //      key 但强杀后歌单丢失」。
    if (snapshotInfo.list.includes(md5)) {
      snapshotInfo.list.splice(snapshotInfo.list.indexOf(md5), 1)
    } else await this.snapshotDataManage.saveSnapshot(md5, listDataJson)
    if (snapshotInfo.latest) snapshotInfo.list.unshift(snapshotInfo.latest)
    snapshotInfo.latest = md5
    snapshotInfo.time = Date.now()

    commitSnapshot(this.snapshotDataManage.userDataManage.userName, JSON.parse(listDataJson), {
      latest: snapshotInfo.latest, list: snapshotInfo.list,
      clients: snapshotInfo.clients, time: snapshotInfo.time,
    })
    // 保留原有的旧快照清理（原挂在 snapshotInfo 写盘回调里）：
    // 超过用户 maxSnapshotNum 时删除无设备引用的旧快照文件，避免磁盘无限增长。
    void this.snapshotDataManage.clearOldSnapshot()
    return md5
  }

  getCurrentListInfoKey = async() => {
    const snapshotInfo = await this.snapshotDataManage.getSnapshotInfo()
    if (snapshotInfo.latest) return snapshotInfo.latest
    // snapshotInfo.latest = toMD5(JSON.stringify(await this.getListData()))
    // this.snapshotDataManage.saveSnapshotInfo(snapshotInfo)
    return this.createSnapshot()
  }

  getDeviceCurrentSnapshotKey = async(clientId: string) => {
    return this.snapshotDataManage.getDeviceCurrentSnapshotKey(clientId)
  }

  updateDeviceSnapshotKey = async(clientId: string, key: string) => {
    await this.snapshotDataManage.updateDeviceSnapshotKey(clientId, key)
  }

  removeDevice = async(clientId: string) => {
    this.snapshotDataManage.removeSnapshotInfo(clientId)
  }

  getListData = async() => {
    return await this.listDataManage.getListData()
  }
}

