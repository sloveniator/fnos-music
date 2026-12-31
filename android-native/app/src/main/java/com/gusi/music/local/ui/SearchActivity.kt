package com.gusi.music.local.ui

import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import com.gusi.music.local.App
import com.gusi.music.local.databinding.ActivitySearchBinding
import com.gusi.music.local.playback.PlaybackManager

class SearchActivity : AppCompatActivity() {

    private lateinit var b: ActivitySearchBinding
    private var results = emptyList<com.gusi.music.local.model.Track>()

    override fun onCreate(savedInstanceState: Bundle?) {
        Skin.apply(this)
        super.onCreate(savedInstanceState)
        Fullscreen.apply(this)
        b = ActivitySearchBinding.inflate(layoutInflater)
        setContentView(b.root)
        Motion.pageEnter(b.root)
        b.searchBack.setOnClickListener { finish() }
        b.searchList.layoutManager = LinearLayoutManager(this)
        b.searchInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = search(s.toString())
            override fun afterTextChanged(s: Editable?) {}
        })
        search("")
    }

    private fun search(q: String) {
        results = App.db.search(q)
        b.searchList.adapter = TrackAdapter(results, { i ->
            PlaybackManager.playTrack(results[i].id, results.map { x -> x.id })
        }, { i -> Ui.trackMenu(this, results[i], b.searchList.anchorAt(i)) { search(q) } })
    }
}
