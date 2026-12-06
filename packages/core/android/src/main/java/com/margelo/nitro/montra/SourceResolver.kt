package com.margelo.nitro.montra

import android.content.res.AssetFileDescriptor
import android.net.Uri
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import com.margelo.nitro.montra.MontraException.Companion.PERMISSION_DENIED
import com.margelo.nitro.montra.MontraException.Companion.SOURCE_NOT_FOUND
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_FORMAT
import java.io.File
import java.io.FileNotFoundException

// modifiedAt (ms since 1970, 0 if unknown) with uri and fileSize keys on-disk caches, so an edited source is not served stale.
class ResolvedSource(val uri: Uri, val fileSize: Long, val modifiedAt: Long, val mimeType: String?)

object SourceResolver {
  fun resolve(uri: String): ResolvedSource {
    val parsed = Uri.parse(uri)
    return when (parsed.scheme) {
      "file" -> resolveFile(parsed)
      "content" -> resolveContent(parsed)
      else -> throw MontraException(UNSUPPORTED_FORMAT, "unsupported uri scheme: $uri")
    }
  }

  private fun resolveFile(uri: Uri): ResolvedSource {
    // Uri.path is percent-decoded, which is what File needs.
    val file = File(uri.path ?: "")
    if (!file.isFile) throw MontraException(SOURCE_NOT_FOUND, "no file at ${file.path}")
    val ext = file.extension.lowercase()
    return ResolvedSource(uri, file.length(), file.lastModified(), MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext))
  }

  private fun resolveContent(uri: Uri): ResolvedSource {
    val resolver = Paths.context.contentResolver
    val size = try {
      resolver.openAssetFileDescriptor(uri, "r")?.use { it.length }
        ?: throw MontraException(SOURCE_NOT_FOUND, "no content at $uri")
    } catch (e: FileNotFoundException) {
      throw MontraException(SOURCE_NOT_FOUND, "no content at $uri", e)
    } catch (e: SecurityException) {
      throw MontraException(PERMISSION_DENIED, "no read permission for $uri", e)
    }
    val known = if (size == AssetFileDescriptor.UNKNOWN_LENGTH) 0L else size
    val modifiedAt = runCatching {
      resolver.query(uri, arrayOf(MediaStore.MediaColumns.DATE_MODIFIED), null, null, null)?.use {
        if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) * 1000 else 0L
      }
    }.getOrNull() ?: 0L
    return ResolvedSource(uri, known, modifiedAt, resolver.getType(uri))
  }
}
