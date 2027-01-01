package com.gusi.music.local

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** v1.0.87 网页 第三十二轮微调：下载卡移账号区上方，底部组下对齐不变。 */
class V1087ContractTest {
    private fun root(path: String): String = File("../../$path").readText(Charsets.UTF_8)
    @Test fun r32() {
        val html = root("ui/app/index.html")
        assertTrue("下载卡在账号区上方", html.indexOf("side-app-dl") < html.indexOf("side-foot"))
        val css = root("ui/app/assets/app.css")
        assertTrue("r32标记", css.contains("GUSI_V1087_R32"))
        assertTrue("底部组下对齐", css.contains(".sidebar .side-app-dl{margin-top:auto"))
        assertTrue(root("ui/app/sw.js").contains("gusi-v64"))
        assertTrue(root("ui/app/assets/app.js").contains("网页 v1.0.87"))
    }
}
