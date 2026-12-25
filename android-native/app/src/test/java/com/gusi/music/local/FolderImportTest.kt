package com.gusi.music.local

import com.gusi.music.local.library.Importer
import com.gusi.music.local.library.Scanner
import com.gusi.music.local.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 文件夹导入范围与同名歌词关联的单测（纯 JVM，无设备依赖）。 */
class FolderImportTest {

    private val noTags: (String) -> Scanner.Tags = { Scanner.Tags("", "", "", 0) }

    @Test
    fun onlyAudioInsideSelectedFolderIsImported() {
        val entries = listOf(
            Importer.Entry("content://tree/folder/a.mp3", "", "a", "mp3", 100),
            Importer.Entry("content://tree/folder/sub/B.FLAC", "sub", "B", "flac", 200),
            Importer.Entry("content://tree/folder/notes.txt", "", "notes", "txt", 10),
            Importer.Entry("content://tree/folder/cover.jpg", "", "cover", "jpg", 10),
        )
        val (tracks, lyrics) = Importer.buildTracks(entries, "MyMusic", noTags)
        assertEquals(2, tracks.size)
        assertEquals(0, lyrics)
        assertEquals("a", tracks[0].title)
        assertEquals("MyMusic", tracks[0].folder)
        assertEquals("sub", tracks[1].folder)
        assertEquals(Track.SOURCE_IMPORTED, tracks[1].source)
        assertTrue(tracks.all { it.uri.startsWith("content://tree/folder/") })
    }

    @Test
    fun sidecarLyricsMatchSameDirectoryCaseInsensitively() {
        val entries = listOf(
            Importer.Entry("content://tree/folder/a.mp3", "", "Song", "mp3", 100),
            Importer.Entry("content://tree/folder/SONG.LRC", "", "song", "lrc", 20),
            Importer.Entry("content://tree/folder/sub/a.mp3", "sub", "Song", "mp3", 100),
        )
        val (tracks, lyrics) = Importer.buildTracks(entries, "MyMusic", noTags)
        assertEquals(2, tracks.size)
        assertEquals(1, lyrics)
        assertEquals("content://tree/folder/SONG.LRC", tracks[0].lyricsPath)
        assertNull("不同目录的歌曲不应串用歌词", tracks[1].lyricsPath)
    }

    @Test
    fun embeddedTagsTakePrecedenceOverFilename() {
        val entries = listOf(
            Importer.Entry("content://tree/folder/01 - 周杰伦 - 稻香.mp3", "", "01 - 周杰伦 - 稻香", "mp3", 100),
        )
        val (tracks, _) = Importer.buildTracks(entries, "MyMusic") {
            Scanner.Tags("稻香", "周杰伦", "魔杰座", 223000)
        }
        assertEquals("稻香", tracks[0].title)
        assertEquals("周杰伦", tracks[0].artist)
        assertEquals("魔杰座", tracks[0].album)
        assertEquals(223000L, tracks[0].durationMs)
    }
}
