package com.gusi.music.local

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * 第五十八轮防复发门禁（三源损坏审计）：
 * 酷狗曾无 playlists 能力被广场 chips 过滤、封面图床漏代理白名单；
 * 咪咕详情曾因元信息空整单抛错；酷我封面曾升 _500 上游 404。
 * 根源都是「单源单能力抽查」而非全量矩阵，本契约逐源逐能力断言。
 */
class V1114ContractTest {
    private fun src(path: String): String {
        val candidates = listOf(File(path), File("../$path"), File("../../$path"))
        return candidates.firstOrNull { it.exists() }?.readText() ?: ""
    }

    @Test
    fun everyBuiltinSourceHasPlaylistCapability() {
        val index = src("server/src/online/index.ts")
        if (index.isEmpty()) return
        // 五个有歌单能力的内置源必须注册歌单搜索+详情，否则广场/首页 chips 会把该平台滤掉。
        // QQ 为明示例外（专辑/歌单接口未验证不注册，见 index.ts 注释），不在此列；
        // 新增例外必须在此写明原因，不许静默少一个平台。
        for (fn in listOf(
            "kwSearchPlaylists", "wySearchPlaylists", "mgSearchPlaylists",
            "kgSearchPlaylists", "sodaSearchPlaylists",
            "kwPlaylistDetail", "wyPlaylistDetail", "mgPlaylistDetail",
            "kgPlaylistDetail", "sodaPlaylistDetail",
        )) assertTrue("missing $fn", index.contains(fn))
        val plaza = src("server/src/online/plaza.ts")
        if (plaza.isNotEmpty()) {
            for (s in listOf("'wy'", "'kw'", "'mg'", "'kg'", "'soda'"))
                assertTrue("plaza missing $s", plaza.contains(s))
        }
    }

    @Test
    fun picProxyAllowlistCoversEverySource() {
        val api = src("server/src/web/api.ts")
        if (api.isEmpty()) return
        for (host in listOf("126\\.net", "kuwo\\.cn", "migu\\.cn", "qq\\.com", "douyinpic\\.com", "kugou\\.com"))
            assertTrue("pic allowlist missing $host", api.contains(host))
    }

    @Test
    fun knownBreakagesDoNotReturn() {
        val kw = src("server/src/online/kw.ts")
        if (kw.isNotEmpty()) assertFalse(kw.contains("'_500$1'"))
        val mg = src("server/src/online/mg.ts")
        if (mg.isNotEmpty()) assertTrue(mg.contains("元信息只作可选补充"))
        val kg = src("server/src/online/kg.ts")
        if (kg.isNotEmpty()) {
            assertTrue(kg.contains("kgPic"))
            assertFalse(kg.contains("replace('{size}', '240')"))
        }
    }
}
