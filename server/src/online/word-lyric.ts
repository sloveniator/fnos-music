// ---------------------------------------------------------------------------
// 逐字歌词（第十一轮，LenoMusic 吸收批次一）
//   参考 LenoMusic（Apache-2.0，https://github.com/LenoMusic）逐字口径独立实现，
//   未复制其代码：酷我 lrcx 逐字标签 `<x,y>` 不是毫秒，而是按整份歌词
//   `[kuwo:N]` 定标度的编码值（N 按八进制解析，a=v/10、b=v%10，任一为 0 回退 1/1；
//   起点 ms=|x+y|/(a*2)，时长 ms=|x-y|/(b*2)）；`<0,0>` 打头行是译文行，并到上一句；
//   脏数据逐句校验（相对/绝对两条路任一成立才采用，都不成立整句丢弃逐字、
//   渲染退回逐行线性），句长按「下一个带逐字标签的行」算，避免词曲作者短行误杀。
//   本模块纯逻辑无 IO，可离线单测；服务端歌词接口用它把 lyric/lxlyric 文本
//   解析成结构化 wordLines 下发，网页/Android 据此卡拉 OK 刷色。
// ---------------------------------------------------------------------------

export interface WordSpanOut { t: number; d: number; text: string }
export interface WordLineOut { t: number; text: string; tr?: string; words?: WordSpanOut[] }
export interface WordLyricResult {
  /** 去逐字标签后的干净 LRC（译文行已并入 tr，不再单独成行） */
  lyric: string
  /** 译文 LRC（与主行同时间戳；无译文为空串） */
  tlyric: string
  /** 原始逐字文本（确有可信逐字行时才给，否则 null，前端据此决定是否刷色） */
  lxlyric: string | null
  /** 结构化行：words 缺省 = 该句无可信逐字数据，退回逐行 */
  wordLines: WordLineOut[]
  /** 有可信逐字数据的行数 */
  wordLineCount: number
}

interface RawWord { start: number; end: number; text: string }
interface RawLine { t: number; text: string; tr: string; words: RawWord[] }

const TIME_TAG = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/

/** `[kuwo:N]` 标度：N 八进制，a=v/10、b=v%10，任一为 0 或无标签回退 1/1 */
export const kuwoScale = (raw: string): { a: number; b: number } => {
  const m = /\[kuwo:([0-7]+)\]/.exec(raw || '')
  if (!m) return { a: 1, b: 1 }
  const v = parseInt(m[1], 8)
  if (!v || v <= 0) return { a: 1, b: 1 }
  const a = Math.floor(v / 10)
  const b = v % 10
  if (a === 0 || b === 0) return { a: 1, b: 1 }
  return { a, b }
}

/** 单个逐字标签内层 `x,y` → {start,dur}（秒）；认不出返回 null（调用方整段退回线性） */
export const parseWordTag = (tag: string, scale: { a: number; b: number }): { start: number; dur: number } | null => {
  const parts = String(tag || '').split(',')
  if (parts.length < 2) return null
  const xa = parts[0].trim()
  // 兼容 mm:ss 形式起点（老数据/其它来源）：直接当秒、时长记 0
  const tm = /^(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(xa)
  if (tm) {
    const frac = tm[3] ? Number(tm[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0
    return { start: Number(tm[1]) * 60 + Number(tm[2]) + frac, dur: 0 }
  }
  if (!/^-?\d+$/.test(xa)) return null
  const x = parseInt(xa, 10)
  const y = /^-?\d+$/.test(parts[1].trim()) ? parseInt(parts[1].trim(), 10) : 0
  const a = scale.a > 0 ? scale.a : 1
  const b = scale.b > 0 ? scale.b : 1
  return {
    start: Math.abs(x + y) / (a * 2) / 1000,
    dur: Math.abs(x - y) / (b * 2) / 1000,
  }
}

const fmtTag = (t: number): string => {
  const ms = Math.max(0, Math.round(t * 1000))
  const mm = String(Math.floor(ms / 60000)).padStart(2, '0')
  const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')
  return `[${mm}:${ss}.${String(ms % 1000).padStart(3, '0')}]`
}

/**
 * 解析整份歌词文本（普通 LRC / 酷我 lrcx 均可）。
 * - 行首多个时间戳：逐字数据随行复制
 * - `<0,0>` 打头：译文行并到上一句 tr（译文并行保留，不单独成行）
 * - 逐字脏数据逐句校验：相对（行内）/绝对（歌内）两路任一成立采用，
 *   都不成立整句丢弃 words（文本保留，渲染退回逐行线性），绝不报错
 */
export const parseWordLyric = (raw: string): WordLyricResult => {
  const empty: WordLyricResult = { lyric: '', tlyric: '', lxlyric: null, wordLines: [], wordLineCount: 0 }
  if (!raw || !String(raw).trim()) return empty
  const text = String(raw).replace(/\r\n?/g, '\n')
  const scale = kuwoScale(text)
  const lines: RawLine[] = []

  for (const rawLine of text.split('\n')) {
    let rest = rawLine
    const times: number[] = []
    for (;;) {
      const m = TIME_TAG.exec(rest)
      if (!m) break
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0
      times.push(Number(m[1]) * 60 + Number(m[2]) + frac)
      rest = rest.slice(m[0].length)
    }
    if (!times.length) continue // 元信息/纯文本行跳过（与既有 parseLrc 口径一致）
    // 剥逐字标签 + 收每个字的起点；标签后到下一个标签前的每个字共用该标签
    let plain = ''
    const words: RawWord[] = []
    let cur: { start: number; dur: number } | null = null
    let zeroLead = false
    let seenTag = false
    let i = 0
    while (i < rest.length) {
      if (rest[i] === '<') {
        const j = rest.indexOf('>', i + 1)
        if (j < 0) { // 不闭合当普通字符，别吞内容
          plain += '<'
          if (cur) words.push({ start: cur.start, end: cur.start + cur.dur, text: '<' })
          i++
          continue
        }
        const tag = rest.slice(i + 1, j).trim()
        if (!seenTag && tag.split(',')[0].trim() === '0') zeroLead = true
        seenTag = true
        const w = parseWordTag(tag, scale)
        if (w) cur = w
        i = j + 1
      } else {
        const ch = rest[i]
        plain += ch
        if (cur) words.push({ start: cur.start, end: cur.start + cur.dur, text: ch })
        i++
      }
    }
    plain = plain.trim()
    if (!plain) continue
    if (zeroLead && lines.length) {
      const last = lines[lines.length - 1]
      last.tr = last.tr ? last.tr + ' ' + plain : plain
      continue
    }
    for (const t of times) {
      lines.push({ t, text: plain, tr: '', words: words.map(w => ({ ...w })) })
    }
  }
  if (!lines.length) return empty
  lines.sort((a, b) => a.t - b.t) // Array.sort 稳定，同时间保持原序

  // 逐句校验：句长按下一个带逐字标签的行算（词/曲作者短行不误杀长句）
  let wordLineCount = 0
  const wordLines: WordLineOut[] = lines.map((ln, idx) => {
    const out: WordLineOut = { t: ln.t, text: ln.text }
    if (ln.tr) out.tr = ln.tr
    if (!ln.words.length) return out
    let nextT = ln.t + 30
    for (let j = idx + 1; j < lines.length; j++) {
      if (lines[j].words.length) { nextT = lines[j].t; break }
    }
    const dur = Math.max(0.3, nextT - ln.t)
    // 前缀最大抹平回跳
    const starts: number[] = []
    let mx = -Infinity
    for (const w of ln.words) { mx = Math.max(mx, w.start); starts.push(mx) }
    const first = starts[0]
    const last = starts[starts.length - 1]
    const limFirst = Math.max(2.0, dur * 1.3 + 0.8)
    const limSpan = Math.max(1.5, dur * 1.6 + 1.0)
    const span = last - first
    // 先判绝对：绝对值往往也满足相对形式条件，先判相对会把时间翻倍
    const abs = first >= ln.t - 0.35 && first <= ln.t + limFirst && span <= limSpan
    const rel = first <= limFirst && span <= limSpan
    if (!abs && !rel) return out // 脏句整段丢弃，退回逐行
    const base = abs ? 0 : ln.t
    out.words = ln.words.map((w, k) => ({
      t: +(base + starts[k]).toFixed(3),
      d: +Math.max(0, w.end - w.start).toFixed(3),
      text: w.text,
    }))
    wordLineCount++
    return out
  })

  const lyric = wordLines.map(l => fmtTag(l.t) + l.text).join('\n')
  const tlyric = wordLines.filter(l => l.tr).map(l => fmtTag(l.t) + l.tr).join('\n')
  return {
    lyric,
    tlyric,
    lxlyric: wordLineCount ? text : null,
    wordLines,
    wordLineCount,
  }
}

/** 歌词接口统一补逐字：输入 {lyric,tlyric,lxlyric?}，输出带 wordLines 的完整结果 */
export const enrichLyric = (input: { lyric?: string; tlyric?: string; lxlyric?: string | null }): {
  lyric: string; tlyric: string; lxlyric: string | null; wordLines: WordLineOut[]; wordLineCount: number
} => {
  const src = (input.lxlyric && String(input.lxlyric).includes('<')) ? String(input.lxlyric) : (input.lyric || '')
  const parsed = parseWordLyric(src)
  if (!parsed.wordLines.length) {
    return { lyric: input.lyric || '', tlyric: input.tlyric || '', lxlyric: null, wordLines: [], wordLineCount: 0 }
  }
  return {
    lyric: parsed.lyric || input.lyric || '',
    // 外部译文（网易 tlyric）优先；lrcx 内嵌 <0,0> 译文作补充
    tlyric: input.tlyric || parsed.tlyric,
    lxlyric: parsed.lxlyric,
    wordLines: parsed.wordLines,
    wordLineCount: parsed.wordLineCount,
  }
}
