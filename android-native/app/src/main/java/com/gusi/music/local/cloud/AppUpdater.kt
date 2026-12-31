package com.gusi.music.local.cloud

import com.gusi.music.local.App
import com.gusi.music.local.BuildConfig
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * 安卓客户端自动更新：
 *   启动后从统一云端域名拉取 /api/app/latest → 与 BuildConfig.VERSION_CODE 比对 →
 *   发现新版则自动流式下载 APK（.part 暂存 + 大小/哈希校验）→ 通知并拉起系统安装器。
 *
 * 普通签名无法静默安装，因此「自动」止于自动识别、自动下载与自动拉起安装界面，
 * 最终安装确认由 Android 系统完成。任何网络/解析/IO 异常均静默吞掉，不影响 App 启动。
 */
object AppUpdater {
    private const val CHANNEL_ID = "gusi_app_update"
    // 冷启动必须识别服务端新版本，只在同一个进程内短时间去重（防止多处重复触发）
    private const val IN_PROCESS_DEDUPE_MS = 5 * 60 * 1000L
    private const val PREF_READY_CODE = "app_update_ready_code"
    const val LATEST_PATH = "/api/app/latest"
    private var lastCheckAt = 0L

    /** 应用启动时的非阻塞自动检查（带节流）。 */
    fun autoCheck(context: Context) {
        thread(name = "app-auto-update") { runCatching { check(context, manual = false) } }
    }

    /** 设置页手动检查；onResult 在主线程回调状态文案。 */
    fun checkAsync(context: Context, onResult: (String) -> Unit) {
        thread(name = "app-update-manual") {
            val msg = runCatching { check(context, manual = true) }.getOrDefault("检查更新失败，请稍后重试")
            Handler(Looper.getMainLooper()).post { onResult(msg) }
        }
    }

    /** 若已有下载好的安装包，直接拉起系统安装器。 */
    fun installReady(context: Context): Boolean {
        val code = App.prefs().getInt(PREF_READY_CODE, 0)
        if (code <= 0) return false
        val apk = apkFile(context, code)
        if (!apk.isFile) return false
        return runCatching { launchInstall(context, apk) }.isSuccess
    }

    @Synchronized
    private fun check(context: Context, manual: Boolean): String {
        val now = System.currentTimeMillis()
        if (!manual && now - lastCheckAt < IN_PROCESS_DEDUPE_MS) return "已是最新版本"
        lastCheckAt = now

        val json = CloudApi.getJson(LATEST_PATH, 8000) ?: return "检查更新失败，请稍后重试"
        val release = AppUpdaterLogic.parseRelease(json.toString()) ?: return "检查更新失败，请稍后重试"
        if (!AppUpdaterLogic.isNewer(release.versionCode, BuildConfig.VERSION_CODE)) {
            return "当前已是最新版本 v${BuildConfig.VERSION_NAME}"
        }

        val apk = apkFile(context, release.versionCode)
        val ready = apk.isFile && AppUpdaterLogic.matches(apk, release.size, release.sha256)
        if (!ready) {
            val downloaded = download(release, apk) ?: return "新版本 v${release.versionName} 下载失败"
            if (!AppUpdaterLogic.matches(downloaded, release.size, release.sha256)) {
                downloaded.delete()
                return "新版本 v${release.versionName} 校验失败"
            }
        }
        App.prefs().edit().putInt(PREF_READY_CODE, release.versionCode).apply()
        notifyOrLaunch(context, apk, release)
        return "已下载 v${release.versionName}，可点击安装"
    }

    private fun apkFile(context: Context, versionCode: Int): File =
        File(File(context.cacheDir, "apk"), "gusi-music-$versionCode.apk")

    private fun download(release: AppUpdaterLogic.Release, target: File): File? {
        val url = CloudApi.resolveUrl(release.apkUrl) ?: return null
        val dir = target.parentFile ?: return null
        if (!dir.exists() && !dir.mkdirs()) return null
        val part = File(dir, target.name + ".part")
        var conn: HttpURLConnection? = null
        return try {
            conn = url.let { java.net.URL(it).openConnection() as HttpURLConnection }
            conn.connectTimeout = 15000
            conn.readTimeout = 30000
            conn.requestMethod = "GET"
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive")
            if (conn.responseCode != HttpURLConnection.HTTP_OK) return null
            conn.inputStream.use { input: InputStream -> part.outputStream().use { out -> input.copyTo(out, 16384) } }
            if (part.length() <= 0L) return null
            if (target.exists()) target.delete()
            if (!part.renameTo(target)) return null
            target
        } catch (_: Exception) {
            part.delete()
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun notifyOrLaunch(context: Context, apk: File, release: AppUpdaterLogic.Release) {
        val canNotify = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (canNotify) {
            notifyUpdate(context, apk, release)
        } else {
            // 未授予通知权限时直接拉起安装界面；后台启动受限时用户可在「设置 → 检查更新」再次触发
            runCatching { launchInstall(context, apk) }
        }
    }

    private fun notifyUpdate(context: Context, apk: File, release: AppUpdaterLogic.Release) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "版本更新", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val intent = installIntent(context, apk)
        val pi = PendingIntent.getActivity(
            context, release.versionCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("古四音乐 v${release.versionName} 已下载")
            .setContentText(release.notes.ifBlank { "点击安装新版本" })
            .setStyle(NotificationCompat.BigTextStyle().bigText(release.notes.ifBlank { "点击安装新版本" }))
            .setContentIntent(pi)
            .setAutoCancel(false)
            .setOngoing(true)
            .build()
        NotificationManagerCompat.from(context).notify(release.versionCode, notification)
    }

    private fun launchInstall(context: Context, apk: File) {
        context.startActivity(installIntent(context, apk))
    }

    private fun installIntent(context: Context, apk: File): Intent {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apk)
        return Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }
}

/** 版本清单解析与文件校验的纯逻辑，便于单元测试覆盖。 */
object AppUpdaterLogic {
    data class Release(
        val versionCode: Int,
        val versionName: String,
        val apkUrl: String,
        val size: Long,
        val sha256: String,
        val notes: String,
    )

    fun isNewer(latestCode: Int, currentCode: Int): Boolean = latestCode > currentCode

    fun parseRelease(json: String): AppUpdaterLogic.Release? {
        val obj = runCatching { JSONObject(json) }.getOrNull() ?: return null
        val code = obj.optInt("versionCode", 0)
        val name = obj.optString("versionName").trim()
        val url = obj.optString("apkUrl", "/api/app/download").trim()
        if (code <= 0 || name.isBlank()) return null
        if (CloudApi.resolveUrl(url) == null) return null
        return AppUpdaterLogic.Release(
            versionCode = code,
            versionName = name,
            apkUrl = url,
            size = obj.optLong("size", 0L),
            sha256 = obj.optString("sha256").trim().lowercase(),
            notes = obj.optString("notes"),
        )
    }

    fun matches(file: File, expectedSize: Long, expectedSha256: String): Boolean {
        if (!file.isFile) return false
        if (expectedSize > 0 && file.length() != expectedSize) return false
        if (expectedSha256.isBlank()) return true
        val digest = runCatching {
            val md = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { input ->
                val buf = ByteArray(16384)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    md.update(buf, 0, n)
                }
            }
            md.digest().joinToString("") { "%02x".format(it) }
        }.getOrNull() ?: return false
        return digest.equals(expectedSha256, ignoreCase = true)
    }
}
