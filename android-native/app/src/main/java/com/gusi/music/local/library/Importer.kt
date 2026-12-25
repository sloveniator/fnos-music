package com.gusi.music.local.library

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track

/**
 * 按用户所选文件夹导入：通过系统文件夹选择器（SAF）取得目录 Uri，
 * 只递归扫描该目录及其子目录中的音频与同名 .lrc，绝不扫描全机 MediaStore。
 */
object Importer {

    data class FolderImportResult(val audioCount: Int, val lyricsCount: Int, val skipped: Int = 0)

    internal data class Entry(
        val uri: String,
        val relDir: String,
        val base: String,
        val ext: String,
        val size: Long,
    )

    fun importFolder(context: Context, db: Database, treeUri: Uri): FolderImportResult {
        val root = DocumentFile.fromTreeUri(context, treeUri)
            ?: return FolderImportResult(0, 0, 0)
        val entries = ArrayList<Entry>()
        collect(root, "", entries)
        val (tracks, lyricsCount) = buildTracks(entries, root.name.orEmpty()) { uri ->
            Scanner.readTags(context, uri)
        }
        db.upsertTracks(tracks)
        return FolderImportResult(tracks.size, lyricsCount, entries.size - tracks.size - lyricsCount)
    }

    /** 纯逻辑：将所选文件夹内的文件项转换为曲目，并关联同目录同名 .lrc。 */
    internal fun buildTracks(
        entries: List<Entry>,
        rootName: String,
        readTags: (String) -> Scanner.Tags,
    ): Pair<List<Track>, Int> {
        val lyricsByKey = HashMap<String, String>()
        entries.forEach { e ->
            if (e.ext == "lrc") lyricsByKey[lyricKey(e.relDir, e.base)] = e.uri
        }
        val tracks = entries.filter { it.ext in Scanner.AUDIO_EXT }.map { e ->
            val tags = readTags(e.uri)
            val folder = e.relDir.ifBlank { rootName }.ifBlank { "本地导入" }
            Track(
                uri = e.uri,
                title = tags.title.ifBlank { e.base.substringBefore(" - ") },
                artist = tags.artist.ifBlank { e.base.substringAfter(" - ", "未知歌手") },
                album = tags.album.ifBlank { folder },
                durationMs = tags.durationMs,
                sizeBytes = e.size,
                folder = folder,
                lyricsPath = lyricsByKey[lyricKey(e.relDir, e.base)],
                source = Track.SOURCE_IMPORTED,
            )
        }
        return tracks to tracks.count { it.lyricsPath != null }
    }

    private fun lyricKey(relDir: String, base: String): String = "$relDir|${base.lowercase()}"

    private fun collect(dir: DocumentFile, relDir: String, out: MutableList<Entry>, depth: Int = 0) {
        if (depth > 12 || out.size >= 5000) return
        for (f in dir.listFiles()) {
            if (f.isDirectory) {
                val name = f.name ?: continue
                val sub = if (relDir.isEmpty()) name else "$relDir/$name"
                collect(f, sub, out, depth + 1)
            } else if (f.isFile) {
                val name = f.name ?: continue
                val dot = name.lastIndexOf('.')
                if (dot <= 0) continue
                out.add(
                    Entry(
                        uri = f.uri.toString(),
                        relDir = relDir,
                        base = name.substring(0, dot),
                        ext = name.substring(dot + 1).lowercase(),
                        size = f.length(),
                    )
                )
            }
        }
    }
}
