// ---------------------------------------------------------------------------
// 汽水 App 端点签名器 —— 第十六阶段：内嵌客户端 bdms.node 实时算 x-helios/x-medusa
//
// 背景（实测，详见 tasks/todo.md 第十六阶段根因）：
//   VIP 曲整曲流藏在 App 端点 POST /luna/pc/track_v2 后面，服务端只认原生安全组件
//   产出的应用签名头 x-helios/x-medusa：
//     * 不带签名头 → HTTP 200 + 空 body（不是 4xx，易误判成接口下线）；
//     * 带签名头 + 会员 Cookie → 整曲（5 档全时长）；
//     * 带签名头 + 无 Cookie → 仍只给 60s 试听（整曲还需会员身份）。
//
// 签名来源：汽水 PC 客户端自带的 bdms.node（win32-x64，已内嵌到 server/native/）。
//   客户端 JS 侧调用方式（app.asar 实测）：
//     bdms.init({ deviceId })
//     const raw = bdms.generateHttpSignatureHeaders(url, headerLines.join('\r\n'))
//     // raw 是 \r\n 分隔的 key/value 对。键名随 URL 参数变化（2026-12-20 实测）：
//     //   完整 PC 参数 URL（track_v2 实际所用）→ X-Helios + X-Medusa；
//     //   裸 URL（无 aid/device_id 等参数）→ 只产出 X-Neptune。
//   headerLines 是「将要发送」的完整请求头展平成的 `k\r\nv` 行（签名覆盖 URL+请求头）。
//   ⚠ bdms.node 依赖同目录的 metasecml.dll（Windows PE 加载器按进程 PATH 找依赖 DLL），
//   故 require 前必须把 server/native/ 注入 PATH（否则报「模块未找到」）。
//
// 降级策略：bdms.node 缺失 / require 失败 / ABI 不兼容（如部署到 Linux NAS）时，
//   loadBdms() 返回 null，调用方跳过 L2 签名分支，回退 web 端点（60s 试听），不抛错。
//   飞牛部署需替换 server/native/ 下 bdms.node + metasecml.so 为 linux-x64 版（另批）。
// ---------------------------------------------------------------------------
import path from 'node:path'
import { accessLog } from '@/utils/log4js'

interface BdmsModule {
  init(opts: { deviceId: string }): void
  generateHttpSignatureHeaders(url: string, headerLines: string): string
  report?: unknown
}

let bdms: BdmsModule | null = null
let bdmsLoaded = false
let initializedDeviceId = ''

/** 加载内嵌 bdms.node（一次）；失败返回 null（降级，不抛错）。 */
const loadBdms = (): BdmsModule | null => {
  if (bdmsLoaded) return bdms
  bdmsLoaded = true
  try {
    // 编译产物在 server/server/online/，bdms.node 在 server/native/ → ../../native/
    const dir = path.join(__dirname, '../../native')
    // bdms.node 的依赖 metasecml.dll 在同目录；Windows 加载器按进程 PATH 搜索依赖 DLL，
    // 必须先注入 PATH 再 require（仅影响本进程，不污染外部）
    if (!process.env.PATH?.includes(dir)) {
      process.env.PATH = dir + path.delimiter + (process.env.PATH ?? '')
    }
    const file = path.join(dir, 'bdms.node')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require(file) as BdmsModule
    if (typeof mod?.generateHttpSignatureHeaders !== 'function' || typeof mod?.init !== 'function') {
      accessLog.warn('汽水签名器：bdms.node 导出不完整，跳过 L2 签名')
      bdms = null
      return null
    }
    bdms = mod
    accessLog.info('汽水签名器：bdms.node 加载成功')
    return bdms
  } catch (e) {
    accessLog.warn('汽水签名器：bdms.node 加载失败（' + (e as Error).message + '），跳过 L2 签名')
    bdms = null
    return null
  }
}

/** 签名器是否可用（供调用方预判）。 */
export const sodaSignAvailable = (): boolean => loadBdms() !== null

/**
 * 确保 bdms 已用指定 deviceId 初始化（幂等：同一 deviceId 不重复 init）。
 * bdms 不可用时返回 false。
 */
export const ensureBdmsInit = (deviceId: string): boolean => {
  const mod = loadBdms()
  if (!mod) return false
  const did = String(deviceId ?? '').trim()
  if (!did) return false
  if (initializedDeviceId === did) return true
  try {
    mod.init({ deviceId: did })
    initializedDeviceId = did
    return true
  } catch (e) {
    accessLog.warn('汽水签名器：bdms.init 失败：' + (e as Error).message)
    return false
  }
}

/**
 * 为一次 track_v2 请求生成签名头。
 * @param url          完整请求 URL（含 query，签名覆盖 URL）
 * @param headers      将要发送的请求头（键值对；签名覆盖请求头，cookie/x-ss-stub 必须在此）
 * @returns 签名头对象（完整 PC 参数 URL → { 'X-Helios', 'X-Medusa' }）；bdms 不可用返回 null
 */
export const signTrackV2 = (
  url: string,
  headers: Record<string, string>,
): Record<string, string> | null => {
  const mod = loadBdms()
  if (!mod) return null
  try {
    // 客户端约定：每个头展平成 `k\r\nv` 行，再以 \r\n 连接（头名/值原样，大小写敏感）
    const lines: string[] = []
    for (const [k, v] of Object.entries(headers)) {
      lines.push(`${k}\r\n${v}`)
    }
    const raw = mod.generateHttpSignatureHeaders(url, lines.join('\r\n'))
    const parts = String(raw ?? '').split('\r\n').filter((t) => t.trim())
    const out: Record<string, string> = {}
    for (let i = 0; i + 1 < parts.length; i += 2) out[parts[i]] = parts[i + 1]
    return Object.keys(out).length ? out : null
  } catch (e) {
    accessLog.warn('汽水签名器：generateHttpSignatureHeaders 失败：' + (e as Error).message)
    return null
  }
}