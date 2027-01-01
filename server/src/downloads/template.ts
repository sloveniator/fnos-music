// ---------------------------------------------------------------------------
// 目录 / 文件名模板（第十二轮，LenoMusic 吸收批次二）
// 参考 LenoMusic（Apache-2.0）lib/core/name_template.leno 口径独立实现，未复制代码：
// 变量 {title}{artist}{artists}{album}{year}{platform}{source}{quality}
// {playlist}{track}{ext}，支持 {track:02} 补零；
// 消毒按 Windows 最严口径（控制字符与 \ /: *? " < > | 换 _，尾点/尾空格去掉，
// CON/PRN/AUX/NUL/COM1-9/LPT1-9 保留名加 _ 前缀）；空括号 []()（）收掉；
// 目录按 / 分段逐段渲染+消毒+空段跳过、最多 6 级；文件名限 120 字符。
// 本模块纯逻辑无 IO，服务端落盘与设置预览共用同一份规则，避免预览与实际漂移。
// ---------------------------------------------------------------------------

export type ConflictPolicy = 'skip' | 'rename' | 'overwrite'

export interface DownloadSettings {
pathTpl: string
nameTpl: string
conflict: ConflictPolicy
concurrency: number
}

/** 默认值与第十二轮之前的落盘行为一致（歌手/专辑/曲名、冲突跳过、并行 3），不静默改变老用户目录结构 */
export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = {
pathTpl: '{artist}/{album}',
nameTpl: '{title}',
conflict: 'skip',
concurrency: 3,
}

export const TEMPLATE_VARS = [
'title', 'artist', 'artists', 'album', 'year', 'platform', 'source',
'quality', 'playlist', 'track', 'ext',
] as const

export interface TemplateCtx {
title: string
artist: string
artists?: string
album: string
year?: string
platform: string
source: string
quality: string
playlist: string
track: string
ext: string
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** 文件名消毒：非法字符换 _、去尾点尾空格、保留设备名加前缀 */
export const sanitizeName = (s: string): string => {
let r = String(s?? '').replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').trim()
while (r.endsWith('.')) r = r.slice(0, -1).trim()
if (RESERVED.test(r)) r = '_' + r
return r
}

/** 模板里用到的变量名（去重、按出现顺序） */
export const templateVars = (tpl: string): string[] => {
const out: string[] = []
const re = /\{([^{}]*)\}/g
let m: RegExpExecArray | null
while ((m = re.exec(String(tpl?? '')))) {
const name = m[1].split(':')[0].trim()
if (name &&!out.includes(name)) out.push(name)
}
return out
}

/** 模板校验：返回错误说明，空串=通过。空模板合法（走默认/平铺语义由调用方定） */
export const validateTemplate = (tpl: string): string => {
const t = String(tpl?? '')
if (!t) return ''
if (t.length > 200) return '模板过长（最多 200 字符）'
const opens = (t.match(/\{/g) || []).length
const closes = (t.match(/\}/g) || []).length
if (opens!== closes) return '花括号不配对（{ 与 } 数量不一致）'
for (const v of templateVars(t)) {
if (!(TEMPLATE_VARS as readonly string[]).includes(v)) return '未知变量：{' + v + '}'
}
return ''
}

const stripEmptyBrackets = (s: string): string => s
.replace(/\[\s*\]/g, '').replace(/\(\s*\)/g, '')
.replace(/（\s*）/g, '').replace(/【\s*】/g, '')

/** 渲染一段模板；ctx 缺失变量按空串，{track:02} 对纯数字补零 */
export const renderTemplate = (tpl: string, ctx: Partial<TemplateCtx>): string =>
String(tpl?? '').replace(/\{([^{}]*)\}/g, (_all, raw: string) => {
const [namePart, widthPart] = raw.split(':')
const name = namePart.trim()
let val = String((ctx as Record<string, unknown>)[name]?? '')
const width = parseInt((widthPart || '').trim(), 10)
if (width > 0 && /^\d+$/.test(val)) val = val.padStart(width, '0')
return val
})

/** 文件名主干（不含扩展名）：渲染→收空括号→消毒→压空格→空则 fallback→限长 120 */
export const renderFileName = (tpl: string, ctx: Partial<TemplateCtx>, fallback: string): string => {
let r = tpl? sanitizeName(stripEmptyBrackets(renderTemplate(tpl, ctx))).replace(/ {2,}/g, ' ').trim(): ''
if (!r || r === '.' || r === '..') r = sanitizeName(fallback) || 'unknown'
if (r.length > 120) r = r.slice(0, 120).trim()
return r
}

/** 目录相对路径段：按 / 或 \ 分段，逐段渲染+消毒，空段跳过，最多 6 级；.. 段消毒后不会越界 */
export const renderSubdir = (tpl: string, ctx: Partial<TemplateCtx>): string[] => {
if (!tpl) return []
const out: string[] = []
for (const part of String(tpl).replace(/\\/g, '/').split('/')) {
const seg = sanitizeName(stripEmptyBrackets(renderTemplate(part.trim(), ctx))).trim()
if (!seg || seg === '.' || seg === '..') continue
out.push(seg.length > 80? seg.slice(0, 80).trim(): seg)
if (out.length >= 6) break
}
return out
}

export interface Preset { id: string, label: string, tpl: string, hint: string}

export const PATH_PRESETS: Preset[] = [
{ id: 'flat', label: '平铺', tpl: '', hint: '所有歌曲直接放下载目录'},
{ id: 'artist', label: '按歌手', tpl: '{artist}', hint: '下载目录/歌手/文件名'},
{ id: 'artist_album', label: '按歌手/专辑（默认）', tpl: '{artist}/{album}', hint: '与此前落盘结构一致'},
{ id: 'platform', label: '按平台', tpl: '{platform}', hint: '按下载来源分目录'},
{ id: 'platform_artist', label: '按平台/歌手', tpl: '{platform}/{artist}', hint: '区分来源再按歌手'},
{ id: 'playlist', label: '按歌单', tpl: '{playlist}', hint: '导入歌单时一个歌单一个文件夹（无歌单名时平铺）'},
]

export const NAME_PRESETS: Preset[] = [
{ id: 'title', label: '歌名（默认）', tpl: '{title}', hint: '与此前落盘命名一致'},
{ id: 'title_artist', label: '歌名 - 歌手', tpl: '{title} - {artist}', hint: '平铺目录下便于辨认'},
{ id: 'artist_title', label: '歌手 - 歌名', tpl: '{artist} - {title}', hint: '按歌手排序'},
{ id: 'title_artist_q', label: '歌名 - 歌手 [音质]', tpl: '{title} - {artist} [{quality}]', hint: '一眼看出格式'},
{ id: 'track_title', label: '序号 歌名 - 歌手', tpl: '{track:02} {title} - {artist}', hint: '按歌单顺序排列'},
]

export const clampConflict = (v: unknown): ConflictPolicy =>
v === 'rename' || v === 'overwrite'? v: 'skip'

export const clampConcurrency = (v: unknown): number => {
const n = Math.floor(Number(v))
if (!Number.isFinite(n)) return DEFAULT_DOWNLOAD_SETTINGS.concurrency
return Math.min(8, Math.max(1, n))
}

/** 归一化下载设置（脏值回落默认）；模板非法时抛错由调用方转 400 */
export const normalizeDownloadSettings = (raw: unknown): DownloadSettings => {
const o = (raw && typeof raw === 'object'? raw: {}) as Record<string, unknown>
const pathTpl = typeof o.pathTpl === 'string'? o.pathTpl.trim(): DEFAULT_DOWNLOAD_SETTINGS.pathTpl
const nameTpl = typeof o.nameTpl === 'string'? o.nameTpl.trim(): DEFAULT_DOWNLOAD_SETTINGS.nameTpl
const err = validateTemplate(pathTpl) || validateTemplate(nameTpl)
if (err) throw new Error(err)
return {
pathTpl,
nameTpl,
conflict: clampConflict(o.conflict),
concurrency: clampConcurrency(o.concurrency),
}
}

/**
* 冲突策略纯判定：给定目标是否已存在与 exists 探针，返回动作与最终文件名。
* skip=不下载；overwrite=调用方先把旧文件移入回收站再用原名；rename=依次试 (2)(3)…
*/
export const resolveConflict = (
fileName: string,
policy: ConflictPolicy,
exists: (name: string) => boolean,
): { action: 'use' | 'skip' | 'overwrite', fileName: string} => {
if (!exists(fileName)) return { action: 'use', fileName}
if (policy === 'skip') return { action: 'skip', fileName}
if (policy === 'overwrite') return { action: 'overwrite', fileName}
const dot = fileName.lastIndexOf('.')
const stem = dot > 0? fileName.slice(0, dot): fileName
const ext = dot > 0? fileName.slice(dot): ''
for (let i = 2; i < 1000; i++) {
const cand = `${stem} (${i})${ext}`
if (!exists(cand)) return { action: 'use', fileName: cand}
}
return { action: 'skip', fileName}
}

/** 设置页实时预览的示例上下文（服务端预览接口与前端本地预览共用同一示例） */
export const PREVIEW_CTX: TemplateCtx = {
title: '晴天', artist: '周杰伦', artists: '周杰伦', album: '叶惠美', year: '2003',
platform: '酷我音乐', source: 'kw', quality: 'MP3', playlist: '我的歌单', track: '3', ext: 'mp3',
}

/** 预览相对路径（目录段 + 文件名.扩展名），与落盘同一渲染函数 */
export const previewPath = (s: DownloadSettings, ctx: TemplateCtx = PREVIEW_CTX): string => {
const dirs = renderSubdir(s.pathTpl, ctx)
const name = renderFileName(s.nameTpl, ctx, ctx.title) + '.' + ctx.ext
return [...dirs, name].join('/')
}
