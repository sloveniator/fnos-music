package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.88 网页 / v1.0.76 Android 第三十三轮：全屏零重叠流式布局、顶部融合+小返回箭头、
 * 迷你去框、全站去框套框、播放提速（in-flight 合并/片段提前收尾/分源先行窗/缓存600s/dur）、
 * 歌单按平台区分（聚合例外，kg/qq 无歌单能力不给假入口）、首页顶部内容区撤快捷钮。 */
class V1088ContractTest {
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    @Test fun r33() {
        val css = root("ui/app/assets/app.css")
        assertTrue("r33标记", css.contains("GUSI_V1088_R33"))
        assertTrue("双钮流式静态", css.contains("position:static;left:auto;right:auto;top:auto;bottom:auto"))
        assertTrue("迷你去框", css.contains("#player .seek-row{border:none;background:none;box-shadow:none"))
        assertTrue("下载hero去框", css.contains(".dl-hero{background:none;border:none;box-shadow:none"))
        val html = root("ui/app/index.html")
        assertTrue("小返回箭头", html.contains("id=\"lf-back\""))
        val js = root("ui/app/assets/app.js")
        assertTrue("首页内容区", js.contains("paintHomeTop") && !js.contains("paintHomeQuick"))
        assertTrue("广场平台状态", js.contains("plazaSource"))
        assertTrue("dur参数", js.contains("t.interval || t.intervalMs"))
        assertTrue(root("ui/app/sw.js").contains("gusi-v65"))
        assertTrue(js.contains("网页 v1.0.88"))
        val idx = root("server/src/online/index.ts")
        assertTrue("inflight合并", idx.contains("playUrlInflight"))
        assertTrue("缓存600s", idx.contains("PLAY_URL_CACHE_TTL = 600_000"))
    }
}
