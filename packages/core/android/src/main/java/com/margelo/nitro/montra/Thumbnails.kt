package com.margelo.nitro.montra

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.effect.Presentation
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.inspector.frame.FrameExtractor
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_FORMAT
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

object Thumbnails {
  private const val FRAME_TIMEOUT_S = 30L
  private const val MAX_TOLERANCE_MS = 1000.0

  class Request(val timesMs: DoubleArray, val maxSize: Int, val exact: Boolean)

  fun generate(uri: String, request: Request, onThumbnail: ((Thumbnail) -> Unit)?): Array<Thumbnail> {
    val source = SourceResolver.resolve(uri)
    val directory = File(Paths.root, "thumbs/${cacheKey(uri, source)}")
    return CacheStore.using(directory) {
      // Pure cache hits add nothing, so they skip the walk over the whole cache.
      generate(uri, source, directory, request, onThumbnail).also { results ->
        if (results.any { !it.cached }) CacheStore.evictThumbs()
      }
    }
  }

  private fun generate(
    uri: String,
    source: ResolvedSource,
    directory: File,
    request: Request,
    onThumbnail: ((Thumbnail) -> Unit)?,
  ): Array<Thumbnail> {
    val suffix = if (request.exact) "x" else "f"
    val cachedFiles = directory.list()?.toList() ?: emptyList()

    val results = HashMap<Long, Thumbnail>()
    val missing = ArrayList<Long>()
    for (time in request.timesMs.map { it.roundToLong() }.distinct()) {
      // File name: <requestedMs>_<maxSize>_<f|x>_<actualMs>.jpg. The actual time is only known after decoding.
      val prefix = "${time}_${request.maxSize}_${suffix}_"
      val cached = cachedFiles.firstOrNull { it.startsWith(prefix) && it.endsWith(".jpg") }?.let { cachedThumbnail(File(directory, it), time, prefix) }
      if (cached != null) {
        results[time] = cached
        onThumbnail?.invoke(cached)
      } else {
        missing.add(time)
      }
    }
    if (missing.isNotEmpty()) {
      results.putAll(decode(uri, source, missing.sorted(), request, directory, suffix, onThumbnail))
    }
    return request.timesMs.map { results[it.roundToLong()] }.filterNotNull().toTypedArray()
  }

  private fun decode(
    uri: String,
    source: ResolvedSource,
    timesMs: List<Long>,
    request: Request,
    directory: File,
    suffix: String,
    onThumbnail: ((Thumbnail) -> Unit)?,
  ): Map<Long, Thumbnail> {
    val info = Probe.run(uri)
    ensureDecoder(source)
    val frameMs = 1000.0 / (if (info.fps > 0) info.fps else 30.0)
    val lastFrameMs = max(0L, (info.durationMs - frameMs).toLong())
    // Scale on the GPU before read-back: reading full-size frames dominates the cost otherwise.
    val scale = minOf(1.0, request.maxSize / max(info.uprightWidth, info.uprightHeight))
    val width = max(2, (info.uprightWidth * scale).roundToInt())
    val height = max(2, (info.uprightHeight * scale).roundToInt())

    // A keyframe within half the spacing of the requested times stands in for the exact frame: no decode from the
    // previous keyframe, and the strip stays evenly spread. The spacing is the whole request's, not its cache misses',
    // and capped, since cached frames serve later, denser requests. A lone time keeps a one-frame tolerance, as on iOS.
    val requested = request.timesMs.map { it.roundToLong() }.distinct().sorted()
    val spacingMs = requested.zipWithNext { a, b -> b - a }.minOrNull()?.toDouble() ?: (2 * frameMs)
    val toleranceUs = if (request.exact) 0L else (minOf(spacingMs / 2, MAX_TOLERANCE_MS) * 1000).toLong()
    val extractor = FrameExtractor.Builder(Paths.context, MediaItem.fromUri(source.uri))
      .setSeekParameters(SeekParameters(toleranceUs, toleranceUs))
      .setMediaCodecSelector(sizedSelector(info.width.toInt(), info.height.toInt(), 1000.0 / frameMs))
      .setEffects(listOf(Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT)))
      .build()
    val results = HashMap<Long, Thumbnail>()
    try {
      // Requests that clamp to the same last frame share one decode.
      for ((clamped, requested) in timesMs.groupBy { minOf(it, lastFrameMs) }) {
        val frame = try {
          extractor.getFrame(clamped).get(FRAME_TIMEOUT_S, TimeUnit.SECONDS)
        } catch (e: ExecutionException) {
          throw MontraException(UNSUPPORTED_FORMAT, "cannot decode frame at $clamped ms: ${e.cause?.message}", e)
        } catch (e: TimeoutException) {
          throw MontraException(UNSUPPORTED_FORMAT, "no frame at $clamped ms after $FRAME_TIMEOUT_S s", e)
        }
        for (requestedMs in requested) {
          val file = File(directory, "${requestedMs}_${request.maxSize}_${suffix}_${frame.presentationTimeMs}.jpg")
          writeJpeg(frame.bitmap, file, if (request.exact) 90 else 80)
          val thumbnail = Thumbnail(
            requestedTimeMs = requestedMs.toDouble(),
            actualTimeMs = frame.presentationTimeMs.toDouble(),
            uri = Uri.fromFile(file).toString(),
            width = frame.bitmap.width.toDouble(),
            height = frame.bitmap.height.toDouble(),
            cached = false,
          )
          results[requestedMs] = thumbnail
          onThumbnail?.invoke(thumbnail)
        }
      }
    } finally {
      extractor.close()
    }
    return results
  }

  // FrameExtractor prefers software decoders and won't fall back: on phones the software HEVC one tops out below 8K,
  // so drop decoders that can't take the stream's size and rate, keeping the order otherwise.
  private fun sizedSelector(width: Int, height: Int, fps: Double) = MediaCodecSelector { mime, secure, tunneling ->
    val all = MediaCodecSelector.PREFER_SOFTWARE.getDecoderInfos(mime, secure, tunneling)
    if (!mime.startsWith("video/")) all
    else all.filter { it.isVideoSizeAndRateSupportedV21(width, height, fps) }.ifEmpty { all }
  }

  // FrameExtractor never completes when no decoder supports the stream (e.g. 10-bit HEVC on most emulators).
  private fun ensureDecoder(source: ResolvedSource) {
    val extractor = MediaExtractor()
    val format = try {
      extractor.setDataSource(Paths.context, source.uri, null)
      (0 until extractor.trackCount).map { extractor.getTrackFormat(it) }
        .firstOrNull { it.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
    } catch (e: Exception) {
      null
    } finally {
      extractor.release()
    } ?: return
    // Only HEVC needs checking: 10-bit streams are what phones lack decoders for. Old decoders misreport the sizes
    // and H.264 profiles they handle, so asking about anything else turns away files they decode fine.
    if (format.getString(MediaFormat.KEY_MIME) != MediaFormat.MIMETYPE_VIDEO_HEVC) return
    // Levels are often reported above what decoders claim yet play fine; the profile tells 10-bit from 8-bit.
    // Old decoders accept only landscape sizes in whole macroblocks, yet decode portrait and odd sizes.
    val profile = if (format.containsKey(MediaFormat.KEY_PROFILE)) format.getInteger(MediaFormat.KEY_PROFILE) else -1
    val (long, short) = listOf(MediaFormat.KEY_WIDTH, MediaFormat.KEY_HEIGHT)
      .map { (format.getInteger(it) + 15) / 16 * 16 }.sortedDescending()
    fun query(profile: Int) = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_HEVC, long, short)
      .apply { if (profile >= 0) setInteger(MediaFormat.KEY_PROFILE, profile) }
    // HDR10 and HDR10+ streams are Main 10 to a decoder; many list only Main 10 and still decode them.
    val candidates = listOf(query(profile)) + when (profile) {
      MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10,
      MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10Plus ->
        listOf(query(MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10))
      else -> emptyList()
    }
    val codecs = MediaCodecList(MediaCodecList.REGULAR_CODECS)
    if (candidates.all { codecs.findDecoderForFormat(it) == null }) {
      throw MontraException(UNSUPPORTED_FORMAT, "no decoder for ${format.getString(MediaFormat.KEY_MIME)} on this device")
    }
  }

  private fun cachedThumbnail(file: File, requested: Long, prefix: String): Thumbnail? {
    val actual = file.nameWithoutExtension.removePrefix(prefix).toLongOrNull() ?: return null
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    if (bounds.outWidth <= 0) return null
    CacheStore.touch(file)
    return Thumbnail(
      requestedTimeMs = requested.toDouble(),
      actualTimeMs = actual.toDouble(),
      uri = Uri.fromFile(file).toString(),
      width = bounds.outWidth.toDouble(),
      height = bounds.outHeight.toDouble(),
      cached = true,
    )
  }

  // Write then rename, so a crash mid-write never leaves a truncated file that later reads as cached.
  // Unique per writer: two calls for the same frame may decode it concurrently.
  private fun writeJpeg(bitmap: Bitmap, file: File, quality: Int) {
    val partial = File("${file.path}.${UUID.randomUUID()}.part")
    try {
      // Android may purge the app cache directory at any time when storage runs low.
      file.parentFile?.mkdirs()
      partial.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, quality, it) }
      // Another writer may have finished the same frame first; its file is identical.
      if (!partial.renameTo(file) && !file.isFile) {
        throw MontraException("INSUFFICIENT_STORAGE", "cannot write ${file.name}")
      }
    } catch (e: java.io.IOException) {
      throw MontraException("INSUFFICIENT_STORAGE", "cannot write ${file.name}: ${e.message}", e)
    } finally {
      partial.delete()
    }
  }

  private fun cacheKey(uri: String, source: ResolvedSource): String =
    MessageDigest.getInstance("SHA-1")
      .digest("$uri|${source.modifiedAt}|${source.fileSize}".toByteArray())
      .joinToString("") { "%02x".format(it) }
}
