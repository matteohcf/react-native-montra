package com.margelo.nitro.montra

import android.graphics.Matrix
import android.os.Build
import kotlin.math.roundToInt
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.audio.SpeedChangingAudioProcessor
import androidx.media3.common.audio.SpeedProvider
import androidx.media3.common.util.Size
import androidx.media3.effect.Crop
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.Presentation
import androidx.media3.effect.ScaleAndRotateTransformation
import androidx.media3.effect.SpeedChangeEffect
import androidx.media3.transformer.AudioEncoderSettings
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import androidx.media3.transformer.ExportResult as Media3ExportResult

// Re-encodes with the TS RenderPlan: output = flip(rotate(crop(upright source))), same order as model/geometry.ts.
class Transcoder(private val request: TranscodeRequest, onProgress: (Double) -> Unit) :
  TransformerExporter(request.uri, request.startMs, request.endMs, onProgress) {
  // Tried in order for an HDR source: devices differ in which of these they support. When tone-mapping
  // fails, keeping HDR is the next best output; an export with imperfect colours still beats a failed one.
  private val hdrModes = ArrayDeque(
    listOfNotNull(
      Composition.HDR_MODE_KEEP_HDR.takeIf { request.keepHDR },
      Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL,
      Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_MEDIACODEC.takeIf { Build.VERSION.SDK_INT >= 31 },
      Composition.HDR_MODE_KEEP_HDR.takeIf {
        !request.keepHDR && request.codec == VideoCodec.HEVC && EncoderSupport.current.hdrEncoding
      },
      Composition.HDR_MODE_EXPERIMENTAL_FORCE_INTERPRET_HDR_AS_SDR,
    ),
  )

  override val label = "transcode"

  override fun estimatedBytes(durationMs: Double) =
    (request.videoBitrate + AUDIO_BITRATE) * durationMs / speed / 8000

  private val speed = if (request.speed.isFinite() && request.speed > 0) request.speed.toFloat() else 1f

  override fun retryAfter(error: ExportException): Boolean {
    if (!source.isHDR || hdrModes.size < 2 || error.errorCode !in RETRYABLE) return false
    hdrModes.removeFirst()
    return true
  }

  override fun configure(builder: Transformer.Builder): Transformer.Builder {
    val settings = VideoEncoderSettings.Builder().setBitrate(request.videoBitrate.toInt()).build()
    val encoders = DefaultEncoderFactory.Builder(Paths.context)
      .setRequestedVideoEncoderSettings(settings)
      // Non-default audio settings force a re-encode; otherwise Media3 copies AAC at the source bitrate
      // and the size budget (video + 128 kbps audio) no longer holds.
      .setRequestedAudioEncoderSettings(AudioEncoderSettings.Builder().setBitrate(AUDIO_BITRATE.toInt()).build())
      .setEnableFallback(true)
      .build()
    val mime = if (request.codec == VideoCodec.HEVC) MimeTypes.VIDEO_H265 else MimeTypes.VIDEO_H264
    return builder.setEncoderFactory(encoders).setVideoMimeType(mime).setAudioMimeType(MimeTypes.AUDIO_AAC)
  }

  override fun composition(item: MediaItem): Composition {
    val edited = EditedMediaItem.Builder(item)
      .setRemoveAudio(request.muted)
      // A maximum: slower sources keep every frame. FrameDropEffect's default strategy keeps them all at 30 -> 24.
      // Frames are dropped before the speed change, so the cap is divided by it to hold on the output.
      .apply {
        if (request.maxFrameRate > 0) setFrameRate((request.maxFrameRate / speed).roundToInt().coerceAtLeast(1))
      }
      .setEffects(Effects(audioProcessors(), videoEffects()))
      .build()
    return Composition.Builder(EditedMediaItemSequence.Builder(edited).build())
      .setHdrMode(hdrModes.first())
      .build()
  }

  override fun isPassthrough(result: Media3ExportResult) = false

  // Sonic time-stretches, so the pitch is kept.
  private fun audioProcessors(): List<AudioProcessor> {
    val speedChange = SpeedChangingAudioProcessor(object : SpeedProvider {
      override fun getSpeed(timeUs: Long) = speed
      override fun getNextSpeedChangeTimeUs(timeUs: Long) = C.TIME_UNSET
    })
    return listOfNotNull(LowRateResampler(), speedChange.takeIf { speed != 1f })
  }

  // AAC at a phone-call rate (8 kHz AMR, AAC mono 8k) has 128 ms frames, and the encoder's last frame
  // stretched a 2 s clip to 2.3 s on a Galaxy S21. 44.1 kHz keeps the tail under 25 ms.
  private class LowRateResampler(private val sonic: SonicAudioProcessor = SonicAudioProcessor()) : AudioProcessor by sonic {
    override fun configure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
      val rate = if (inputAudioFormat.sampleRate < 32_000) 44_100 else SonicAudioProcessor.SAMPLE_RATE_NO_CHANGE
      sonic.setOutputSampleRateHz(rate)
      return sonic.configure(inputAudioFormat)
    }

    // Kotlin delegation skips Java default methods, and these must reach Sonic.
    override fun flush(streamMetadata: AudioProcessor.StreamMetadata) = sonic.flush(streamMetadata)
    override fun getDurationAfterProcessorApplied(durationUs: Long) = sonic.getDurationAfterProcessorApplied(durationUs)
  }

  private fun videoEffects(): List<Effect> {
    val w = source.uprightWidth.toFloat()
    val h = source.uprightHeight.toFloat()
    val x = request.cropX.toFloat()
    val y = request.cropY.toFloat()
    // Media3 effects work in normalized device coordinates: -1..1, y pointing up.
    val cw = request.cropWidth.toFloat()
    val ch = request.cropHeight.toFloat()
    val crop = if (request.straighten == 0.0) {
      Crop(2 * x / w - 1, 2 * (x + cw) / w - 1, 1 - 2 * (y + ch) / h, 1 - 2 * y / h)
    } else {
      // Rotate about the center in pixels (a non-square frame keeps its shape), then keep the crop.
      val matrix = Matrix().apply {
        setScale(w / 2, h / 2)
        postRotate(-request.straighten.toFloat())
        postTranslate(w / 2 - (x + cw / 2), (y + ch / 2) - h / 2)
        postScale(2 / cw, 2 / ch)
      }
      object : MatrixTransformation {
        override fun configure(inputWidth: Int, inputHeight: Int) = Size(cw.toInt(), ch.toInt())
        override fun getMatrix(presentationTimeUs: Long) = matrix
      }
    }
    // Media3 rotates counter-clockwise; the plan rotates clockwise.
    val rotate = ScaleAndRotateTransformation.Builder().setRotationDegrees((360 - request.rotation).toFloat() % 360).build()
    val flip = ScaleAndRotateTransformation.Builder()
      .setScale(if (request.flipH) -1f else 1f, if (request.flipV) -1f else 1f)
      .build()
    val size = Presentation.createForWidthAndHeight(
      request.width.toInt(), request.height.toInt(), Presentation.LAYOUT_STRETCH_TO_FIT,
    )
    val retime = if (speed == 1f) null else SpeedChangeEffect(speed)
    return listOfNotNull(retime, crop, rotate, flip, size, ColorAdjust.effect(request.colorMatrix))
  }

  private companion object {
    const val AUDIO_BITRATE = 128_000.0

    // Failures another HDR mode can avoid; IO, permission and muxer errors fail the same way every time.
    val RETRYABLE = setOf(
      ExportException.ERROR_CODE_DECODING_FAILED,
      ExportException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
      ExportException.ERROR_CODE_ENCODING_FAILED,
      ExportException.ERROR_CODE_ENCODING_FORMAT_UNSUPPORTED,
      ExportException.ERROR_CODE_VIDEO_FRAME_PROCESSING_FAILED,
    )
  }
}
