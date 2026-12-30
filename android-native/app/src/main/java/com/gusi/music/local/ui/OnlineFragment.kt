package com.gusi.music.local.ui

import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.App
import com.gusi.music.local.R
import com.gusi.music.local.databinding.FragmentOnlineBinding
import com.gusi.music.local.library.BatchOps
import com.gusi.music.local.model.Track
import com.gusi.music.local.online.BuiltinSources
import com.gusi.music.local.online.OnlineCollection
import com.gusi.music.local.online.OnlineRepository
import com.gusi.music.local.online.OnlineSong
import com.gusi.music.local.playback.PlaybackManager
import com.gusi.music.local.playback.PlaybackService
import kotlin.concurrent.thread

/**
 * 在线音乐页按任务归类：歌单广场 / 排行榜 二选一，
 * 搜索、分享链接导入、榜单曲目与歌单详情进入独立结果态，避免所有控件堆叠在同一页面。
 */
class OnlineFragment : Fragment(), Refreshable {

    private var _b: FragmentOnlineBinding? = null
    private val b get() = _b!!
    private var tab = "plaza"
    private var searching = false
    private var searchMode = false
    private var plazaSource = "wy"
    private var boardSource = "wy"
    private var type = "song"
    private var currentTracks = emptyList<Track>()
    private var currentCollections = emptyList<OnlineCollection>()
    private var activeCollection: OnlineCollection? = null
    private var plazaLoaded = false
    private var resultOriginTab = "plaza"
    private val plazaItems = ArrayList<OnlineCollection>()
    private val plazaKeys = HashSet<String>()
    private val kgItems = ArrayList<Track>()
    private val kgKeys = HashSet<String>()
    private var plazaBatch = 0
    private var plazaLoading = false
    private var plazaExhausted = false
    private var plazaEmptyBatches = 0
    private var plazaRequestSeq = 0
    private val plazaPageSize = 24
    private var currentOnlineSongs = emptyList<OnlineSong>()
    private var resultAdapter: TrackAdapter? = null
    private val selection = SelectionManager { enabled, ids -> renderSelection(enabled, ids) }

    private fun chip(text: String, selected: Boolean, onClick: () -> Unit): TextView =
        TextView(requireContext()).apply {
            this.text = text
            setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(R.dimen.text_row))
            val padH = resources.getDimensionPixelSize(R.dimen.chip_padding_h)
            val padV = resources.getDimensionPixelSize(R.dimen.chip_padding_v)
            gravity = Gravity.CENTER
            setTextColor(Skin.resolve(requireContext(), if (selected) R.color.accent else R.color.muted))
            background = resources.getDrawable(if (selected) R.drawable.bg_chip_selected else R.drawable.bg_chip, null)
            setPadding(padH, padV, padH, padV)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginEnd = 8 }
            setOnClickListener { onClick() }
        }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        _b = FragmentOnlineBinding.inflate(inflater, container, false)
        b.onlineList.setResponsiveColumns(requireContext(), 2)
        b.onlinePlazaGrid.layoutManager = androidx.recyclerview.widget.GridLayoutManager(requireContext(), 2)
        b.onlinePlazaGrid.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                if (dy <= 0 || plazaLoading || plazaExhausted || searching || tab != "plaza") return
                val lm = recyclerView.layoutManager as? LinearLayoutManager ?: return
                val size = if (plazaSource == "kg") kgItems.size else plazaItems.size
                if (lm.findLastVisibleItemPosition() >= size - 2) loadPlaza(false, false)
            }
        })

        b.onlineTabPlaza.setOnClickListener { selectTab("plaza") }
        b.onlineTabBoards.setOnClickListener { selectTab("boards") }
        b.onlinePlayAll.setOnClickListener { playAllVisible() }
        b.onlineDownloadAll.setOnClickListener { downloadAllVisible() }
        b.onlineFavCollection.setOnClickListener { toggleFavoriteCollection() }
        b.onlineSelect.setOnClickListener { selection.enter() }
        b.onlineSelectCancel.setOnClickListener { selection.exit() }
        b.onlineSelectAll.setOnClickListener {
            if (selection.selectedIds.size == currentTracks.size && currentTracks.isNotEmpty()) selection.clear()
            else selection.selectAll(currentTracks.map { it.id })
        }
        b.onlineBatchDownload.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isNotEmpty()) showBatchProgressDialog(requireContext(), picked)
        }
        b.onlineBatchFavorite.setOnClickListener {
            val picked = selectedTracks()
            val favIds = App.db.favoriteIds()
            val act = if (picked.isNotEmpty() && picked.all { it.id in favIds })
                BatchOps.Action.FAVORITE_REMOVE else BatchOps.Action.FAVORITE_ADD
            val n = BatchOps.apply(App.db, act, picked, favIds)
            Ui.toast(requireContext(), if (act == BatchOps.Action.FAVORITE_ADD) "已加入我喜欢 $n 首" else "已取消喜欢 $n 首")
            selection.exit()
            reloadCurrentSongs()
        }
        b.onlineBatchPlaylist.setOnClickListener {
            val picked = selectedTracks()
            val playlists = App.db.playlists().filter { !it.builtIn }
            if (playlists.isEmpty()) Ui.toast(requireContext(), "请先在「歌单」页新建一个歌单")
            else Ui.actionSheet(requireContext(), "加入歌单", playlists.map { it.name }) { idx ->
                BatchOps.apply(App.db, BatchOps.Action.ADD_TO_PLAYLIST, picked, App.db.favoriteIds(), playlists[idx].id)
                Ui.toast(requireContext(), "已加入「${playlists[idx].name}」")
                selection.exit()
                reloadCurrentSongs()
            }
        }
        b.onlineBatchQueue.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            PlaybackManager.appendToQueue(picked.map { it.id })
            Ui.toast(requireContext(), "已加入播放队列 ${picked.size} 首")
            selection.exit()
        }
        b.onlineBatchMore.setOnClickListener {
            val picked = selectedTracks()
            if (picked.isEmpty()) return@setOnClickListener
            Ui.batchActions(requireContext(), picked) { selection.exit(); reloadCurrentSongs() }
        }
        b.onlineResultBack.setOnClickListener { exitResult() }
        b.onlinePlazaRefresh.setOnClickListener { loadPlaza(reset = true, clearCache = true) }
        b.onlinePlazaMore.setOnClickListener { loadPlaza(reset = false, clearCache = false) }
        b.onlineSearch.setOnClickListener { doSearch() }
        b.onlineQuery.setOnEditorActionListener { _, _, _ -> doSearch(); true }

        paintChips()
        applyViewState()
        thread { SourceStatus.refresh(App.db) }
        return b.root
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun selectTab(next: String) {
        tab = next
        searching = false
        searchMode = false
        applyViewState()
        b.root.scrollTo(0, 0)
        if (next == "plaza" && !plazaLoaded) showDefault()
    }

    /** 三个互斥内容容器 + 两组分类导航，保证同一时刻只有一个任务视图。 */
    private fun applyViewState() {
        b.onlineTabs.visibility = if (searching) View.GONE else View.VISIBLE
        b.onlineSearchBar.visibility = if (searching) View.GONE else View.VISIBLE
        b.onlinePlazaView.visibility = if (!searching && tab == "plaza") View.VISIBLE else View.GONE
        b.onlineBoardsView.visibility = if (!searching && tab == "boards") View.VISIBLE else View.GONE
        b.onlineResultView.visibility = if (searching) View.VISIBLE else View.GONE
        val hasSongs = searching && currentTracks.isNotEmpty()
        val selMode = selection.selectionEnabled
        b.onlineSelect.visibility = if (hasSongs && !selMode) View.VISIBLE else View.GONE
        b.onlineResultActions.visibility = if (hasSongs && !selMode) View.VISIBLE else View.GONE
        b.onlineSelectBar.visibility = if (hasSongs && selMode) View.VISIBLE else View.GONE
        b.onlineBatchBar.visibility = if (hasSongs && selMode) View.VISIBLE else View.GONE
        b.onlineDownloadAll.visibility = if (BatchOps.downloadable(currentTracks).isNotEmpty()) View.VISIBLE else View.GONE
        b.onlineTypesScroll.visibility = if (searching && searchMode && !selMode) View.VISIBLE else View.GONE
        b.onlineResultBack.text = if (searchMode) "‹ 返回广场" else "‹ 返回"
        paintFavoriteButton()
        for ((view, id) in listOf(
            b.onlineTabPlaza to "plaza",
            b.onlineTabBoards to "boards",
        )) {
            val active = !searching && tab == id
            view.setTextColor(Skin.resolve(requireContext(), if (active) R.color.accent else R.color.muted))
            view.setBackgroundResource(if (active) R.drawable.bg_chip_selected else R.drawable.bg_chip)
        }
    }

    private fun paintChips() {
        b.onlineSources.removeAllViews()
        val enabled = OnlineRepository.enabledBuiltins(App.db)
        // 5 个内置平台全部可选：酷狗无公开歌单广场，改以真实热歌结果呈现，不伪造歌单。
        BuiltinSources.SOURCES.filter { it.id in enabled }
            .forEach { def ->
                b.onlineSources.addView(chip(def.name, def.id == plazaSource) {
                    plazaSource = def.id
                    paintChips()
                    showDefault()
                    b.root.scrollTo(0, 0)
                })
            }
        b.onlineTypes.removeAllViews()
        listOf("song" to "单曲", "album" to "专辑", "playlist" to "歌单", "artist" to "歌手").forEach { (id, name) ->
            b.onlineTypes.addView(chip(name, id == type) {
                type = id
                paintChips()
                if (b.onlineQuery.text.toString().isNotBlank()) doSearch()
            })
        }
        paintBoards()
    }

    /** 排行榜按平台筛选；官方榜分组带更新说明，无官方榜平台明确标注并给出真实公开热歌入口。 */
    private fun paintBoards() {
        b.onlineBoardSources.removeAllViews()
        b.onlineBoards.removeAllViews()
        val enabled = OnlineRepository.enabledBuiltins(App.db)
        val defs = BuiltinSources.SOURCES.filter { it.id in enabled }
        if (defs.isEmpty()) {
            b.onlineBoardNote.text = "暂无可用排行榜，可在「在线数据源管理」启用在线音源"
            return
        }
        if (boardSource !in enabled) boardSource = if ("wy" in enabled) "wy" else defs.first().id
        defs.forEach { def ->
            b.onlineBoardSources.addView(chip(def.name, def.id == boardSource) {
                boardSource = def.id
                paintBoards()
            })
        }
        val group = OnlineRepository.boardsByPlatform(App.db, boardSource) ?: return
        b.onlineBoardNote.text = group.capabilityNote
        val pad = resources.getDimensionPixelSize(R.dimen.card_gap)
        val smallPad = (4 * resources.displayMetrics.density).toInt()
        val badgePadH = (7 * resources.displayMetrics.density).toInt()
        val badgePadV = (2 * resources.displayMetrics.density).toInt()
        val badge = if (group.official) "官方榜单" else "公开热歌"
        group.sections.forEach { section ->
            b.onlineBoards.addView(TextView(requireContext()).apply {
                text = section.title
                setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(R.dimen.text_section))
                setTextColor(Skin.resolve(requireContext(), R.color.accent))
                setTypeface(null, android.graphics.Typeface.BOLD)
                setPadding(0, pad, 0, smallPad)
            })
            section.items.forEach { item ->
                b.onlineBoards.addView(LinearLayout(requireContext()).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(pad, pad, pad, pad)
                    setBackgroundResource(R.drawable.bg_setting_row_press)
                    isClickable = true
                    isFocusable = true
                    setOnClickListener {
                        if (item.kind == "official") showBoard(item.id, item.name)
                        else showPlatformHot(item.source, item.name, item.query)
                    }
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = smallPad }
                    addView(TextView(requireContext()).apply {
                        text = badge
                        setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(R.dimen.text_sub))
                        setTextColor(Skin.resolve(requireContext(), if (group.official) R.color.accent else R.color.muted))
                        setBackgroundResource(if (group.official) R.drawable.bg_chip_selected else R.drawable.bg_chip)
                        setPadding(badgePadH, badgePadV, badgePadH, badgePadV)
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply { marginEnd = pad }
                    })
                    addView(LinearLayout(requireContext()).apply {
                        orientation = LinearLayout.VERTICAL
                        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                        addView(TextView(requireContext()).apply {
                            text = item.name
                            setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(R.dimen.text_row))
                            setTextColor(requireContext().getColor(R.color.text_main))
                            setTypeface(null, android.graphics.Typeface.BOLD)
                        })
                        addView(TextView(requireContext()).apply {
                            text = item.subtitle
                            setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(R.dimen.text_sub))
                            setTextColor(requireContext().getColor(R.color.muted))
                            setPadding(0, smallPad / 2, 0, 0)
                        })
                    })
                    addView(ImageView(requireContext()).apply {
                        setImageResource(R.drawable.ic_chevron)
                        layoutParams = LinearLayout.LayoutParams(20, 20).apply { marginStart = smallPad * 2 }
                    })
                })
            }
        }
    }

    override fun refresh() {
        if (_b == null) return
        paintChips()
        applyViewState()
        if (!plazaLoaded && !searching && currentTracks.isEmpty() && currentCollections.isEmpty()) showDefault()
    }

    /** 广场只展示当前所选平台的歌单（默认网易云音乐），切换平台即直达该平台广场。 */
    private fun showDefault() {
        selection.exit()
        plazaLoaded = true
        searching = false
        searchMode = false
        activeCollection = null
        currentOnlineSongs = emptyList()
        currentTracks = emptyList()
        applyViewState()
        loadPlaza(reset = true, clearCache = false)
    }

    /** 按批次拉取该平台全部歌单，去重追加；失败或返回不足一页即停止，避免无效重复请求。 */
    private fun loadPlaza(reset: Boolean, clearCache: Boolean) {
        if (plazaLoading || (!reset && plazaExhausted)) return
        if (clearCache) OnlineRepository.clearPlazaCache()
        if (reset) {
            plazaItems.clear()
            plazaKeys.clear()
            kgItems.clear()
            kgKeys.clear()
            plazaBatch = 0
            plazaExhausted = false
            plazaEmptyBatches = 0
        }
        val seq = ++plazaRequestSeq
        val src = plazaSource
        val batchIndex = plazaBatch
        plazaLoading = true
        renderPlaza()
        thread {
            val songs = if (src == "kg") {
                runCatching { OnlineRepository.kgHotSongs(App.db, batchIndex, plazaPageSize) }.getOrDefault(emptyList())
            } else emptyList()
            val result = if (src == "kg") null else runCatching {
                OnlineRepository.recPlaylistsBatch(App.db, src, batchIndex, plazaPageSize)
            }.getOrNull()
            activity?.runOnUiThread {
                if (_b == null || seq != plazaRequestSeq || searching || tab != "plaza" || src != plazaSource) return@runOnUiThread
                plazaLoading = false
                var added = 0
                if (src == "kg") {
                    val pending = songs.filter { kgKeys.add(it.key) }
                        .map { it.toTrack(PlaybackService.PENDING_SCHEME + it.key) }
                    App.db.upsertTracks(pending)
                    for (t in pending) {
                        App.db.findBySourceKey(t.sourceKey)?.let { kgItems.add(it); added++ }
                    }
                } else {
                    for (c in result?.second.orEmpty()) {
                        if (plazaKeys.add(c.favoriteKey)) { plazaItems.add(c); added++ }
                    }
                }
                // 连续两批没有新内容才判定到底，避免单批限流或重复导致提前停止
                plazaEmptyBatches = if (added == 0) plazaEmptyBatches + 1 else 0
                if (plazaEmptyBatches >= 2) plazaExhausted = true
                else plazaBatch++
                renderPlaza()
            }
        }
    }

    private fun renderPlaza() {
        if (_b == null) return
        val def = BuiltinSources.SOURCES.firstOrNull { it.id == plazaSource }
        val isKg = plazaSource == "kg"
        val count = if (isKg) kgItems.size else plazaItems.size
        b.onlinePlazaHeader.text = if (isKg) {
            "${def?.name ?: "酷狗音乐"} · 实时热歌（$count）"
        } else "${def?.name ?: "歌单"} · 歌单广场（$count）"
        b.onlinePlazaStatus.text = when {
            plazaLoading && count == 0 -> if (isKg) "正在拉取酷狗热歌…" else "正在拉取全部歌单…"
            plazaLoading -> if (isKg) "正在加载更多热歌…" else "正在加载更多歌单…"
            count == 0 -> if (isKg) "酷狗暂无可用热歌，可点「刷新」重试或在「在线数据源管理」启用酷狗音乐"
            else "该平台暂无可用歌单，可点「刷新」重试或在「在线数据源管理」启用平台"
            isKg -> "酷狗无公开歌单接口，展示真实热歌（可播放），已加载 $count 首"
            plazaExhausted -> "已加载全部 $count 个歌单"
            else -> "已加载 $count 个歌单，可继续加载更多"
        }
        if (isKg) {
            // GridLayoutManager 继承自 LinearLayoutManager，必须显式排除网格布局，否则曲目行被挤成两列截断
            if (b.onlinePlazaGrid.layoutManager !is LinearLayoutManager ||
                b.onlinePlazaGrid.layoutManager is androidx.recyclerview.widget.GridLayoutManager
            ) {
                b.onlinePlazaGrid.layoutManager = LinearLayoutManager(requireContext())
            }
            b.onlinePlazaGrid.adapter = TrackAdapter(kgItems, { i ->
                PlaybackManager.playTrack(kgItems[i].id, kgItems.map { it.id })
            }, { i ->
                Ui.trackMenu(requireContext(), kgItems[i], b.onlinePlazaGrid.anchorAt(i)) { paintChips() }
            })
        } else {
            if (b.onlinePlazaGrid.layoutManager !is androidx.recyclerview.widget.GridLayoutManager) {
                b.onlinePlazaGrid.layoutManager = androidx.recyclerview.widget.GridLayoutManager(requireContext(), 2)
            }
            val cards = plazaItems.map { c ->
                CollectionCardAdapter.CollectionItem(
                    c.name,
                    "${c.songCount} 首 · ${c.desc.ifBlank { def?.name.orEmpty() }}",
                    coverUrl = c.pic,
                )
            }
            b.onlinePlazaGrid.adapter = CollectionCardAdapter(cards, { i -> openCollection(plazaItems[i]) }, grid = true)
        }
        b.onlinePlazaMore.text = if (isKg) "加载更多热歌" else "加载更多歌单"
        b.onlinePlazaMore.visibility =
            if (plazaLoading || plazaExhausted || count == 0) View.GONE else View.VISIBLE
    }

    private fun showResult(title: String, isSearch: Boolean) {
        selection.exit()
        resultOriginTab = tab
        searching = true
        searchMode = isSearch
        activeCollection = null
        currentOnlineSongs = emptyList()
        currentTracks = emptyList()
        b.onlineResultTitle.text = title
        b.onlineError.visibility = View.GONE
        applyViewState()
    }

    /** 系统返回键/右滑手势先退出多选，再退回原在线分类，不直接 finish Activity。 */
    fun handleBack(): Boolean {
        if (selection.selectionEnabled) {
            selection.exit()
            return true
        }
        if (!searching) return false
        exitResult()
        return true
    }

    private fun exitResult() {
        selection.exit()
        searching = false
        searchMode = false
        activeCollection = null
        currentOnlineSongs = emptyList()
        currentTracks = emptyList()
        currentCollections = emptyList()
        b.onlineQuery.setText("")
        tab = resultOriginTab
        applyViewState()
        b.root.scrollTo(0, 0)
        if (!plazaLoaded) showDefault() else renderPlaza()
    }

    fun openCollection(c: OnlineCollection) {
        if (!BuiltinSources.supportsDetail(c.source, c.type)) {
            Ui.toast(requireContext(), "${BuiltinSources.sourceName(c.source)}暂不支持展开${if (c.type == "album") "专辑" else "该类型"}详情")
            return
        }
        showResult(c.name, false)
        Ui.toast(requireContext(), "正在加载「${c.name}」…")
        thread {
            val result = runCatching { BuiltinSources.collectionDetail(c.source, c.type, c.id) }
            val detail = result.getOrNull()
            val err = result.exceptionOrNull()
            activity?.runOnUiThread {
                if (_b == null) return@runOnUiThread
                if (detail != null && detail.second.isNotEmpty()) {
                    activeCollection = c
                    showSongs(detail.second)
                } else {
                    showResultArea()
                    currentTracks = emptyList()
                    currentCollections = emptyList()
                    b.onlineList.adapter = null
                    b.onlineError.visibility = View.VISIBLE
                    b.onlineError.text = if (detail != null) {
                        "「${c.name}」暂无可播放曲目"
                    } else {
                        "${BuiltinSources.sourceName(c.source)}歌单加载失败：${err?.message ?: "未知错误"}"
                    }
                }
            }
        }
    }

    private fun showBoard(bid: String, name: String) {
        showResult("网易云榜单 · $name", false)
        thread {
            val page = OnlineRepository.boardList(App.db, bid, 100)
            activity?.runOnUiThread { showSongs(page.songs) }
        }
    }

    /** 无官方榜平台的公开热歌入口：使用真实搜索结果，结果标题标注来源平台而非伪装成官方榜。 */
    private fun showPlatformHot(source: String, name: String, query: String) {
        val platform = BuiltinSources.sourceName(source)
        showResult("$platform · $name", false)
        thread {
            val page = OnlineRepository.platformHotSongs(App.db, source, query, 50)
            activity?.runOnUiThread { showSongs(page.songs) }
        }
    }

    /** 搜索框同时承担搜索与分享链接导入：识别到链接时直接进入导入结果态。 */
    internal fun isShareUrl(q: String): Boolean =
        Regex("^(https?://|www\\.)", RegexOption.IGNORE_CASE).containsMatchIn(q) ||
            Regex("(music\\.163\\.com|kuwo\\.cn|music\\.migu\\.cn)", RegexOption.IGNORE_CASE).containsMatchIn(q)

    private fun doSearch() {
        val q = b.onlineQuery.text.toString().trim()
        if (q.isBlank()) { Ui.toast(requireContext(), "请输入关键词或分享链接"); return }
        if (isShareUrl(q)) { importFromUrl(q); return }
        showResult("搜索「$q」", true)
        Ui.toast(requireContext(), "正在搜索…")
        thread {
            val page = OnlineRepository.searchOneSource(App.db, "all", type, q, 1, 30)
            activity?.runOnUiThread {
                if (type == "song") showSongs(page.songs) else showCollections(page.collections)
            }
        }
    }

    private fun importFromUrl(raw: String) {
        showResult("导入分享链接", false)
        Ui.toast(requireContext(), "正在解析分享链接…")
        thread {
            val r = runCatching { OnlineRepository.importUrl(App.db, raw) }
            activity?.runOnUiThread {
                if (_b == null) return@runOnUiThread
                val imported = r.getOrNull()
                if (imported == null) {
                    b.onlineError.visibility = View.VISIBLE
                    b.onlineError.text = "链接无法识别：${r.exceptionOrNull()?.message ?: "该平台暂不支持导入"}"
                } else {
                    showResult(imported.first.name, false)
                    activeCollection = imported.first
                    showSongs(imported.second)
                }
            }
        }
    }

    private fun showResultArea() {
        b.onlineError.visibility = View.GONE
        b.onlineSection.visibility = View.GONE
        b.onlineList.visibility = View.VISIBLE
    }

    private fun paintFavoriteButton() {
        val c = activeCollection
        b.onlineFavCollection.visibility = if (c == null) View.GONE else View.VISIBLE
        if (c != null) {
            val fav = App.db.isOnlineCollectionFavorited(c.favoriteKey)
            b.onlineFavCollection.setText(if (fav) "已收藏" else "收藏歌单")
        }
    }

    private fun toggleFavoriteCollection() {
        val c = activeCollection ?: return
        val added = App.db.toggleOnlineCollectionFavorite(c)
        paintFavoriteButton()
        paintChips()
        Ui.toast(requireContext(), if (added) "已收藏歌单「${c.name}」" else "已取消收藏「${c.name}」")
        (activity as? MainActivity)?.refreshAll()
    }

    private fun playAllVisible() {
        if (currentTracks.isEmpty()) {
            Ui.toast(requireContext(), "暂无可播放曲目")
            return
        }
        PlaybackManager.setQueue(currentTracks.map { it.id }, 0)
        Ui.toast(requireContext(), "正在播放全部 ${currentTracks.size} 首")
    }

    private fun downloadAllVisible() {
        val downloadable = BatchOps.downloadable(currentTracks)
        if (downloadable.isEmpty()) {
            Ui.toast(requireContext(), "当前列表没有可下载的在线曲目")
            return
        }
        showBatchProgressDialog(requireContext(), downloadable)
    }

    private fun selectedTracks(): List<Track> = currentTracks.filter { it.id in selection.selectedIds }

    private fun reloadCurrentSongs() {
        if (currentOnlineSongs.isNotEmpty()) showSongs(currentOnlineSongs)
        else renderSelection(selection.selectionEnabled, selection.selectedIds)
    }

    private fun renderSelection(enabled: Boolean, selected: Set<Long>) {
        if (_b == null) return
        applyViewState()
        b.onlineSelectCount.text = "已选 ${selected.size} 首"
        b.onlineSelectAll.text = if (currentTracks.isNotEmpty() && selected.size == currentTracks.size) "取消全选" else "全选"
        resultAdapter?.notifySelectionChanged()
    }

    private fun showCollections(list: List<OnlineCollection>, emptyHint: String = "暂无内容，可检查网络或数据源设置") {
        selection.exit()
        showResultArea()
        currentOnlineSongs = emptyList()
        currentTracks = emptyList()
        activeCollection = null
        currentCollections = list
        applyViewState()
        if (list.isEmpty()) {
            b.onlineList.adapter = null
            Ui.toast(requireContext(), emptyHint)
            return
        }
        val cards = list.map { c ->
            CardAdapter.CardItem(c.name, "${c.songCount} 首 · ${c.desc.ifBlank { c.source }}", coverUrl = c.pic)
        }
        b.onlineList.adapter = CardAdapter(cards, onClick = { i -> openCollection(list[i]) })
    }

    /** 幂等入库 pending:// 曲目，保留稳定 id、收藏与播放进度；播放服务按当前曲惰性解析并预热下一首。 */
    private fun showSongs(list: List<OnlineSong>) {
        // 歌曲列表始终以「轻触即播放」为默认态；选择态残留会把点击转为勾选，必须先退出。
        selection.exit()
        showResultArea()
        currentCollections = emptyList()
        currentOnlineSongs = list
        val pending = list.map { it.toTrack(PlaybackService.PENDING_SCHEME + it.key) }
        App.db.upsertTracks(pending)
        val tracks = pending.mapNotNull { App.db.findBySourceKey(it.sourceKey) }
        currentTracks = tracks
        if (tracks.isEmpty()) {
            b.onlineList.adapter = null
            resultAdapter = null
            Ui.toast(requireContext(), "未找到可播放曲目")
            renderSelection(selection.selectionEnabled, selection.selectedIds)
            return
        }
        b.onlineSection.text = "共 ${tracks.size} 首 · 点击播放 · 长按菜单"
        b.onlineSection.visibility = View.VISIBLE
        val ids = tracks.map { it.id }
        resultAdapter = TrackAdapter(tracks,
            onItemClick = { i -> playOnline(i, appendNext = false) },
            onMoreClick = { i ->
                Ui.trackMenu(requireContext(), tracks[i], b.onlineList.anchorAt(i),
                    contextIds = ids, onMultiSelect = { selection.enter(tracks[i].id) }) { paintChips() }
            },
            selection,
        )
        b.onlineList.adapter = resultAdapter
        renderSelection(selection.selectionEnabled, selection.selectedIds)
    }

    private fun playOnline(index: Int, appendNext: Boolean) {
        val track = currentTracks.getOrNull(index) ?: return
        val ids = currentTracks.map { it.id }
        if (appendNext) {
            PlaybackManager.appendToQueue(track.id)
            Ui.toast(requireContext(), "已加入播放队列：${track.displayTitle}")
        } else {
            PlaybackManager.playTrack(track.id, ids)
        }
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }
}

/** 后台数据源状态刷新（不影响 UI 线程）。 */
object SourceStatus {
    fun refresh(db: com.gusi.music.local.db.Database) {
        com.gusi.music.local.online.SourceUpdater.seedBuiltins(db)
    }
}
