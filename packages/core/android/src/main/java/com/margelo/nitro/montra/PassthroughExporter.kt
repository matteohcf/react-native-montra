package com.margelo.nitro.montra

import androidx.media3.common.MediaItem
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.ExportResult as Media3ExportResult

class PassthroughExporter(private val request: PassthroughRequest, onProgress: (Double) -> Unit) :
  TransformerExporter(request.uri, request.startMs, request.endMs, onProgress) {
  override val label = "passthrough export"

  override fun estimatedBytes(durationMs: Double) = source.fileSize * durationMs / maxOf(source.durationMs, 1.0)

  // Keeps a cut that is not on a keyframe lossless: copy from the previous keyframe, hide it with an edit list.
  override fun configure(builder: Transformer.Builder): Transformer.Builder =
    builder.experimentalSetMp4EditListTrimEnabled(editListTrim)

  private var editListTrim = true

  // Media3 must re-encode some tracks (non-square pixels) and refuses an edit list trim on those.
  override fun retryAfter(error: ExportException): Boolean {
    if (!editListTrim || error.errorCode != ExportException.ERROR_CODE_FAILED_RUNTIME_CHECK) return false
    editListTrim = false
    return true
  }

  override fun composition(item: MediaItem): Composition {
    val edited = EditedMediaItem.Builder(item).setRemoveAudio(request.muted).build()
    return Composition.Builder(EditedMediaItemSequence.Builder(edited).build()).build()
  }

  // Media3 silently falls back to re-encoding when it cannot transmux; report what really happened.
  override fun isPassthrough(result: Media3ExportResult) = result.videoEncoderName == null
}
