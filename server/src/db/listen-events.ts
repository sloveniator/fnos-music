// ---------------------------------------------------------------------------
// 第三阶段 C1：行为事件流水与评估指标（SQLite）
//   - 事件类型：play / progress / complete / skip（收听质量）
//              recommend_play / recommend_love（推荐效果）
//   - 四项指标全部由事件按时间窗口聚合得出，纯 SQL + 纯函数，便于隔离回归：
//       有效收听率、完播率、跳过率、推荐收藏率。
//   - 事件只写不删（流水），评估按需聚合；与 A4 歌单/账户事务同库。
// ---------------------------------------------------------------------------
import { getDb } from './index'

export const EVENT_TYPES = ['play', 'progress', 'complete', 'skip', 'recommend_play', 'recommend_love'] as const
export type EventType = typeof EVENT_TYPES[number]

export interface ListenEvent {
  trackKey: string
  eventType: EventType
  positionMs?: number
  durationMs?: number
  recommend?: boolean
  at?: number
}

/** 有效收听门槛：播放进度达到 30 秒，或触发 complete，视为一次有效收听。 */
const EFFECTIVE_MS = 30_000

export const recordEvent = (userName: string, ev: ListenEvent): void => {
  if (!ev?.trackKey || !EVENT_TYPES.includes(ev.eventType)) return
  getDb().prepare(`INSERT INTO listen_events
    (user_name, track_key, event_type, position_ms, duration_ms, recommend_flag, at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    userName,
    String(ev.trackKey).substring(0, 500),
    ev.eventType,
    Math.max(0, Math.floor(ev.positionMs ?? 0)),
    Math.max(0, Math.floor(ev.durationMs ?? 0)),
    ev.recommend ? 1 : 0,
    ev.at ?? Date.now(),
  )
}

type CountRow = { event_type: string, recommend_flag: number, c: number }

export interface Evaluation {
  since: number
  windowDays: number
  counts: {
    play: number
    complete: number
    skip: number
    /** 去重后达到有效收听门槛的曲目数 */
    effective: number
    recommendPlay: number
    recommendLove: number
  }
  /** 0~1 的四项比率；分母为 0 时为 0 */
  rates: {
    effectiveRate: number
    completeRate: number
    skipRate: number
    recommendLoveRate: number
  }
  totalEvents: number
}

const rate = (num: number, den: number): number => den > 0 ? Math.round((num / den) * 10000) / 10000 : 0

/**
 * 按窗口聚合四项指标。since=0 表示全量。
 * 有效收听/完播/跳过以 play 事件数为分母；推荐收藏率以 recommend_play 为分母。
 */
export const getEvaluation = (userName: string, windowDays = 30): Evaluation => {
  const since = windowDays > 0 ? Date.now() - windowDays * 24 * 60 * 60 * 1000 : 0
  const db = getDb()
  const rows = db.prepare(`SELECT event_type, recommend_flag, COUNT(*) AS c
    FROM listen_events WHERE user_name = ? AND at >= ? GROUP BY event_type, recommend_flag`).all(userName, since) as CountRow[]
  const sum = (t: EventType): number => rows.filter(r => r.event_type === t).reduce((a, r) => a + r.c, 0)
  const play = sum('play')
  const complete = sum('complete')
  const skip = sum('skip')
  const recommendPlay = rows.filter(r => r.event_type === 'play' && r.recommend_flag === 1).reduce((a, r) => a + r.c, 0)
  const recommendLove = sum('recommend_love')

  // 有效收听：窗口内有 complete 事件、或有 progress 达到门槛的曲目（按 track_key 去重）
  const effective = (db.prepare(`SELECT COUNT(*) AS c FROM (
      SELECT track_key FROM listen_events
      WHERE user_name = ? AND at >= ? AND event_type = 'complete'
      UNION
      SELECT track_key FROM listen_events
      WHERE user_name = ? AND at >= ? AND event_type = 'progress' AND position_ms >= ?
    )`).get(userName, since, userName, since, EFFECTIVE_MS) as { c: number }).c

  return {
    since,
    windowDays,
    counts: { play, complete, skip, effective, recommendPlay, recommendLove },
    rates: {
      effectiveRate: rate(effective, play),
      completeRate: rate(complete, play),
      skipRate: rate(skip, play),
      recommendLoveRate: rate(recommendLove, recommendPlay),
    },
    totalEvents: rows.reduce((a, r) => a + r.c, 0),
  }
}

/** 删除用户全部事件（删号清理用；不影响媒体与歌单）。 */
export const clearListenEvents = (userName: string): void => {
  getDb().prepare('DELETE FROM listen_events WHERE user_name = ?').run(userName)
}
