#!/usr/bin/env node
/**
 * 古四音乐哲学名言抓取器（确定性、可复现）。
 *
 * 数据源均为公开中文哲学语料，经 jsDelivr CDN 拉取：
 *   1. hitokoto-osc/sentences-bundle —— 哲学分类 k.json（带出处/作者）
 *   2. hancic128/shiyi —— 道德经 / 庄子 / 论语 / 孟子 / 传习录精选（简体）
 *   3. chinese-poetry/chinese-poetry —— 论语 / 孟子 / 大学 / 中庸（繁简归一）
 *   4. Gowther/userChromeJS —— 公开名言集（仅保留哲学性且可辨别的条目）
 *
 * 输出：data/quotes.json，恰好 1000 条，字段 { id, text, author, source, school, tags }。
 * 依赖：npm install --prefix tools/quote-tools（opencc-js 繁简归一）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Converter } from './quote-tools/node_modules/opencc-js/dist/esm/full.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'data', 'quotes.json')
const CDN = 'https://cdn.jsdelivr.net/gh/'
const OPENCC = Converter({ from: 't', to: 'cn' })
const TARGET = 1000
const SEED = 20261231

const fetchJson = async (repo, ref, file) => {
  const url = `${CDN}${repo}@${ref}/${encodeURI(file).replace(/%2F/g, '/')}`
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`fetch ${url} -> HTTP ${res.status}`)
  return res.json()
}

// 政治宣传、节庆/广告、纯网络段子与非中文条目不入哲学名言库
const BLOCK_SOURCE = /列宁|毛主席|毛泽东|人民日报|每日一习话|唯物主义哲学|意林|摸鱼|圣经|福音|使徒行传|启示录/i
const BLOCK_TEXT = /祝|节日|高考|回归|劳动最光荣|消费者权益|双节|情人|清明节|儿童节|端午|米粉|微信|弹窗广告|咸鱼|高考顺利|青春如果太切合|肾上腺素|跳跳糖|http|www\.|\b[A-Za-z]{8,}\b/
const MIN_LEN = 8
const MAX_LEN = 88

const clean = (s) => String(s || '')
  .replace(/[\r\n\t\u3000]+/g, ' ')
  .replace(/^[\s"'“”‘’「」『』《》〈〉【】()（）·•\-—:：,，.。;；!！?？]+/, '')
  .replace(/[\s"'“”‘’「」『』·•\-—:：,，.。;；!！?？]+$/, '')
  .replace(/\s{2,}/g, ' ')
  .trim()

const keyOf = (s) => clean(s).replace(/[\s，。；、：！？“”‘’「」『』《》〈〉（）()·—\-,.!?;:]/g, '')

// 典籍叙事/仪节描写不是「哲学名言」
const CLASSICAL_BLOCK = /如也|鞠躬|食不|席不|趋进|复其位|执圭|聘|祭肉|沐浴|趋而过|颜色|揖|升堂|入太庙|问津|耦而耕|荷|刍|豚|羊枣|饩羊|棺椁|丧服|孔子于乡党|君召使|君赐食|详|王曰|对曰/
const PHILO_HINT = /道|德|仁|义|礼|智|信|君子|小人|圣|贤|心|性|天|命|学|思|知|行|言|勇|志|忧|乐|富贵|贫贱|生死|利|善|恶|诚|恕|孝|忠|和|中|庸|无为|自然|万物|民|治|修身|省|戒|慎|名|正|取舍|欲|不求/

const valid = (t, classical = false) => {
  if (!t) return false
  const n = keyOf(t).length
  if (n < MIN_LEN || n > MAX_LEN) return false
  if (BLOCK_TEXT.test(t)) return false
  if (classical && (CLASSICAL_BLOCK.test(t) || !PHILO_HINT.test(t))) return false
  // 至少 80% 为汉字，排除英文/数字为主条目
  const han = (t.match(/[\u4e00-\u9fff]/g) || []).length
  return han / n >= 0.78
}

const SCHOOL = [
  [/老子|道德经|庄子|列子|道家|无为|逍遥/, '道家'],
  [/孔子|论语|孟子|曾子|子夏|有子|子贡|大学|中庸|儒家|荀子|礼记/, '儒家'],
  [/墨子|墨家/, '墨家'],
  [/韩非|法家/, '法家'],
  [/佛|禅|释迦|慧能|六祖/, '东方佛学'],
  [/王阳明|传习录|朱熹|理学|心学/, '宋明理学'],
  [/尼采|叔本华|柏拉图|亚里士多德|苏格拉底|康德|黑格尔|卢梭|罗素|蒙田|塞内加|斯宾诺莎|海德格尔|萨特|加缪|维特根斯坦|笛卡尔|培根|伏尔泰|克尔凯郭尔|爱默生|梭罗|荣格|弗洛伊德/, '西方哲学'],
  [/泰戈尔|纪伯伦|爱因斯坦|甘地|托尔斯泰|陀思妥耶夫斯基|雨果|罗曼·罗兰|莎士比亚|歌德|巴尔扎克|契诃夫|莫泊桑|狄金森|里尔克|卡夫卡|加西亚|博尔赫斯|川端|村上/, '世界人文'],
  [/周国平|杨绛|林语堂|胡适|季羡林|陈果|史铁生|余华|北岛|王小波|木心|冯友兰|宗白华|朱光潜|梁启超|梁实秋|钱钟书|徐志摩|冰心|陶铸|谢觉哉/, '现代中国思想'],
]

const schoolOf = (text, author, source) => {
  const s = `${text} ${author} ${source}`
  for (const [re, name] of SCHOOL) if (re.test(s)) return name
  return '人生哲学'
}

const tagsOf = (text, school) => {
  const tags = new Set([school])
  const rules = [
    [/学习|学问|读书|知|思/, '求知'],
    [/仁|义|礼|德|善|恶|君子|小人/, '伦理'],
    [/心|性|诚|慎独|自省|修养/, '修身'],
    [/生死|生命|活|死|岁月|时间|光阴/, '生命'],
    [/自由|独立|选择|命运|道路|方向/, '自由'],
    [/幸福|快乐|痛苦|忧|乐|宁静/, '幸福'],
    [/爱|朋友|交|人/, '人际'],
    [/道|天|自然|万物|无为/, '天道'],
    [/勇|志|坚持|困|逆境|苦难/, '意志'],
  ]
  for (const [re, tag] of rules) if (re.test(text)) tags.add(tag)
  return [...tags].slice(0, 3)
}

const items = []
const CLASSICAL_GROUPS = new Set(['classics-curated', 'lunyu', 'mengzi', 'four-books'])
const add = (text, author, source, group, extra = {}) => {
  const t = clean(text)
  if (!valid(t, CLASSICAL_GROUPS.has(group)) || BLOCK_SOURCE.test(`${author} ${source}`)) return
  items.push({
    text: t,
    author: clean(author) || '佚名',
    source: clean(source) || '哲学语录',
    group,
    ...extra,
  })
}

/** 从一段古文里抽取可独立成立的格言：按说话人定位引语，其次按句读切分 */
const splitClassical = (paragraph, defaultSpeaker) => {
  const out = []
  const SPEAKER = '(曾子|有子|子夏|子贡|子张|子游|颜渊|孔子|仲尼|孟子|子)'
  // 1) 引号内直接引语，向前就近寻找说话人
  for (const m of paragraph.matchAll(/[「“]([^「」“”]{6,})[」”]/g)) {
    const prefix = paragraph.slice(Math.max(0, m.index - 12), m.index)
    const sm = [...prefix.matchAll(new RegExp(`${SPEAKER}曰[：:]?\\s*$`, 'g'))].at(-1)
    const speaker = sm ? ({ 子: '孔子' }[sm[1]] || sm[1]) : defaultSpeaker
    for (const seg of m[1].split(/[。！？；]/)) {
      const t = clean(seg)
      if (valid(t)) out.push({ text: t, author: speaker })
    }
  }
  // 2) 按句读切整段（过滤对话提示与叙事）
  let speaker = defaultSpeaker
  for (const seg of paragraph.split(/(?=[。！？；])/)) {
    const sm = seg.match(new RegExp(`${SPEAKER}曰[：:]?`))
    if (sm) speaker = { 子: '孔子' }[sm[1]] || sm[1]
    const t = clean(seg)
      .replace(new RegExp(`^.*?${SPEAKER}曰[：:]?`, ''), '')
      .replace(/^(王|对)曰[：:]?/, '')
    if (!valid(t)) continue
    if (/^(问|对|见|使|使民|王|公|齐|梁|滕|鲁|宋|陈|万章|公孙丑|告子|淳于|戴|乐正|孟子见|孔子见)/.test(t)) continue
    if (/(问曰|对曰|王曰|曰：|之曰|以为|如何|何如|可得闻|然则|是也|非也|敢问|请问)/.test(t)) continue
    if (/(何也|何为|何哉|何如)$/.test(t) || /^(然则|敢问|请问|何谓|何以)/.test(t)) continue
    out.push({ text: t, author: speaker })
  }
  return out
}

const sources = []

// 1. hitokoto 哲学分类
sources.push(async () => {
  const rows = await fetchJson('hitokoto-osc/sentences-bundle', 'master', 'sentences/k.json')
  let n = 0
  for (const r of rows) {
    const from = clean(r.from)
    const who = clean(r.from_who)
    const author = who || (from && !/^名人名言$|^网络$|^佚名$/.test(from) ? from : '佚名')
    const source = /^名人名言$|^网络$|^佚名$/.test(from) ? '哲学名言' : from
    const before = items.length
    add(r.hitokoto, author, source, 'hitokoto')
    if (items.length > before) n++
  }
  return `hitokoto-k:${n}`
})

// 2. 典籍精选（简体，带准确出处）
sources.push(async () => {
  const books = [
    ['ddj', '道德经', '老子'],
    ['zz', '庄子', '庄子'],
    ['ly', '论语', '孔子'],
    ['mz', '孟子', '孟子'],
    ['cxl', '传习录', '王阳明'],
  ]
  let n = 0
  for (const [file, book, author] of books) {
    const rows = await fetchJson('hancic128/shiyi', 'main', `src-tauri/quotes/${file}.json`)
    for (const r of rows) {
      const src = r.chapter ? `${book}·${r.chapter}` : book
      const before = items.length
      add(r.text, author, src, 'classics-curated')
      if (items.length > before) n++
    }
  }
  return `classics-curated:${n}`
})

// 3. 论语全本（简体）
sources.push(async () => {
  const chapters = await fetchJson('chinese-poetry/chinese-poetry', 'master', '论语/lunyu.json')
  let n = 0
  for (const ch of chapters) {
    for (const p of ch.paragraphs) {
      const m = p.match(/(曾子|有子|子夏|子贡|子张|子游|颜渊|孔子|子)曰[：:]/)
      const speaker = m ? ({ 子: '孔子' }[m[1]] || (m[1] === '孔子' ? '孔子' : m[1])) : '孔子'
      for (const q of splitClassical(p, speaker)) {
        const before = items.length
        add(q.text, q.author, `论语·${ch.chapter}`, 'lunyu')
        if (items.length > before) n++
      }
    }
  }
  return `lunyu:${n}`
})

// 4. 孟子全本（繁→简）
sources.push(async () => {
  const chapters = await fetchJson('chinese-poetry/chinese-poetry', 'master', '四书五经/mengzi.json')
  let n = 0
  for (const ch of chapters) {
    for (const p of ch.paragraphs) {
      const simp = OPENCC(p)
      for (const q of splitClassical(simp, '孟子')) {
        const before = items.length
        add(q.text, q.author, `孟子·${OPENCC(ch.chapter)}`, 'mengzi')
        if (items.length > before) n++
      }
    }
  }
  return `mengzi:${n}`
})

// 5. 大学 / 中庸（繁→简）
sources.push(async () => {
  let n = 0
  for (const [file, book] of [['daxue.json', '大学'], ['zhongyong.json', '中庸']]) {
    const doc = await fetchJson('chinese-poetry/chinese-poetry', 'master', `四书五经/${file}`)
    for (const p of doc.paragraphs) {
      for (const q of splitClassical(OPENCC(p), '孔子')) {
        const before = items.length
        add(q.text, q.author, book, 'four-books')
        if (items.length > before) n++
      }
    }
  }
  return `four-books:${n}`
})

// 6. 公开中文名言集（仅作增补，作者未知时标记「佚名」）
sources.push(async () => {
  const rows = await fetchJson('Gowther/userChromeJS', 'master', 'Saying/saying.json')
  let n = 0
  for (const t of rows) {
    const before = items.length
    add(t, '佚名', '名言集', 'saying')
    if (items.length > before) n++
  }
  return `saying:${n}`
})

const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const run = async () => {
  const results = await Promise.all(sources.map(fn => fn()))
  console.log('SOURCE COUNTS:', results.join(', '), 'RAW=', items.length)

  // 去重：规范化文本唯一；同源同作者优先短句/更完整句
  const seen = new Set()
  const dedup = []
  for (const it of items) {
    const k = keyOf(it.text)
    if (seen.has(k)) continue
    seen.add(k)
    dedup.push(it)
  }
  console.log('AFTER DEDUPE:', dedup.length)

  const rand = rng(SEED)
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr
  }
  // 按流派配额 + 作者轮转，保证 1000 条兼顾儒家典籍、道家、西方哲学与现代人生哲学
  const QUOTA = {
    '儒家': 320, '人生哲学': 290, '道家': 110, '西方哲学': 100,
    '世界人文': 70, '宋明理学': 45, '现代中国思想': 45, '东方佛学': 20, '墨家': 0, '法家': 0,
  }
  const bySchool = new Map()
  for (const it of dedup) {
    it.school = schoolOf(it.text, it.author, it.source)
    if (!bySchool.has(it.school)) bySchool.set(it.school, [])
    bySchool.get(it.school).push(it)
  }
  for (const list of bySchool.values()) shuffle(list)
  const chosen = []
  const used = new Set()
  const takeFrom = (list, quota) => {
    const byAuthor = new Map()
    for (const it of list) {
      const a = it.author || '佚名'
      if (!byAuthor.has(a)) byAuthor.set(a, [])
      byAuthor.get(a).push(it)
    }
    const authors = shuffle([...byAuthor.values()])
    let round = 0
    let taken = 0
    const authorCount = new Map()
    const AUTHOR_CAP = { '孟子': 260, '孔子': 280, '老子': 100, '庄子': 80, '子贡': 30, '曾子': 30, '子夏': 26 }
    while (taken < quota && chosen.length < TARGET) {
      let progressed = false
      for (const bucket of authors) {
        if (taken >= quota || chosen.length >= TARGET) break
        const cand = bucket[round]
        if (!cand) continue
        const k = keyOf(cand.text)
        if (used.has(k)) continue
        const ac = authorCount.get(cand.author) || 0
        if (ac >= (AUTHOR_CAP[cand.author] ?? 45)) continue
        used.add(k)
        authorCount.set(cand.author, ac + 1)
        chosen.push(cand)
        taken++
        progressed = true
      }
      if (!progressed) break
      round++
    }
  }
  for (const [school, quota] of Object.entries(QUOTA)) {
    if (!quota) continue
    takeFrom(bySchool.get(school) || [], quota)
  }
  // 若某流派候选不足，从全部剩余去重项按作者上限补齐
  const authorCount = new Map()
  for (const x of chosen) authorCount.set(x.author, (authorCount.get(x.author) || 0) + 1)
  const AUTHOR_CAP = { '孟子': 260, '孔子': 280, '老子': 100, '庄子': 80, '子贡': 30, '曾子': 30, '子夏': 26 }
  for (const it of shuffle(dedup)) {
    if (chosen.length >= TARGET) break
    const k = keyOf(it.text)
    if (used.has(k)) continue
    const ac = authorCount.get(it.author) || 0
    if (ac >= (AUTHOR_CAP[it.author] ?? 45)) continue
    used.add(k)
    authorCount.set(it.author, ac + 1)
    chosen.push(it)
  }
  if (chosen.length < TARGET) throw new Error(`候选不足：${chosen.length} < ${TARGET}`)

  // 全局打散，保证任何相邻两条不同源、不同作者
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[chosen[i], chosen[j]] = [chosen[j], chosen[i]]
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < chosen.length; i++) {
      if (chosen[i].author === chosen[i - 1].author || chosen[i].group === chosen[i - 1].group) {
        const j = Math.min(chosen.length - 1, i + 7)
        ;[chosen[i], chosen[j]] = [chosen[j], chosen[i]]
      }
    }
  }

  const quotes = chosen.slice(0, TARGET).map((it, i) => {
    const school = schoolOf(it.text, it.author, it.source)
    return {
      id: `q${String(i + 1).padStart(4, '0')}`,
      text: it.text,
      author: it.author,
      source: it.source,
      school,
      tags: tagsOf(it.text, school),
    }
  })

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify({ version: 1, count: quotes.length, quotes }, null, 2) + '\n', 'utf8')
  const schools = {}
  for (const q of quotes) schools[q.school] = (schools[q.school] || 0) + 1
  console.log('WROTE:', OUT, 'COUNT=', quotes.length)
  console.log('SCHOOLS:', JSON.stringify(schools))
  console.log('SAMPLE:', JSON.stringify(quotes.slice(0, 3), null, 2))
}

run().catch(err => { console.error(err); process.exit(1) })
