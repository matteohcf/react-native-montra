package com.margelo.nitro.montra

import android.graphics.BitmapFactory
import androidx.exifinterface.media.ExifInterface
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_FORMAT

object ImageSource {
  fun probe(uri: String, source: ResolvedSource): MediaInfo {
    val resolver = Paths.context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    runCatching { resolver.openInputStream(source.uri)?.use { BitmapFactory.decodeStream(it, null, bounds) } }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw MontraException(UNSUPPORTED_FORMAT, "cannot read image")
    val rotation = rotation(orientation(source))
    val swap = rotation == 90 || rotation == 270
    return MediaInfo(
      uri = uri,
      kind = MediaKind.IMAGE,
      durationMs = 0.0,
      width = bounds.outWidth.toDouble(),
      height = bounds.outHeight.toDouble(),
      uprightWidth = (if (swap) bounds.outHeight else bounds.outWidth).toDouble(),
      uprightHeight = (if (swap) bounds.outWidth else bounds.outHeight).toDouble(),
      rotation = rotation.toDouble(),
      fps = 0.0,
      videoCodec = "",
      hasAudio = false,
      isHDR = false,
      fileSize = source.fileSize.toDouble(),
      mimeType = source.mimeType ?: bounds.outMimeType ?: "image/jpeg",
    )
  }

  // Unreadable EXIF means no orientation; the pixels themselves decoded fine.
  fun orientation(source: ResolvedSource): Int = runCatching {
    Paths.context.contentResolver.openInputStream(source.uri)?.use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }
  }.getOrNull() ?: ExifInterface.ORIENTATION_NORMAL

  // Clockwise rotation when an orientation is read as rotate-then-mirror (Montra's order): 2→0, 4→180, 5→90, 7→270.
  // ExifInterface.rotationDegrees reads mirrors as mirror-then-rotate, which gives 270 for 5 and 90 for 7.
  fun rotation(orientation: Int): Int = when (orientation) {
    3, 4 -> 180
    5, 6 -> 90
    7, 8 -> 270
    else -> 0
  }
}
