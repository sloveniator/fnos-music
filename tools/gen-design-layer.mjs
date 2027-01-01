// 古四音乐 · v1.0.36 设计层生成器（幂等）；v1.0.55 皮肤基色同步 6 款，精确色值以 palette.json 为准
// 以 tools/oklab-palette.mjs 的单色 OKLab 派生结果写入网页三入口 CSS 与 Android 皮肤颜色。
// 用法：node tools/gen-design-layer.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { derivePalette, SKIN_BASES, cssBlock } from './oklab-palette.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const BEGIN = '/* ==== GUSI_V1036_DESIGN_BEGIN ==== */'
const END = '/* ==== GUSI_V1036_DESIGN_END ==== */'
const XML_BEGIN = '    <!-- ==== GUSI_V1036_TONES_BEGIN ==== -->'
const XML_END = '    <!-- ==== GUSI_V1036_TONES_END ==== -->'

function upsertBetween(text, begin, end, body, isXml) {
  const i = text.indexOf(begin), j = text.indexOf(end)
  if (i >= 0 && j > i) return text.slice(0, i) + body + text.slice(j)
  if (isXml) {
    const close = text.lastIndexOf('</resources>')
    if (close >= 0) return text.slice(0, close) + body + '\n' + text.slice(close)
  }
  return text.trimEnd() + '\n\n' + body + '\n'
}

function toneCss() {
  const out = [BEGIN, '/* v1.0.36 清爽设计层：Atlassian 8px 间距 · OKLab 一色派生 · Taste 去模板 · Emil/Motion 微交互 */']
  out.push(':root {\n  /* Atlassian 8px 基线点号令牌（space.100 = 8px） */\n' +
    ['0', '025', '050', '075', '100', '150', '200', '250', '300', '400', '500', '600', '800', '1000']
      .map((k, i) => `  --space.${k}: ${[0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80][i]}px;`).join('\n') + '\n' +
    '  /* Emil / Motion 动效令牌：缓出而非缓入，按压/进入/弹层分级 */\n' +
    '  --ease-out: cubic-bezier(.23, 1, .32, 1);\n' +
    '  --ease-in: cubic-bezier(.32, 0, .67, 0);\n' +
    '  --dur-press: 140ms;\n  --dur-enter: 220ms;\n  --dur-sheet: 320ms;\n' +
    '  --border-clean: var(--tone-outline-variant);\n' +
    '  --elev-clean: 0 1px 2px rgba(15, 32, 28, .04), 0 4px 14px rgba(15, 32, 28, .03);\n' +
    '  --gusi-liquid-opacity: .38;\n}')
  out.push('@media (prefers-color-scheme: dark) {\n  :root {\n' +
    '    --elev-clean: 0 1px 3px rgba(0, 0, 0, .28), 0 6px 20px rgba(0, 0, 0, .22);\n' +
    '    --gusi-liquid-opacity: .52;\n  }\n}')
  // 浅色色阶：vinyl（默认）在 :root，其余皮肤按 data-skin 覆盖
  for (const [skin, base] of Object.entries(SKIN_BASES)) out.push(cssBlock(skin, base, false))
  // 深色色阶：独立媒体查询位于浅色之后，保证深色优先
  out.push('@media (prefers-color-scheme: dark) {')
  for (const [skin, base] of Object.entries(SKIN_BASES)) {
    out.push(cssBlock(skin, base, true).split('\n').map(l => '  ' + l).join('\n'))
  }
  out.push('}')
  // 语义令牌统一改绑到单色派生结果
  out.push(`:root {
  --md-primary: var(--tone-primary);
  --md-on-primary: var(--tone-on-primary);
  --md-primary-container: var(--tone-container);
  --md-on-primary-container: var(--tone-on-container);
  --md-secondary-container: var(--tone-secondary-container);
  --md-on-secondary-container: var(--tone-on-secondary-container);
  --md-outline: var(--tone-outline);
  --md-outline-variant: var(--tone-outline-variant);
  --md-state: var(--tone-state);
  --bg: var(--md-surface);
  --card: var(--md-surface-container-low);
  --card2: var(--md-surface-container);
  --line: var(--tone-outline);
  --line-soft: var(--tone-outline-variant);
  --text: var(--md-on-surface);
  --muted: var(--md-on-surface-variant);
  --accent: var(--tone-primary);
  --accent2: var(--tone-primary-hover);
  --accent-soft: var(--tone-container);
  --accent-ring: var(--tone-secondary-container);
  --accent-glow: var(--tone-state);
  --card2: var(--md-surface-container);
  --fill: var(--md-surface-container-high);
  --fill-strong: var(--md-surface-container-highest);
  --track-bg: var(--md-surface-container-highest);
  --menu-bg: var(--md-surface-container-low);
  --dialog-bg: var(--md-surface-container-low);
  --glass: var(--md-surface-container-low);
  --glass-strong: var(--md-surface-container-low);
  --shadow: var(--elev-clean);
  --scrim: rgba(15, 32, 28, .34);
}`)
  // 清爽防杂乱：去掉全局多层径向底纹与卡片的双重边框/阴影，收敛为两级表面
  out.push(`html, body { background: var(--md-surface); }
.login, .lyric-full { background: var(--md-surface); }
.login-card::before { display: none; }
.login-card { box-shadow: var(--elev-clean); }
.sidebar { background: var(--md-surface-container-low); border-right: 1px solid var(--border-clean); }
.nav a { margin-bottom: var(--space.025); }
.nav a:hover { background: var(--md-state); }
.nav a.on { background: var(--tone-secondary-container); color: var(--tone-on-secondary-container); }
.brand { padding: var(--space.025) var(--space-100, 8px) var(--space.200); }
.main { padding: var(--space.300) var(--space.400) calc(var(--player-h) + var(--space.400)); }
h2.page, .hero h2, .fy-hero h2, .coll-name { letter-spacing: -.015em; font-variant-numeric: tabular-nums; }
h2.page { margin-bottom: var(--space.150); }
.page-head { margin-bottom: var(--space.300); }
.row-head { margin: var(--space.400) 0 var(--space.150); }
.grid { gap: var(--space.200); }
.card, .fy-card, .fm-card, .set-card, .dl-card, .coll-hero, .bcard {
  background: var(--md-surface-container-low);
  border: 1px solid var(--border-clean);
  border-radius: var(--md-shape-lg);
  box-shadow: var(--elev-clean);
}
.card { padding: var(--space.200); }
.card:hover { transform: translateY(-2px); border-color: var(--tone-outline); box-shadow: var(--elev-clean); }
.tracks td { padding: var(--space.100) var(--space.150); }
.tracks .num, .tracks .dur, .time, .bnum { font-variant-numeric: tabular-nums; }
.btn, .icon-btn, .iconbtn, .chip, .tabs button, .otab, .skin-swatch, .dlg-btns button {
  transition: color var(--dur-press) var(--ease-out), background-color var(--dur-press) var(--ease-out),
    border-color var(--dur-press) var(--ease-out), box-shadow var(--dur-press) var(--ease-out),
    transform var(--dur-press) var(--ease-out);
}
.btn:active:not(:disabled), .icon-btn:active:not(:disabled), .skin-swatch:active { transform: scale(.975); }
button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible {
  outline: 2px solid var(--tone-primary); outline-offset: 2px;
}
.gusi-liquid { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;
  opacity: var(--gusi-liquid-opacity); z-index: 0; }
.gusi-reveal[data-motion="in"] { opacity: 0; transform: translateY(10px); }
.gusi-reveal[data-motion="done"] { opacity: 1; transform: none;
  transition: opacity var(--dur-enter) var(--ease-out), transform var(--dur-enter) var(--ease-out); }
.main.gusi-scrolled { box-shadow: inset 0 1px 0 var(--border-clean); }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important;
    transition-duration: .01ms !important; scroll-behavior: auto !important; }
  .gusi-reveal[data-motion="in"] { opacity: 1 !important; transform: none !important; }
  .gusi-liquid, .s-hero-art::before { display: none !important; }
}`)
  out.push(END)
  return out.join('\n')
}

function shareCss() {
  return [BEGIN, '/* v1.0.36 清爽层：一色派生 + 轻液态光泽 + Emil/Motion 按压（分享页零新增脚本） */',
    ':root {\n  /* Atlassian 8px 基线点号令牌 */\n' +
    ['0', '025', '050', '075', '100', '150', '200', '250', '300', '400', '500', '600', '800', '1000']
      .map((k, i) => `  --space.${k}: ${[0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80][i]}px;`).join('\n') + '\n' +
    '  --ease-out: cubic-bezier(.23, 1, .32, 1);\n  --dur-press: 140ms;\n  --dur-enter: 220ms;\n' +
    '  --border-clean: var(--tone-outline-variant);\n}',
    '@media (prefers-color-scheme: dark) {\n  :root { --border-clean: var(--tone-outline-variant); }\n}',
    cssBlock('vinyl', SKIN_BASES.vinyl, false),
    ...Object.entries(SKIN_BASES).filter(([s]) => s !== 'vinyl').map(([s, b]) => cssBlock(s, b, false)),
    '@media (prefers-color-scheme: dark) {',
    cssBlock('vinyl', SKIN_BASES.vinyl, true).split('\n').map(l => '  ' + l).join('\n'),
    ...Object.entries(SKIN_BASES).filter(([s]) => s !== 'vinyl').map(([s, b]) =>
      cssBlock(s, b, true).split('\n').map(l => '  ' + l).join('\n')),
    '}',
    `:root {
  --acc: var(--tone-primary);
  --acc2: var(--tone-primary-hover);
  --acc-soft: var(--tone-container);
  --line: var(--tone-outline);
  --line-soft: var(--tone-outline-variant);
  --bg2: var(--tone-50);
  --fill: var(--tone-state);
}
@media (prefers-color-scheme: dark) { :root { --bg2: var(--tone-900); } }
body { background: var(--bg); }
.s-hero { gap: var(--space.200); padding: var(--space.100) 0 var(--space.300); }
.s-hero-art { position: relative; overflow: hidden; border: 1px solid var(--border-clean);
  background: linear-gradient(135deg, var(--tone-primary), var(--tone-primary-hover)); }
.s-hero-art::before { content: ""; position: absolute; inset: -35%; opacity: .68; pointer-events: none;
  background: radial-gradient(52% 52% at 28% 30%, var(--tone-liquid-a), transparent 72%),
              radial-gradient(48% 48% at 74% 68%, var(--tone-liquid-b), transparent 72%),
              radial-gradient(46% 46% at 58% 18%, var(--tone-liquid-c), transparent 70%);
  background-size: 155% 155%; animation: gusi-liquid-drift 16s var(--ease-out) infinite alternate; }
.s-hero-art > * { position: relative; z-index: 1; }
@keyframes gusi-liquid-drift {
  0% { background-position: 10% 20%, 85% 75%, 50% 10%; transform: translate3d(-2%, -1%, 0) scale(1); }
  100% { background-position: 72% 68%, 22% 24%, 70% 80%; transform: translate3d(2%, 1%, 0) scale(1.06); }
}
.s-toolbar { gap: var(--space.100); }
.s-btn, .s-ic { transition: color var(--dur-press) var(--ease-out), background-color var(--dur-press) var(--ease-out),
  border-color var(--dur-press) var(--ease-out), transform var(--dur-press) var(--ease-out); }
.s-btn:active:not(:disabled), .s-ic:active:not(:disabled) { transform: scale(.97); }
.s-btn:focus-visible, .s-ic:focus-visible, .s-item:focus-visible { outline: 2px solid var(--tone-primary); outline-offset: 2px; }
.s-bar { background: var(--bg2); box-shadow: 0 -2px 12px rgba(0,0,0,.05); }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
  .s-hero-art::before { display: none !important; }
}`,
    END].join('\n')
}

function androidXml(dark) {
  const lines = [XML_BEGIN]
  for (const [skin, base] of Object.entries(SKIN_BASES)) {
    const p = derivePalette(base, dark)
    const argb = rgb => '#FF' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
    lines.push(
      `    <!-- ${skin}：由单色 ${base} 经 OKLab 派生（${dark ? '深色' : '浅色'}） -->`,
      `    <color name="skin_${skin}_accent">${argb(p.primary)}</color>`,
      `    <color name="skin_${skin}_accent2">${argb(p.primaryHover)}</color>`,
      `    <color name="skin_${skin}_on_accent">${argb(p.onPrimary)}</color>`,
      `    <color name="skin_${skin}_soft">${argb(p.primaryContainer)}</color>`,
      `    <color name="skin_${skin}_row">${argb(p.secondaryContainer)}</color>`,
      `    <color name="skin_${skin}_hero">${argb(p.ramp['950'])}</color>`,
      `    <color name="skin_${skin}_line">${argb(p.outline)}</color>`,
      `    <color name="skin_${skin}_ring">${argb(p.onPrimaryContainer)}</color>`,
      `    <color name="skin_${skin}_liquid_a">${argb(p.liquidA)}</color>`,
      `    <color name="skin_${skin}_liquid_b">${argb(p.liquidB)}</color>`,
      `    <color name="skin_${skin}_liquid_c">${argb(p.liquidC)}</color>`,
      `    <color name="skin_${skin}_tone_100">${argb(p.ramp['100'])}</color>`,
      `    <color name="skin_${skin}_tone_300">${argb(p.ramp['300'])}</color>`,
      `    <color name="skin_${skin}_tone_500">${argb(p.ramp['500'])}</color>`,
      `    <color name="skin_${skin}_tone_700">${argb(p.ramp['700'])}</color>`,
      `    <color name="skin_${skin}_tone_900">${argb(p.ramp['900'])}</color>`,
    )
  }
  lines.push(XML_END)
  return lines.join('\n')
}

const targets = [
  ['ui/app/assets/app.css', toneCss()],
  ['ui/dist/assets/admin.css', toneCss()],
  ['ui/share/share.css', shareCss()],
  ['android-native/app/src/main/res/values/colors.xml', androidXml(true)],
  ['android-native/app/src/main/res/values-notnight/colors.xml', androidXml(false)],
]
for (const [rel, body] of targets) {
  const file = path.join(ROOT, rel)
  const isXml = rel.endsWith('.xml')
  const text = fs.readFileSync(file, 'utf8')
  const next = upsertBetween(text, isXml ? XML_BEGIN : BEGIN, isXml ? XML_END : END, body, isXml)
  fs.writeFileSync(file, next.endsWith('\n') ? next : next + '\n', 'utf8')
  console.log('updated', rel)
}
