// 古四音乐 · 一色派生整套配色（OKLab / Chroma.js 同族算法）
// 输入单一品牌基色，按 OKLab 明度阶梯插值出色阶、语义色与液态渐变三色；
// 按 WCAG 2.1 相对亮度选择前景墨色，保证浅/深主题对比度 ≥4.5:1。
// 纯 ESM、零依赖；网页 CSS 与 Android colors.xml 共用本生成器。
import { pathToFileURL } from 'node:url'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function hexToRgb(hex) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const rgbToHex = ([r, g, b]) =>
  '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase()

export const rgba = ([r, g, b], a = 1) =>
  a >= 1 ? rgbToHex([r, g, b]) : `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`

const srgbToLinear = c => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }
const linearToSrgb = x => { const c = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; return clamp(c * 255, 0, 255) }

export function rgbToOklab([r, g, b]) {
  const lr = srgbToLinear(r), lg = srgbToLinear(g), lb = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

export function oklabToRgb([L, a, b]) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_
  return [
    linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ]
}

const inGamut = rgb => rgb.every(v => v >= 0 && v <= 255.001)

/** 保持明度与色相，逐步收缩色度直到落回 sRGB 色域（Chroma.js 的 gamut mapping 思路）。 */
export function tone(L, a, b, chromaScale = 1) {
  let ca = a * chromaScale, cb = b * chromaScale
  let rgb = oklabToRgb([L, ca, cb])
  for (let i = 0; i < 24 && !inGamut(rgb); i++) {
    ca *= 0.92; cb *= 0.92
    rgb = oklabToRgb([L, ca, cb])
  }
  return rgb.map(v => clamp(v, 0, 255))
}

export function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(srgbToLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(rgbA, rgbB) {
  const a = relativeLuminance(rgbA), b = relativeLuminance(rgbB)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** 在近白/近黑中按 WCAG 对比度挑选前景，优先满足 ≥4.5:1。 */
export function pickInk(bgRgb) {
  const white = [255, 255, 255], dark = [17, 27, 25]
  return contrast(bgRgb, white) >= contrast(bgRgb, dark) ? white : dark
}

const TONES = [
  ['50', 0.975], ['100', 0.940], ['200', 0.875], ['300', 0.790], ['400', 0.690],
  ['500', 0.590], ['600', 0.500], ['700', 0.420], ['800', 0.330], ['900', 0.250], ['950', 0.180],
]

/**
 * 从单一基色派生整套语义令牌。
 * @param {string} baseHex 品牌主色（如 #00695C）
 * @param {boolean} dark 是否深色模式
 */
export function derivePalette(baseHex, dark = false) {
  const [, a, b] = rgbToOklab(hexToRgb(baseHex))
  const hue = Math.atan2(b, a)
  const C = Math.hypot(a, b)
  const ramp = {}
  for (const [name, L] of TONES) {
    // 极浅/极深端点自然降低色度，避免脏灰与荧光
    const scale = name === '50' || name === '950' ? 0.42 : name === '100' || name === '900' ? 0.72 : 1
    ramp[name] = tone(L, C * Math.cos(hue), C * Math.sin(hue), scale)
  }
  // 保留已满足 WCAG 的品牌原色（Taste Skill：保留既有品牌色），否则退回同色阶达标明度
  const baseRgb = hexToRgb(baseHex)
  const refSurface = dark ? [16, 22, 23] : [255, 255, 255]
  const primary = contrast(baseRgb, refSurface) >= 4.5
    ? baseRgb : (dark ? ramp['300'] : ramp['700'])
  const primaryHover = dark ? ramp['200'] : ramp['800']
  const primaryContainer = dark ? ramp['900'] : ramp['100']
  const secondaryContainer = dark ? ramp['800'] : ramp['200']
  const surface = dark ? [16, 22, 23] : [244, 247, 246]
  const surfaceLow = dark ? [24, 32, 34] : [255, 255, 255]
  const surfaceHigh = dark ? [40, 50, 52] : [228, 236, 233]
  const surfaceHighest = dark ? [51, 62, 64] : [216, 226, 223]
  const onSurface = dark ? [227, 236, 233] : [18, 32, 29]
  const onSurfaceVariant = dark ? [166, 183, 178] : [65, 83, 79]
  // 轮廓/表面着色由同一基色轻度染色中性色得出
  const outline = tone(dark ? 0.56 : 0.68, C * Math.cos(hue) * 0.20, C * Math.sin(hue) * 0.20)
  const outlineVariant = tone(dark ? 0.36 : 0.85, C * Math.cos(hue) * 0.12, C * Math.sin(hue) * 0.12)
  // 液态渐变三色：同色相 ±28°、明度分层，整体低色度不压过正文
  const liquidA = tone(0.78, C * Math.cos(hue - 0.42) * 0.85, C * Math.sin(hue - 0.42) * 0.85)
  const liquidB = tone(0.72, C * Math.cos(hue + 0.48) * 0.90, C * Math.sin(hue + 0.48) * 0.90)
  const liquidC = tone(0.86, C * Math.cos(hue + 0.06) * 0.62, C * Math.sin(hue + 0.06) * 0.62)
  return {
    ramp,
    primary, primaryHover, primaryContainer, secondaryContainer,
    onPrimary: pickInk(primary),
    onPrimaryContainer: pickInk(primaryContainer),
    onSecondaryContainer: pickInk(secondaryContainer),
    surface, surfaceLow, surfaceHigh, surfaceHighest, onSurface, onSurfaceVariant,
    outline, outlineVariant,
    state: rgba(primary, dark ? 0.14 : 0.08),
    liquidA, liquidB, liquidC,
    primaryContrast: contrast(primary, pickInk(primary)),
  }
}

// v1.0.55: 8 款霓虹系与 Android 同步。精确色值以 android-native/tools/palette_gen.py
// 派生的 palette.json 为单一事实源；本表仅供色阶近似生成，改色先改 palette_gen.py。
export const SKIN_BASES = {
  neon: '#0090B8',
  green: '#00994D',
  red: '#D90429',
  blue: '#0057E7',
  pink: '#E6007E',
  obsidian: '#454B57',
  violet: '#7B2FF7',
  ice: '#4E7FA6',
}

export function cssBlock(skin, baseHex, dark) {
  const p = derivePalette(baseHex, dark)
  const sel = skin === 'neon'
    ? (dark ? ':root' : ':root')
    : `:root[data-skin="${skin}"]`
  const lines = [`${sel} {`]
  for (const [k, v] of Object.entries(p.ramp)) lines.push(`  --tone-${k}: ${rgbToHex(v)};`)
  lines.push(
    `  --tone-primary: ${rgbToHex(p.primary)};`,
    `  --tone-primary-hover: ${rgbToHex(p.primaryHover)};`,
    `  --tone-on-primary: ${rgbToHex(p.onPrimary)};`,
    `  --tone-container: ${rgbToHex(p.primaryContainer)};`,
    `  --tone-on-container: ${rgbToHex(p.onPrimaryContainer)};`,
    `  --tone-secondary-container: ${rgbToHex(p.secondaryContainer)};`,
    `  --tone-on-secondary-container: ${rgbToHex(p.onSecondaryContainer)};`,
    `  --tone-outline: ${rgbToHex(p.outline)};`,
    `  --tone-outline-variant: ${rgbToHex(p.outlineVariant)};`,
    `  --tone-state: ${p.state};`,
    `  --tone-liquid-a: ${rgbToHex(p.liquidA)};`,
    `  --tone-liquid-b: ${rgbToHex(p.liquidB)};`,
    `  --tone-liquid-c: ${rgbToHex(p.liquidC)};`,
    `}`,
  )
  return lines.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dark = process.argv.includes('--dark')
  const skins = process.argv.slice(2).filter(a => !a.startsWith('--'))
  const picked = skins.length ? skins : Object.keys(SKIN_BASES)
  for (const s of picked) {
    console.log(cssBlock(s, SKIN_BASES[s], dark))
  }
}
