package com.gusi.music.local

import android.content.Intent
import com.gusi.music.local.ui.DetailActivity
import com.gusi.music.local.ui.MainActivity
import com.gusi.music.local.ui.PlayerActivity
import com.gusi.music.local.ui.SearchActivity
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * 闪退回归测试：覆盖「底部导航各 tab 切换 + 全部 Activity 启动」。
 * 修复前 showTab 与 BottomNavigationView 回调互相触发导致 StackOverflowError，
 * 本用例可稳定复现；修复后必须全部通过。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CrashReproTest {

    @Test
    fun allTabsAndActivitiesDoNotCrash() {
        assertNotNull(RuntimeEnvironment.getApplication() as App)

        val main = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        listOf("songs", "playlists", "online", "fm", "settings", "home").forEach { tag ->
            main.showTab(tag)
        }
        listOf(
            com.gusi.music.local.R.id.nav_songs,
            com.gusi.music.local.R.id.nav_playlists,
            com.gusi.music.local.R.id.nav_online,
            com.gusi.music.local.R.id.nav_fm,
            com.gusi.music.local.R.id.nav_settings,
            com.gusi.music.local.R.id.nav_home,
        ).forEach { id -> main.findViewById<android.view.View>(id).performClick() }

        Robolectric.buildActivity(PlayerActivity::class.java).setup().get()
        val detail = Intent(RuntimeEnvironment.getApplication(), DetailActivity::class.java)
            .putExtra("type", "favorite")
        Robolectric.buildActivity(DetailActivity::class.java, detail).setup().get()
        Robolectric.buildActivity(SearchActivity::class.java).setup().get()
    }
}
