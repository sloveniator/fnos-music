/* 古四音乐 · 液态玻璃视觉层 (v1.0.50)
 *
 * 组成（对应 3 个参考项目，全部本地自托管、无外部请求）：
 *   1) chroma.js  —— 以当前皮肤主色 --accent 为唯一色源，用 OKLCH 派生极光/玻璃/阴影令牌，
 *                    并用 WCAG 对比度校验主色上的文字颜色（--g-on-accent）；
 *   2) Paper Shaders (MeshGradient + ShaderMount) —— 登录页与全屏播放页的 WebGL2 流体极光；
 *   3) Taste Skill —— 色彩来自真实内容（专辑封面取色）、动效解释状态、reduced-motion 静态帧、
 *                    WebGL 不可用时退回 CSS 渐变，文字与控件永远在装饰层之外。
 *
 * 挂在 window.GusiGlass / window.__gusiGlass 上；不承载任何业务逻辑。
 */
(function (global) {
  'use strict'

  var doc = global.document
  var root = doc.documentElement
  var hasChroma = typeof global.chroma === 'function'
  var mqDark = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null
  var mqReduce = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)) }
  function isDark() { return !!(mqDark && mqDark.matches) }
  function isReduced() { return !!(mqReduce && mqReduce.matches) }
  function safeColor(c, fallback) {
    if (!hasChroma) return null
    try { return global.chroma(c || fallback) } catch (e) { return global.chroma(fallback) }
  }

  var state = {
    mode: 'css',            // 'webgl' | 'css'
    palette: null,
    cover: null,
    coverUrl: '',
    hosts: {},              // kind -> { el, mount, kind, fallback }
    shaderModule: null,
    loading: null,
  }

  /* ---------------- 1. chroma：单一色源派生令牌 ---------------- */
  function computePalette() {
    if (!hasChroma) return null
    var cs = global.getComputedStyle(root)
    var raw = (cs.getPropertyValue('--accent') || '').trim()
    var base = safeColor(raw, '#8A5A00')
    if (!base) return null
    var dark = isDark()
    var oklch
    try { oklch = base.oklch() } catch (e) { oklch = [0.57, 0.18, 258] }
    var L = clamp(oklch[0], 0, 1)
    var C = clamp(oklch[1], 0.04, 0.30)
    var H = isNaN(oklch[2]) ? 258 : oklch[2]

    var sat = clamp(C, 0.07, 0.23)
    // 极光三色：在同一色相族内做小幅色相/明度偏移（+16° 靛、-26° 天青、+58° 低饱和高光），
    // 既有层次又不变成彩虹盘；deep 是暗部底色，用于极光与阴影。
    var a1 = global.chroma.oklch(clamp(L + (dark ? 0.10 : 0.05), 0.46, 0.78), clamp(sat * 1.0, 0.08, 0.22), (H + 16) % 360)
    var a2 = global.chroma.oklch(clamp(L + 0.01, 0.44, 0.72), clamp(sat * 1.05, 0.08, 0.24), (H + 334) % 360)
    var a3 = global.chroma.oklch(dark ? 0.80 : 0.88, clamp(sat * 0.42, 0.035, 0.10), (H + 58) % 360)
    var deep = global.chroma.oklch(dark ? 0.20 : 0.28, clamp(sat * 0.55, 0.04, 0.13), H)

    // 对比度校验：主色上的文字优先取对比度更高的一侧（白色 / 近黑），至少 4.5:1
    var white = global.chroma('#ffffff')
    var ink = global.chroma('#0b1220')
    var cWhite = global.chroma.contrast(base, white)
    var cInk = global.chroma.contrast(base, ink)
    var onAccent = cWhite >= cInk ? '#ffffff' : '#0b1220'
    var onAccentHex = onAccent

    var glow = base.alpha(dark ? 0.34 : 0.24).css()
    var shadowTint = global.chroma.mix(base, dark ? '#000000' : '#0b1220', dark ? 0.64 : 0.58)
      .alpha(dark ? 0.60 : 0.34).css()
    var ring = base.alpha(dark ? 0.36 : 0.26).css()

    // v1.0.53：辅助色（skin-aux）与氛围色（skin-amb）由主色 OKLCH 派生，形成系统化配色：
    //   aux —— 与主色同色相、略提亮提高饱和（用于图标/描边/波形次高光）；
    //   amb —— 极低饱和、高明度的氛围淡彩（用于 body 极光与卡片点缀）。
    var aux = global.chroma.oklch(clamp(L + (dark ? 0.16 : 0.12), 0.58, 0.82), clamp(sat * 1.25, 0.10, 0.26), (H + 8) % 360)
    var amb = global.chroma.oklch(dark ? clamp(L * 0.42, 0.16, 0.30) : clamp(L + 0.30, 0.86, 0.95), clamp(sat * 0.34, 0.03, 0.10), H)
    var ambGlow = amb.alpha(dark ? 0.20 : 0.16).css()

    var out = {
      accent: base.hex(),
      accentL: +L.toFixed(3), accentC: +C.toFixed(3), accentH: Math.round(H),
      dark: dark,
      aurora1: a1.hex(), aurora2: a2.hex(), aurora3: a3.hex(), deep: deep.hex(),
      aux: aux.hex(), amb: amb.hex(),
      onAccent: onAccentHex,
      contrastWhite: +cWhite.toFixed(2), contrastInk: +cInk.toFixed(2),
      onAccentContrast: +Math.max(cWhite, cInk).toFixed(2),
      glow: glow, shadowTint: shadowTint, ring: ring,
    }
    state.palette = out

    var set = function (k, v) { root.style.setProperty(k, v) }
    set('--g-aurora-1', out.aurora1)
    set('--g-aurora-2', out.aurora2)
    set('--g-aurora-3', out.aurora3)
    set('--g-deep', out.deep)
    set('--g-brand', out.accent)
    set('--g-on-accent', out.onAccent)
    set('--g-glow', out.glow)
    set('--g-shadow-tint', out.shadowTint)
    set('--g-ring', out.ring)
    // v1.0.55：--skin-aux/--skin-amb/--skin-amb-glow 改由 app.css 静态令牌提供
    // （liquid_b/hero/accent，与 Android palette.json 完全一致），glass 不再内联覆盖；
    // 上方 aux/amb 派生保留在 palette 诊断输出中。

    refreshShaderColors()
    return out
  }

  /* ---------------- 2. 封面取色（Taste：色彩来自真实素材） ---------------- */
  function paletteFromImage(img) {
    if (!hasChroma) return null
    try {
      var n = 28
      var cv = doc.createElement('canvas')
      cv.width = n; cv.height = n
      var ctx = cv.getContext('2d', { willReadFrequently: true })
      if (!ctx) return null
      ctx.drawImage(img, 0, 0, n, n)
      var data = ctx.getImageData(0, 0, n, n).data
      var cols = []
      for (var i = 0; i < data.length; i += 16) {
        if (data[i + 3] < 160) continue
        cols.push(global.chroma(data[i], data[i + 1], data[i + 2]))
      }
      if (!cols.length) return null
      var avg = global.chroma.average(cols, 'oklab')
      var o = avg.oklch()
      var L = clamp(o[0], 0, 1), C = clamp(o[1], 0.03, 0.28), H = isNaN(o[2]) ? 250 : o[2]
      var sat = clamp(C, 0.05, 0.24)
      var p = {
        avg: avg.hex(),
        a: global.chroma.oklch(clamp(L * 0.62, 0.18, 0.42), clamp(sat * 0.85, 0.05, 0.20), H),
        b: global.chroma.oklch(clamp(L * 0.88 + 0.05, 0.42, 0.66), clamp(sat * 1.22, 0.07, 0.24), (H + 26) % 360),
        c: global.chroma.oklch(clamp(L * 0.65 + 0.22, 0.58, 0.84), clamp(sat * 0.85, 0.05, 0.17), (H + 318) % 360),
        d: global.chroma.oklch(clamp(L * 0.34, 0.10, 0.30), clamp(sat * 0.75, 0.04, 0.16), (H + 52) % 360),
      }
      return p
    } catch (e) {
      return null
    }
  }

  function applyCoverVars(p) {
    var lf = doc.getElementById('lyric-full')
    if (!lf) return
    if (!p) {
      lf.style.removeProperty('--g-cover-1')
      lf.style.removeProperty('--g-cover-2')
      lf.style.removeProperty('--g-cover-3')
      lf.style.removeProperty('--g-cover-4')
      return
    }
    lf.style.setProperty('--g-cover-1', p.a.hex())
    lf.style.setProperty('--g-cover-2', p.b.hex())
    lf.style.setProperty('--g-cover-3', p.c.hex())
    lf.style.setProperty('--g-cover-4', p.d.hex())
  }

  function setCover(url) {
    if (!url || url === state.coverUrl) return
    state.coverUrl = url
    if (!hasChroma) return
    var img = new Image()
    try { img.crossOrigin = 'anonymous' } catch (e) {}
    img.onload = function () {
      if (state.coverUrl !== url) return
      var p = paletteFromImage(img)
      state.cover = p
      applyCoverVars(p)
      refreshShaderColors()
    }
    img.onerror = function () {
      if (state.coverUrl !== url) return
      state.cover = null
      applyCoverVars(null)
      refreshShaderColors()
    }
    img.src = url
  }

  /* ---------------- 3. Paper Shaders：MeshGradient 背景 ---------------- */
  var VENDOR = 'assets/vendor/paper-shaders/'

  function loadShaderModule() {
    if (state.shaderModule) return Promise.resolve(state.shaderModule)
    if (state.loading) return state.loading
    state.loading = new Promise(function (resolve, reject) {
      if (typeof global.WebGL2RenderingContext === 'undefined') { reject(new Error('no webgl2')); return }
      var base = new URL(VENDOR, doc.baseURI).href
      Promise.all([
        import(base + 'shader-mount.js'),
        import(base + 'shaders/mesh-gradient.js'),
      ]).then(function (mods) {
        state.shaderModule = {
          ShaderMount: mods[0].ShaderMount,
          fragment: mods[1].meshGradientFragmentShader,
        }
        resolve(state.shaderModule)
      }).catch(reject)
    })
    return state.loading
  }

  function hexList() {
    var p = state.palette
    if (p) return [p.deep, p.aurora1, p.aurora2, p.aurora3]
    return ['#1a2450', '#4f8df7', '#8b5cf6', '#22d3ee']
  }

  function coverList() {
    var c = state.cover
    if (c) return [c.a.hex(), c.b.hex(), c.c.hex(), c.d.hex()]
    return null
  }

  function colorsFor(kind) {
    var list = kind === 'player' ? (coverList() || hexList()) : hexList()
    return list
  }

  function uniformsFor(kind) {
    var hexes = colorsFor(kind)
    var cols = []
    for (var i = 0; i < 10; i++) {
      var c = safeColor(hexes[i % hexes.length], '#4f8df7')
      var gl = c.gl()
      cols.push([gl[0], gl[1], gl[2], 1])
    }
    return {
      u_colors: cols,
      u_colorsCount: hexes.length,
      u_distortion: kind === 'player' ? 1.05 : 0.85,
      u_swirl: kind === 'player' ? 0.95 : 0.7,
      u_grainMixer: 0.32,
      u_grainOverlay: kind === 'player' ? 0.05 : 0.04,
      u_fit: 2,
      u_scale: 1,
      u_rotation: 0,
      u_offsetX: 0,
      u_offsetY: 0,
      u_originX: 0.5,
      u_originY: 0.5,
      u_worldWidth: 0,
      u_worldHeight: 0,
    }
  }

  function speedFor(kind) {
    return kind === 'player' ? 0.20 : 0.14
  }

  function ensureHost(kind) {
    var target = kind === 'login' ? doc.getElementById('login')
      : kind === 'player' ? doc.getElementById('lyric-full')
      : kind === 'neterr' ? doc.getElementById('net-err') : null
    if (!target) return null
    var host = target.querySelector(':scope > .gusi-aurora[data-kind="' + kind + '"]')
    if (host) return host
    host = doc.createElement('div')
    host.className = 'gusi-aurora'
    host.dataset.kind = kind
    host.setAttribute('aria-hidden', 'true')
    target.insertBefore(host, target.firstChild)
    state.hosts[kind] = { el: host, mount: null, kind: kind, fallback: false }
    return host
  }

  function mountKind(kind) {
    var rec = state.hosts[kind] || (ensureHost(kind) && state.hosts[kind])
    if (!rec || rec.mount || rec.fallback) return
    var mod = state.shaderModule
    if (!mod) return
    try {
      var mount = new mod.ShaderMount(
        rec.el,
        mod.fragment,
        uniformsFor(kind),
        {},
        isReduced() ? 0 : speedFor(kind),
        0,
        2,
        1920 * 1080 * 2
      )
      rec.mount = mount
      rec.el.classList.add('is-webgl')
      if (state.mode !== 'webgl') {
        state.mode = 'webgl'
        root.setAttribute('data-gusi-glass', 'webgl')
      }
    } catch (e) {
      rec.fallback = true
      rec.el.classList.add('is-fallback')
    }
  }

  function mountAll() {
    var kinds = ['login', 'player', 'neterr']
    kinds.forEach(function (k) { ensureHost(k) })
    if (!hasChroma) {
      kinds.forEach(function (k) {
        var r = state.hosts[k]
        if (r) r.el.classList.add('is-fallback')
      })
      return
    }
    loadShaderModule().then(function () {
      kinds.forEach(function (k) { mountKind(k) })
    }).catch(function () {
      kinds.forEach(function (k) {
        var r = state.hosts[k]
        if (r && !r.mount) { r.fallback = true; r.el.classList.add('is-fallback') }
      })
      root.setAttribute('data-gusi-glass', 'css')
    })
  }

  function refreshShaderColors() {
    Object.keys(state.hosts).forEach(function (kind) {
      var rec = state.hosts[kind]
      if (rec && rec.mount) {
        try { rec.mount.setUniforms(uniformsFor(kind)) } catch (e) {}
      }
    })
  }

  function refreshSpeeds() {
    Object.keys(state.hosts).forEach(function (kind) {
      var rec = state.hosts[kind]
      if (rec && rec.mount) {
        try { rec.mount.setSpeed(isReduced() ? 0 : speedFor(kind)) } catch (e) {}
      }
    })
  }

  /* ---------------- 4. 事件与初始化 ---------------- */
  function refreshPalette() {
    var p = computePalette()
    return p
  }

  function init() {
    refreshPalette()
    mountAll()
    if (mqDark && mqDark.addEventListener) mqDark.addEventListener('change', function () { state.darkEvents = (state.darkEvents || 0) + 1; refreshPalette() })
    if (mqReduce && mqReduce.addEventListener) mqReduce.addEventListener('change', function () { state.reduceEvents = (state.reduceEvents || 0) + 1; refreshSpeeds() })
  }

  global.GusiGlass = {
    refreshPalette: refreshPalette,
    setCover: setCover,
    refreshSpeeds: refreshSpeeds,
  }
  global.__gusiGlass = {
    info: function () {
      var hosts = {}
      Object.keys(state.hosts).forEach(function (k) {
        var r = state.hosts[k]
        hosts[k] = {
          fallback: !!r.fallback,
          mounted: !!(r.mount && r.mount.gl),
          canvas: r.el.querySelector('canvas') ? [r.el.querySelector('canvas').width, r.el.querySelector('canvas').height] : null,
          speed: r.mount ? r.mount.speed : 0,
        }
      })
      return {
        mode: state.mode,
        darkEvents: state.darkEvents || 0,
        reduceEvents: state.reduceEvents || 0,
        reduced: isReduced(),
        chroma: hasChroma,
        palette: state.palette,
        cover: state.cover ? { avg: state.cover.avg, b: state.cover.b.hex(), c: state.cover.c.hex() } : null,
        coverUrl: state.coverUrl,
        hosts: hosts,
      }
    },
    refreshPalette: refreshPalette,
    setCover: setCover,
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init)
  else init()

  // 若 app.js 在 DOMContentLoaded 之前已切换皮肤，下一次帧再校准一次
  if (global.requestAnimationFrame) global.requestAnimationFrame(function () { refreshPalette() })
})(window)
