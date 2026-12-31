// v1.0.44 品牌 logo 渲染：SVG 母版 -> Edge headless canvas 导出多尺寸 PNG
// 用法：node tools/render-logo-v1045.mjs [--write]
// 默认只渲染到 tools/logo-v1045/ 供审阅；加 --write 才写生产路径。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OUT = path.resolve('tools/logo-v1045')
fs.mkdirSync(OUT, { recursive: true })

const C = {
  blue: '#8AB4F8',
  googleBlue: '#1A73E8',
  cyan: '#7FD8FF',
  white: '#FFFFFF',
}

const DEFS = `
<defs>
  <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#05070F"/>
    <stop offset=".48" stop-color="#0A1329"/>
    <stop offset="1" stop-color="#0C0B24"/>
  </linearGradient>
  <radialGradient id="blobBlue" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#2F7BFF" stop-opacity=".8"/>
    <stop offset=".5" stop-color="#2F7BFF" stop-opacity=".32"/>
    <stop offset="1" stop-color="#2F7BFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="blobViolet" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#6C4DFF" stop-opacity=".62"/>
    <stop offset=".55" stop-color="#6C4DFF" stop-opacity=".24"/>
    <stop offset="1" stop-color="#6C4DFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="blobCyan" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#22D3EE" stop-opacity=".3"/>
    <stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="blobDeep" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#2A5BD7" stop-opacity=".5"/>
    <stop offset=".6" stop-color="#1E3F9E" stop-opacity=".22"/>
    <stop offset="1" stop-color="#1E3F9E" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="vig" cx=".5" cy=".5" r=".72">
    <stop offset=".55" stop-color="#000000" stop-opacity="0"/>
    <stop offset="1" stop-color="#000000" stop-opacity=".62"/>
  </radialGradient>
  <linearGradient id="gridFade" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity=".15"/>
    <stop offset=".5" stop-color="#000" stop-opacity=".65"/>
    <stop offset="1" stop-color="#000" stop-opacity=".15"/>
  </linearGradient>
  <pattern id="grid" width="64" height="64" patternUnits="userSpaceOnUse">
    <path d="M64 0H0V64" fill="none" stroke="#8FB4FF" stroke-opacity=".11" stroke-width="1.4"/>
  </pattern>
  <mask id="gridMask">
    <rect x="0" y="0" width="1024" height="1024" fill="url(#gridFade)"/>
  </mask>

  <radialGradient id="ballAura" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#3D7DFF" stop-opacity=".55"/>
    <stop offset=".62" stop-color="#3D7DFF" stop-opacity=".32"/>
    <stop offset="1" stop-color="#3D7DFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="ballFill" cx=".42" cy=".36" r=".78">
    <stop offset="0" stop-color="#2456B4" stop-opacity=".92"/>
    <stop offset=".52" stop-color="#15306B" stop-opacity=".93"/>
    <stop offset="1" stop-color="#0A1530" stop-opacity=".96"/>
  </radialGradient>
  <radialGradient id="innerBlue" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#4F8DFF" stop-opacity=".8"/>
    <stop offset="1" stop-color="#4F8DFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="innerViolet" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#8A5CFF" stop-opacity=".62"/>
    <stop offset="1" stop-color="#8A5CFF" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="innerCyan" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#3FE3FF" stop-opacity=".32"/>
    <stop offset="1" stop-color="#3FE3FF" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="glassSheen" x1=".2" y1="0" x2=".7" y2="1">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity=".26"/>
    <stop offset=".34" stop-color="#FFFFFF" stop-opacity=".07"/>
    <stop offset=".62" stop-color="#FFFFFF" stop-opacity=".015"/>
    <stop offset="1" stop-color="#CFE6FF" stop-opacity=".14"/>
  </linearGradient>
  <linearGradient id="glassRim" x1=".15" y1="0" x2=".85" y2="1">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity=".85"/>
    <stop offset=".42" stop-color="#BFDFFF" stop-opacity=".28"/>
    <stop offset="1" stop-color="#7FB0FF" stop-opacity=".55"/>
  </linearGradient>
  <linearGradient id="rimLight" x1="0" y1="1" x2="1" y2="0">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity=".1"/>
    <stop offset=".5" stop-color="#FFFFFF" stop-opacity=".9"/>
    <stop offset="1" stop-color="#BFE4FF" stop-opacity=".3"/>
  </linearGradient>
  <linearGradient id="arcGrad" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#8AB4F8"/>
    <stop offset=".55" stop-color="#C7B8FF"/>
    <stop offset="1" stop-color="#7FD8FF"/>
  </linearGradient>
  <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#E8F4FF" stop-opacity=".85"/>
    <stop offset="1" stop-color="#6AA6FF" stop-opacity=".18"/>
  </linearGradient>
  <linearGradient id="noteGrad" x1=".15" y1="0" x2=".75" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/>
    <stop offset=".45" stop-color="#E9F4FF"/>
    <stop offset="1" stop-color="#A6C9FF"/>
  </linearGradient>
  <linearGradient id="noteSheen" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity=".95"/>
    <stop offset=".5" stop-color="#FFFFFF" stop-opacity=".2"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </linearGradient>

  <radialGradient id="frostVeil" cx=".38" cy=".3" r=".82">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity=".19"/>
    <stop offset=".46" stop-color="#DCEBFF" stop-opacity=".06"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </radialGradient>
  <filter id="frostNoise" filterUnits="userSpaceOnUse" x="240" y="240" width="544" height="544">
    <feTurbulence type="fractalNoise" baseFrequency=".86" numOctaves="2" seed="11" result="n"/>
    <feColorMatrix in="n" type="saturate" values="0"/>
    <feComponentTransfer><feFuncA type="linear" slope=".9" intercept="0"/></feComponentTransfer>
  </filter>
  <filter id="b22" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
    <feGaussianBlur stdDeviation="22"/>
  </filter>
  <filter id="b8" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
    <feGaussianBlur stdDeviation="8"/>
  </filter>
  <filter id="b3" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
    <feGaussianBlur stdDeviation="3"/>
  </filter>
  <filter id="b2" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
    <feGaussianBlur stdDeviation="2"/>
  </filter>
  <filter id="ringGlow" filterUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
    <feGaussianBlur stdDeviation="5" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>

  <clipPath id="clipRound"><rect x="0" y="0" width="1024" height="1024" rx="232" ry="232"/></clipPath>
  <clipPath id="clipBall"><circle cx="512" cy="512" r="252"/></clipPath>
</defs>`

function bgGroup() {
  // 四角取景角标
  const corner = (d) => `<path d="${d}" fill="none" stroke="${C.cyan}" stroke-opacity=".62" stroke-width="5.5" stroke-linecap="round"/>`
  // 左右数据标尺
  let ruler = ''
  for (let i = 0; i < 15; i++) {
    const y = 356 + i * 22
    const long = i % 3 === 0
    const len = long ? 26 : 15
    ruler += `<path d="M70 ${y} H${70 + len}" />`
    ruler += `<path d="M954 ${y} H${954 - len}" />`
  }
  return `
<g id="bg">
  <rect x="0" y="0" width="1024" height="1024" fill="url(#bgGrad)"/>
  <circle cx="250" cy="232" r="360" fill="url(#blobBlue)"/>
  <circle cx="822" cy="792" r="390" fill="url(#blobViolet)"/>
  <circle cx="800" cy="160" r="290" fill="url(#blobCyan)"/>
  <circle cx="512" cy="552" r="440" fill="url(#blobDeep)"/>

  <rect x="0" y="0" width="1024" height="1024" fill="url(#grid)" mask="url(#gridMask)"/>

  <g stroke="${C.blue}" stroke-opacity=".42" stroke-width="3" stroke-linecap="round">${ruler}</g>

  ${corner('M166 96 H112 Q96 96 96 112 V166')}
  ${corner('M858 96 H912 Q928 96 928 112 V166')}
  ${corner('M928 858 V912 Q928 928 912 928 H858')}
  ${corner('M166 928 H112 Q96 928 96 912 V858')}

  <rect x="0" y="0" width="1024" height="1024" fill="url(#vig)"/>
</g>`
}

const NOTE_SHAPE = `
  <ellipse cx="412" cy="650" rx="62" ry="45" transform="rotate(-22 412 650)"/>
  <ellipse cx="614" cy="600" rx="62" ry="45" transform="rotate(-22 614 600)"/>
  <rect x="446" y="322" width="24" height="336" rx="10"/>
  <rect x="648" y="272" width="24" height="336" rx="10"/>
  <path d="M442 316 L678 264 L678 320 L442 372 Z" stroke-linejoin="round"/>
`

function markGroup() {
  // 球内声纹频谱（7 根）
  const heights = [108, 196, 286, 346, 280, 190, 104]
  let bars = ''
  heights.forEach((h, i) => {
    const x = 512 + (i - 3) * 62
    bars += `<rect x="${x - 11}" y="${512 - h / 2}" width="22" height="${h}" rx="11"/>`
  })

  // 音符缩放适配球内
  const noteT = 'translate(512 516) scale(0.84) translate(-512 -500)'

  return `
<g id="mark">
  <circle cx="512" cy="512" r="304" fill="url(#ballAura)"/>

  <!-- 外层轨道：细环 + 刻度点环 + 两段高亮弧 -->
  <circle cx="512" cy="512" r="384" fill="none" stroke="${C.blue}" stroke-opacity=".18" stroke-width="2"/>
  <circle cx="512" cy="512" r="384" fill="none" stroke="#9CC8FF" stroke-opacity=".5" stroke-width="6" stroke-linecap="round" stroke-dasharray="1 21"/>
  <circle cx="512" cy="512" r="338" fill="none" stroke="url(#arcGrad)" stroke-width="5" stroke-linecap="round" stroke-dasharray="300 1824" transform="rotate(-72 512 512)" filter="url(#ringGlow)"/>
  <circle cx="512" cy="512" r="338" fill="none" stroke="${C.blue}" stroke-opacity=".45" stroke-width="4" stroke-linecap="round" stroke-dasharray="120 1824" transform="rotate(96 512 512)"/>

  <!-- 轨道节点 -->
  <circle cx="797.3" cy="255.1" r="16" fill="none" stroke="${C.blue}" stroke-opacity=".5" stroke-width="2"/>
  <circle cx="797.3" cy="255.1" r="8" fill="#D6EEFF" filter="url(#ringGlow)"/>
  <circle cx="179.5" cy="704" r="11" fill="none" stroke="${C.blue}" stroke-opacity=".4" stroke-width="2"/>
  <circle cx="179.5" cy="704" r="5" fill="#9CC8FF"/>

  <!-- 星闪 -->
  <path d="M866 366 l3.2 9.8 l9.8 3.2 l-9.8 3.2 l-3.2 9.8 l-3.2 -9.8 l-9.8 -3.2 l9.8 -3.2 z" fill="#D6EEFF" opacity=".85"/>
  <path d="M166 330 l2.4 7.4 l7.4 2.4 l-7.4 2.4 l-2.4 7.4 l-2.4 -7.4 l-7.4 -2.4 l7.4 -2.4 z" fill="#BFE4FF" opacity=".7"/>

  <!-- 磨玻璃球体 -->
  <circle cx="512" cy="512" r="252" fill="url(#ballFill)"/>
  <g clip-path="url(#clipBall)">
    <circle cx="408" cy="418" r="170" fill="url(#innerBlue)"/>
    <circle cx="632" cy="612" r="170" fill="url(#innerViolet)"/>
    <circle cx="604" cy="378" r="130" fill="url(#innerCyan)"/>

    <!-- 球内声纹频谱：磨砂散射 -->
    <g fill="url(#barGrad)" opacity=".42" filter="url(#b3)">${bars}</g>

    <!-- 磨砂颗粒 + 雾面罩层（磨玻璃质感） -->
    <rect x="240" y="240" width="544" height="544" filter="url(#frostNoise)" opacity=".07" style="mix-blend-mode:overlay"/>
    <circle cx="512" cy="512" r="252" fill="url(#frostVeil)"/>

    <!-- 玻璃色散边缘：左青右紫 -->
    <path d="M 292 602 A 238 238 0 0 1 292 422" fill="none" stroke="#6FE3FF" stroke-opacity=".32" stroke-width="7" stroke-linecap="round" filter="url(#b3)"/>
    <path d="M 732 422 A 238 238 0 0 1 732 602" fill="none" stroke="#B79CFF" stroke-opacity=".3" stroke-width="7" stroke-linecap="round" filter="url(#b3)"/>

    <!-- 斜向玻璃反光带 -->
    <rect x="560" y="150" width="150" height="760" rx="75" fill="#FFFFFF" opacity=".1" transform="rotate(-28 512 512)" filter="url(#b22)"/>

    <!-- 顶部镜面高光弧 -->
    <path d="M305 416 A228 228 0 0 1 597 301" fill="none" stroke="url(#rimLight)" stroke-width="7" stroke-linecap="round" filter="url(#b2)"/>
    <path d="M719 608 A228 228 0 0 1 571 732" fill="none" stroke="#BFE6FF" stroke-opacity=".35" stroke-width="4" stroke-linecap="round" filter="url(#b2)"/>

    <!-- 玻璃表面渐变 -->
    <circle cx="512" cy="512" r="252" fill="url(#glassSheen)"/>

    <!-- 内缘厚度 -->
    <circle cx="512" cy="512" r="242" fill="none" stroke="#BFDFFF" stroke-opacity=".14" stroke-width="14" filter="url(#b8)"/>

    <!-- 发光音符 -->
    <g transform="${noteT}">
      <g fill="#4C97FF" opacity=".75" filter="url(#b22)">${NOTE_SHAPE}</g>
      <g fill="#1C4FBF" opacity=".65" filter="url(#b8)" transform="translate(0 12)">${NOTE_SHAPE}</g>
      <g fill="url(#noteGrad)" stroke="#FFFFFF" stroke-opacity=".72" stroke-width="2">${NOTE_SHAPE}</g>
      <g fill="url(#noteSheen)" opacity=".7">
        <ellipse cx="398" cy="632" rx="30" ry="13" transform="rotate(-22 398 632)"/>
        <rect x="450" y="330" width="8" height="290" rx="4"/>
        <rect x="652" y="280" width="8" height="290" rx="4"/>
      </g>
    </g>
  </g>

  <!-- 球体边缘玻璃光环 -->
  <circle cx="512" cy="512" r="251" fill="none" stroke="url(#glassRim)" stroke-width="3"/>
  <circle cx="512" cy="512" r="255" fill="none" stroke="#7FB0FF" stroke-opacity=".22" stroke-width="2"/>
</g>`
}

function svgDoc(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${DEFS}${inner}</svg>`
}

const LOGO = {
  full: svgDoc(`<g clip-path="url(#clipRound)">${bgGroup()}${markGroup()}</g>`),
  square: svgDoc(`${bgGroup()}${markGroup()}`),
  bg: svgDoc(bgGroup()),
  fg: svgDoc(`<g transform="translate(512 512) scale(0.86) translate(-512 -512)">${markGroup()}</g>`),
}

// ---------- Edge headless + CDP ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-logo-'))
const CDP_PORT = 9347
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.id = 0
    this.pending = new Map()
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res())
      this.ws.addEventListener('error', () => rej(new Error('CDP 连接失败')))
    })
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  async send(method, params = {}) {
    await this.ready
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    return r.result ? r.result.value : undefined
  }
  close() { try { this.ws.close() } catch {} }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = spawn(edge, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + path.join(tmp, 'profile'),
    '--window-size=1100,800', '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' })
  let target = null
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      target = list.find((t) => t.type === 'page')
    } catch {}
    if (!target) await sleep(250)
  }
  if (!target) throw new Error('Edge CDP 未就绪')
  const cdp = new CDP(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Page.navigate', { url: 'about:blank' })
  await sleep(400)

  // 在页面内：SVG string -> 指定尺寸 PNG dataURL（canvas，保留 alpha）
  const renderInPage = async (svg, w, h) => {
    const expr = `(async () => {
      const svg = ${JSON.stringify(svg)};
      const blob = new Blob([svg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = ${w}; c.height = ${h};
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, ${w}, ${h});
      URL.revokeObjectURL(url);
      return c.toDataURL('image/png');
    })()`
    const dataUrl = await cdp.eval(expr)
    return Buffer.from(String(dataUrl).split(',')[1], 'base64')
  }

  const save = async (svg, w, h, name) => {
    const buf = await renderInPage(svg, w, h)
    fs.writeFileSync(path.join(OUT, name), buf)
    return buf.length
  }

  console.log('full 1024:', await save(LOGO.full, 1024, 1024, 'full-1024.png'))
  console.log('square 1024:', await save(LOGO.square, 1024, 1024, 'square-1024.png'))
  console.log('bg 1024:', await save(LOGO.bg, 1024, 1024, 'bg-1024.png'))
  console.log('fg 1024:', await save(LOGO.fg, 1024, 1024, 'fg-1024.png'))

  // 多尺寸预览拼图：在页面 canvas 内合成，避免依赖页面截图时机
  const fullUrl = 'data:image/png;base64,' + (await renderInPage(LOGO.full, 1024, 1024)).toString('base64')
  const fgUrl = 'data:image/png;base64,' + (await renderInPage(LOGO.fg, 1024, 1024)).toString('base64')
  const sheetExpr = `(async () => {
    const load = (u) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
    const full = await load(${JSON.stringify(fullUrl)});
    const fg = await load(${JSON.stringify(fgUrl)});
    const W = 1120, H = 900;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#0e0f12'; x.fillRect(0, 0, W, H);
    const rr = (px, py, w, h, r) => { x.beginPath(); x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r); x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath(); };
    x.font = '600 13px system-ui, sans-serif'; x.fillStyle = 'rgba(230,233,239,.72)';
    x.fillText('FULL / 圆角母版', 28, 32);
    x.fillText('FG / 自适应前景 + 圆形遮罩', 392, 32);
    x.save(); rr(28, 46, 336, 336, 76); x.clip(); x.drawImage(full, 0, 0, 1024, 1024, 28, 46, 336, 336); x.restore();
    // fg on dark square + circle mask
    x.save(); rr(392, 46, 336, 336, 24); x.clip();
    const g = x.createLinearGradient(392, 46, 728, 382); g.addColorStop(0, '#1c2433'); g.addColorStop(1, '#0b1020'); x.fillStyle = g; x.fillRect(392, 46, 336, 336);
    x.drawImage(fg, 0, 0, 1024, 1024, 392, 46, 336, 336); x.restore();
    x.save(); x.beginPath(); x.arc(840, 214, 150, 0, Math.PI * 2); x.clip(); x.drawImage(fg, 0, 0, 1024, 1024, 690, 64, 300, 300); x.restore();
    x.fillStyle = 'rgba(230,233,239,.55)'; x.font = '500 12px system-ui, sans-serif';
    x.fillText('fg 圆形遮罩模拟', 786, 402);

    // 深色底多尺寸
    let px = 28; const baseY = 470;
    for (const s of [256, 144, 96, 64, 48, 32]) {
      x.save(); rr(px, baseY, s, s, Math.round(s * 0.225)); x.clip(); x.drawImage(full, px, baseY, s, s); x.restore();
      x.fillStyle = 'rgba(230,233,239,.55)'; x.font = '500 12px system-ui, sans-serif'; x.fillText(s + 'px', px, baseY + s + 20);
      px += s + 26;
    }
    // 浅色底多尺寸
    x.fillStyle = '#f4f5f8'; x.beginPath(); x.roundRect(20, 758, 1080, 122, 18); x.fill();
    px = 44; const y2 = 776;
    for (const s of [96, 64, 48, 32, 24]) {
      x.save(); rr(px, y2, s, s, Math.round(s * 0.225)); x.clip(); x.drawImage(full, px, y2, s, s); x.restore();
      x.fillStyle = 'rgba(31,36,48,.6)'; x.font = '500 12px system-ui, sans-serif'; x.fillText(s + 'px', px, y2 + s + 17);
      px += s + 26;
    }
    x.fillStyle = 'rgba(31,36,48,.6)'; x.font = '600 12px system-ui, sans-serif'; x.fillText('浅色底对照', 700, 800);
    return c.toDataURL('image/png');
  })()`
  const sheetData = await cdp.eval(sheetExpr)
  fs.writeFileSync(path.join(OUT, 'sheet.png'), Buffer.from(String(sheetData).split(',')[1], 'base64'))
  console.log('sheet saved')

  // ---------- --write：写生产路径 ----------
  if (process.argv.includes('--write')) {
    const webTargets = [
      ['ui/app/assets/icon.png', 144],
      ['ui/app/assets/icon-192.png', 192],
      ['ui/app/assets/icon-512.png', 512],
      ['ui/dist/assets/icon.png', 144],
    ]
    for (const [rel, sz] of webTargets) {
      fs.writeFileSync(path.resolve(rel), await renderInPage(LOGO.full, sz, sz))
      console.log('WROTE', rel, sz)
    }

    // Android legacy mipmaps（圆角方形 + 圆形）
    const densities = [
      ['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4],
    ]
    for (const [d, k] of densities) {
      const dir = path.resolve('android-native/app/src/main/res/mipmap-' + d)
      fs.mkdirSync(dir, { recursive: true })
      const legacy = Math.round(48 * k)
      fs.writeFileSync(path.join(dir, 'ic_launcher.png'), await renderInPage(LOGO.full, legacy, legacy))
      const roundExpr = `(async () => {
        const svg = ${JSON.stringify(LOGO.full)};
        const blob = new Blob([svg], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const img = new Image(); img.src = url; await img.decode();
        const s = ${legacy};
        const c = document.createElement('canvas'); c.width = s; c.height = s;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0, s, s);
        x.globalCompositeOperation = 'destination-in';
        x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); x.fill();
        URL.revokeObjectURL(url);
        return c.toDataURL('image/png');
      })()`
      const roundData = await cdp.eval(roundExpr)
      fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), Buffer.from(String(roundData).split(',')[1], 'base64'))

      const layer = Math.round(108 * k)
      fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), await renderInPage(LOGO.fg, layer, layer))
      fs.writeFileSync(path.join(dir, 'ic_launcher_background.png'), await renderInPage(LOGO.bg, layer, layer))
      console.log('WROTE mipmap-' + d, 'legacy=' + legacy, 'layer=' + layer)
    }
  }

  cdp.close()
  browser.kill()
}

main().catch((e) => { console.error(e); process.exit(1) })
