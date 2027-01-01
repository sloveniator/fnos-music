// ---------------------------------------------------------------------------
// 曲库查重 + 音质分档纯逻辑（第十二轮，LenoMusic 吸收批次二）
// 参考 LenoMusic（Apache-2.0）lib/library/library.leno 口径独立实现，未复制代码：
//   音质档位 rank：0 未知 / 1 低码率 / 2 160K / 3 320K / 4 无损 / 5 Hi-Res；
//   无损格式（flac/ape/wav/alac）采样率 ≥88200 为 Hi-Res，否则无损；
//   有损按 文件大小/时长 估平均码率，≥256K 算 320K 档、≥160K 算 160K 档、其余低码率；
//   重复组保留建议：rank 最高 → 文件最大 → 路径最短。
// 分组键在「歌名+歌手归一」之上加版本标记：晴天 与 晴天(Live) 不合并，避免误删版本。
// 本模块纯逻辑无 IO；扫描报告与升级执行在 governance.ts。
// ---------------------------------------------------------------------------
import { coreTitle, versionTags, artistTokens } from '@/online/list-import'

export interface DedupTrackLike {
  id: string
  name: string
  singer: string
  album: string
  ext: string
  size: number
  relPath: string
  interval: string | null
  /** 采样率（Hz），0/缺失=未知；索引未存时由 governance 读文件头补（FLAC/WAV） */
  sampleRate?: number
}

export const LOSSLESS_EXTS = new Set(['flac', 'ape', 'wav', 'alac', 'aiff', 'aif', 'dsf', 'dff'])
export const LOSSY_EXTS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wma'])

/** 时长文本（m:ss / h:mm:ss / 纯秒）→ 秒；认不出 0 */
export const durationSecOfInterval = (interval: string | null | undefined): number => {
  const s = String(interval ?? '').trim()
  if (!s) return 0
  const parts = s.split(':').map(x => Number(x))
  if (parts.some(x => !Number.isFinite(x) || x < 0)) return 0
  if (parts.length === 1) return Math.floor(parts[0])
  if (parts.length === 2) return Math.floor(parts[0] * 60 + parts[1])
  if (parts.length === 3) return Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2])
  return 0
}

/** 音质档位 0-5（LenoMusic rank_of 口径） */
export const rankOf = (ext: string, size: number, durationSec: number, sampleRate = 0): number => {
  const e = String(ext ?? '').toLowerCase().replace(/^\./, '')
  if (LOSSLESS_EXTS.has(e)) return sampleRate >= 88200 ? 5 : 4
  if (LOSSY_EXTS.has(e)) {
    if (durationSec <= 0 || size <= 0) return 0
    const kbps = size * 8 / durationSec / 1000
    if (kbps >= 256) return 3
    if (kbps >= 160) return 2
    return 1
  }
  return 0
}

/** 估算平均码率 kbps（有损）；无损/未知返回 0 */
export const kbpsOf = (ext: string, size: number, durationSec: number): number => {
  const e = String(ext ?? '').toLowerCase().replace(/^\./, '')
  if (!LOSSY_EXTS.has(e) || durationSec <= 0 || size <= 0) return 0
  return Math.round(size * 8 / durationSec / 1000)
}

/** 音质显示名：无损显示格式（高采样带 Hi-Res），有损显示实际估算码率 */
export const qualityName = (ext: string, size: number, durationSec: number, sampleRate = 0): string => {
  const e = String(ext ?? '').toLowerCase().replace(/^\./, '')
  const rank = rankOf(e, size, durationSec, sampleRate)
  if (LOSSLESS_EXTS.has(e)) {
    const c = e.toUpperCase()
    return rank >= 5 ? c + ' Hi-Res' : c
  }
  const kbps = kbpsOf(e, size, durationSec)
  if (kbps > 0) return (e === 'm4a' ? 'AAC' : e.toUpperCase()) + ' ' + kbps + 'K'
  return ['未知', '低码率', '160K', '320K', '无损', 'Hi-Res'][rank]
}

/** 重复分组键：歌名核心 + 版本标记 + 歌手 token 集（顺序无关）；歌名核心为空返回 '' 不分组 */
export const dedupKey = (name: string, singer: string): string => {
  const core = coreTitle(name)
  if (!core) return ''
  const tags = versionTags(name).slice().sort().join('+')
  const artists = artistTokens(singer).slice().sort().join('+')
  return core + '|' + tags + '|' + artists
}

export interface DedupItem extends DedupTrackLike {
  durationSec: number
  rank: number
  quality: string
  kbps: number
  keep: boolean
}

export interface DedupGroup {
  key: string
  name: string
  singer: string
  items: DedupItem[]
  /** 建议保留项 id（rank 最高→文件最大→路径最短） */
  keepId: string
  /** 其余副本合计字节（移入回收站可释放的曲库占用，回收站内仍占磁盘） */
  redundantBytes: number
}

export interface DedupReport {
  total: number
  groupCount: number
  duplicateFiles: number
  redundantBytes: number
  lowQualityCount: number
  groups: DedupGroup[]
  /** 低音质（rank 1-2）单曲/保留项，可尝试一键升级；重复组非保留项不重复列 */
  lowQuality: DedupItem[]
  scannedAt: number
}

const toItem = (t: DedupTrackLike): DedupItem => {
  const durationSec = durationSecOfInterval(t.interval)
  const sr = t.sampleRate || 0
  return {
    ...t,
    durationSec,
    rank: rankOf(t.ext, t.size, durationSec, sr),
    quality: qualityName(t.ext, t.size, durationSec, sr),
    kbps: kbpsOf(t.ext, t.size, durationSec),
    keep: false,
  }
}

/** 保留项排序：rank 降 → size 降 → relPath 升（短优先） */
export const compareKeep = (a: DedupItem, b: DedupItem): number =>
  b.rank - a.rank || b.size - a.size || a.relPath.length - b.relPath.length || a.relPath.localeCompare(b.relPath)

/** 扫描报告：重复组 + 低音质清单。只报告不动文件（先报告、用户确认后再动，LenoMusic 口径） */
export const buildDedupReport = (tracks: DedupTrackLike[], scannedAt = Date.now()): DedupReport => {
  const byKey = new Map<string, DedupItem[]>()
  const singles: DedupItem[] = []
  for (const t of tracks) {
    const item = toItem(t)
    const key = dedupKey(t.name, t.singer)
    if (!key) { singles.push(item); continue }
    const arr = byKey.get(key)
    if (arr) arr.push(item)
    else byKey.set(key, [item])
  }
  const groups: DedupGroup[] = []
  const lowQuality: DedupItem[] = []
  let duplicateFiles = 0
  let redundantBytes = 0
  for (const [key, items] of byKey) {
    if (items.length < 2) { singles.push(items[0]); continue }
    items.sort(compareKeep)
    items[0].keep = true
    const redundant = items.slice(1).reduce((s, x) => s + x.size, 0)
    duplicateFiles += items.length - 1
    redundantBytes += redundant
    groups.push({
      key,
      name: items[0].name,
      singer: items[0].singer,
      items,
      keepId: items[0].id,
      redundantBytes: redundant,
    })
    if (items[0].rank >= 1 && items[0].rank <= 2) lowQuality.push(items[0])
  }
  for (const item of singles) {
    item.keep = true
    if (item.rank >= 1 && item.rank <= 2) lowQuality.push(item)
  }
  groups.sort((a, b) => b.redundantBytes - a.redundantBytes || a.name.localeCompare(b.name, 'zh'))
  lowQuality.sort((a, b) => a.rank - b.rank || a.kbps - b.kbps || a.name.localeCompare(b.name, 'zh'))
  return {
    total: tracks.length,
    groupCount: groups.length,
    duplicateFiles,
    redundantBytes,
    lowQualityCount: lowQuality.length,
    groups,
    lowQuality,
    scannedAt,
  }
}

/**
 * 升级候选挑选（纯判定）：同 core、版本标记相等、打分 ≥70、时长差 ≤15 秒（双方已知时）。
 * 候选音质下载前不可知（在线源只声明扩展名），故这里只筛「同一首歌」，rank 严格更高
 * 在下载后实测判定（governance），找不到更高如实报告，绝不先删旧文件。
 */
export interface UpgradeCandidateLike {
  source: string
  id: string
  name: string
  singer: string
  album: string
  intervalMs: number
  score: number
}

export const pickUpgradeCandidate = <T extends UpgradeCandidateLike>(
  track: { name: string, singer: string, durationSec: number },
  candidates: T[],
): T | null => {
  const core = coreTitle(track.name)
  const tags = versionTags(track.name).slice().sort().join('+')
  const eligible = candidates.filter(c => {
    if (c.score < 70) return false
    if (coreTitle(c.name) !== core) return false
    if (versionTags(c.name).slice().sort().join('+') !== tags) return false
    const cd = Math.round((c.intervalMs || 0) / 1000)
    if (track.durationSec > 0 && cd > 0 && Math.abs(track.durationSec - cd) > 15) return false
    return true
  }).sort((a, b) => b.score - a.score)
  return eligible[0] ?? null
}
