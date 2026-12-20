// ---------------------------------------------------------------------------
// 汽水（Soda / 抖音音乐）加密流解密 —— 纯 JS 实现，无原生依赖。
//
// 移植自 libresoda `crypto.rs`（soda-decrypt 同源的 CENC 解密），逐函数对齐：
//   playAuthToKey      ← extract_key + hex_decode + key_bytes_from_play_auth
//   decryptSpadeInner  ← decrypt_spade_inner（decodeSpade 异或内核）
//   decryptAudio       ← decrypt_audio_with_key（整文件解密）
//
// 背景（2026-12-19 取证，详见 soda.ts 文件头）：
//   * web / 分享页路径（seo_track → url_player_info）下发的流是【明文】：
//     PlayAuth 恒为空串，mdat 里没有 senc / enca / saiz / saio / tenc box。
//   * 真正的 CENC 加密流走 App 端点 `POST /luna/pc/track_v2`（需 x-helios/x-medusa
//     逐请求签名），PlayAuth 非空，mdat 带 senc。当前无官方 bdms.node 签名器，
//     该路径暂不可达 —— 本模块先把解密能力固化下来，待签名器/抓包凭证就位即可启用。
//
// 关键不变量：
//   * 【明文流绝不进解密】playAuth 为空 → 原样返回（否则会把明文 m4a 解坏）。
//   * 解密只改 mdat 载荷里的样本字节 + 把 stsd 的 enca 还原成 frma 原始格式，
//     box 结构、样本表、文件偏移全部保持不变（长度不变，原地改写）。
// ---------------------------------------------------------------------------

import crypto from 'node:crypto'

const SENC_HEADER_LEN = 8
const STSZ_HEADER_LEN = 12
const STSZ_ENTRY_LEN = 4
const AES_BLOCK_SIZE = 16
/** MP4 头里的 sample_count 是 32 位字段，截断文件可声明约 43 亿条，必须设硬上限。 */
const MAX_SAMPLE_ENTRIES = 4 * 1024 * 1024
/** 所有轨合计的样本数上限（计划阶段用更紧的口径兜住游标工作量）。 */
const MAX_PLAN_SAMPLES = 1024 * 1024

export class SodaCryptoError extends Error {
  constructor(message: string) {
    super('汽水解密：' + message)
    this.name = 'SodaCryptoError'
  }
}

// ------------------------------ box 视图与解析 ------------------------------

interface Mp4Box {
  offset: number
  size: number
  /** box 载荷切片（不含 8/16 字节头）。 */
  data: Buffer
}

const u32be = (b: Buffer, pos: number): number =>
  ((b[pos] << 24) | (b[pos + 1] << 16) | (b[pos + 2] << 8) | b[pos + 3]) >>> 0

const eq4 = (b: Buffer, pos: number, type: string): boolean =>
  b[pos] === type.charCodeAt(0) && b[pos + 1] === type.charCodeAt(1) &&
  b[pos + 2] === type.charCodeAt(2) && b[pos + 3] === type.charCodeAt(3)

/** 等价 findBox：只在 [start, end) 这一层里找 box。 */
const findBox = (data: Buffer, boxType: string, start: number, end: number): Mp4Box | null => {
  const lim = Math.min(end, data.length)
  let pos = start
  while (pos + 8 <= lim) {
    const size = u32be(data, pos)
    if (size < 8) break
    if (eq4(data, pos + 4, boxType)) {
      const boxEnd = Math.min(pos + size, data.length)
      return { offset: pos, size, data: data.subarray(pos + 8, boxEnd) }
    }
    pos += size
  }
  return null
}

/** 取 parent 的直接子 box（起点是 parent.offset + 8，不能从 parent.offset 开始）。 */
const childBox = (data: Buffer, boxType: string, parent: Mp4Box): Mp4Box | null =>
  findBox(data, boxType, parent.offset + 8, parent.offset + parent.size)

/** 等价 boxChildStart：哪些 box 带子 box，以及子 box 起始偏移。 */
const boxChildStart = (boxType: string, offset: number, headerSize: number): number | null => {
  switch (boxType) {
    case 'moov': case 'trak': case 'mdia': case 'minf': case 'stbl': case 'sinf': case 'schi':
      return offset + headerSize
    case 'stsd':
      return offset + headerSize + 8
    case 'enca': case 'mp4a': case 'alac': case 'fLaC':
      return offset + headerSize + 28
    default:
      return null
  }
}

/** 等价 findBoxDeep：递归进入已知容器 box。 */
const findBoxDeep = (data: Buffer, boxType: string, start: number, end: number): Mp4Box | null => {
  const lim = Math.min(end, data.length)
  let pos = start
  while (pos + 8 <= lim) {
    let size = u32be(data, pos)
    let headerSize = 8
    if (size === 1) {
      if (pos + 16 > lim) break
      const size64 = Number(data.readBigUInt64BE(pos + 8))
      if (size64 > BigInt(lim - pos)) break
      size = size64
      headerSize = 16
    }
    if (size < headerSize || pos + size > lim) break
    const currentType = data.toString('ascii', pos + 4, pos + 8)
    if (currentType === boxType) {
      return { offset: pos, size, data: data.subarray(pos + headerSize, pos + size) }
    }
    const childStart = boxChildStart(currentType, pos, headerSize)
    if (childStart !== null && childStart < pos + size) {
      const found = findBoxDeep(data, boxType, childStart, pos + size)
      if (found) return found
    }
    pos += size
  }
  return null
}

/** 等价 top_level_mdats：返回所有顶层 mdat 的 [载荷起点, 载荷长度]。 */
const topLevelMdats = (data: Buffer): Array<[number, number]> => {
  const mdats: Array<[number, number]> = []
  let pos = 0
  while (pos + 8 <= data.length) {
    const size32 = u32be(data, pos)
    let size: number
    let headerLen: number
    if (size32 === 1) {
      if (pos + 16 > data.length) break
      size = Number(data.readBigUInt64BE(pos + 8))
      headerLen = 16
    } else {
      size = size32
      headerLen = 8
    }
    if (size < headerLen) break
    const boxEnd = pos + size
    if (eq4(data, pos + 4, 'mdat')) mdats.push([pos + headerLen, size - headerLen])
    if (boxEnd > data.length) break
    pos = boxEnd
  }
  return mdats
}

// ------------------------------ stsz / stsc / stco / co64 ------------------------------

interface stszHeader { fixed: number, declared: number }

const stszHeaderOf = (data: Buffer): stszHeader | null => {
  if (data.length < STSZ_HEADER_LEN) return null
  return { fixed: u32be(data, 4), declared: u32be(data, 8) }
}

const stszEffectiveCount = (data: Buffer, fixed: number, declared: number): number => {
  if (fixed !== 0) return declared
  const available = Math.floor(Math.max(0, data.length - STSZ_HEADER_LEN) / STSZ_ENTRY_LEN)
  return Math.min(declared, available)
}

/** 读样本尺寸表，返回定长（重复 size）或变长（逐项）两种形态之一。 */
type SampleSizes = { fixed: number, count: number } | { variable: number[], count: number } | null

const parseStszLayout = (data: Buffer, maxSamples: number): SampleSizes => {
  const head = stszHeaderOf(data)
  if (!head) return null
  const effective = stszEffectiveCount(data, head.fixed, head.declared)
  // 变长表截断（声明条目数多于实际可读）不能当完整表。
  if (head.fixed === 0 && head.declared > effective) return null
  if (effective > maxSamples) return null
  if (effective === 0) return { fixed: 0, count: 0 }
  if (head.fixed !== 0) return { fixed: head.fixed, count: effective }
  const variable: number[] = []
  for (let i = 0; i < effective; i++) {
    const start = STSZ_HEADER_LEN + i * STSZ_ENTRY_LEN
    variable.push(start + STSZ_ENTRY_LEN <= data.length ? u32be(data, start) : 0)
  }
  return { variable, count: effective }
}

const sizesLen = (s: SampleSizes): number => (s ? s.count : 0)
const sizesGet = (s: SampleSizes, index: number): number | null => {
  if (!s) return null
  if ('fixed' in s) return index < s.count ? s.fixed : null
  return index < s.count ? s.variable[index] : null
}
const sizesTotalBytes = (s: SampleSizes): number | null => {
  if (!s) return null
  if ('fixed' in s) return s.fixed * s.count
  let sum = 0
  for (const v of s.variable) sum += v
  return sum
}

/** 表类 box 公共头：版本/标志后跟条目数；声明超过实际可读或上限时返回 null。 */
const tableEntryCount = (data: Buffer, entrySize: number, maxEntries: number): number | null => {
  if (data.length < 8) return 0
  const declared = u32be(data, 4)
  const available = Math.floor(Math.max(0, data.length - 8) / entrySize)
  if (declared > available || declared > maxEntries) return null
  return declared
}

interface StscEntry { firstChunk: number, samplesPerChunk: number }

const parseStsc = (data: Buffer): StscEntry[] | null => {
  const count = tableEntryCount(data, 12, MAX_PLAN_SAMPLES)
  if (count === null) return null
  if (count === 0) return []
  const out: StscEntry[] = []
  for (let i = 0; i < count; i++) {
    const base = 8 + i * 12
    out.push({ firstChunk: u32be(data, base), samplesPerChunk: u32be(data, base + 4) })
  }
  return out
}

const parseStco = (data: Buffer): number[] | null => {
  const count = tableEntryCount(data, 4, MAX_PLAN_SAMPLES)
  if (count === null) return null
  if (count === 0) return []
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(u32be(data, 8 + i * 4))
  return out
}

const parseCo64 = (data: Buffer): number[] | null => {
  const count = tableEntryCount(data, 8, MAX_PLAN_SAMPLES)
  if (count === null) return null
  if (count === 0) return []
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(Number(data.readBigUInt64BE(8 + i * 8)))
  return out
}

// ------------------------------ senc ------------------------------

interface SencSubsample { clear: number, encrypted: number }
interface SencSample { iv: Buffer, subsamples: SencSubsample[] }

const normalizeSencIvSize = (ivSize: number): number => (ivSize === 8 || ivSize === 16 ? ivSize : 8)

const sencHeaderOf = (data: Buffer, ivSize: number): { hasSubs: boolean, declared: number, maxByData: number } | null => {
  if (data.length < SENC_HEADER_LEN) return null
  const flags = u32be(data, 0) & 0x00ffffff
  const hasSubs = (flags & 0x02) !== 0
  const declared = u32be(data, 4)
  const perSample = Math.max(1, hasSubs ? ivSize + 2 : ivSize)
  const maxByData = Math.floor(Math.max(0, data.length - SENC_HEADER_LEN) / perSample)
  return { hasSubs, declared, maxByData }
}

/** 跳过一条 senc 记录，返回下一条起点；数据不够返回 null。 */
const skipSencRecord = (data: Buffer, ptr: number, ivSize: number, hasSubs: boolean): number | null => {
  const end = ptr + ivSize
  if (end > data.length) return null
  let next = end
  if (hasSubs) {
    const countEnd = next + 2
    if (countEnd > data.length) return null
    const subCount = (data[next] << 8) | data[next + 1]
    next = countEnd
    const tableEnd = next + subCount * 6
    if (tableEnd > data.length) return null
    next = tableEnd
  }
  return next
}

/** 读一条 senc 记录：IV + 可选 subsample 表。 */
const readSencRecord = (data: Buffer, ptr: number, ivSize: number, hasSubs: boolean): { sample: SencSample, next: number } | null => {
  const next = skipSencRecord(data, ptr, ivSize, hasSubs)
  if (next === null) return null
  const iv = data.subarray(ptr, ptr + ivSize)
  const subsamples: SencSubsample[] = []
  if (hasSubs) {
    const table = data.subarray(ptr + ivSize + 2, next)
    for (let off = 0; off + 6 <= table.length; off += 6) {
      subsamples.push({
        clear: (table[off] << 8) | table[off + 1],
        encrypted: u32be(table, off + 2),
      })
    }
  }
  return { sample: { iv, subsamples }, next }
}

interface SencTable { data: Buffer, ivSize: number, hasSubs: boolean, count: number }

const parseSencTable = (data: Buffer, ivSizeRaw: number, maxSamples: number): SencTable => {
  const ivSize = normalizeSencIvSize(ivSizeRaw)
  const head = sencHeaderOf(data, ivSize)
  if (!head) return { data: Buffer.alloc(0), ivSize, hasSubs: false, count: 0 }
  const limit = Math.min(head.declared, head.maxByData, maxSamples, MAX_SAMPLE_ENTRIES)
  let ptr = SENC_HEADER_LEN
  let count = 0
  while (count < limit) {
    const next = skipSencRecord(data, ptr, ivSize, head.hasSubs)
    if (next === null) break
    ptr = next
    count += 1
  }
  // 声明的 box 大小可以越过父容器，只留真正读到的记录。
  return { data: data.subarray(0, ptr), ivSize, hasSubs: head.hasSubs, count }
}

/** 等价 defaultPerSampleIVSize：默认 8 字节，允许 16（从 tenc box 读）。 */
const defaultPerSampleIvSize = (data: Buffer, start: number, end: number): number => {
  const tenc = findBoxDeep(data, 'tenc', start, end)
  if (tenc && tenc.data.length >= 8) {
    const ivSize = tenc.data[7]
    if (ivSize === 8 || ivSize === 16) return ivSize
  }
  return 8
}

// ------------------------------ chunk 表与样本定位 ------------------------------

interface ChunkEntry { offset: number, firstSample: number, count: number, bytes: number, sencStart: number }

/** 把 stsc + stco/co64 换成按偏移排好序的 chunk 表；表不自洽返回 null。 */
const buildChunkTable = (sizes: SampleSizes, stsc: StscEntry[], chunks: number[]): ChunkEntry[] | null => {
  const totalSamples = sizesLen(sizes)
  if (stsc.length === 0 || chunks.length === 0) return null
  const table: ChunkEntry[] = []
  let index = 0
  let entryIndex = 0
  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const chunkNumber = chunkIndex + 1
    while (entryIndex + 1 < stsc.length && stsc[entryIndex + 1].firstChunk <= chunkNumber) entryIndex += 1
    const entry = stsc[entryIndex]
    if (entry.firstChunk > chunkNumber || entry.samplesPerChunk === 0) return null
    const count = Math.min(entry.samplesPerChunk, totalSamples - index)
    let bytes = 0
    for (let s = index; s < index + count; s++) {
      const v = sizesGet(sizes, s)
      if (v === null) return null
      bytes += v
    }
    table.push({ offset: chunks[chunkIndex], firstSample: index, count, bytes, sencStart: 0 })
    index += count
    if (index >= totalSamples && chunkIndex + 1 < chunks.length) return null
  }
  if (index !== totalSamples) return null
  table.sort((a, b) => (a.offset - b.offset) || (a.bytes - b.bytes))
  return table
}

/** 给 chunk 表填 senc 记录起点（只有 subsample 记录变长，需先定位）。 */
const attachSencStarts = (chunks: ChunkEntry[], senc: SencTable): void => {
  if (!senc.hasSubs) return
  const order = chunks.map((_, i) => i).sort((a, b) => chunks[a].firstSample - chunks[b].firstSample)
  let ptr = SENC_HEADER_LEN
  let index = 0
  for (const chunkIdx of order) {
    const first = chunks[chunkIdx].firstSample
    while (index < first) {
      const next = skipSencRecord(senc.data, ptr, senc.ivSize, true)
      if (next === null) return
      ptr = next
      index += 1
    }
    chunks[chunkIdx].sencStart = ptr
  }
}

interface PlannedSample { offset: number, size: number, track: number, index: number, sencStart: number }

type TrackLayoutState = { legacy: true, start: number } | { legacy: false, chunks: ChunkEntry[] }

/**
 * 一条轨的样本游标：按文件偏移顺序逐个产出样本。
 * 采用「peek 不推进 + commit 才推进」两段式，便于多轨归并时比较后再决定取哪条。
 */
class TrackSamples {
  private track: number
  private sizes: SampleSizes
  private layout: TrackLayoutState
  private sampleIndex = 0
  private chunkPos = 0
  private left = 0
  private offset = 0
  private sencStart = 0
  private peeked: PlannedSample | null = null

  constructor(track: number, sizes: SampleSizes, layout: TrackLayoutState) {
    this.track = track
    this.sizes = sizes
    this.layout = layout
    this.offset = layout.legacy ? layout.start : 0
  }

  /** 只看下一条样本，不推进游标。 */
  peek(): PlannedSample | null {
    if (this.peeked) return this.peeked
    const size = this.computeSize()
    if (size === null) return null
    this.peeked = { offset: this.offset, size, track: this.track, index: this.sampleIndex, sencStart: this.sencStart }
    return this.peeked
  }

  /** 取走下一条样本并推进游标。 */
  next(): PlannedSample | null {
    const p = this.peek()
    if (!p) return null
    this.offset = p.offset + p.size
    this.sampleIndex += 1
    if (this.layout.legacy) return p
    this.left -= 1
    this.peeked = null
    return p
  }

  private computeSize(): number | null {
    if (this.layout.legacy) {
      if (this.sampleIndex >= sizesLen(this.sizes)) return null
      const v = sizesGet(this.sizes, this.sampleIndex)
      if (v === null) throw new SodaCryptoError('invalid sample table')
      return v
    }
    const chunks = this.layout.chunks
    while (this.left === 0) {
      const chunk = chunks[this.chunkPos]
      if (!chunk) return null
      this.chunkPos += 1
      this.offset = chunk.offset
      this.left = chunk.count
      this.sampleIndex = chunk.firstSample
      this.sencStart = chunk.sencStart
    }
    const v = sizesGet(this.sizes, this.sampleIndex)
    if (v === null) throw new SodaCryptoError('invalid sample table')
    return v
  }

  /**
   * 归并时会对非最小样本 peek（提前推进了 chunkPos），导致 chunk 定位漂移。
   * 取 senc 记录前用样本序号重新定位所属 chunk，还原 chunkPos/left/offset/sampleIndex/sencStart。
   * 返回该样本对应的 senc 记录起点（chunk.sencStart + 已走过的样本数 × 0，记录变长需逐条跳）。
   */
  locateForSample(sample: PlannedSample): { sencStart: number, offsetInChunk: number } | null {
    if (this.layout.legacy) return { sencStart: sample.sencStart, offsetInChunk: 0 }
    const chunks = this.layout.chunks
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      if (sample.index >= c.firstSample && sample.index < c.firstSample + c.count) {
        return { sencStart: c.sencStart, offsetInChunk: sample.index - c.firstSample }
      }
    }
    return null
  }
}

// ------------------------------ decodeSpade（playAuth → AES 密钥） ------------------------------

const popcount = (n: number): number => {
  let c = 0
  while (n) { c += n & 1; n >>>= 1 }
  return c
}

const decodeBase36 = (byte: number): number => {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30
  if (byte >= 0x61 && byte <= 0x7a) return byte - 0x61 + 10
  return 0xff
}

/** 等价 decryptSpadeInner：前置换 [0xFA,0x55]，逐字节异或后减 popcount(i) 减 21，负值 +255。 */
const decryptSpadeInner = (keyBytes: Buffer): Buffer => {
  const buff = Buffer.concat([Buffer.from([0xfa, 0x55]), keyBytes])
  const result = Buffer.alloc(keyBytes.length)
  for (let i = 0; i < keyBytes.length; i++) {
    let value = (keyBytes[i] ^ buff[i]) - popcount(i) - 21
    while (value < 0) value += 255
    result[i] = value & 0xff
  }
  return result
}

/** 等价 extract_key：从 play_auth 还原出十六进制 AES 密钥字符串。 */
const extractKey = (playAuth: string): string => {
  const data = Buffer.from(playAuth.trim(), 'base64')
  if (data.length < 3) throw new SodaCryptoError('auth data too short')
  const paddingLen = (data[0] ^ data[1] ^ data[2]) - 48
  if (paddingLen < 0) throw new SodaCryptoError('invalid padding length')
  if (data.length < paddingLen + 2) throw new SodaCryptoError('invalid padding length')
  const innerInput = data.subarray(1, data.length - paddingLen)
  const tmpBuff = decryptSpadeInner(innerInput)
  if (tmpBuff.length === 0) throw new SodaCryptoError('decryption failed')
  const skipBytes = decodeBase36(tmpBuff[0])
  const endIndex = 1 + (data.length - paddingLen - 2) - skipBytes
  if (endIndex > tmpBuff.length || endIndex < 1) throw new SodaCryptoError('index out of bounds')
  return tmpBuff.toString('utf8', 1, endIndex)
}

const hexDecode = (value: string): Buffer | null => {
  if (value.length % 2 !== 0) return null
  const out = Buffer.alloc(value.length / 2)
  for (let i = 0; i < out.length; i++) {
    const hi = parseInt(value[i * 2], 16)
    const lo = parseInt(value[i * 2 + 1], 16)
    if (Number.isNaN(hi) || Number.isNaN(lo)) return null
    out[i] = (hi << 4) | lo
  }
  return out
}

/** 等价 key_bytes_from_play_auth：play_auth → 16 字节 AES 密钥（长度在发流前判掉）。 */
export const playAuthToKey = (playAuth: string): Buffer => {
  const hexKey = extractKey(playAuth)
  const keyBytes = hexDecode(hexKey)
  if (!keyBytes) throw new SodaCryptoError('invalid hex key')
  if (keyBytes.length !== 16) throw new SodaCryptoError('invalid aes key length')
  return keyBytes
}

// ------------------------------ 单样本解密 ------------------------------

/**
 * 把 IV 复制到 16 字节块，低 8 字节写成大端块计数（Ctr128BE 语义：计数器是 128 位大端整数，
 * 低 8 字节为 0，每 16 字节块 +1）。8 字节 IV 放高 8 字节、低 8 字节留给计数；
 * 16 字节 IV 时计数加在整个 128 位上，低 8 字节同样写计数。
 */
const ivWithBlockCount = (iv: Buffer, blockCount: number): Buffer => {
  const block = Buffer.alloc(AES_BLOCK_SIZE)
  iv.copy(block, 0, 0, Math.min(iv.length, AES_BLOCK_SIZE))
  block.writeBigUInt64BE(BigInt(blockCount), 8)
  return block
}

/** 等价 decryptSencSample：按 subsample 描述，明文段直通、密文段做 AES-128-CTR。 */
const decryptSencSample = (key: Buffer, chunk: Buffer, sample: SencSample): Buffer => {
  if (sample.subsamples.length === 0) {
    const decipher = crypto.createDecipheriv('aes-128-ctr', key, ivWithBlockCount(sample.iv, 0))
    return Buffer.concat([decipher.update(chunk), decipher.final()])
  }
  const dst = Buffer.from(chunk)
  let pos = 0
  // 每个加密 subsample 从样本 IV 重新起算计数器（CENC 语义：计数器不跨明文段连续推进），
  // 因此每段单独建一个 decipher，初始块 = IV + 该段起始块偏移。
  for (const sub of sample.subsamples) {
    let clearBytes = Math.min(sub.clear, chunk.length - pos)
    if (clearBytes < 0) clearBytes = 0
    dst.copy(chunk, pos, pos, pos + clearBytes)
    pos += clearBytes
    if (pos >= chunk.length) break
    const encBytes = Math.min(sub.encrypted, chunk.length - pos)
    if (encBytes > 0) {
      const startBlock = Math.floor(pos / AES_BLOCK_SIZE)
      const decipher = crypto.createDecipheriv('aes-128-ctr', key, ivWithBlockCount(sample.iv, startBlock))
      const seg = decipher.update(dst.subarray(pos, pos + encBytes))
      seg.copy(dst, pos)
    }
    pos += encBytes
    if (pos >= chunk.length) break
  }
  if (pos < chunk.length) chunk.copy(dst, pos)
  return dst
}

// ------------------------------ 编码格式还原 ------------------------------

const findSubslice = (haystack: Buffer, needle: string): number => {
  const idx = haystack.indexOf(needle, 'ascii')
  return idx
}

/** 等价 encryptedSampleOriginalFormat：从 frma box 读原始格式，失败退回 mp4a。 */
const encryptedSampleOriginalFormat = (stsdData: Buffer): Buffer => {
  const idx = findSubslice(stsdData, 'frma')
  if (idx < 4 || idx + 8 > stsdData.length) return Buffer.from('mp4a', 'ascii')
  const size = u32be(stsdData, idx - 4)
  if (size < 12 || idx - 4 + size > stsdData.length) return Buffer.from('mp4a', 'ascii')
  return stsdData.subarray(idx + 4, idx + 8)
}

/** 等价 restoreOriginalFormat：把 stsd 里的 enca 还原成 frma 指向的原始格式。 */
const restoreOriginalFormat = (data: Buffer, start: number, end: number): void => {
  const lim = Math.min(end, data.length)
  if (start >= lim) return
  const idx = findSubslice(data.subarray(start, lim), 'enca')
  if (idx < 0) return
  const original = encryptedSampleOriginalFormat(data.subarray(start, lim))
  const target = start + idx
  if (target + 4 <= data.length) original.copy(data, target)
}

// ------------------------------ 整文件解密 ------------------------------

interface TrackPlan {
  sizes: SampleSizes
  senc: SencTable | null
  stsd: [number, number] | null
  layout: TrackLayoutState
}

/**
 * 整文件解密（等价 DecryptAudio）。play_auth 解出 AES 密钥，再按 senc 样本逐段解密，
 * 最后把 stsd 的 enca 还原成 frma 原始格式。返回【新 Buffer】（不改动入参）。
 *
 * 调用方必须先用 playAuthToKey 判断「有没有密钥」：明文流（playAuth 空）不要进来。
 */
export const decryptAudio = (fileData: Buffer, playAuth: string): Buffer => {
  const keyBytes = playAuthToKey(playAuth)
  return decryptAudioWithKey(fileData, keyBytes)
}

/** 与 decryptAudio 相同，但直接接收 16 字节 AES 密钥（便于调用方自管密钥 / 测试）。 */
export const decryptAudioWithKey = (fileData: Buffer, keyBytes: Buffer): Buffer => {
  if (keyBytes.length !== 16) throw new SodaCryptoError('invalid aes key length')
  const data = fileData
  const moov = findBox(data, 'moov', 0, data.length)
  if (!moov) throw new SodaCryptoError('moov box not found')
  const mdats = topLevelMdats(data)
  for (const [payloadStart, payloadLen] of mdats) {
    if (payloadStart + payloadLen > data.length) throw new SodaCryptoError('decrypted size mismatch')
  }
  const tracks = planTrackSamples(data, moov, mdats)
  const out = Buffer.from(data)
  const cursors: TrackSamples[] = []
  const sencTables: Array<SencTable | null> = []
  tracks.forEach((tp, i) => {
    cursors.push(new TrackSamples(i, tp.sizes, tp.layout))
    sencTables.push(tp.senc)
  })
  // 按文件偏移归并所有轨的样本（peek 比较 → 只 commit 最小者），逐个解密。
  for (;;) {
    let bestT = -1
    let bestSample: PlannedSample | null = null
    for (let t = 0; t < cursors.length; t++) {
      const s = cursors[t].peek()
      if (!s) continue
      if (!bestSample || s.offset < bestSample.offset ||
        (s.offset === bestSample.offset && s.size < bestSample.size)) {
        bestSample = s
        bestT = t
      }
    }
    if (!bestSample || bestT < 0) break
    const sample = cursors[bestT].next()!
    const end = sample.offset + sample.size
    if (end > out.length) throw new SodaCryptoError('decrypted size mismatch')
    const sencSample = readSencForSample(sencTables[bestT], sample, cursors[bestT])
    if (!sencSample) continue
    const plain = decryptSencSample(keyBytes, out.subarray(sample.offset, end), sencSample)
    plain.copy(out, sample.offset)
  }
  // 把每条轨 stsd 里的 enca 还原成原始编码格式（frma 指向的 4 字节）。
  for (const tp of tracks) {
    if (tp.stsd) restoreOriginalFormat(out, tp.stsd[0], tp.stsd[1])
  }
  return out
}

/**
 * 按样本序号取 senc 记录。
 * 无 subsample：记录定长（iv_size），直接按序号直算偏移。
 * 有 subsample：记录变长，先用游标定位样本所属 chunk（拿 sencStart 与 chunk 内序号），
 * 再从该 chunk 首条记录逐条跳到目标样本 —— 避免每次从 0 重扫的 O(n²)。
 */
const readSencForSample = (table: SencTable | null, sample: PlannedSample, cursor: TrackSamples): SencSample | null => {
  if (!table) return null
  if (!table.hasSubs) {
    const ptr = SENC_HEADER_LEN + sample.index * table.ivSize
    const rec = readSencRecord(table.data, ptr, table.ivSize, false)
    return rec ? rec.sample : null
  }
  const loc = cursor.locateForSample(sample)
  if (!loc) return null
  let ptr = loc.sencStart
  for (let i = 0; i < loc.offsetInChunk; i++) {
    const next = skipSencRecord(table.data, ptr, table.ivSize, true)
    if (next === null) return null
    ptr = next
  }
  const rec = readSencRecord(table.data, ptr, table.ivSize, true)
  return rec ? rec.sample : null
}

interface TrackData {
  sizes: SampleSizes
  senc: SencTable | null
  stsd: [number, number] | null
  stsc: StscEntry[] | null
  chunks: number[] | null
}

/** 解析所有轨的样本表，产出每条轨的解密材料（senc / stsd / 样本布局）。 */
const planTrackSamples = (data: Buffer, moov: Mp4Box, mdats: Array<[number, number]>): TrackPlan[] => {
  if (mdats.length === 0) throw new SodaCryptoError('mdat box not found')
  const firstPayloadStart = mdats[0][0]
  const totalPayloadLen = mdats.reduce((sum, [, len]) => sum + len, 0)

  const moovEnd = Math.min(moov.offset + moov.size, data.length)
  const traks: Mp4Box[] = []
  let pos = moov.offset + 8
  for (;;) {
    const trak = findBox(data, 'trak', pos, moovEnd)
    if (!trak) break
    traks.push(trak)
    const next = trak.offset + trak.size
    if (next <= pos) break
    pos = next
  }
  if (traks.length === 0) throw new SodaCryptoError('trak box not found')

  const trackData: TrackData[] = []
  let anySenc = false
  let totalSamples = 0
  let totalSampleBytes = 0
  const moovLevelSenc = findBox(data, 'senc', moov.offset + 8, moovEnd)

  for (let trackIndex = 0; trackIndex < traks.length; trackIndex++) {
    const trak = traks[trackIndex]
    const mdia = childBox(data, 'mdia', trak)
    if (!mdia) throw new SodaCryptoError('mdia box not found')
    const minf = childBox(data, 'minf', mdia)
    if (!minf) throw new SodaCryptoError('minf box not found')
    const stbl = childBox(data, 'stbl', minf)
    if (!stbl) throw new SodaCryptoError('stbl box not found')

    const stsz = childBox(data, 'stsz', stbl)
    if (!stsz) throw new SodaCryptoError('stsz box not found')
    const remainingSamples = Math.max(0, MAX_PLAN_SAMPLES - totalSamples)
    const sizes = parseStszLayout(stsz.data, remainingSamples)
    if (!sizes) throw new SodaCryptoError('sample table is unreasonably large')
    totalSamples += sizesLen(sizes)
    const trackBytes = sizesTotalBytes(sizes)
    if (trackBytes === null) throw new SodaCryptoError('sample size overflow')
    totalSampleBytes += trackBytes
    if (totalSampleBytes > totalPayloadLen) throw new SodaCryptoError('decrypted size mismatch')

    let senc = childBox(data, 'senc', stbl) ?? findBoxDeep(data, 'senc', stbl.offset + 8, stbl.offset + stbl.size)
    if (!senc && trackIndex === 0) senc = moovLevelSenc
    let sencTable: SencTable | null = null
    if (senc) {
      const ivSize = defaultPerSampleIvSize(data, stbl.offset, stbl.offset + stbl.size)
      sencTable = parseSencTable(senc.data, ivSize, sizesLen(sizes))
      if (sencTable.count < sizesLen(sizes)) throw new SodaCryptoError('senc sample count mismatch')
    }
    anySenc = anySenc || sencTable !== null

    const stsdBox = childBox(data, 'stsd', stbl)
    const stsd: [number, number] | null = stsdBox ? [stsdBox.offset, Math.min(stsdBox.offset + stsdBox.size, data.length)] : null

    // 有样本的轨：stsc 与 stco/co64 要么都齐全，要么都没有（老合成文件走首尾相接兜底）。
    // 只缺一半、或表本身对不上，都按损坏处理。
    let stsc: StscEntry[] | null = null
    let chunks: number[] | null = null
    if (sizesLen(sizes) > 0) {
      const co64 = childBox(data, 'co64', stbl)
      const stco = childBox(data, 'stco', stbl)
      const stscBox = childBox(data, 'stsc', stbl)
      if (co64) chunks = parseCo64(co64.data)
      else if (stco) chunks = parseStco(stco.data)
      if (stscBox) stsc = parseStsc(stscBox.data)
      if (chunks === null && stsc === null) {
        // 两者都缺 → 走首尾相接老口径（anyWithoutTables 分支处理）
      } else if (chunks !== null && stsc !== null) {
        // 两者都齐 → 正常 chunk 表
      } else {
        throw new SodaCryptoError('incomplete sample table')
      }
      // 声明条目数大于实际可读条目数时 parse 返回 null；不能把截短后的表当完整表。
      if (chunks !== null && stsc !== null && (chunks.length === 0 || stsc.length === 0)) {
        throw new SodaCryptoError('invalid sample table')
      }
    }
    trackData.push({ sizes, senc: sencTable, stsd, stsc, chunks })
  }

  if (!anySenc) throw new SodaCryptoError('senc box not found')
  const anyWithTables = trackData.some((t) => sizesLen(t.sizes) > 0 && t.stsc !== null)
  const anyWithoutTables = trackData.some((t) => sizesLen(t.sizes) > 0 && t.stsc === null)
  if (anyWithTables && anyWithoutTables) throw new SodaCryptoError('incomplete sample table')

  // 老口径：按 trak 顺序首尾相接，从第一个 mdat 载荷起点开始。
  let legacyCursor = firstPayloadStart
  const plans: TrackPlan[] = []
  for (const track of trackData) {
    let layout: TrackPlan['layout']
    if (sizesLen(track.sizes) === 0) {
      layout = { legacy: false, chunks: [] }
    } else if (anyWithoutTables) {
      const start = legacyCursor
      const tb = sizesTotalBytes(track.sizes)
      if (tb === null) throw new SodaCryptoError('sample size overflow')
      legacyCursor += tb
      layout = { legacy: true, start }
    } else {
      const stsc = track.stsc
      const chunks = track.chunks
      if (!stsc || !chunks) throw new SodaCryptoError('incomplete sample table')
      const table = buildChunkTable(track.sizes, stsc, chunks)
      if (!table) throw new SodaCryptoError('invalid sample table')
      if (track.senc) attachSencStarts(table, track.senc)
      layout = { legacy: false, chunks: table }
    }
    plans.push({ sizes: track.sizes, senc: track.senc, stsd: track.stsd, layout })
  }
  return plans
}

/**
 * 判断一份 m4a 是否是汽水 CENC 加密流（有 senc box）。明文流返回 false。
 * 用于调用方在「PlayAuth 非空但流其实没加密」时避免误解密。
 */
export const hasSencBox = (fileData: Buffer): boolean => {
  const moov = findBox(fileData, 'moov', 0, fileData.length)
  if (!moov) return false
  return findBoxDeep(fileData, 'senc', moov.offset + 8, Math.min(moov.offset + moov.size, fileData.length)) !== null
}