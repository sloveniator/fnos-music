// ---------------------------------------------------------------------------
// 曲库治理执行层（第十二轮，LenoMusic 吸收批次二）：查重报告 + 音质升级
// 参考 LenoMusic（Apache-2.0）lib/library/library.leno 口径独立实现，未复制代码：
//   先扫描出报告、用户确认后再动文件；重复/旧文件只进回收站（.gusi-trash，可恢复），
//   绝不直接删除；升级先下载到临时文件并实测音质，严格更高才替换，失败保留原文件，
//   找不到更高音质如实报告。
// 纯判定（分组/rank/候选挑选）在 dedup.ts，本模块只做 IO 与任务编排。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { getTenantTracks, getTenantTrack, getTenantSettings, isTenantPathAuthorized, startTenantScan } from './tenant'
import { trackId, type TrackInfo } from './scan'
import { buildDedupReport, pickUpgradeCandidate, rankOf, qualityName, durationSecOfInterval, type DedupReport } from './dedup'
import { moveIntoTrash, isInside } from './trash'
import { onlineSources, onlineSearch, onlineResolvePlayUrl, onlineAudioExt, onlineDownloadReferer, onlineUrlNeedsDecrypt, onlineDecryptStream } from '@/online'
import { matchScore } from '@/online/list-import'
import { resolveCover, fetchLyricFor, writeAudioTags } from '@/downloads/tags'
import { getQuota } from '@/user/quota'

/** 读文件头采样率（索引未存）：FLAC STREAMINFO / WAV fmt；读不出 0（rank 按无损 4 档） */
export const sampleRateOf = (filePath: string, ext: string): number => {
  try {
    const fd = fs.openSync(filePath, 'r')
    try {
      const buf = Buffer.alloc(64)
      const n = fs.readSync(fd, buf, 0, 64, 0)
      if (n < 44) return 0
      const e = ext.toLowerCase()
      if (e === 'flac' && buf.toString('ascii', 0, 4) === 'fLaC') {
        // STREAMINFO 在首个 metadata block：采样率 20bit 位于偏移 18
        const sr = (buf[18] << 12) | (buf[19] << 4) | (buf[20] >> 4)
        return sr >= 8000 && sr <= 384000 ? sr : 0
      }
      if (e === 'wav' && buf.toString('ascii', 0, 4) === 'RIFF') {
        const sr = buf.readUInt32LE(24)
        return sr >= 8000 && sr <= 384000 ? sr : 0
      }
      return 0
    } finally { fs.closeSync(fd) }
  } catch { return 0 }
}

/** 查重扫描报告（只读索引+文件头，不动任何文件） */
export const dedupReportFor = (userName: string): DedupReport => {
  const tracks = getTenantTracks(userName).map(t => ({
    id: t.id, name: t.name, singer: t.singer, album: t.album, ext: t.ext,
    size: t.size, relPath: t.relPath, interval: t.interval,
    sampleRate: (t.ext === 'flac' || t.ext === 'wav') ? sampleRateOf(t.filePath, t.ext) : 0,
  }))
  return buildDedupReport(tracks)
}

export interface UpgradeJob {
  id: string
  userName: string
  trackId: string
  name: string
  singer: string
  status: 'running' | 'done' | 'failed'
  /** upgraded=已替换；no-higher=未找到更高音质（原文件未动）；already-lossless=已是无损 */
  result?: 'upgraded' | 'no-higher' | 'already-lossless'
  message: string
  fromQuality?: string
  toQuality?: string
  /** 替换后新曲目 id（扩展名变化时 id 变，调用方据此迁移歌单引用） */
  newTrackId?: string
  trashPath?: string
  startedAt: number
  finishedAt: number
}

const jobs = new Map<string, UpgradeJob>()
const MAX_UPGRADE_BYTES = 80 * 1024 * 1024

export const getUpgradeJob = (id: string, userName: string): UpgradeJob | undefined => {
  const j = jobs.get(id)
  return j && j.userName === userName ? j : undefined
}

const ownerDirOf = (userName: string, filePath: string): string | null => {
  const dirs = getTenantSettings(userName).dirs
  return dirs.filter(d => isInside(filePath, d)).sort((a, b) => b.length - a.length)[0] ?? null
}

const downloadCandidate = async (
  source: string, rid: string, durationMs: number, tmp: string,
): Promise<number> => {
  const url = await onlineResolvePlayUrl(source, rid, undefined, { expectedDurationMs: durationMs, cache: true })
  const resp = await fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept': '*/*',
      'Referer': onlineDownloadReferer(source),
    },
    signal: AbortSignal.timeout(Number(process.env.GS_DOWNLOAD_TIMEOUT_MS) || 120_000),
  })
  if (!resp.ok) throw new Error('上游返回 ' + resp.status)
  if (!resp.body) throw new Error('上游返回空 body')
  const length = Number(resp.headers.get('content-length'))
  if (length > MAX_UPGRADE_BYTES) throw new Error('文件超过大小上限')
  const chunks: Buffer[] = []
  let received = 0
  const reader = resp.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value?.length) continue
      received += value.length
      if (received > MAX_UPGRADE_BYTES) throw new Error('超出大小上限')
      chunks.push(Buffer.from(value))
    }
  } finally { reader.releaseLock() }
  if (received < 32768) throw new Error('下载文件太小（可能是试听片段）')
  let buf: Buffer = Buffer.concat(chunks)
  if (onlineUrlNeedsDecrypt(source, url)) buf = onlineDecryptStream(buf, url)
  fs.writeFileSync(tmp, buf, { mode: 0o600 })
  return buf.length
}

const runUpgrade = async (job: UpgradeJob, track: TrackInfo): Promise<void> => {
  const durationSec = durationSecOfInterval(track.interval)
  const curSr = sampleRateOf(track.filePath, track.ext)
  const curRank = rankOf(track.ext, track.size, durationSec, curSr)
  job.fromQuality = qualityName(track.ext, track.size, durationSec, curSr)
  if (curRank >= 4) {
    job.status = 'done'
    job.result = 'already-lossless'
    job.message = '已是无损音质（' + job.fromQuality + '），公开源没有更高档，未做任何改动'
    return
  }
  // 全源搜同一首歌（打分+版本+时长口径见 dedup.pickUpgradeCandidate）
  const keyword = (track.name + ' ' + track.singer).trim()
  // 逐源搜索而非 onlineSearchAll：后者跨源按歌名|歌手去重，会吞掉其他源的更高音质候选
  const settled = await Promise.all(onlineSources().filter(x => x.enabled).map(async src => {
    try {
      const r = await onlineSearch(src.id, keyword, 1, 10)
      return (r.list as any[]).map(hit => ({ ...hit, source: hit.source || src.id }))
    } catch { return [] as any[] }
  }))
  const cands = settled.flat().map(hit => ({
    source: hit.source, id: hit.id, name: hit.name, singer: hit.singer, album: hit.album || '',
    intervalMs: hit.intervalMs || 0, pic: hit.pic || '',
    score: matchScore(
      { title: track.name, artist: track.singer, album: track.album, durationSec },
      { title: hit.name, artist: hit.singer, album: hit.album, durationSec: Math.round((hit.intervalMs || 0) / 1000) },
    ),
  }))
  const cand = pickUpgradeCandidate({ name: track.name, singer: track.singer, durationSec }, cands)
  if (!cand) {
    job.status = 'done'
    job.result = 'no-higher'
    job.message = '全源未找到同一版本的可信候选（打分≥70、版本一致、时长差≤15 秒），原文件未动'
    return
  }
  const owner = ownerDirOf(job.userName, track.filePath)
  if (!owner || !isTenantPathAuthorized(job.userName, track.filePath)) {
    throw new Error('文件不在该用户曲库目录内，已跳过')
  }
  const ext = onlineAudioExt(cand.source)
  const dir = path.dirname(track.filePath)
  const tmp = path.join(dir, `.gusi-upgrade-${crypto.randomBytes(8).toString('hex')}.${ext}.part`)
  try {
    const size = await downloadCandidate(cand.source, cand.id, cand.intervalMs, tmp)
    const candDur = Math.round((cand.intervalMs || 0) / 1000) || durationSec
    const candSr = sampleRateOf(tmp, ext)
    const candRank = rankOf(ext, size, candDur, candSr)
    job.toQuality = qualityName(ext, size, candDur, candSr)
    if (candRank <= curRank) {
      // 实测不比现有更高：删临时文件（非用户文件），如实报告，绝不替换
      job.status = 'done'
      job.result = 'no-higher'
      job.message = `找到的候选实测为 ${job.toQuality}，不高于现有 ${job.fromQuality}，未替换，原文件未动`
      return
    }
    if (size > getQuota(job.userName).remainingBytes + track.size) {
      job.status = 'done'
      job.result = 'no-higher'
      job.message = '云盘剩余空间不足以容纳更高音质文件，未替换，原文件未动'
      return
    }
    if (ext === 'mp3') {
      try {
        const meta = { name: track.name, singer: track.singer, album: track.album, duration: cand.intervalMs, source: cand.source, rid: cand.id }
        const [cover, lyric] = await Promise.all([resolveCover(meta, cand.pic), fetchLyricFor(meta)])
        writeAudioTags(tmp, meta, cover, lyric)
      } catch { /* 标签失败不阻断升级 */ }
    }
    const stem = path.basename(track.filePath, path.extname(track.filePath))
    const target = path.join(dir, stem + '.' + ext)
    if (target !== track.filePath && fs.existsSync(target)) {
      job.status = 'done'
      job.result = 'no-higher'
      job.message = '同目录已有同名更高格式文件（' + path.basename(target) + '），请先在重复组里处理，未替换'
      return
    }
    // 旧文件先进回收站（可恢复），再把新文件就位；就位失败把旧文件搬回
    const trashPath = moveIntoTrash(owner, track.filePath)
    try {
      fs.renameSync(tmp, target)
    } catch (err) {
      try { fs.renameSync(trashPath, track.filePath) } catch { /* 恢复失败时回收站里仍有旧文件 */ }
      throw err
    }
    job.trashPath = trashPath
    job.newTrackId = trackId(path.relative(owner, target))
    job.status = 'done'
    job.result = 'upgraded'
    job.message = `已升级 ${job.fromQuality} → ${job.toQuality}，旧文件已移入回收站（可恢复）`
    try { startTenantScan(job.userName) } catch { /* 扫描失败不影响升级结果 */ }
  } finally {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) } catch { /* 临时文件清理 */ }
  }
}

/** 启动一键升级（异步任务，前端轮询 getUpgradeJob）；同曲目已有进行中任务则复用 */
export const startUpgrade = (userName: string, trackIdIn: string): UpgradeJob => {
  const track = getTenantTrack(userName, trackIdIn)
  if (!track) throw new Error('曲目不存在')
  for (const j of jobs.values()) {
    if (j.userName === userName && j.trackId === trackIdIn && j.status === 'running') return j
  }
  const job: UpgradeJob = {
    id: crypto.randomBytes(8).toString('hex'),
    userName, trackId: trackIdIn, name: track.name, singer: track.singer,
    status: 'running', message: '正在全源搜索更高音质…',
    startedAt: Date.now(), finishedAt: 0,
  }
  jobs.set(job.id, job)
  // 只保留最近 50 个任务记录
  if (jobs.size > 50) {
    const old = [...jobs.values()].filter(j => j.status !== 'running')
      .sort((a, b) => a.startedAt - b.startedAt)[0]
    if (old) jobs.delete(old.id)
  }
  void runUpgrade(job, track).catch(err => {
    job.status = 'failed'
    job.message = '升级失败：' + (err as Error).message + '（原文件未动）'
  }).finally(() => { job.finishedAt = Date.now() })
  return job
}
