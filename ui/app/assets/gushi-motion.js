/* 古四音乐 · v1.0.36 轻量动效层
 * 参考：Paper Shaders（MeshGradient 轻量化）、Motion（阻尼弹簧）、
 *       Emil Design Engineering（缓出/可打断/press 反馈）、GSAP Skills（滚动编排）、
 *       Taste Skill（动效解释对象变化 + reduced-motion 静止态）。
 * 零依赖、遵守 CSP 'self'，不承载关键信息：文字与控件始终在运动层之外。
 */
(function (global) {
  'use strict'

  var reducedQuery = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null
  function reduced() { return !!(reducedQuery && reducedQuery.matches) }

  /* ---------- 阻尼弹簧解析解（Motion / spring physics） ---------- */
  function springCurve(opts) {
    var k = (opts && opts.stiffness) || 380
    var c = (opts && opts.damping) || 30
    var m = (opts && opts.mass) || 1
    var w0 = Math.sqrt(k / m)
    var zeta = c / (2 * Math.sqrt(k * m))
    var wd = w0 * Math.sqrt(Math.max(0.0001, 1 - zeta * zeta))
    var duration = (opts && opts.duration) || 320
    var frames = []
    var steps = 16
    for (var i = 0; i <= steps; i++) {
      var t = (duration / 1000) * (i / steps)
      var v = zeta < 1
        ? 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + zeta * w0 / wd * Math.sin(wd * t))
        : 1 - Math.exp(-w0 * t) * (1 + w0 * t)
      frames.push(v)
    }
    return frames
  }

  function springFrom(el, opts) {
    if (!el || !el.animate) return null
    // 第十八轮：reduced-motion 降速降幅不关（用户定版省电常开）——时长×1.5、位移减半
    if (reduced()) { opts = Object.assign({}, opts, { duration: ((opts && opts.duration) || 320) * 1.5, y: ((opts && opts.y) || 0) / 2 }) }
    var o = opts || {}
    var frames = springCurve(o)
    var startY = o.y || 0, startScale = o.scale == null ? 0.96 : o.scale
    var keyframes = frames.map(function (p) {
      var y = startY * (1 - p)
      var s = startScale + (1 - startScale) * p
      var kf = { transform: 'translate3d(0,' + y.toFixed(2) + 'px,0) scale(' + s.toFixed(4) + ')' }
      if (o.fade) kf.opacity = Math.min(1, Math.max(0, p))
      return kf
    })
    if (o.origin) el.style.transformOrigin = o.origin
    try {
      return el.animate(keyframes, {
        duration: (o.duration) || 320,
        easing: 'linear',
        fill: 'none',
      })
    } catch (_) { return null }
  }

  /* ---------- 液态渐变（Paper Shaders MeshGradient 的低开销 Canvas 实现） ---------- */
  function readLiquidColors() {
    var cs = getComputedStyle(document.documentElement)
    var dark = cs.colorScheme === 'dark' ||
      (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches)
    function get(name, fallback) {
      var v = cs.getPropertyValue(name).trim()
      return v || fallback
    }
    return {
      dark: dark,
      colors: [
        get('--tone-liquid-a', dark ? '#68B2BD' : '#92C6A5'),
        get('--tone-liquid-b', dark ? '#92C6A5' : '#68B2BD'),
        get('--tone-liquid-c', dark ? '#7ACDBD' : '#7ACDBD'),
      ],
    }
  }

  function LiquidGradient(host, opts) {
    if (!host) return
    this.host = host
    this.opts = opts || {}
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'gusi-liquid'
    this.canvas.setAttribute('aria-hidden', 'true')
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative'
    host.insertBefore(this.canvas, host.firstChild)
    this.ctx = this.canvas.getContext('2d')
    this.running = false
    this.raf = 0
    this.lastDraw = 0
    this.start = performance.now()
    this.visible = true
    var self = this
    this._onVis = function () { self.visible = !document.hidden; self.tick() }
    document.addEventListener('visibilitychange', this._onVis)
    if (global.ResizeObserver) {
      this.ro = new ResizeObserver(function () { self.resize(); self.draw(performance.now()) })
      this.ro.observe(host)
    } else global.addEventListener('resize', function () { self.resize() })
    if (global.IntersectionObserver) {
      this.io = new IntersectionObserver(function (entries) {
        self.visible = entries[0].isIntersecting
        self.tick()
      }, { threshold: 0 })
      this.io.observe(host)
    }
    this.resize()
    this.tick()
  }

  LiquidGradient.prototype.resize = function () {
    var r = this.host.getBoundingClientRect()
    // 最大 720px 渲染分辨率：流体本身低频柔和，无需按 DPR 全分辨率绘制
    var scale = Math.min(1.5, global.devicePixelRatio || 1)
    var w = Math.max(1, Math.min(720, Math.round(r.width * scale)))
    var h = Math.max(1, Math.min(720, Math.round(r.height * scale)))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
  }

  LiquidGradient.prototype.draw = function (now) {
    var ctx = this.ctx
    if (!ctx) return
    var w = this.canvas.width, h = this.canvas.height
    var t = (now - this.start) / 1000
    var pal = readLiquidColors()
    ctx.clearRect(0, 0, w, h)
    // 三个低频漂移的柔光斑：位置缓慢变化，不与文字抢注意力
    var blobs = [
      { x: .28 + .11 * Math.sin(t * .21), y: .30 + .10 * Math.cos(t * .17), r: .62, c: pal.colors[0], a: .46 },
      { x: .74 + .10 * Math.cos(t * .16), y: .68 + .12 * Math.sin(t * .19), r: .58, c: pal.colors[1], a: .40 },
      { x: .56 + .13 * Math.sin(t * .13 + 1.2), y: .22 + .09 * Math.cos(t * .23), r: .48, c: pal.colors[2], a: .32 },
    ]
    ctx.globalCompositeOperation = pal.dark ? 'screen' : 'source-over'
    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i]
      var cx = b.x * w, cy = b.y * h, rad = b.r * Math.max(w, h)
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
      g.addColorStop(0, hexRgba(b.c, b.a))
      g.addColorStop(.55, hexRgba(b.c, b.a * .34))
      g.addColorStop(1, hexRgba(b.c, 0))
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }
    ctx.globalCompositeOperation = 'source-over'
  }

  function hexRgba(color, alpha) {
    var h = color.replace('#', '')
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
    var n = parseInt(h, 16)
    if (isNaN(n)) return 'rgba(120,180,170,' + alpha + ')'
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha.toFixed(3) + ')'
  }

  LiquidGradient.prototype.tick = function () {
    if (reduced() || !this.visible || document.hidden) {
      this.running = false
      if (this.raf) cancelAnimationFrame(this.raf)
      this.raf = 0
      if (reduced()) this.draw(this.start)
      return
    }
    if (this.running) return
    this.running = true
    var self = this
    var loop = function (now) {
      if (!self.running || reduced() || !self.visible || document.hidden) { self.running = false; self.raf = 0; return }
      if (now - self.lastDraw >= 1000 / 24) { // 24fps 上限，省电且不抢主线程
        self.lastDraw = now
        self.draw(now)
      }
      self.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  LiquidGradient.prototype.destroy = function () {
    this.running = false
    if (this.raf) cancelAnimationFrame(this.raf)
    if (this.ro) this.ro.disconnect()
    if (this.io) this.io.disconnect()
    document.removeEventListener('visibilitychange', this._onVis)
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas)
  }

  var liquids = []
  function mountLiquid(host, opts) {
    if (!host || host.querySelector('canvas.gusi-liquid')) return null
    var inst = new LiquidGradient(host, opts)
    liquids.push(inst)
    return inst
  }
  function refreshLiquids() {
    liquids.forEach(function (l) { l.resize(); l.tick() })
  }

  /* ---------- 细腻按压反馈（Emil：标签/目标固定，只有表面响应） ---------- */
  function springOpen(el, trigger) {
    if (!el) return
    var origin = 'center center'
    if (trigger && trigger.getBoundingClientRect && el.getBoundingClientRect) {
      var a = trigger.getBoundingClientRect(), b = el.getBoundingClientRect()
      var x = Math.max(0, Math.min(100, (a.left + a.width / 2 - b.left) / Math.max(1, b.width) * 100))
      var y = Math.max(0, Math.min(100, (a.top + a.height / 2 - b.top) / Math.max(1, b.height) * 100))
      origin = x.toFixed(1) + '% ' + y.toFixed(1) + '%'
    }
    springFrom(el, { y: 8, scale: .97, duration: 280, origin: origin, fade: true })
  }

  var PRESS_SEL = 'button, .btn, .icon-btn, .iconbtn, .chip, .tabs button, .otab, .skin-swatch, .s-btn, .s-ic'
  function bindPressAll() {
    document.addEventListener('pointerup', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      var node = e.target && e.target.closest ? e.target.closest(PRESS_SEL) : null
      if (!node || node.disabled) return
      // 只给表面做回弹，不移动标签与目标；可打断（重新按会取消前一次动画）
      if (node.getAnimations) node.getAnimations().forEach(function (a) { if (a.id === 'gusi-press') a.cancel() })
      var anim = springFrom(node, { scale: .972, y: 0, duration: 240 })
      if (anim) anim.id = 'gusi-press'
    }, { passive: true })
  }

  /* ---------- 滚动编排（GSAP ScrollTrigger 思路，仅 transform/opacity） ---------- */
  var revealObserver = null
  var scrollBound = false
  var scrollTicking = false
  var REVEAL_SEL = '[data-reveal], .row-head, h2.page, .card, .fy-card, .fm-card, .bcard, .coll-hero, .set-card, .tracks'

  function onScroll() {
    if (scrollTicking) return
    scrollTicking = true
    requestAnimationFrame(function () {
      var main = document.querySelector('#main')
      if (main) main.classList.toggle('gusi-scrolled', main.scrollTop > 8)
      scrollTicking = false
    })
  }

  function observeView(root) {
    if (!root) return
    if (revealObserver) revealObserver.disconnect()
    var nodes = Array.prototype.slice.call(root.querySelectorAll(REVEAL_SEL))
    if (!global.IntersectionObserver) {
      nodes.forEach(function (n) { n.classList.remove('gusi-reveal'); delete n.dataset.motion })
      return
    }
    var main = document.querySelector('#main')
    var top = main ? main.getBoundingClientRect().top : 0
    nodes.forEach(function (n, i) {
      var r = n.getBoundingClientRect()
      if (r.top < top + 140) { // 首屏内容直接静止呈现，避免闪烁与布局偏移
        n.classList.remove('gusi-reveal')
        delete n.dataset.motion
        return
      }
      n.classList.add('gusi-reveal')
      n.dataset.motion = 'in'
      n.dataset.stagger = String(Math.min(200, (i % 6) * 40))
    })
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return
        var n = entry.target
        var d = parseInt(n.dataset.stagger || '0', 10)
        revealObserver.unobserve(n)
        setTimeout(function () { if (n.dataset.motion === 'in') n.dataset.motion = 'done' }, d)
      })
    }, { root: main || null, rootMargin: '0px 0px -6% 0px', threshold: .06 })
    nodes.forEach(function (n) { if (n.dataset.motion === 'in') revealObserver.observe(n) })
    if (!scrollBound) {
      scrollBound = true
      if (main) main.addEventListener('scroll', onScroll, { passive: true })
    }
    onScroll()
  }

  function teardownReduced() {
    liquids.forEach(function (l) { l.destroy() })
    liquids = []
    document.querySelectorAll('.gusi-reveal').forEach(function (n) {
      n.classList.remove('gusi-reveal')
      delete n.dataset.motion
    })
  }

  global.GusiMotion = {
    springCurve: springCurve,
    springFrom: springFrom,
    springOpen: springOpen,
    mountLiquid: mountLiquid,
    refreshLiquids: refreshLiquids,
    observeView: observeView,
    bindPressAll: bindPressAll,
  }

  function init() {
    bindPressAll()
    // v1.0.50：登录页 / 全屏播放页的极光背景改由 glass.js（Paper Shaders MeshGradient）接管，
    // 仅在 glass.js 缺失时退回旧的 2D 光斑实现。
    if (!global.GusiGlass) {
      mountLiquid(document.querySelector('#login'))
      mountLiquid(document.querySelector('#lf-bg'))
    }
    var view = document.querySelector('#view') || document.querySelector('#main')
    observeView(view)
    // app.js 的异步渲染会持续向 #view 追加区块：布局变化后 refresh（对应 ScrollTrigger.refresh）
    var target = document.querySelector('#view')
    if (target && global.MutationObserver) {
      var timer = null
      new MutationObserver(function () {
        clearTimeout(timer)
        timer = setTimeout(function () { observeView(target); refreshLiquids() }, 140)
      }).observe(target, { childList: true, subtree: true })
    }
    if (reducedQuery && reducedQuery.addEventListener) {
      reducedQuery.addEventListener('change', function () {
        if (reduced()) teardownReduced()
        else {
          if (!global.GusiGlass) { mountLiquid(document.querySelector('#login')); mountLiquid(document.querySelector('#lf-bg')) }
          observeView(view)
        }
      })
    }
    global.addEventListener('pagehide', function () { liquids.forEach(function (l) { l.destroy() }); liquids = [] })
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
})(window)
