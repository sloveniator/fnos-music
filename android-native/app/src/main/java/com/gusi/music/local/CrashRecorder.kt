package com.gusi.music.local

import android.content.Context
import android.util.Log
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 未捕获异常证据采集：只记录完整堆栈到应用私有目录，不吞异常、不拦截系统默认崩溃处理。
 * 真机闪退后下一次启动由 MainActivity 展示并可复制，便于按真实堆栈做根因定位。
 */
object CrashRecorder {
    private const val FILE_NAME = "crash_last.log"
    private const val MAX_CHARS = 8000
    private val installed = AtomicBoolean(false)

    fun install(context: Context) {
        if (!installed.compareAndSet(false, true)) return
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching {
                val sb = StringBuilder()
                sb.append("time=").append(System.currentTimeMillis()).append('\n')
                sb.append("thread=").append(thread.name).append('\n')
                sb.append(Log.getStackTraceString(error))
                var cause = error.cause
                var depth = 0
                while (cause != null && depth++ < 8) {
                    sb.append("\nCaused by: ").append(Log.getStackTraceString(cause))
                    cause = cause.cause
                }
                File(context.filesDir, FILE_NAME).writeText(sb.toString().take(MAX_CHARS), Charsets.UTF_8)
            }
            previous?.uncaughtException(thread, error)
        }
    }

    fun read(context: Context): String? = runCatching {
        val f = File(context.filesDir, FILE_NAME)
        if (f.exists() && f.length() > 0) f.readText(Charsets.UTF_8).take(MAX_CHARS) else null
    }.getOrNull()

    fun clear(context: Context) {
        runCatching { File(context.filesDir, FILE_NAME).delete() }
    }
}
