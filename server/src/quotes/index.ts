import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { randomInt } from 'node:crypto'

export interface Quote {
  id: string
  text: string
  author: string
  source: string
  school: string
  tags: string[]
}

interface QuoteStore {
  version: number
  count: number
  quotes: Quote[]
  byId: Map<string, Quote>
  schools: Record<string, number>
  authors: Set<string>
}

let store: QuoteStore | null = null

const resolveQuotesFile = (): string => {
  if (process.env.GS_QUOTES_FILE) return process.env.GS_QUOTES_FILE
  const candidates = [
    path.resolve(process.cwd(), 'data', 'quotes.json'),
    path.resolve(process.cwd(), '..', 'data', 'quotes.json'),
    path.resolve(__dirname, '..', '..', '..', 'data', 'quotes.json'),
  ]
  for (const c of candidates) if (fs.existsSync(c)) return c
  return candidates[0]
}

export const loadQuotes = (): QuoteStore => {
  if (store) return store
  const file = resolveQuotesFile()
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: number; quotes?: Quote[] }
  const quotes = Array.isArray(raw.quotes) ? raw.quotes : []
  if (!quotes.length) throw new Error(`哲学名言库为空：${file}`)
  const byId = new Map(quotes.map(q => [q.id, q]))
  const schools: Record<string, number> = {}
  const authors = new Set<string>()
  for (const q of quotes) {
    schools[q.school] = (schools[q.school] ?? 0) + 1
    authors.add(q.author)
  }
  store = { version: raw.version ?? 1, count: quotes.length, quotes, byId, schools, authors }
  console.log(`[quotes] loaded ${store.count} quotes from ${file}`)
  return store
}

/** 东八区日期键 YYYY-MM-DD，保证全球客户端同一天拿到同一句 */
export const shanghaiDateKey = (now: Date = new Date()): string => {
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000)
  return shifted.toISOString().slice(0, 10)
}

/** 日期确定性哈希（FNV-1a），避免同一天不同客户端因本地时区取到不同句子 */
const fnv1a = (s: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export const dailyQuote = (dateKey: string = shanghaiDateKey()): Quote & { date: string } => {
  const s = loadQuotes()
  const idx = fnv1a(`gusi-quotes-v1:${dateKey}`) % s.quotes.length
  return { ...s.quotes[idx], date: dateKey }
}

export const randomQuote = (): Quote => {
  const s = loadQuotes()
  return s.quotes[randomInt(s.quotes.length)]
}

export const queryQuotes = (opts: { page?: number; limit?: number; school?: string; author?: string; q?: string }) => {
  const s = loadQuotes()
  let list = s.quotes
  if (opts.school) list = list.filter(q => q.school === opts.school)
  if (opts.author) list = list.filter(q => q.author === opts.author)
  if (opts.q) {
    const kw = opts.q.toLowerCase()
    list = list.filter(q => `${q.text} ${q.author} ${q.source} ${q.school}`.toLowerCase().includes(kw))
  }
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20))
  const total = list.length
  const page = Math.max(1, opts.page ?? 1)
  const start = (page - 1) * limit
  return { total, page, limit, list: list.slice(start, start + limit) }
}

export const quotesMeta = () => {
  const s = loadQuotes()
  return { version: s.version, count: s.count, schools: s.schools, authors: s.authors.size }
}

const sendJson = (res: http.ServerResponse, code: number, data: unknown, cache = 'no-cache') => {
  const body = JSON.stringify(data)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

/** 公共名言接口（免登录）：/api/quotes/daily|random|meta|{id} 与 /api/quotes */
export const handleQuotesRequest = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> => {
  const p = url.pathname.replace(/\/+$/, '') || '/'
  if (p !== '/api/quotes' && !p.startsWith('/api/quotes/')) return false
  if ((req.method ?? 'GET') !== 'GET') {
    sendJson(res, 405, { error: 'Method Not Allowed' })
    return true
  }
  try {
    const rest = p === '/api/quotes' ? '' : p.slice('/api/quotes/'.length)
    const num = (key: string) => {
      const v = Number(url.searchParams.get(key))
      return Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined
    }
    if (!rest) {
      sendJson(res, 200, queryQuotes({
        page: num('page'), limit: num('limit'),
        school: url.searchParams.get('school') ?? undefined,
        author: url.searchParams.get('author') ?? undefined,
        q: url.searchParams.get('q') ?? undefined,
      }), 'public, max-age=60')
      return true
    }
    if (rest === 'daily') {
      const date = url.searchParams.get('date')
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        sendJson(res, 400, { error: 'Invalid date format (YYYY-MM-DD)' })
        return true
      }
      sendJson(res, 200, dailyQuote(date ?? undefined))
      return true
    }
    if (rest === 'random') { sendJson(res, 200, randomQuote(), 'no-store'); return true }
    if (rest === 'meta') { sendJson(res, 200, quotesMeta(), 'public, max-age=300'); return true }
    const quote = loadQuotes().byId.get(rest)
    if (!quote) { sendJson(res, 404, { error: 'Quote Not Found' }); return true }
    sendJson(res, 200, quote, 'public, max-age=3600')
    return true
  } catch (err: any) {
    sendJson(res, 500, { error: err?.message ?? 'Internal Error' })
    return true
  }
}
