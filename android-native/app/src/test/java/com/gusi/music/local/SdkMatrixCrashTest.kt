package com.gusi.music.local

import android.os.Bundle
import android.view.View
import android.view.ViewTreeObserver
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.gusi.music.local.ui.DetailActivity
import com.gusi.music.local.ui.MainActivity
import com.gusi.music.local.ui.PlayerActivity
import com.gusi.music.local.ui.SearchActivity
import com.gusi.music.local.ui.WebDavActivity
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 全 SDK 矩阵崩溃复现：覆盖 API 26~34 下全部 Activity、tab、insets 与配置重建。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26, 27, 28, 29, 30, 31, 32, 33, 34])
class SdkMatrixCrashTest {

    private fun dispatchGlobalLayout(v: View) {
        val method = ViewTreeObserver::class.java.getDeclaredMethod("dispatchOnGlobalLayout")
        method.isAccessible = true
        method.invoke(v.viewTreeObserver)
    }

    private fun sampleInsets(): WindowInsetsCompat = WindowInsetsCompat.Builder()
        .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 36, 0, 48))
        .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(90, 36, 0, 0))
        .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, 600))
        .build()

    @Test
    fun mainActivityAllTabsInsetsAndRecreation() {
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        val a = c.get()
        listOf("home", "songs", "playlists", "online", "fm", "settings").forEach { a.showTab(it) }
        val root = a.window.decorView.findViewById<View>(android.R.id.content)!!
        ViewCompat.dispatchApplyWindowInsets(root, sampleInsets())
        repeat(5) {
            dispatchGlobalLayout(root)
            ViewCompat.dispatchApplyWindowInsets(root, sampleInsets())
        }
        val state = Bundle()
        c.saveInstanceState(state)
        c.destroy()
        val rebuilt = Robolectric.buildActivity(MainActivity::class.java).create(state).start().resume().get()
        assertNotNull(rebuilt.findViewById<View>(R.id.bottom_nav))
    }

    @Test
    fun secondaryActivitiesInflateAndReceiveInsets() {
        listOf(PlayerActivity::class.java, DetailActivity::class.java,
            SearchActivity::class.java, WebDavActivity::class.java).forEach { cls ->
            val a = Robolectric.buildActivity(cls).setup().get()
            val root = a.window.decorView.findViewById<View>(android.R.id.content)!!
            ViewCompat.dispatchApplyWindowInsets(root, sampleInsets())
            dispatchGlobalLayout(root)
        }
    }
}
