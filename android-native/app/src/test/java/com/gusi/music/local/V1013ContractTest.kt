package com.gusi.music.local

import android.widget.ImageView
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.SourceUpdater
import com.gusi.music.local.playback.PlaybackService
import com.gusi.music.local.util.CoverLoader
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

/**
 * v1.0.13 回归契约：
 *  ① DB v3 回填后 playById 不得重新进入 pending 解析（歌单点击播放无反应的根因）；
 *  ② 源清单 GitHub 权威树优先、版本文件择优与脚本判活；
 *  ③ 圆形封面资源与底部 3 按钮结构。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class V1013ContractTest {

    private fun pending(key: String): Track = Track(
        uri = "pending://$key", title = "歌", artist = "歌手", album = "专辑",
        source = Track.SOURCE_ONLINE, sourceKey = key,
    )

    @Test
    fun resolvedPendingTrackMustNotReenterResolvePending() {
        val db = (RuntimeEnvironment.getApplication() as App).let { App.db }
        val t = pending("kw:MUSIC_9001")
        db.deleteBySourceKey(t.sourceKey)
        db.upsertTracks(listOf(t))
        val stored = db.findBySourceKey(t.sourceKey)!!
        assertTrue("未回填直链时必须解析", PlaybackService.shouldResolvePending(stored))

        val direct = "https://cdn.example.com/audio/9001.mp3"
        db.updateOnlinePlayUrl(stored.id, direct, "[]", "[00:01.00]歌词")
        val resolved = db.getTrack(stored.id)!!
        assertEquals("pending://kw:MUSIC_9001", resolved.uri)
        assertEquals(direct, resolved.effectiveUri)
        assertFalse("已回填直链后必须进入 MediaPlayer 播放，不得再进 resolvePending",
            PlaybackService.shouldResolvePending(resolved))

        db.clearOnlinePlayUrl(stored.id)
        assertTrue("坏直链清除后应允许重新解析", PlaybackService.shouldResolvePending(db.getTrack(stored.id)!!))
    }

    @Test
    fun githubTreeAndVersionPickAlignWithWebRegistry() {
        val gh = """{"tree":[
            {"type":"blob","path":"qdy/9.7.js"},
            {"type":"blob","path":"qdy/11.11.js"},
            {"type":"blob","path":"qdy/latest.js"},
            {"type":"blob","path":"flower/latest.js"},
            {"type":"tree","path":"qdy"}
        ]}"""
        val files = SourceUpdater.parseManifestFiles(gh)
        assertEquals(listOf("flower", "qdy"), files.keys.sorted())
        assertEquals("qdy/11.11.js", SourceUpdater.pickScriptPath(files["qdy"]!!))
        assertEquals("flower/latest.js", SourceUpdater.pickScriptPath(files["flower"]!!))
        assertEquals("https://api.github.com/repos/pdone/lx-music-source/git/trees/main?recursive=1",
            SourceUpdater.manifestUrls().first())
        assertTrue(SourceUpdater.looksLikeScript("/**\n * @name 野花🌷\n * @version 1\n */\n" + "x".repeat(300)))
        assertFalse(SourceUpdater.looksLikeScript("<!doctype html>" + "x".repeat(300)))
        assertFalse(SourceUpdater.looksLikeScript("short"))
    }

    @Test
    fun snapshotDurationMustNotTouchPlayerBeforePrepared() {
        val trackDuration = 123456L
        var called = 0
        assertEquals("PREPARING/IDLE 状态必须直接回落曲目时长，不得调用 getDuration",
            trackDuration, PlaybackService.snapshotDuration(false, trackDuration) {
                called++
                throw IllegalStateException("Attempt to call getDuration in wrong state")
            })
        assertEquals(0, called)
        assertEquals(234567L, PlaybackService.snapshotDuration(true, trackDuration) { 234567 })
        assertEquals("播放器时长不可用时回落曲目时长", trackDuration,
            PlaybackService.snapshotDuration(true, trackDuration) { 0 })
    }

    @Test
    fun visualPolishKeepsContrastAndSoftensTopWeight() {
        val colors = File("src/main/res/values/colors.xml").readText(Charsets.UTF_8)
        fun color(name: String): Int = Regex("""<color name="$name">#FF([0-9A-Fa-f]{6})</color>""")
            .find(colors)?.groupValues?.get(1)?.toInt(16)
            ?: error("缺少配色令牌 $name")
        fun lum(c: Int): Double {
            fun ch(v: Int): Double {
                val s = v / 255.0
                return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * ch(c shr 16 and 0xFF) + 0.7152 * ch(c shr 8 and 0xFF) + 0.0722 * ch(c and 0xFF)
        }
        fun contrast(a: Int, b: Int): Double = (maxOf(lum(a), lum(b)) + 0.05) / (minOf(lum(a), lum(b)) + 0.05)
        fun saturation(c: Int): Double {
            val r = c shr 16 and 0xFF; val g = c shr 8 and 0xFF; val b = c and 0xFF
            return (maxOf(r, g, b) - minOf(r, g, b)).toDouble() / maxOf(1, maxOf(r, g, b))
        }
        assertTrue("主文字/卡片对比度不足", contrast(color("text_main"), color("card")) >= 4.5)
        assertTrue("次要文字/卡片对比度不足", contrast(color("muted"), color("card")) >= 4.5)
        assertTrue("强调色/浅底对比度不足", contrast(color("accent"), color("accent_soft")) >= 4.5)
        assertTrue("Hero 文案/渐变对比度不足", contrast(color("hero_text"), color("hero_end")) >= 4.5)
        assertTrue("Hero 渐变应降饱和", saturation(color("hero_start")) < 0.75 && saturation(color("hero_end")) < 0.60)
        assertTrue("强调色应降饱和", saturation(color("accent")) < 0.60)

        val chipSelected = File("src/main/res/drawable/bg_chip_selected.xml").readText(Charsets.UTF_8)
        assertTrue("选中芯片不得使用实心高亮蓝底", chipSelected.contains("@color/accent_soft") || chipSelected.contains("?attr/gusiAccentSoft"))
        assertTrue("选中芯片应有强调色描边", (chipSelected.contains("@color/accent\"") || chipSelected.contains("?attr/gusiAccent\"")) && chipSelected.contains("stroke"))
        for (f in listOf("ui/OnlineFragment.kt", "ui/FmFragment.kt")) {
            val src = File("src/main/java/com/gusi/music/local/$f").readText(Charsets.UTF_8)
            assertTrue("$f 应使用响应式芯片内边距", src.contains("R.dimen.chip_padding_h") && src.contains("R.dimen.chip_padding_v"))
            assertTrue("$f 选中芯片文字应使用强调色", src.contains("if (selected) R.color.accent"))
        }
    }

    @Test
    fun topRegionsKeepAllEntriesWhileCompactingHeight() {
        val res = File("src/main/res")
        val home = File(res, "layout/fragment_home.xml").readText(Charsets.UTF_8)
        assertTrue("首页仍保留搜索与设置入口", home.contains("home_search") && home.contains("home_settings"))
        assertTrue("首页顶部去掉随机播放与统计横幅，仅保留搜索/设置与 4 个纯图标入口",
            !home.contains("home_play_all") && !home.contains("home_stat_tracks") &&
                !home.contains("home_stats_header") &&
                listOf("home_entry_favorite", "home_entry_playlists", "home_entry_recent", "home_entry_songs")
                    .all { home.contains("android:id=\"@+id/${it}\"") })
        assertTrue("首页 Hero 不再使用纯白实心按钮", !home.contains("app:backgroundTint=\"#FFFFFFFF\""))
        val online = File(res, "layout/fragment_online.xml").readText(Charsets.UTF_8)
        assertTrue("在线页仍保留搜索与两组分类及平台/类型筛选",
            online.contains("online_query") && online.contains("online_sources") &&
                online.contains("online_types") && online.contains("online_boards"))
        val dims = File(res, "values/dimens.xml").readText(Charsets.UTF_8)
        assertTrue("芯片竖向内边距应收紧", Regex("""<dimen name="chip_padding_v">(\d+)dp</dimen>""").find(dims)!!.groupValues[1].toInt() <= 6)
    }

    @Test
    fun topPanelsAreCollapsibleWithSharedTypographyAndAllEntries() {
        val res = File("src/main/res")
        val home = File(res, "layout/fragment_home.xml").readText(Charsets.UTF_8)
        assertTrue("首页去掉与导航重复的副标题", !home.contains("本地曲库 · 在线音乐 · 在线 FM"))
        assertTrue("首页已移除低频统计折叠面板，顶部直达 4 个纯图标入口", !home.contains("home_stats_panel"))
        assertTrue("首页共享排版令牌接入", home.contains("@dimen/section_title_size") && home.contains("@dimen/section_gap"))

        val fm = File(res, "layout/fragment_fm.xml").readText(Charsets.UTF_8)
        assertTrue("FM 核心模式卡常驻、音源设置与说明折叠",
            Regex("""<LinearLayout android:id="@\+id/fm_source_panel"[\s\S]*?android:visibility="gone"[\s\S]*?fm_source_status[\s\S]*?fm_source_tabs""").containsMatchIn(fm))
        assertTrue("FM 保留三大模式卡与频道列表",
            fm.contains("fm_mode_familiar") && fm.contains("fm_mode_fresh") && fm.contains("fm_mode_fm") &&
                fm.contains("fm_online_list") && fm.contains("fm_source_hint"))

        assertTrue("FmFragment 保留统一折叠组件接入",
            File("src/main/java/com/gusi/music/local/ui/FmFragment.kt").readText(Charsets.UTF_8)
                .contains("Collapsible.attach("))
        for (d in listOf("values", "values-land", "values-sw600dp", "values-sw600dp-land", "values-sw720dp")) {
            val dim = File(res, "$d/dimens.xml").readText(Charsets.UTF_8)
            assertTrue("$d 缺少共享排版令牌",
                listOf("page_title_size", "section_title_size", "section_gap", "card_gap", "sub_text_size")
                    .all { dim.contains("name=\"$it\"") })
        }
        val playlists = File(res, "layout/fragment_playlists.xml").readText(Charsets.UTF_8)
        assertTrue("歌单页统一字号与极简加号新建按钮",
            playlists.contains("@dimen/page_title_size") && playlists.contains("@dimen/section_title_size") &&
                playlists.contains("android:id=\"@+id/pl_create\"") &&
                playlists.contains("@android:drawable/ic_menu_add"))
    }

    @Test
    fun onlineMusicPageGroupsTasksByCategory() {
        val res = File("src/main/res")
        val online = File(res, "layout/fragment_online.xml").readText(Charsets.UTF_8)
        val frag = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        assertTrue("常驻仅保留标题、搜索与两段分类导航",
            online.contains("online_query") && online.contains("online_search") &&
                online.contains("online_tab_plaza") && online.contains("online_tab_boards"))
        assertFalse("移除「更多」与数据源管理快捷入口",
            online.contains("online_tab_more") || online.contains("online_more_view") ||
                online.contains("online_manage_sources") || online.contains("online_import_link") ||
                online.contains("online_fav_entry") || online.contains("online_source_status"))
        for (id in listOf("online_boards_view", "online_result_view")) {
            assertTrue("$id 应默认隐藏，避免所有内容一股脑堆叠",
                Regex("""<LinearLayout android:id="@\+id/$id"[\s\S]*?android:visibility="gone"""").containsMatchIn(online))
        }
        for (id in listOf("online_sources", "online_types", "online_boards",
            "online_groups", "online_plaza_grid", "online_plaza_more", "online_plaza_refresh",
            "online_section", "online_error", "online_list")) {
            assertTrue("在线页丢失原有入口 $id", online.contains("android:id=\"@+id/$id\""))
        }
        assertTrue("搜索框合并分享链接导入提示", online.contains("粘贴分享链接导入"))
        assertTrue("类型筛选仅在搜索结果态显示", frag.contains("b.onlineTypesScroll.visibility = if (searching && searchMode && !selMode)"))
        assertTrue("分类导航与结果返回完整", frag.contains("selectTab(") && frag.contains("exitResult()") && frag.contains("showDefault()"))
        assertTrue("广场默认网易云音乐且仅按平台切换（v1.0.23 恢复酷狗平台）",
            frag.contains("private var plazaSource = \"wy\"") &&
                frag.contains("OnlineRepository.recPlaylistsBatch(App.db, src, batchIndex, plazaPageSize)") &&
                frag.contains("BuiltinSources.SOURCES.filter { it.id in enabled }"))
        assertFalse("不再提供全部平台聚合视图与查看全部",
            frag.contains("全部平台") || frag.contains("查看全部 ›") || frag.contains("list.take(4)"))
        assertTrue("搜索仍保持全平台范围", frag.contains("OnlineRepository.searchOneSource(App.db, \"all\", type, q, 1, 30)"))
        val repo = File("src/main/java/com/gusi/music/local/online/OnlineRepository.kt").readText(Charsets.UTF_8)
        assertTrue("仓库提供单平台广场分页取数接口",
            repo.contains("fun recPlaylists(") && repo.contains("fun recPlaylistsBatch("))
        assertFalse("不再使用顶部多组筛选折叠面板", online.contains("online_filter_panel"))
    }

    @Test
    fun allCoversAreCircularAndBottomNavHasThreeItems() {
        val res = File("src/main/res")
        val circle = File(res, "drawable/bg_cover_circle.xml").readText(Charsets.UTF_8)
        assertTrue(circle.contains("oval"))
        for (name in listOf("item_song.xml", "item_card.xml", "view_mini_player.xml", "activity_player.xml", "fragment_playlists.xml", "fragment_home.xml")) {
            val xml = File(res, "layout/$name").readText(Charsets.UTF_8)
            assertTrue("$name 应使用圆形封面", xml.contains("@drawable/bg_cover_circle"))
        }
        // 满幅圆形封面改由 CoverLoader 抗锯齿位图掩膜实现，避免 clipToOutline 椭圆轮廓近似成八角形
        for (name in listOf("item_song.xml", "item_card.xml", "view_mini_player.xml", "activity_player.xml", "fragment_playlists.xml")) {
            assertFalse("$name 不应依赖 clipToOutline 裁剪位图",
                File(res, "layout/$name").readText(Charsets.UTF_8).contains("clipToOutline"))
        }
        val collectionCover = File(res, "layout/item_collection.xml").readText(Charsets.UTF_8)
        assertTrue("在线歌单广场封面为正方形圆角卡片",
            collectionCover.contains("com.gusi.music.local.ui.SquareImageView") &&
                !collectionCover.contains("clipToOutline"))
        val nav = File(res, "layout/activity_main.xml").readText(Charsets.UTF_8)
        assertEquals("底部导航应仅 3 个一级入口", 3, Regex("<LinearLayout android:id=\"@\\+id/nav_").findAll(nav).count())
        assertTrue(nav.contains("nav_home") && nav.contains("nav_online") && nav.contains("nav_fm"))
        assertFalse("底部导航不应再出现歌曲/歌单/设置按钮",
            nav.contains("nav_songs") || nav.contains("nav_playlists") || nav.contains("nav_settings"))
    }

    @Test
    fun vinylRotationDoesNotResetCoverOnStateTicks() {
        val view = ImageView(RuntimeEnvironment.getApplication())
        val t = pending("wy:12345")
        val key = CoverLoader.cacheKey(t, 400)
        assertTrue("未绑定封面时应允许绑定", CoverLoader.shouldRebind(view, key))
        CoverLoader.bind(view, t, 400)
        assertEquals("绑定后记录封面身份键", key, CoverLoader.boundKey(view))
        assertFalse("同一封面重复绑定必须跳过，避免 500ms 状态快照重置占位图", CoverLoader.shouldRebind(view, key))
        assertTrue("换曲或封面 URL 变化时必须重新绑定",
            CoverLoader.shouldRebind(view, CoverLoader.cacheKey(t.copy(pic = "https://img/a.jpg"), 400)))
        val loader = File("src/main/java/com/gusi/music/local/util/CoverLoader.kt").readText(Charsets.UTF_8)
        assertTrue("缓存命中应直接显示而不经过占位图", loader.contains("cached(track, size)?.let"))
        val player = File("src/main/java/com/gusi/music/local/ui/PlayerActivity.kt").readText(Charsets.UTF_8)
        assertFalse("播放页不得覆盖 XML 的 background outline 导致逐帧重算", player.contains("ViewOutlineProvider"))
        assertTrue("旋转圆盘应启用硬件图层缓存", player.contains("b.playerDisc.setLayerType(View.LAYER_TYPE_HARDWARE, null)"))
    }

    @Test
    fun settingsUiDistinguishesEveryActionWithIconAndButtonAffordance() {
        val frag = File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
        assertTrue("设置项具备前置图标徽标与圆形箭头操作标识",
            frag.contains("private fun iconBadge(") && frag.contains("private fun chevronBadge(") &&
                frag.contains("R.drawable.bg_setting_chevron"))
        assertTrue("可点击入口、开关、纯信息块采用不同样式",
            frag.contains("private fun actionRow(") && frag.contains("private fun switchRow(") &&
                frag.contains("private fun infoRow(") && frag.contains("SwitchCompat"))
        assertTrue("在线数据源拥有明确按钮与二次返回开关",
            frag.contains("actionButton(\"管理数据源\"") &&
                frag.contains("actionButton(\"一键更新\"") && frag.contains("退出前需连续两次返回"))
        for (label in listOf("浏览本地歌曲", "导入指定文件夹（含 .lrc 歌词）", "扫描设备曲库", "曲库统计",
            "清空回收站（", "清除文件夹导入记录", "记住每首歌的播放进度",
            "打开 APP 自动续播上次 FM 频道", "添加 WebDAV 账号")) {
            assertTrue("设置页丢失原入口：$label", frag.contains(label))
        }
        val res = File("src/main/res")
        assertTrue("图标与徽标资源齐备",
            File(res, "drawable/bg_setting_icon.xml").exists() &&
                File(res, "drawable/bg_setting_chevron.xml").exists() &&
                File(res, "drawable/ic_set_source.xml").exists() &&
                File(res, "drawable/ic_set_webdav.xml").exists())
    }

    @Test
    fun sourceManagerSupportsSingleListBulkUpdateImportAndDiagnostics() {
        val act = File("src/main/java/com/gusi/music/local/ui/SourceManagerActivity.kt").readText(Charsets.UTF_8)
        val xml = File("src/main/res/layout/activity_source_manager.xml").readText(Charsets.UTF_8)
        assertTrue("第三方音源只有一个列表，无重复已装清单",
            xml.contains("android:id=\"@+id/sm_catalog_list\"") && !xml.contains("sm_js_list") &&
                act.contains("catalog.map { \"js:\" + it.dir }.toSet() + installedByDir.keys"))
        assertTrue("顶部并列一键更新与一键导入，且支持手动添加 URL",
            xml.contains("android:id=\"@+id/sm_update\"") && xml.contains("android:id=\"@+id/sm_import_all\"") &&
                xml.contains("android:id=\"@+id/sm_add_js\"") &&
                act.contains("b.smUpdate.setOnClickListener { updateSources() }") &&
                act.contains("b.smImportAll.setOnClickListener { importAll() }"))
        assertTrue("具备搜索过滤与内置平台单源检测",
            xml.contains("android:id=\"@+id/sm_filter\"") &&
                act.contains("private fun probeBuiltin(") && act.contains("ms}ms"))
        assertTrue("单一列表显示版本差异、启停开关与逐项导入/更新/删除",
            act.contains("OnlineMerge.compareVersion(remoteVer, local.version)") && act.contains("可更新") &&
                act.contains("pillButton(\"导入\")") && act.contains("pillButton(\"更新\")") &&
                act.contains("pillButton(\"删\")") && act.contains("Switch(context)"))
        assertTrue("诊断与维护包含配置导出、缓存重置与恢复默认",
            act.contains("private fun exportConfig()") && act.contains("private fun resetRuntime()") &&
                act.contains("private fun restoreDefaults()") &&
                xml.contains("android:id=\"@+id/sm_diag_status\""))
        val updater = File("src/main/java/com/gusi/music/local/online/SourceUpdater.kt").readText(Charsets.UTF_8)
        assertTrue("数据源模块提供配置导出、一键更新与运行时状态重置",
            updater.contains("fun exportConfig(") && updater.contains("fun update(") &&
                updater.contains("fun clearRuntimeState()"))
    }

    @Test
    fun switchingTracksMustNotReuseOldPlayerOrStaleResolution() {
        assertFalse("切到新曲时不得复用仍在播放旧曲的 MediaPlayer",
            PlaybackService.shouldReusePlayer(2L, 1L, true))
        assertTrue("只有目标曲与播放器实际加载曲目一致才允许 resume",
            PlaybackService.shouldReusePlayer(1L, 1L, true))
        assertFalse("无播放器时不得判定可复用",
            PlaybackService.shouldReusePlayer(1L, null, false))
        val svc = File("src/main/java/com/gusi/music/local/playback/PlaybackService.kt").readText(Charsets.UTF_8)
        assertTrue("切歌请求需带序号并丢弃过期解析结果",
            svc.contains("private var requestSeq = 0") && svc.contains("resolvePending(track, seq)") &&
                svc.contains("seq != requestSeq") && svc.contains("activePlayerTrackId"))
        assertTrue("惰性解析前立即停掉旧播放器，失败时不沿旧歌单继续",
            Regex("""private fun resolvePending\(track: Track, seq: Int\) \{[\s\S]*?releasePlayer\(\)""").containsMatchIn(svc) &&
                svc.contains("private fun failExplicitSwitch()"))
        for (f in listOf("ui/OnlineFragment.kt", "ui/FmFragment.kt")) {
            val src = File("src/main/java/com/gusi/music/local/$f").readText(Charsets.UTF_8)
            assertFalse("$f 不得删除稳定身份曲目行（会破坏队列 id 与收藏关联）", src.contains("deleteBySourceKey"))
        }
        val online = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        assertTrue("在线曲目按 uri 幂等入库保留稳定 id",
            online.contains("App.db.upsertTracks(pending)") && online.contains("App.db.findBySourceKey(it.sourceKey)"))
        assertTrue("曲目菜单立即播放保留列表上下文",
            File("src/main/java/com/gusi/music/local/ui/Ui.kt").readText(Charsets.UTF_8)
                .contains("contextIds: List<Long>? = null") &&
                online.contains("Ui.trackMenu(requireContext(), tracks[i]"))
    }

    @Test
    fun homeQuickEntriesFitAndHeroDropsRedundantLabel() {
        val home = File("src/main/res/layout/fragment_home.xml").readText(Charsets.UTF_8)
        for (redundant in listOf("为你而听", "开启今天的音乐之旅", "随机播放全部", "快捷入口", "曲库概览", "广场 / 搜索")) {
            assertFalse("首页不再显示冗余文案 $redundant", home.contains(redundant))
        }
        for (id in listOf("home_entry_favorite", "home_entry_playlists", "home_entry_recent", "home_entry_songs")) {
            assertTrue("快捷入口 $id 应保留", home.contains("android:id=\"@+id/$id\""))
        }
        for (icon in listOf("ic_entry_favorite", "ic_entry_playlists", "ic_entry_recent", "ic_entry_songs")) {
            assertTrue("快捷入口使用纯图标 $icon", home.contains("@drawable/$icon"))
        }
        assertTrue("快捷入口为 2×2 大正方形 + 2×1 / 2×1 长条框架，保留圆形图标与共享尺寸令牌",
            home.contains("com.gusi.music.local.ui.SquareLinearLayout") &&
                home.contains("android:layout_weight=\"1\"") && home.contains("@dimen/entry_icon") &&
                home.contains("bg_cover_circle") && home.contains("home_entry_favorite_sub") &&
                home.contains("@dimen/home_entry_bar_height") && !home.contains("@string/app_name"))
    }

    @Test
    fun onlineResultStateHidesSearchAndOffersPlayAllAndFavorite() {
        val xml = File("src/main/res/layout/fragment_online.xml").readText(Charsets.UTF_8)
        val frag = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        val db = File("src/main/java/com/gusi/music/local/db/Database.kt").readText(Charsets.UTF_8)
        assertTrue("搜索栏独立成组以便结果态整体隐藏",
            xml.contains("android:id=\"@+id/online_search_bar\"") && xml.contains("android:id=\"@+id/online_query\""))
        assertTrue("歌单详情提供一键播放与收藏歌单按钮",
            xml.contains("android:id=\"@+id/online_play_all\"") &&
                xml.contains("android:id=\"@+id/online_fav_collection\""))
        assertTrue("进入歌单详情后隐藏搜索栏与分类导航",
            frag.contains("b.onlineSearchBar.visibility = if (searching) View.GONE else View.VISIBLE") &&
                frag.contains("b.onlineTabs.visibility = if (searching) View.GONE else View.VISIBLE"))
        assertTrue("在线歌单详情具备一键播放与收藏动作，收藏列表由底栏歌单页承载",
            frag.contains("private fun playAllVisible()") &&
                frag.contains("private fun toggleFavoriteCollection()") &&
                frag.contains("activeCollection = c") &&
                !frag.contains("private fun showFavoriteCollections()"))
        assertTrue("在线歌单收藏独立持久化至 DB v4+",
            db.contains("private const val DB_VERSION = 5") &&
                db.contains("CREATE TABLE IF NOT EXISTS online_collection_favorites") &&
                db.contains("fun toggleOnlineCollectionFavorite(") &&
                db.contains("fun onlineCollectionFavorites()"))
    }

    @Test
    fun onlineFavoritesMapToPlaylistsAndSystemBackReturnsToPlaza() {
        val playlists = File("src/main/java/com/gusi/music/local/ui/PlaylistsFragment.kt").readText(Charsets.UTF_8)
        val playlistsXml = File("src/main/res/layout/fragment_playlists.xml").readText(Charsets.UTF_8)
        val main = File("src/main/java/com/gusi/music/local/ui/MainActivity.kt").readText(Charsets.UTF_8)
        val frag = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        val db = File("src/main/java/com/gusi/music/local/db/Database.kt").readText(Charsets.UTF_8)
        val builtin = File("src/main/java/com/gusi/music/local/online/BuiltinSources.kt").readText(Charsets.UTF_8)
        assertTrue("歌单页按 favoriteKey 单一事实源映射在线收藏歌单",
            playlists.contains("private fun renderOnlineFavorites()") &&
                playlists.contains("App.db.onlineCollectionFavorites()") &&
                playlists.contains("openOnlineCollection(") &&
                playlistsXml.contains("android:id=\"@+id/pl_online_list\""))
        assertTrue("从歌单页可直达在线歌单真实详情且收藏双向同步",
            main.contains("fun openOnlineCollection(c: OnlineCollection)") &&
                frag.contains("fun openCollection(c: OnlineCollection)") &&
                frag.contains("(activity as? MainActivity)?.refreshAll()"))
        assertTrue("歌单统计包含在线收藏歌单", db.contains("SELECT COUNT(*) FROM online_collection_favorites"))
        assertTrue("系统返回手势在在线结果态交回 Fragment 处理，不直接 finish Activity",
            main.contains("OnBackPressedCallback") && main.contains("online.handleBack()") &&
                frag.contains("fun handleBack(): Boolean") && frag.contains("resultOriginTab"))
        assertTrue("广场分页按 batch 递增页码并支持持续加载与刷新",
            builtin.contains("fun recPlaylists(source: String, limit: Int, batch: Int = 0)") &&
                builtin.contains("WY_PLAZA_KEYWORDS") &&
                builtin.contains("WyCrypto.weapiPost(\"/weapi/cloudsearch/get/web\"") &&
                builtin.contains("private fun plazaByTags(limit: Int, batch: Int, page: Int") &&
                frag.contains("if (clearCache) OnlineRepository.clearPlazaCache()") &&
                frag.contains("if (lm.findLastVisibleItemPosition() >= size - 2) loadPlaza(false, false)") &&
                frag.contains("CollectionCardAdapter(cards, { i -> openCollection(plazaItems[i]) }, grid = true)"))
    }

    @Test
    fun v1014SimplifiedUiAndDoubleBackExit() {
        val res = File("src/main/res")
        val frag = File("src/main/java/com/gusi/music/local/ui/OnlineFragment.kt").readText(Charsets.UTF_8)
        assertTrue("搜索框识别分享链接并调用导入，不再单独提供导入入口",
            frag.contains("internal fun isShareUrl(q: String)") &&
                frag.contains("if (isShareUrl(q)) { importFromUrl(q); return }") &&
                frag.contains("OnlineRepository.importUrl(App.db, raw)"))
        assertTrue("分享链接识别覆盖网易云/酷我/咪咕与 http(s) 链接",
            frag.contains("""music\\.163\\.com""") && frag.contains("""kuwo\\.cn""") &&
                frag.contains("""music\\.migu\\.cn""") && frag.contains("""^(https?://|www\\.)"""))

        val main = File("src/main/java/com/gusi/music/local/ui/MainActivity.kt").readText(Charsets.UTF_8)
        assertTrue("一级页需 2 秒内二次返回才退出，默认开启且可在设置关闭",
            main.contains("double_back_exit") && main.contains("now - lastBackPressMs >= 2000L") &&
                main.contains("再按一次返回退出") && main.contains("online.handleBack()"))
        assertTrue("设置页提供退出前需连续两次返回开关",
            File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
                .contains("退出前需连续两次返回"))

        val home = File(res, "layout/fragment_home.xml").readText(Charsets.UTF_8)
        assertTrue("首页去掉品牌文字，顶部仅两个精简圆形图标按钮",
            !home.contains("@string/app_name") && home.contains("@drawable/bg_setting_icon") &&
                home.contains("android:layout_width=\"@dimen/header_button\"") &&
                home.contains("android:padding=\"@dimen/header_button_padding\""))
        assertTrue("4 个快捷入口无外框卡片，圆形尺寸按档位资源定义不被挤压",
            !home.contains("home_entry_favorite_cover") &&
                home.contains("android:layout_width=\"@dimen/entry_icon\" android:layout_height=\"@dimen/entry_icon\"") &&
                home.contains("clipToOutline=\"true\""))

        val playlists = File(res, "layout/fragment_playlists.xml").readText(Charsets.UTF_8)
        assertTrue("我喜欢/最近播放容器改 wrap_content 保证圆形完整显示",
            Regex("""<LinearLayout android:id="@\+id/pl_favorite"[\s\S]*?android:layout_height="wrap_content"[\s\S]*?android:id="@\+id/pl_favorite_cover"""").containsMatchIn(playlists) &&
                Regex("""<LinearLayout android:id="@\+id/pl_recent"[\s\S]*?android:layout_height="wrap_content"[\s\S]*?android:id="@\+id/pl_recent_cover"""").containsMatchIn(playlists))
        assertTrue("回收站收为右上角小按钮，新建只保留加号",
            Regex("""android:id="@\+id/pl_trash"[\s\S]*?android:layout_height="32dp"""").containsMatchIn(playlists) &&
                playlists.contains("android:id=\"@+id/pl_create\"") &&
                playlists.contains("@android:drawable/ic_menu_add") &&
                !playlists.contains("＋ 新建"))
    }

    @Test
    fun v1016UnifiedVisualHierarchyAndLocalLibraryEntry() {
        val res = File("src/main/res")
        val colors = File(res, "values/colors.xml").readText(Charsets.UTF_8)
        fun color(name: String): Int = Regex("""<color name="$name">#FF([0-9A-Fa-f]{6})</color>""")
            .find(colors)?.groupValues?.get(1)?.toInt(16) ?: error("缺少配色令牌 $name")
        // 单一低饱和青绿强调色，不再蓝紫对冲
        val accent = color("accent")
        val accent2 = color("accent2")
        assertTrue("强调色为低饱和冷青绿", accent and 0xFF > accent shr 16 and 0xFF &&
            accent shr 8 and 0xFF > accent shr 16 and 0xFF)
        assertTrue("次强调与主强调同色系", accent2 and 0xFF > accent2 shr 16 and 0xFF &&
            accent2 shr 8 and 0xFF > accent2 shr 16 and 0xFF)
        assertTrue("背景为中性炭灰", kotlin.math.abs((color("bg") shr 16 and 0xFF) - (color("bg") and 0xFF)) <= 4)

        // 去掉逐控件描边堆叠，仅选中态芯片保留强调色描边
        for (name in listOf("bg_setting_icon", "bg_setting_icon_violet", "bg_setting_chevron", "bg_setting_action",
            "bg_setting_tile", "bg_setting_row", "bg_setting_row_press", "bg_card", "bg_cover_circle", "bg_chip", "bg_cover", "bg_mode")) {
            val xml = File(res, "drawable/$name.xml").readText(Charsets.UTF_8)
            assertFalse("$name 不应再堆叠描边", xml.contains("<stroke"))
        }
        assertTrue("选中芯片仍保留强调色描边以区分状态",
            File(res, "drawable/bg_chip_selected.xml").readText(Charsets.UTF_8).contains("<stroke"))
        val cover = File("src/main/java/com/gusi/music/local/util/CoverLoader.kt").readText(Charsets.UTF_8)
        assertFalse("占位封面不再使用高饱和蓝紫渐变", cover.contains("0xFF4F8CFF") || cover.contains("0xFF7C5CFF"))

        // 图标按 dp 精确缩小，常用图标按钮保持成熟触控尺寸
        val settings = File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
        assertTrue("设置页图标徽标以独立 ImageView 完整渲染",
            settings.contains("private fun iconView(") && settings.contains("ImageView.ScaleType.FIT_CENTER") &&
                settings.contains("BADGE_DP = 24") && settings.contains("ICON_DP = 14"))
        assertFalse("设置页不再保留三格快捷卡与重复功能入口",
            settings.contains("private fun quickTiles()") || settings.contains("section(R.drawable.ic_set_songs, \"功能入口\")"))
        assertTrue("本地音乐入口明确命名、位置与承载，删除占位信息行",
            settings.contains("section(R.drawable.ic_set_folder, \"本地音乐管理\")") &&
                settings.contains("actionRow(lib, R.drawable.ic_set_songs, \"浏览本地歌曲\"") &&
                settings.contains("actionRow(lib, R.drawable.ic_set_folder, \"导入指定文件夹（含 .lrc 歌词）\"") &&
                settings.contains("actionRow(lib, R.drawable.ic_set_scan, \"扫描设备曲库\"") &&
                settings.contains("infoRow(lib, R.drawable.ic_set_stats, \"曲库统计\"") &&
                !settings.contains("文件夹导入曲目") &&
                settings.indexOf("buildOnlineSection()") < settings.indexOf("\"本地音乐管理\""))

        for (f in listOf("fragment_home.xml", "fragment_playlists.xml", "fragment_songs.xml",
            "activity_search.xml", "activity_source_manager.xml", "fragment_online.xml")) {
            val xml = File(res, "layout/$f").readText(Charsets.UTF_8)
            assertFalse("$f 不应使用描边强调色按钮", xml.contains("app:strokeColor=\"@color/accent\""))
        }
        assertTrue("在线页按钮统一中性填充且无描边",
            !File(res, "layout/fragment_online.xml").readText(Charsets.UTF_8).contains("app:strokeWidth=\"1dp\""))
        assertTrue("在线数据源模块保持管理数据源与一键更新",
            settings.contains("buildOnlineSection()") && settings.contains("actionButton(\"管理数据源\"") &&
                settings.contains("actionButton(\"一键更新\""))
    }

    @Test
    fun v1017HomeIconsAndSettingsTypography() {
        val res = File("src/main/res")
        val home = File(res, "layout/fragment_home.xml").readText(Charsets.UTF_8)
        val gear = File(res, "drawable/ic_nav_settings.xml").readText(Charsets.UTF_8)
        assertTrue("首页搜索图标按尺寸资源与圆形按钮协调",
            Regex("""<ImageButton android:id="@\+id/home_search"[\s\S]*?android:padding="@dimen/header_button_padding"[\s\S]*?/>""").containsMatchIn(home))
        assertTrue("设置按钮使用标准齿轮图案而非太阳/亮度图标",
            gear.contains("android:fillColor=\"#FFFFFFFF\"") && gear.contains("M19.14,12.94") &&
                !gear.contains("strokeLineCap") && home.contains("@drawable/ic_nav_settings"))

        val frag = File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
        assertFalse("设置页不再使用 TextView 复合 drawable 渲染图标", frag.contains("setCompoundDrawablesRelative"))
        assertTrue("所有图标走独立 ImageView + fitCenter，统一 34dp 徽标 / 22dp 图案",
            Regex("""private fun iconView\([^)]*\): ImageView = ImageView\(requireContext\(\)\)\.apply \{[\s\S]*?scaleType = ImageView\.ScaleType\.FIT_CENTER""").containsMatchIn(frag) &&
                Regex("""private fun iconBadge\([\s\S]*?size: Int = BADGE_DP\): LinearLayout""").containsMatchIn(frag) &&
                frag.contains("addView(iconView(iconRes, tint, ICON_DP))"))
        assertTrue("字号取自尺寸资源、按屏幕档位统一四级，无 11/13sp 散落值",
            listOf("TEXT_PAGE get() = textSp(R.dimen.text_page)", "TEXT_SECTION get() = textSp(R.dimen.text_section)",
                "TEXT_ROW get() = textSp(R.dimen.text_row)", "TEXT_SUB get() = textSp(R.dimen.text_sub)")
                .all { frag.contains(it) } &&
                !Regex("""textSize = (11|13)f""").containsMatchIn(frag) &&
                !frag.contains("R.dimen.sub_text_size"))
        assertTrue("行间距仅存在于相邻行之间，卡片末行无额外下边距",
            frag.contains("private fun rowParams(box: LinearLayout)") &&
                frag.contains("topMargin = if (box.childCount > 1) 8 else 0") &&
                !frag.contains("apply { bottomMargin = 8 }"))
        assertTrue("备份与关于收敛为单个「关于」入口，点击仅显示当前版本号",
            !frag.contains("备份与关于") && !frag.contains("导出曲库清单（JSON）") &&
                !frag.contains("private fun exportJson()") &&
                frag.contains("actionRow(about, R.drawable.ic_set_info, \"关于\")") &&
                frag.contains(".setMessage(\"古四音乐 v1.0.44\")") &&
                !frag.contains("offline_notice"))
    }

    @Test
    fun v1018NavigationQuickEntriesSpacingAndMiniSeekBar() {
        val res = File("src/main/res")
        val nav = File(res, "layout/activity_main.xml").readText(Charsets.UTF_8)
        val main = File("src/main/java/com/gusi/music/local/ui/MainActivity.kt").readText(Charsets.UTF_8)
        assertTrue("底栏顺序为首页 / 在线音乐 / 在线FM",
            Regex("""<LinearLayout android:id="@\+id/nav_home"[\s\S]*?<LinearLayout android:id="@\+id/nav_online"[\s\S]*?<LinearLayout android:id="@\+id/nav_fm"[\s\S]*?@string/tab_fm""")
                .containsMatchIn(nav) &&
                nav.contains("@string/tab_online") && nav.contains("@drawable/ic_set_online"))
        assertTrue("MainActivity 导航项同步为 home/online/fm",
            main.contains("NavItem(R.id.nav_online, \"online\", R.id.nav_online_icon, R.id.nav_online_label)") &&
                main.contains("\"playlists\" -> PlaylistsFragment()"))

        val home = File(res, "layout/fragment_home.xml").readText(Charsets.UTF_8)
        val homeFrag = File("src/main/java/com/gusi/music/local/ui/HomeFragment.kt").readText(Charsets.UTF_8)
        assertTrue("首页快捷入口顺序为我喜欢/我的歌单/历史播放/全部歌曲",
            listOf("home_entry_favorite", "home_entry_playlists", "home_entry_recent", "home_entry_songs")
                .map { home.indexOf("android:id=\"@+id/$it\"") }
                .let { indices -> indices.all { it >= 0 } && indices == indices.sorted() })
        assertTrue("首页快捷入口点击行为完整",
            homeFrag.contains("b.homeEntryPlaylists.setOnClickListener {") &&
                homeFrag.contains("openLibrary(PlaylistsFragment.SECTION_CREATED)") &&
                !homeFrag.contains("homeEntryOnline"))

        val playlists = File(res, "layout/fragment_playlists.xml").readText(Charsets.UTF_8)
        assertTrue("歌单页新建加号缩至 32dp / 10dp padding（12dp 图案）",
            Regex("""<ImageButton android:id="@\+id/pl_create"[\s\S]*?android:layout_width="32dp" android:layout_height="32dp"[\s\S]*?android:padding="10dp"""")
                .containsMatchIn(playlists))
        assertTrue("最近播放 / 我的歌单 / 在线收藏歌单间距收紧",
            playlists.contains("android:layout_marginTop=\"6dp\"") &&
                !playlists.contains("android:layout_marginTop=\"12dp\"") &&
                Regex("""<LinearLayout android:id="@\+id/pl_online_header"[\s\S]*?android:layout_marginTop="6dp"""").containsMatchIn(playlists))

        val mini = File(res, "layout/view_mini_player.xml").readText(Charsets.UTF_8)
        assertTrue("迷你进度条改为可拖动 SeekBar 且保留播放控制按钮",
            Regex("""<SeekBar\s+android:id="@\+id/mini_progress"[\s\S]*?android:thumb="@drawable/bg_mini_thumb"""").containsMatchIn(mini) &&
                mini.contains("mini_fav") && mini.contains("mini_play") && mini.contains("mini_next"))
        assertTrue("MainActivity 接入迷你 SeekBar 拖动跳转并防止刷新冲突",
            main.contains("b.miniPlayer.miniProgress.setOnSeekBarChangeListener(") &&
                main.contains("PlaybackManager.seekTo(seekBar.progress.toLong() * duration / 1000L)") &&
                main.contains("if (!miniSeeking)"))
    }

    @Test
    fun v1019BottomNavLabelsHomeOnlineFm() {
        val res = File("src/main/res")
        val strings = File(res, "values/strings.xml").readText(Charsets.UTF_8)
        assertTrue("底栏文案为首页 / 在线音乐 / FM",
            strings.contains("<string name=\"tab_home\">首页</string>") &&
                strings.contains("<string name=\"tab_online\">在线音乐</string>") &&
                strings.contains("<string name=\"tab_fm\">FM</string>") &&
                !strings.contains(">在线FM<"))
        val nav = File(res, "layout/activity_main.xml").readText(Charsets.UTF_8)
        assertTrue("底栏三项依次绑定 tab_home / tab_online / tab_fm",
            Regex("""@\+id/nav_home"[\s\S]*?@\+id/nav_online"[\s\S]*?@\+id/nav_fm"[\s\S]*?@string/tab_fm""")
                .containsMatchIn(nav))
    }

    @Test
    fun v1020IconsStatsSpacingAndAudioFx() {
        val src = File("src/main/java/com/gusi/music/local")
        val settings = File(src, "ui/SettingsFragment.kt").readText(Charsets.UTF_8)
        assertTrue("设置页图标按文字字号对齐且统计标注本地曲目",
            settings.contains("BADGE_DP = 24") && settings.contains("ICON_DP = 14") &&
                settings.contains("首本地曲目") && settings.contains("古四音乐 v1.0.44"))
        val db = File(src, "db/Database.kt").readText(Charsets.UTF_8)
        assertTrue("曲库统计仅计本地未删除音频，回收站口径独立",
            db.contains("WHERE deleted=0 AND source IN (?,?)") &&
                db.contains("Track.SOURCE_MEDIASTORE, Track.SOURCE_IMPORTED") &&
                db.contains("SELECT COUNT(*) FROM tracks WHERE deleted=1"))

        val res = File("src/main/res")
        val mini = File(res, "layout/view_mini_player.xml").readText(Charsets.UTF_8)
        assertTrue("迷你条纵向布局、进度条与底栏留安全间距且触控区加宽",
            mini.contains("android:orientation=\"vertical\"") &&
                mini.contains("android:paddingBottom=\"6dp\"") &&
                Regex("""<SeekBar\s+android:id="@\+id/mini_progress"[\s\S]*?android:layout_height="@dimen/mini_progress_height"[\s\S]*?android:thumb="@drawable/bg_mini_thumb"""")
                    .containsMatchIn(mini))
        val dims = File(res, "values/dimens.xml").readText(Charsets.UTF_8)
        assertTrue("底栏高度收窄", dims.contains("nav_padding_top\">5dp") && dims.contains("nav_padding_bottom\">5dp"))

        val player = File(res, "layout/activity_player.xml").readText(Charsets.UTF_8)
        val playerKt = File(src, "ui/PlayerActivity.kt").readText(Charsets.UTF_8)
        assertTrue("播放页左上角仅保留音效入口，删除冗余返回按钮",
            player.contains("@+id/player_eq") && !player.contains("@+id/player_back") &&
                playerKt.contains("b.playerEq.setOnClickListener { startActivity(Intent(this, AudioFxActivity::class.java)) }") &&
                File(res, "layout-land/activity_player.xml").readText(Charsets.UTF_8)
                    .let { it.contains("@+id/player_eq") && !it.contains("@+id/player_back") })
        val fx = File(src, "playback/AudioFx.kt").readText(Charsets.UTF_8)
        assertTrue("音效引擎为 12 段固定模式并绑定 audioSessionId",
            listOf("DynamicsProcessing.Config.Builder", "BAND_COUNT = 12", "getPreEqBandByChannelIndex",
                "getMbcBandByChannelIndex", "getLimiterByChannelIndex", "BassBoost(0, sessionId)",
                "PresetReverb(0, sessionId)", "Virtualizer(0, sessionId)", "重低音电子",
                "古典音乐厅", "沉浸空间", "fun prepare(", "fun activate()", "fun suspend()")
                .all { fx.contains(it) } &&
                File(src, "playback/PlaybackService.kt").readText(Charsets.UTF_8)
                    .let { it.contains("AudioFx.prepare(mp.audioSessionId)") && it.contains("AudioFx.activate()") &&
                        it.contains("AudioFx.suspend()") && it.contains("fun fadeIn(") })
        assertTrue("版本号不低于 1.0.20（v1.0.42 继续递增）",
            File("build.gradle.kts").readText(Charsets.UTF_8).let {
                it.contains("versionCode = 45") && it.contains("versionName = \"1.0.44\"")
            })
    }

    @Test
    fun v1021SettingsIconDpConversion() {
        val settings = File("src/main/java/com/gusi/music/local/ui/SettingsFragment.kt").readText(Charsets.UTF_8)
        assertTrue("图标尺寸与间距统一经 density 换算，不再把 dp 数值当 px 使用",
            settings.contains("displayMetrics.density") &&
                Regex("""private fun dp\(value: Int\): Int""").containsMatchIn(settings) &&
                settings.contains("LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))") &&
                settings.contains("LinearLayout.LayoutParams(dp(size), dp(size)).apply { marginEnd = dp(14) }") &&
                settings.contains("LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginStart = dp(8) }") &&
                settings.contains("LinearLayout.LayoutParams(dp(14), dp(14)).apply { marginEnd = dp(6) }"))
        assertTrue("图案 14dp ≈ 14sp 行标题字号，徽标 24dp 与标题行高接近",
            settings.contains("BADGE_DP = 24") && settings.contains("ICON_DP = 14"))
        assertTrue("版本号不低于 1.0.21（v1.0.42 继续递增）",
            File("build.gradle.kts").readText(Charsets.UTF_8).let {
                it.contains("versionCode = 45") && it.contains("versionName = \"1.0.44\"")
            })
    }
}
