package com.margelo.nitro.montra

import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.net.Uri
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.os.Build
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.inspector.MetadataRetriever
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_FORMAT
import java.util.concurrent.TimeUnit
import java.nio.ByteBuffer
import kotlin.math.roundToInt
import kotlin.math.roundToLong

object Probe {
  fun run(uri: String): MediaInfo {
    val source = SourceResolver.resolve(uri)
    if (source.mimeType?.startsWith("image/") == true) return ImageSource.probe(uri, source)
    val context = Paths.context
    val extractor = MediaExtractor()
    val retriever = MediaMetadataRetriever()
    try {
      try {
        extractor.setDataSource(context, source.uri, null)
        retriever.setDataSource(context, source.uri)
      } catch (e: Exception) {
        throw MontraException(UNSUPPORTED_FORMAT, "cannot read media: ${e.message}", e)
      }
      val videoIndex = (0 until extractor.trackCount).firstOrNull { mimeOf(extractor, it).startsWith("video/") }
        ?: throw MontraException(UNSUPPORTED_FORMAT, "no video track")
      val audioIndex = (0 until extractor.trackCount).firstOrNull { mimeOf(extractor, it).startsWith("audio/") }
      audioIndex?.let { ensureAudioDecoder(extractor.getTrackFormat(it)) }
      val hasAudio = audioIndex != null
      val format = extractor.getTrackFormat(videoIndex)
      ensureVideoDecoder(format)

      val containerUs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
        ?.times(1000) ?: format.longOrNull(MediaFormat.KEY_DURATION) ?: 0L
      // The video track can end before the container (longer audio); check the video's own end.
      val (prerollUs, videoEndUs, tailFps) =
        ensureSamplesReadable(extractor, videoIndex, format, format.longOrNull(MediaFormat.KEY_DURATION) ?: containerUs)
      // Some retrievers (API 35) count the hidden preroll in the duration too: drop it when the frames end before.
      val legacy = if (Build.VERSION.SDK_INT < 30) media3Facts(source.uri) else null
      val durationUs = legacy?.durationUs
        ?: if (prerollUs > 0 && containerUs - prerollUs >= videoEndUs - 100_000L) containerUs - prerollUs else containerUs

      // Report display size like iOS: anamorphic video (non-square pixels) shows wider than it is stored.
      val sar = format.intOrNull("sar-width")?.toDouble()?.div(format.intOrNull("sar-height") ?: 0)
        ?.takeIf { it.isFinite() && it > 0 } ?: 1.0
      val width = (format.getInteger(MediaFormat.KEY_WIDTH) * sar).roundToInt()
      val height = format.getInteger(MediaFormat.KEY_HEIGHT)
      val rotation = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull()
        ?.let { ((it % 360) + 360) % 360 } ?: 0
      val swap = rotation == 90 || rotation == 270

      return MediaInfo(
        uri = uri,
        kind = MediaKind.VIDEO,
        durationMs = (durationUs / 1000.0).roundToLong().toDouble(),
        width = width.toDouble(),
        height = height.toDouble(),
        uprightWidth = (if (swap) height else width).toDouble(),
        uprightHeight = (if (swap) width else height).toDouble(),
        rotation = rotation.toDouble(),
        fps = frameRate(format, retriever, durationUs).takeIf { it > 0 } ?: tailFps,
        videoCodec = codecName(format.getString(MediaFormat.KEY_MIME) ?: ""),
        hasAudio = hasAudio || legacy?.hasAudio == true,
        isHDR = isHDR(format) || legacy?.isHDR == true,
        fileSize = source.fileSize.toDouble(),
        mimeType = source.mimeType ?: "video/mp4",
      )
    } catch (e: MontraException) {
      throw e
    } catch (e: Exception) {
      throw MontraException(UNSUPPORTED_FORMAT, "cannot read media: ${e.message}", e)
    } finally {
      extractor.release()
      retriever.release()
    }
  }

  // A file whose index is intact but whose media data is cut off (a partial download) opens fine.
  // Reading the compressed samples from the last keyframe to the end, without decoding, catches it cheaply.
  // Returns the preroll an edit list hides (0 when the extractor shows none) and where the last frame ends.
  private fun ensureSamplesReadable(
    extractor: MediaExtractor,
    track: Int,
    format: MediaFormat,
    durationUs: Long,
  ): Triple<Long, Long, Double> {
    extractor.selectTrack(track)
    // An edit list that hides a preroll (Media3's passthrough trim) gives its samples negative times on API <= 35,
    // while the track duration still counts them.
    extractor.seekTo(0L, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
    val firstSampleUs = minOf(0L, extractor.sampleTime.takeIf { it != -1L } ?: 0L)
    extractor.seekTo(maxOf(0L, durationUs - 500_000L + firstSampleUs), MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
    var buffer = ByteBuffer.allocate(initialBufferSize(format))
    var lastSampleUs = -1L
    var tailFirstUs = Long.MAX_VALUE
    var tailSamples = 0
    while (true) {
      val needed = if (Build.VERSION.SDK_INT >= 28) extractor.sampleSize else -1L
      if (needed > buffer.capacity()) buffer = ByteBuffer.allocate(needed.toInt())
      val size = try {
        extractor.readSampleData(buffer, 0)
      } catch (e: Exception) {
        -1
      }
      if (size < 0) break
      // Samples come in decode order; with B-frames the last one read is not the latest shown.
      lastSampleUs = maxOf(lastSampleUs, extractor.sampleTime)
      tailFirstUs = minOf(tailFirstUs, extractor.sampleTime)
      tailSamples++
      extractor.advance()
    }
    // A reader whose data runs out early just stops, so also require the samples to reach the end.
    val frameUs = (1_000_000.0 / frameRateOrDefault(format)).toLong()
    if (lastSampleUs < 0 || lastSampleUs - firstSampleUs + frameUs < durationUs - 100_000L) {
      throw MontraException(
        UNSUPPORTED_FORMAT,
        "media data is truncated or corrupt (last sample at ${lastSampleUs / 1000} ms of ${durationUs / 1000} ms)",
      )
    }
    // WebM stores no frame rate; the spacing of the samples just read gives it.
    val tailFps = if (tailSamples > 1 && lastSampleUs > tailFirstUs) (tailSamples - 1) * 1e6 / (lastSampleUs - tailFirstUs) else 0.0
    return Triple(-firstSampleUs, lastSampleUs + frameUs, tailFps)
  }

  private class Facts(val durationUs: Long?, val hasAudio: Boolean, val isHDR: Boolean)

  // Android 10 and older extractors ignore MP4 edit lists (so a passthrough trim reads longer than it plays), and
  // Android 7 also misses HDR color info and PCM, ALAC, Opus and AC-3 tracks. Media3's own extractors read all of it.
  private fun media3Facts(uri: Uri): Facts? = runCatching {
    MetadataRetriever.Builder(Paths.context, MediaItem.fromUri(uri)).build().use { retriever ->
      val groups = retriever.retrieveTrackGroups().get(10, TimeUnit.SECONDS)
      val formats = (0 until groups.length).flatMap { g -> (0 until groups[g].length).map { groups[g].getFormat(it) } }
      val video = formats.firstOrNull { MimeTypes.isVideo(it.sampleMimeType) }
      Facts(
        durationUs = retriever.retrieveDurationUs().get(10, TimeUnit.SECONDS).takeIf { it != C.TIME_UNSET && it > 0 },
        hasAudio = formats.any { MimeTypes.isAudio(it.sampleMimeType) },
        isHDR = video?.colorInfo?.colorTransfer.let { it == C.COLOR_TRANSFER_HLG || it == C.COLOR_TRANSFER_ST2084 },
      )
    }
  }.getOrNull()

  // By MIME only: size limits differ per decoder and are handled where frames are decoded.
  // Without a decoder (ProRes) the extractor may also leave the size out, which would fail later with no hint.
  private fun ensureVideoDecoder(format: MediaFormat) {
    val mime = format.getString(MediaFormat.KEY_MIME) ?: ""
    // Dolby Vision plays through its HEVC/AVC base layer when no DV decoder exists.
    val decodable = mime == MimeTypes.VIDEO_DOLBY_VISION ||
      MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { info ->
        !info.isEncoder && info.supportedTypes.any { it.equals(mime, ignoreCase = true) }
      }
    if (!decodable || !format.containsKey(MediaFormat.KEY_WIDTH) || !format.containsKey(MediaFormat.KEY_HEIGHT)) {
      val name = if (mime == "video/unknown") "an unknown video codec" else mime
      throw MontraException(UNSUPPORTED_FORMAT, "no decoder for $name on this device")
    }
    if (mime == MediaFormat.MIMETYPE_VIDEO_AVC) avcProfileWithoutDecoder(format)?.let {
      throw MontraException(UNSUPPORTED_FORMAT, "no decoder for h264 $it on this device")
    }
  }

  // Phone decoders read 8-bit 4:2:0 H.264; the 10-bit, 4:2:2 and 4:4:4 profiles fail at the first frame,
  // after the clip is already in the editor. The profile is the byte after the SPS NAL header in csd-0.
  private fun avcProfileWithoutDecoder(format: MediaFormat): String? {
    val sps = format.getByteBuffer("csd-0") ?: return null
    val bytes = ByteArray(sps.remaining()).also { sps.duplicate().get(it) }
    val header = (0 until bytes.size - 1).firstOrNull { (bytes[it].toInt() and 0x1f) == 7 && (it == 0 || bytes[it - 1].toInt() == 1) }
      ?: return null
    val (name, profile) = when (bytes[header + 1].toInt() and 0xff) {
      110 -> "High 10" to MediaCodecInfo.CodecProfileLevel.AVCProfileHigh10
      122 -> "High 4:2:2" to MediaCodecInfo.CodecProfileLevel.AVCProfileHigh422
      44, 244 -> "High 4:4:4" to MediaCodecInfo.CodecProfileLevel.AVCProfileHigh444
      else -> return null
    }
    val listed = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { info ->
      !info.isEncoder && info.supportedTypes.any { it.equals(MediaFormat.MIMETYPE_VIDEO_AVC, ignoreCase = true) } &&
        info.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC).profileLevels.any { it.profile == profile }
    }
    return if (listed) null else name
  }

  // Media3 decodes audio with the platform codecs only. Audio none of them reads (ALAC, AC-3 on most phones)
  // would otherwise fail at export, after the user has edited the clip. By MIME, like video: declared sample
  // rates stop at 48 kHz on many phones, yet the decoder reads 96 kHz.
  private fun ensureAudioDecoder(format: MediaFormat) {
    val mime = format.getString(MediaFormat.KEY_MIME) ?: ""
    val decodable = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { info ->
      !info.isEncoder && info.supportedTypes.any { it.equals(mime, ignoreCase = true) }
    }
    if (!decodable) {
      throw MontraException(UNSUPPORTED_FORMAT, "no decoder for $mime on this device")
    }
  }

  // Keyframes of 4K/8K camera video exceed any small fixed buffer; below API 28 the extractor cannot report
  // sample sizes, so fall back to an uncompressed frame, which no compressed sample exceeds.
  private fun initialBufferSize(format: MediaFormat): Int {
    if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
      val declared = format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
      if (declared > 0) return declared
    }
    if (Build.VERSION.SDK_INT >= 28) return 1024 * 1024
    return format.getInteger(MediaFormat.KEY_WIDTH) * format.getInteger(MediaFormat.KEY_HEIGHT) * 3 / 2 + 65_536
  }

  private fun frameRateOrDefault(format: MediaFormat): Double {
    if (!format.containsKey(MediaFormat.KEY_FRAME_RATE)) return 30.0
    val fps = runCatching { format.getInteger(MediaFormat.KEY_FRAME_RATE).toDouble() }
      .recoverCatching { format.getFloat(MediaFormat.KEY_FRAME_RATE).toDouble() }
      .getOrDefault(30.0)
    return if (fps > 0) fps else 30.0
  }

  private fun frameRate(format: MediaFormat, retriever: MediaMetadataRetriever, durationUs: Long): Double {
    if (format.containsKey(MediaFormat.KEY_FRAME_RATE)) {
      runCatching { return format.getInteger(MediaFormat.KEY_FRAME_RATE).toDouble() }
      runCatching { return format.getFloat(MediaFormat.KEY_FRAME_RATE).toDouble() }
    }
    if (Build.VERSION.SDK_INT >= 28 && durationUs > 0) {
      val frames = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT)?.toDoubleOrNull()
      if (frames != null) return frames / (durationUs / 1_000_000.0)
    }
    return 0.0
  }

  private fun codecName(mime: String): String = when (mime) {
    MediaFormat.MIMETYPE_VIDEO_AVC -> "h264"
    MediaFormat.MIMETYPE_VIDEO_HEVC -> "hevc"
    MediaFormat.MIMETYPE_VIDEO_VP9 -> "vp9"
    MediaFormat.MIMETYPE_VIDEO_AV1 -> "av1"
    MediaFormat.MIMETYPE_VIDEO_MPEG4 -> "mpeg4"
    MediaFormat.MIMETYPE_VIDEO_H263 -> "h263"
    else -> mime.removePrefix("video/")
  }

  private fun isHDR(format: MediaFormat): Boolean {
    if (!format.containsKey(MediaFormat.KEY_COLOR_TRANSFER)) return false
    val transfer = format.getInteger(MediaFormat.KEY_COLOR_TRANSFER)
    return transfer == MediaFormat.COLOR_TRANSFER_HLG || transfer == MediaFormat.COLOR_TRANSFER_ST2084
  }

  private fun mimeOf(extractor: MediaExtractor, index: Int): String =
    extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME) ?: ""

  private fun MediaFormat.longOrNull(key: String): Long? = if (containsKey(key)) getLong(key) else null
  private fun MediaFormat.intOrNull(key: String): Int? = if (containsKey(key)) getInteger(key) else null
}
