// ---------------------------------------------------------------------------
// 下载续传纯逻辑（第十二轮，LenoMusic 吸收批次二）
// 参考 LenoMusic（Apache-2.0）lib/core/dl_engine.leno 分片口径独立实现，未复制代码：
//   每片 1MB 发 Range: bytes=got-end；206 必须校验 Content-Range 起点 == got，
//   否则追加会拼出重复前缀损坏文件；200 = 服务端忽略 Range 整包返回，须截断重写；
//   416 = 起点越过总长，got==total 视为已下完，got>total 说明本地残留坏文件须清掉重下。
// 本模块只做计算与判定，IO 在 queue.ts。
// ---------------------------------------------------------------------------

export const RESUME_CHUNK = 1024 * 1024

/** 下一片的 Range 头值；got 为本地已有字节，end 含端点 */
export const rangeHeader = (got: number, chunk = RESUME_CHUNK): string =>
  `bytes=${Math.max(0, Math.floor(got))}-${Math.max(0, Math.floor(got)) + chunk - 1}`

/** 解析 Content-Range：bytes a-b/N 或 bytes 星号/N；解析不出返回 null 字段 */
export const parseContentRange = (cr: string | null | undefined): { start: number | null, end: number | null, total: number | null } => {
  const s = String(cr ?? '').trim()
  const m = /^bytes\s+(?:(\d+)-(\d+)|\*)\/(\d+|\*)$/i.exec(s)
  if (!m) return { start: null, end: null, total: null }
  const num = (v: string | undefined) => v === undefined || v === '*' ? null : Number(v)
  return { start: num(m[1]), end: num(m[2]), total: num(m[3]) }
}

export type ResumeAction =
  | 'append'        // 206 且起点吻合：追加本片
  | 'rewrite'       // 200 忽略 Range：截断后整包重写
  | 'done'          // 416 且 got>=total>0：本地已是完整文件
  | 'restart'       // 本地比远端长 / 总长变化：清掉 .part 从 0 重下
  | 'retry'         // 起点不吻合等可重试异常：不落盘，重发请求
  | 'fail'          // 其它状态码

export interface ResumeDecision { action: ResumeAction, total: number | null, reason: string }

/**
 * 一次 Range 响应的处置判定。
 * knownTotal 为此前已知的远端总长（0/undefined=未知）；总长中途变化说明直链内容已换，
 * 旧 .part 前缀不可信，必须 restart。
 */
export const decideResume = (input: {
  status: number
  got: number
  contentRange?: string | null
  contentLength?: number | null
  knownTotal?: number
}): ResumeDecision => {
  const { status, got } = input
  const cr = parseContentRange(input.contentRange)
  const known = input.knownTotal && input.knownTotal > 0 ? input.knownTotal : null
  if (status === 200) {
    // 整包返回：只有从 0 写才正确；got>0 时追加必然重复前缀
    return { action: 'rewrite', total: input.contentLength && input.contentLength > 0 ? input.contentLength : cr.total, reason: '服务端忽略 Range，整包重写' }
  }
  if (status === 416) {
    if (cr.total != null && got === cr.total && got > 0) return { action: 'done', total: cr.total, reason: '本地字节已等于远端总长' }
    if (cr.total != null && got > cr.total) return { action: 'restart', total: cr.total, reason: '本地残留比远端总长还长，清掉重下' }
    if (got > 0 && cr.total == null) return { action: 'done', total: got, reason: '416 且无总长，按本地已完整处理' }
    return { action: 'retry', total: cr.total, reason: '416 但本地未下完，重发请求' }
  }
  if (status === 206) {
    if (cr.start != null && cr.start !== got) {
      return { action: 'retry', total: cr.total, reason: `206 起点 ${cr.start} 与本地 ${got} 不符，不追加防重复前缀` }
    }
    if (known != null && cr.total != null && cr.total !== known) {
      return { action: 'restart', total: cr.total, reason: '远端总长变化，直链内容已换，清掉重下' }
    }
    if (cr.total != null && got > cr.total) {
      return { action: 'restart', total: cr.total, reason: '本地残留比远端总长还长，清掉重下' }
    }
    return { action: 'append', total: cr.total ?? known, reason: '206 起点吻合，追加' }
  }
  return { action: 'fail', total: cr.total, reason: '上游返回 ' + status }
}

/** 还差多少字节；total 未知返回 null */
export const remainingBytes = (got: number, total: number | null | undefined): number | null =>
  total != null && total > 0 ? Math.max(0, total - got) : null

/** 进度百分比 0-100；total 未知返回 null（前端显示不确定进度） */
export const progressPct = (got: number, total: number | null | undefined): number | null =>
  total != null && total > 0 ? Math.min(100, Math.floor(got * 100 / total)) : null
