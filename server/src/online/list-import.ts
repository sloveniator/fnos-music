// ---------------------------------------------------------------------------
// 清单文件导入 + 匹配打分（第十一轮，LenoMusic 吸收批次一）
// 参考 LenoMusic（Apache-2.0）import_list / match_score 口径独立实现，未复制代码：
// CSV/M3U/M3U8/TXT 解析（扩展名优先、内容兜底；表头别名、分隔符探测、
// #EXTINF 歌手-歌名、TXT 竖线/Tab）；打分满分 100（歌名 60/歌手 30/专辑 10，
// 版本标记不一致 -25 且硬上限 69，时长接近 +5/差太多 -15）；分档
// ≥85 高置信（自动勾选）/70-84 建议核对/50-69 低分/<50 未匹配；
// 清单没写歌手或并列最佳 ⇒ 最高 69 不自动勾，绝不默认取第一条。
// 本模块纯逻辑无 IO；全源搜索在 web/api 层复用 onlineSearchAll 后逐行打分。
// ---------------------------------------------------------------------------

export interface ImportRow {
title: string
artist: string
album: string
durationSec: number // 0 = 未知
filename: string
platform: string // 归一化音源 id（kw/wy/kg/soda/mg），未知为空
platformId: string
playlist: string
note: string
format: string
}

export interface ScoredCandidate {
score: number
tier: 'high' | 'mid' | 'low' | 'none'
tierLabel: string
}

const row = (p: Partial<ImportRow> & { title: string; format: string}): ImportRow => ({
artist: '', album: '', durationSec: 0, filename: '', platform: '', platformId: '',
playlist: '', note: '',...p,
})

const stripFence = (text: string): string => {
let t = text.trim()
if (t.startsWith('```')) {
const nl = t.indexOf('\n')
if (nl >= 0) t = t.slice(nl + 1)
t = t.trim()
if (t.endsWith('```')) t = t.slice(0, -3).trim()
}
return t
}

/** 时长文本 → 秒（纯秒数/小数秒/mm:ss；认不出 0） */
export const durationSecOf = (raw: string): number => {
const s = String(raw || '').trim()
if (!s) return 0
const m = /^(\d+):(\d{1,2})(?:\.\d+)?$/.exec(s)
if (m) return Number(m[1]) * 60 + Number(m[2])
if (/^\d+(?:\.\d+)?$/.test(s)) return Math.floor(Number(s))
return 0
}

export const normPlatform = (raw: string): string => {
const s = String(raw || '').trim().toLowerCase()
if (['网易云', '网易', 'netease', '网易云音乐', 'wy'].includes(s)) return 'wy'
if (['酷我', 'kuwo', 'kw'].includes(s)) return 'kw'
if (['酷狗', 'kugou', 'kg'].includes(s)) return 'kg'
if (['咪咕', 'migu', 'mg', '咪咕音乐'].includes(s)) return 'mg'
if (['汽水', 'soda', '汽水音乐'].includes(s)) return 'soda'
return ''
}

const headerField = (h: string): string => {
const x = h.trim().toLowerCase().replace(/[\s\t\ufeff]/g, '')
if (['歌名', '歌曲', '曲名', '标题', '歌曲名', 'title', 'name', 'song'].includes(x)) return 'title'
if (['歌手', '艺术家', '演唱者', '歌手名', 'artist', 'artists', 'singer'].includes(x)) return 'artist'
if (['专辑', '专辑名', 'album'].includes(x)) return 'album'
if (['时长', '时长(秒)', '时长（秒）', '秒', 'duration', 'duration(s)', 'time'].includes(x)) return 'duration'
if (['文件名', 'file', 'filename', 'file_name', 'path', '路径'].includes(x)) return 'filename'
if (['平台', 'platform', 'source', '音源'].includes(x)) return 'platform'
if (['平台id', 'platform_id', 'platformid', 'songid'].includes(x)) return 'platformId'
if (['歌单', '歌单名', 'playlist'].includes(x)) return 'playlist'
if (['备注', 'note', 'remark', '备注说明'].includes(x)) return 'note'
return ''
}

/** CSV 分词（引号包裹、双引号转义、分隔符,; Tab 探测） */
export const splitCsv = (text: string): string[][] => {
const firstLine = text.split(/\r\n?|\n/).find(l => l.trim()) || ''
const counts: [string, number][] = [',', ';', '\t'].map(d => [d, firstLine.split(d).length - 1])
counts.sort((a, b) => b[1] - a[1])
const delim = counts[0][1] > 0? counts[0][0]: ','
const table: string[][] = []
let cells: string[] = []
let cell = ''
let inQuote = false
const src = text.replace(/\r\n?/g, '\n')
for (let i = 0; i < src.length; i++) {
const c = src[i]
if (inQuote) {
if (c === '"') {
if (src[i + 1] === '"') { cell += '"'; i++} else inQuote = false
} else cell += c
} else if (c === '"') inQuote = true
else if (c === delim) { cells.push(cell); cell = ''}
else if (c === '\n') { cells.push(cell); cell = ''; table.push(cells); cells = []}
else cell += c
}
cells.push(cell)
table.push(cells)
return table.filter(r => r.some(c => c.trim()))
}

export const parseCsvList = (text: string): ImportRow[] => {
const table = splitCsv(stripFence(text))
if (!table.length) return []
const hasHdr = table[0].some(c => headerField(c))
const fields = hasHdr? table[0].map(headerField): ['title', 'artist', 'album', 'duration', 'filename']
const out: ImportRow[] = []
for (let r = hasHdr? 1: 0; r < table.length; r++) {
const cells = table[r]
const got: Record<string, string> = {}
cells.forEach((v, i) => { const f = fields[i]; if (f) got[f] = v.trim()})
if (!got.title) continue
out.push(row({
title: got.title, artist: got.artist || '', album: got.album || '',
durationSec: durationSecOf(got.duration || ''), filename: got.filename || '',
platform: normPlatform(got.platform || ''), platformId: got.platformId || '',
playlist: got.playlist || '', note: got.note || '', format: 'csv',
}))
}
return out
}

export const parseM3uList = (text: string): ImportRow[] => {
const out: ImportRow[] = []
let playlist = ''
let cur: Partial<ImportRow> | null = null
const flush = () => {
if (cur && cur.title) out.push(row({...(cur as ImportRow), playlist, format: 'm3u'}))
cur = null
}
for (const rawLine of String(text).split(/\r\n?|\n/)) {
const ln = rawLine.trim()
if (!ln) continue
if (ln.startsWith('#PLAYLIST:')) { playlist = ln.slice(10).trim(); continue}
if (ln.startsWith('#EXTINF:')) {
flush()
cur = { title: '', artist: '', album: '', durationSec: 0, filename: ''}
const rest = ln.slice(8)
const comma = rest.indexOf(',')
const dpart = comma >= 0? rest.slice(0, comma): rest
cur.durationSec = durationSecOf(dpart.trim())
if (comma >= 0) {
const namepart = rest.slice(comma + 1).trim()
const k = namepart.indexOf(' - ')
if (k >= 0) { cur.artist = namepart.slice(0, k).trim(); cur.title = namepart.slice(k + 3).trim()}
else cur.title = namepart
}
continue
}
if (ln.startsWith('#EXTALB:')) { if (cur) cur.album = ln.slice(8).trim(); continue}
if (ln.startsWith('#EXTART:')) { if (cur) cur.artist = ln.slice(8).trim(); continue}
if (ln.startsWith('#EXTFILE:')) { if (cur) cur.filename = ln.slice(9).trim(); continue}
if (ln.startsWith('#')) continue
// 路径/文件名行：收掉当前条目；无 EXTINF 时从文件名猜「歌手 - 歌名」
if (cur && cur.title) {
if (!cur.filename) cur.filename = ln
flush()
} else {
const base = ln.split(/[\\/]/).pop()!.replace(/\.[a-z0-9]{2,5}$/i, '')
const k = base.indexOf(' - ')
if (k >= 0) out.push(row({ title: base.slice(k + 3).trim(), artist: base.slice(0, k).trim(), filename: ln, playlist, format: 'm3u'}))
else if (base.trim()) out.push(row({ title: base.trim(), filename: ln, playlist, format: 'm3u'}))
}
}
flush()
return out
}

export const parseTxtList = (text: string): ImportRow[] => {
const out: ImportRow[] = []
for (const rawLine of String(text).split(/\r\n?|\n/)) {
const ln = rawLine.trim()
if (!ln || ln.startsWith('#')) continue
let title = '', artist = '', album = '', dur = '', filename = ''
if (ln.includes('\t')) {
const cells = ln.split('\t').map(c => c.trim())
;[title, artist, album, dur, filename] = [cells[0] || '', cells[1] || '', cells[2] || '', cells[3] || '', cells[4] || '']
} else {
const parts = ln.split('|').map(c => c.trim())
const first = parts[0]
const k = first.indexOf(' - ')
if (k >= 0) { title = first.slice(0, k).trim(); artist = first.slice(k + 3).trim()}
else title = first
album = parts[1] || ''; dur = parts[2] || ''; filename = parts[3] || ''
}
if (title) out.push(row({ title, artist, album, durationSec: durationSecOf(dur), filename, format: 'txt'}))
}
return out
}

export const detectListFormat = (filename: string, text: string): string => {
const n = String(filename || '').toLowerCase()
if (n.endsWith('.csv')) return 'csv'
if (n.endsWith('.m3u8')) return 'm3u8'
if (n.endsWith('.m3u')) return 'm3u'
if (n.endsWith('.txt')) return 'txt'
const t = stripFence(String(text || ''))
if (t.startsWith('#EXTM3U') || t.includes('#EXTINF')) return 'm3u'
const first = t.split(/\r\n?|\n/).find(l => l.trim()) || ''
if (first.includes(',') && first.split(',').some(c => headerField(c))) return 'csv'
return 'txt'
}

/** 解析清单文本（format 空=自动识别）；去重按归一化歌名+歌手只留首条 */
export const parseListText = (text: string, filename = '', format = ''): { format: string; rows: ImportRow[]} => {
const clean = String(text || '').replace(/^\ufeff/, '')
const fmt = format || detectListFormat(filename, clean)
const rows = fmt === 'csv'? parseCsvList(clean)
: (fmt === 'm3u' || fmt === 'm3u8')? parseM3uList(clean)
: parseTxtList(clean)
const seen = new Set<string>()
const deduped = rows.filter(r => {
const k = r.title.trim().toLowerCase() + '|' + r.artist.trim().toLowerCase()
if (seen.has(k)) return false
seen.add(k)
return true
})
return { format: fmt, rows: deduped}
}

// ---------------- 匹配打分（match_score 口径独立实现） ----------------

const VERSION_KEYWORDS = ['live', '现场', '伴奏', 'instrumental', 'inst', 'remix', 'dj', 'cover', '翻唱',
'demo', 'acoustic', 'karaoke', 'ktv', 'remaster', 'explicit', 'clean', 'radio',
'extended', 'unplugged', 'piano', 'tv size', 'solo', '加速', '降速', '升调',
'降调', '慢摇', '纯音乐', 'feat', 'ft.', 'feat.', '版']

/** 基础归一化：小写、去空白与常见标点（保留文字与数字） */
export const normText = (s: string): string =>
String(s || '').trim().toLowerCase().replace(/[\s\-–—_·.,，。()（）[\]'"!！?？:：;；/\\|&+*#@~`]/g, '')

const kwHit = (low: string, k: string): boolean => {
if (!k) return false
if (/[^\x00-\x7f]/.test(k)) return low.includes(k)
// 英文关键词须落在词边界，避免 cover 命中 Discover、live 命中 Alive
let i = low.indexOf(k)
while (i >= 0) {
const left = i > 0? low[i - 1]: ''
const right = i + k.length < low.length? low[i + k.length]: ''
if (!/[a-z0-9]/.test(left) &&!/[a-z0-9]/.test(right)) return true
i = low.indexOf(k, i + 1)
}
return false
}

const bracketParts = (title: string): { inner: string; start: number; end: number}[] => {
const out: { inner: string; start: number; end: number}[] = []
const re = /[([【]([^)\]】]{0,40})[)\]】]/g
let m: RegExpExecArray | null
while ((m = re.exec(title))) out.push({ inner: m[1], start: m.index, end: m.index + m[0].length})
return out
}

const isVersionBracket = (inner: string): boolean =>
inner.trim().length <= 24 && VERSION_KEYWORDS.some(k => kwHit(inner.toLowerCase(), k))

/** 版本标记集合（括号内命中版本词，归一化去重） */
export const versionTags = (title: string): string[] => {
const out: string[] = []
for (const p of bracketParts(String(title || ''))) {
if (!isVersionBracket(p.inner)) continue
const t = normText(p.inner)
if (t &&!out.includes(t)) out.push(t)
}
return out
}

/** 歌名核心：去掉版本括号后的归一化歌名（说明性括号保留） */
export const coreTitle = (title: string): string => {
const s = String(title || '')
let keep = ''
let last = 0
for (const p of bracketParts(s)) {
if (!isVersionBracket(p.inner)) continue
keep += s.slice(last, p.start)
last = p.end
}
keep += s.slice(last)
return normText(keep)
}

/** 歌手拆分：/ & 、;, ， feat. ft. x × and → 归一化集合 */
export const artistTokens = (artist: string): string[] => {
const parts = String(artist || '').toLowerCase()
.split(/\s*(?:\/|&|、|;|；|,|，|\bfeat\.?\b|\bft\.?\b|\bx\b|×|\band\b)\s*/)
const out: string[] = []
for (const p of parts) {
const t = normText(p)
if (t &&!out.includes(t)) out.push(t)
}
return out
}

export interface MatchInput { title: string; artist: string; album?: string; durationSec?: number}

/** 打分 0..100：歌名 60 / 歌手 30 / 专辑 10，版本与时长加减（见文件头） */
export const matchScore = (want: MatchInput, got: MatchInput): number => {
let s = 0
const n1 = normText(want.title), n2 = normText(got.title)
const c1 = coreTitle(want.title), c2 = coreTitle(got.title)
if (n1 && n1 === n2) s += 60
else if (c1 && c1 === c2) s += 55
else if (n1 && n2 && (n1.includes(n2) || n2.includes(n1))) {
const small = Math.min(n1.length, n2.length), big = Math.max(n1.length, n2.length)
if (small * 100 >= big * 60) s += 30
}
const k1 = artistTokens(want.artist), k2 = artistTokens(got.artist)
if (k1.length && k2.length) {
if (k1.some(x => k2.includes(x))) s += 30
else {
const na = normText(want.artist), nb = normText(got.artist)
if (na && nb && (na.includes(nb) || nb.includes(na))) s += 18
}
}
const al1 = normText(want.album || ''), al2 = normText(got.album || '')
if (al1 && al2) {
if (al1 === al2) s += 10
else if (al1.includes(al2) || al2.includes(al1)) s += 5
}
const v1 = versionTags(want.title), v2 = versionTags(got.title)
let vmis = false
if ((v1.length === 0)!== (v2.length === 0)) { s -= 25; vmis = true}
else if (v1.length &&!(v1.length === v2.length && v1.every(v => v2.includes(v)))) { s -= 25; vmis = true}
const d1 = want.durationSec || 0, d2 = got.durationSec || 0
if (d1 > 0 && d2 > 0) {
const diff = Math.abs(d1 - d2)
if (diff <= 3) s += 5
else if (diff > 15) s -= 15
}
if (vmis && s > 69) s = 69 // 版本不一致硬上限：不进自动勾选区间
return Math.max(0, Math.min(100, s))
}

/** 分档：清单没写歌手或并列最佳 ⇒ 最高 69（不自动勾） */
export const matchTier = (score: number, hasArtist: boolean, tie: boolean): ScoredCandidate => {
let p = score
if (!hasArtist && p > 69) p = 69
if (tie && p > 69) p = 69
if (p >= 85) return { score: p, tier: 'high', tierLabel: '高置信'}
if (p >= 70) return { score: p, tier: 'mid', tierLabel: '建议核对'}
if (p >= 50) return { score: p, tier: 'low', tierLabel: '低分'}
return { score: p, tier: 'none', tierLabel: '未匹配'}
}
