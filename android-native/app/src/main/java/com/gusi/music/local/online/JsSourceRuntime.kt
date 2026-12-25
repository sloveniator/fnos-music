package com.gusi.music.local.online

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * 第三方 JS 音源沙箱：隐藏 WebView 承载洛雪 userApi 协议（lx.request / lx.on / lx.send）。
 * 主界面完全原生，WebView 只在后台执行用户导入或自动更新 downloaded 的 JS 音源脚本。
 *
 * 协议对齐 server/src/online/user-source-worker.ts：
 *   lx.on('request', handler) → native 调 handler({source, action, info})
 *   handler 内用 lx.request(url, opts, cb) 走原生 OkHttp（绕过 WebView CORS）
 *   lx.send('inited', {sources}) 通知能力表
 */
class JsSourceRuntime(private val context: Context) {

    private val main = Handler(Looper.getMainLooper())
    private val reqSeq = AtomicInteger(1)
    // JavaBridge / OkHttp / 调用线程会并发读写，必须使用并发容器；HashMap 并发修改会抛未捕获异常杀进程
    private val pending = ConcurrentHashMap<Int, CompletableFuture<HttpResp>>()
    private val invokeFutures = ConcurrentHashMap<Int, CompletableFuture<String>>()
    private var webView: WebView? = null
    private var initedSources: JSONObject? = null
    private var lastError = ""

    @Volatile
    private var ready = false
    private val generation = AtomicInteger(0)

    val sources: JSONObject? get() = initedSources
    val error: String get() = lastError
    val isReady: Boolean get() = ready

    @SuppressLint("SetJavaScriptEnabled")
    fun boot(
        script: String,
        sourceId: String,
        meta: Map<String, String>,
        timeoutMs: Long = OnlineResolvePolicy.JS_BOOT_TIMEOUT_MS,
    ): Boolean {
        shutdown()
        val gen = generation.get()
        val future = CompletableFuture<Boolean>()
        main.post {
            if (generation.get() != gen) return@post
            try {
                val wv = WebView(context.applicationContext)
                wv.settings.javaScriptEnabled = true
                wv.settings.domStorageEnabled = true
                wv.settings.blockNetworkImage = true
                wv.settings.blockNetworkLoads = true // 出网全部经原生 OkHttp，脚本无法静默外联
                wv.addJavascriptInterface(Bridge(), "GusiSource")
                webView = wv
                ready = false
                initedSources = null
                lastError = ""
                wv.evaluateJavascript(PRELUDE.replace("__META__", JSONObject(meta).toString()), null)
                // 脚本可能含顶层 return/const，包一层 IIFE 避免污染全局
                val safe = script.replace("</script>", "<\\/script>")
                val boot = """
                    (function(){
                      try {
                        $safe
                        GusiSource.onBooted();
                      } catch (e) { GusiSource.onError(String(e && e.message || e)); }
                    })();
                """.trimIndent()
                wv.evaluateJavascript(boot) {
                    // onBooted / onError 会先写入状态；inited 回调可能异步到达
                    main.postDelayed({
                        if (generation.get() == gen && !future.isDone)
                            future.complete(ready || initedSources != null)
                    }, 600)
                }
            } catch (e: Exception) {
                lastError = e.message ?: "沙箱启动失败"
                future.complete(false)
            }
        }
        return runCatching { future.get(timeoutMs, TimeUnit.MILLISECONDS) }.getOrDefault(false)
    }

    /** 调用脚本 action（musicUrl / getLyric / search 等），默认 5 秒预算，避免逐个脚本占满整体超时。 */
    fun invoke(
        source: String,
        action: String,
        info: JSONObject,
        timeoutMs: Long = OnlineResolvePolicy.JS_INVOKE_TIMEOUT_MS,
    ): String? {
        val wv = webView ?: return null
        val gen = generation.get()
        val id = reqSeq.getAndIncrement()
        val future = CompletableFuture<String>()
        invokeFutures[id] = future
        val js = "window.__gusiInvoke && window.__gusiInvoke($id, " +
            JSONObject().put("source", source).put("action", action).put("info", info).toString() + ");"
        main.post {
            if (generation.get() == gen && webView === wv) wv.evaluateJavascript(js, null)
        }
        return runCatching { future.get(timeoutMs, TimeUnit.MILLISECONDS) }.getOrElse {
            invokeFutures.remove(id)
            null
        }
    }

    fun shutdown() {
        val gen = generation.incrementAndGet()
        pending.values.forEach { it.completeExceptionally(IllegalStateException("shutdown")) }
        pending.clear()
        invokeFutures.values.forEach { it.completeExceptionally(IllegalStateException("shutdown")) }
        invokeFutures.clear()
        val wv = webView
        webView = null
        ready = false
        // 只销毁本代 WebView；旧代延迟回调因 generation 不匹配自动丢弃，避免操作已销毁实例
        if (wv != null) main.post {
            if (generation.get() == gen) runCatching { wv.destroy() }
        }
    }

    private inner class Bridge {
        @JavascriptInterface
        fun request(url: String, optsJson: String, id: Int) {
            val gen = generation.get()
            val wv = webView
            val future = CompletableFuture<HttpResp>()
            pending[id] = future
            runCatching {
                val opts = runCatching { JSONObject(optsJson) }.getOrDefault(JSONObject())
                val method = opts.optString("method", "GET")
                val headers = HashMap<String, String>()
                opts.optJSONObject("headers")?.let { h ->
                    for (k in h.keys()) headers[k] = h.optString(k)
                }
                val body = if (opts.has("body")) opts.opt("body").toString() else null
                val resp = Http.request(url, method, headers, body, opts.optLong("timeout", 6000).coerceAtMost(8000))
                future.complete(resp)
            }.onFailure { future.completeExceptionally(it) }
            future.whenComplete { resp, err ->
                val status = resp?.status ?: 0
                val headers = JSONObject().apply { resp?.headers?.forEach { (k, v) -> put(k, v) } }.toString()
                val body = resp?.body.orEmpty()
                val msg = err?.message ?: ""
                main.post {
                    if (generation.get() != gen || wv == null || webView !== wv) return@post
                    val escaped = JSONObject().put("statusCode", status).put("headers", headers).put("body", body).put("error", msg).toString()
                    wv.evaluateJavascript("window.__gusiRequestDone && window.__gusiRequestDone($id, $escaped);", null)
                }
                pending.remove(id)
            }
        }

        @JavascriptInterface
        fun md5(s: String): String = WyCrypto.md5(s)

        @JavascriptInterface
        fun onInited(dataJson: String) {
            runCatching {
                val d = JSONObject(dataJson)
                initedSources = d.optJSONObject("sources")
                ready = true
            }.onFailure { lastError = it.message ?: "inited 解析失败" }
        }

        @JavascriptInterface
        fun invokeDone(id: Int, resultJson: String) {
            invokeFutures.remove(id)?.complete(resultJson)
        }

        @JavascriptInterface
        fun onBooted() { ready = true }

        @JavascriptInterface
        fun onError(msg: String) { lastError = msg }

        @JavascriptInterface
        fun log(msg: String) { /* 脚本日志不落用户可见界面 */ }
    }

    companion object {
        private val PRELUDE = """
(function(){
  var EVENT_NAMES = Object.freeze({request:'request', inited:'inited', updateAlert:'updateAlert'});
  var meta = __META__;
  var reqSeq = 1;
  var reqMap = {};
  var requestHandler = null;
  window.__gusiRequestDone = function(id, res){
    var cb = reqMap[id]; delete reqMap[id]; if (!cb) return;
    if (res.error) return cb(new Error(res.error));
    var headers = {};
    try { headers = JSON.parse(res.headers); } catch(e) {}
    var body = res.body;
    var parsed = body;
    var ct = '';
    Object.keys(headers).forEach(function(k){ if (k.toLowerCase() === 'content-type') ct = String(headers[k]).toLowerCase(); });
    if (ct.indexOf('json') >= 0 || /^\s*[\[{]/.test(body)) {
      try { parsed = JSON.parse(body); } catch(e) { parsed = body; }
    }
    var resp = { statusCode: res.statusCode, headers: headers, body: parsed };
    try { cb(null, resp, parsed); } catch(e) {}
  };
  window.__gusiInvoke = function(id, payload){
    function finish(data){
      try { GusiSource.invokeDone(id, JSON.stringify({ ok:true, data:data })); }
      catch(e) { GusiSource.invokeDone(id, JSON.stringify({ ok:false, error:String(e) })); }
    }
    function fail(msg){ GusiSource.invokeDone(id, JSON.stringify({ ok:false, error:String(msg) })); }
    if (typeof requestHandler !== 'function') return fail('request handler not registered');
    try {
      var r = requestHandler(payload);
      Promise.resolve(r).then(function(data){
        if (payload.action === 'musicUrl') {
          var url = typeof data === 'string' ? data : (data && (data.url || data.data));
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) finish(url);
          else fail('musicUrl 未返回可播放 http(s) 地址');
        } else finish(data === undefined ? null : data);
      }, function(e){ fail(e && e.message || e); });
    } catch(e) { fail(e && e.message || e); }
  };
  window.lx = {
    EVENT_NAMES: EVENT_NAMES,
    env: 'android',
    version: '2.0.0',
    currentScriptInfo: Object.freeze(meta),
    request: function(url, opts, cb){
      opts = opts || {};
      var id = reqSeq++;
      reqMap[id] = typeof cb === 'function' ? cb : function(){};
      var headers = {};
      try { headers = opts.headers || {}; } catch(e) {}
      try { GusiSource.request(String(url), JSON.stringify({method:opts.method||'GET', headers:headers, body:opts.body==null?null:opts.body, timeout:opts.timeout||12000}), id); }
      catch(e) { delete reqMap[id]; if (typeof cb === 'function') cb(e); }
      return function(){ delete reqMap[id]; };
    },
    on: function(event, handler){
      if (event === EVENT_NAMES.request && typeof handler === 'function') { requestHandler = handler; return Promise.resolve(); }
      return Promise.reject(new Error('unsupported event: ' + event));
    },
    send: function(event, data){
      if (event === EVENT_NAMES.inited) { GusiSource.onInited(JSON.stringify(data || {})); return Promise.resolve(); }
      if (event === EVENT_NAMES.updateAlert) return Promise.resolve();
      return Promise.reject(new Error('unsupported event: ' + event));
    },
    utils: {
      crypto: {
        md5: function(s){ return GusiSource.md5(typeof s === 'string' ? s : String(s)); }
      },
      buffer: {
        from: function(s){ return new TextEncoder().encode(String(s)); },
        bufToString: function(b){ return new TextDecoder().decode(b); },
        bufToBase64: function(b){ return btoa(String.fromCharCode.apply(null, b)); },
        base64ToBuf: function(s){ return Uint8Array.from(atob(s), function(c){ return c.charCodeAt(0); }); }
      }
    }
  };
  var console = { log: function(){}, info: function(){}, warn: function(){}, error: function(){}, debug: function(){}, group: function(){}, groupEnd: function(){} };
})();
""".trimIndent()
    }
}
