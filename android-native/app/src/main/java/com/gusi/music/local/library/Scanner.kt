package com.gusi.music.local.library

import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import com.gusi.music.local.db.Database
import com.gusi.music.local.model.Track
import java.io.File

data class ScanResult(val inserted: Int, val updated: Int, val total: Int)

/** 只扫描设备本地音频，不发起任何网络请求。 */
object Scanner {

    const val DIR_IMPORTED = "audio"

    fun hasAudioPermission(context: Context): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= 33) {
            ManifestPermission.READ_MEDIA_AUDIO
        } else {
            ManifestPermission.READ_EXTERNAL_STORAGE
        }
        return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
    }

    fun audioPermission(): String =
        if (Build.VERSION.SDK_INT >= 33) ManifestPermission.READ_MEDIA_AUDIO
        else ManifestPermission.READ_EXTERNAL_STORAGE

    fun scan(context: Context, db: Database): ScanResult {
        val found = ArrayList<Track>()
        if (hasAudioPermission(context)) {
            found.addAll(queryMediaStore(context))
        }
        found.addAll(scanImported(context))
        val (inserted, updated) = db.upsertTracks(found)
        return ScanResult(inserted, updated, found.size)
    }

    fun queryMediaStore(context: Context): List<Track> {
        val out = ArrayList<Track>()
        val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        val proj = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DATA,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.RELATIVE_PATH,
            MediaStore.Audio.Media.BUCKET_DISPLAY_NAME,
        )
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND ${MediaStore.Audio.Media.DURATION} > 1000"
        try {
            context.contentResolver.query(collection, proj, selection, null, null)?.use { c ->
                val iId = c.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val iData = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DATA)
                val iTitle = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val iArtist = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val iAlbum = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val iDur = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val iSize = c.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
                val iRel = c.getColumnIndexOrThrow(MediaStore.Audio.Media.RELATIVE_PATH)
                val iBucket = c.getColumnIndexOrThrow(MediaStore.Audio.Media.BUCKET_DISPLAY_NAME)
                while (c.moveToNext()) {
                    val id = c.getLong(iId)
                    val data = c.getString(iData).orEmpty()
                    val uri = ContentUris.withAppendedId(collection, id).toString()
                    var title = c.getString(iTitle).orEmpty()
                    var artist = c.getString(iArtist).orEmpty()
                    var album = c.getString(iAlbum).orEmpty()
                    if (title.isBlank() || artist.isBlank() || album.isBlank()) {
                        val tags = readTags(context, uri)
                        if (title.isBlank()) title = tags.title
                        if (artist.isBlank()) artist = tags.artist
                        if (album.isBlank()) album = tags.album
                    }
                    val rel = c.getString(iRel).orEmpty()
                    val bucket = c.getString(iBucket).orEmpty()
                    out.add(
                        Track(
                            uri = uri,
                            title = title.ifBlank { data.substringAfterLast('/').substringBeforeLast('.') },
                            artist = artist.ifBlank { "未知歌手" },
                            album = album.ifBlank { "未知专辑" },
                            durationMs = c.getLong(iDur),
                            sizeBytes = c.getLong(iSize),
                            folder = rel.ifBlank { bucket.ifBlank { File(data).parentFile?.name.orEmpty() } },
                            lyricsPath = findSidecar(data),
                            source = Track.SOURCE_MEDIASTORE,
                        )
                    )
                }
            }
        } catch (_: SecurityException) {
            // 权限被撤销时返回已获得部分，绝不崩溃
        }
        return out
    }

    /** 导入到应用私有目录的文件：即使没有存储权限，也始终可离线播放。 */
    fun scanImported(context: Context): List<Track> {
        val dir = File(context.filesDir, DIR_IMPORTED)
        if (!dir.exists()) return emptyList()
        return dir.listFiles()?.filter { it.isFile && it.extension.lowercase() in AUDIO_EXT }?.mapNotNull { f ->
            val uri = Uri.fromFile(f).toString()
            val tags = readTags(context, uri)
            val base = f.nameWithoutExtension
            Track(
                uri = uri,
                title = tags.title.ifBlank { base.substringBefore(" - ") },
                artist = tags.artist.ifBlank { base.substringAfter(" - ", "未知歌手") },
                album = tags.album.ifBlank { "本地导入" },
                durationMs = tags.durationMs,
                sizeBytes = f.length(),
                folder = "本地导入",
                lyricsPath = findSidecar(f.absolutePath),
                source = Track.SOURCE_IMPORTED,
            )
        } ?: emptyList()
    }

    fun findSidecar(audioPath: String?): String? {
        if (audioPath.isNullOrBlank()) return null
        val file = File(audioPath)
        val parent = file.parentFile ?: return null
        val lrc = File(parent, file.nameWithoutExtension + ".lrc")
        return if (lrc.isFile) lrc.absolutePath else null
    }

    fun readTags(context: Context, uri: String): Tags {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, Uri.parse(uri))
            val title = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE).orEmpty()
            val artist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST).orEmpty()
            val album = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM).orEmpty()
            val dur = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            Tags(title, artist, album, dur)
        } catch (_: Exception) {
            Tags("", "", "", 0)
        } finally {
            runCatching { retriever.release() }
        }
    }

    data class Tags(val title: String, val artist: String, val album: String, val durationMs: Long)

    fun importedDir(context: Context): File = File(context.filesDir, DIR_IMPORTED).apply { mkdirs() }

    fun importedBytes(context: Context): Long =
        importedDir(context).listFiles()?.filter { it.isFile }?.sumOf { it.length() } ?: 0L

    fun usableExternalDir(context: Context): File =
        context.getExternalFilesDir(Environment.DIRECTORY_MUSIC) ?: context.filesDir

    private object ManifestPermission {
        const val READ_MEDIA_AUDIO = "android.permission.READ_MEDIA_AUDIO"
        const val READ_EXTERNAL_STORAGE = "android.permission.READ_EXTERNAL_STORAGE"
    }

    val AUDIO_EXT = setOf("mp3", "flac", "m4a", "aac", "ogg", "opus", "wav", "wma", "ape", "aiff")
}
