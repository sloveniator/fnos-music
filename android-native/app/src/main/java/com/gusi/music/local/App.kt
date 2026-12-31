package com.gusi.music.local

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import com.gusi.music.local.cloud.AppUpdater
import com.gusi.music.local.db.Database
import com.gusi.music.local.online.AppContext
import com.gusi.music.local.online.SourceUpdater
import com.gusi.music.local.playback.PlaybackManager
import kotlin.concurrent.thread

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        context = this
        CrashRecorder.install(this)
        AppContext.bind(this)
        db = Database(this)
        PlaybackManager.bind(this)
        // 每次打开 APP 自动更新手机端数据源（后台、非阻塞；失败保留现有源）
        thread(name = "source-auto-update") { SourceUpdater.update(db) }
        // 自动识别云端新版本并后台下载安装包（6 小时节流，失败不影响启动）
        AppUpdater.autoCheck(this)
    }

    companion object {
        lateinit var context: Context
            private set
        lateinit var db: Database
            private set
        fun prefs(): SharedPreferences = context.getSharedPreferences("gusi_local_prefs", Context.MODE_PRIVATE)
    }
}
