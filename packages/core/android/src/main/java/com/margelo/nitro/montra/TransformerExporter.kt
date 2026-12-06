package com.margelo.nitro.montra

import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.transformer.Composition
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import com.margelo.nitro.montra.MontraException.Companion.CANCELLED
import com.margelo.nitro.montra.MontraException.Companion.ENCODER_FAILED
import com.margelo.nitro.montra.MontraException.Companion.INSUFFICIENT_STORAGE
import com.margelo.nitro.montra.MontraException.Companion.PERMISSION_DENIED
import com.margelo.nitro.montra.MontraException.Companion.SOURCE_NOT_FOUND
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_FORMAT
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import androidx.media3.transformer.ExportResult as Media3ExportResult

interface Exporter {
  suspend fun run(): ExportResult
  fun cancel()
}

// Drives one Media3 Transformer export: Looper threading, progress, cancel, error mapping and temp files.
// Subclasses only describe what to export.
abstract class TransformerExporter(
  private val uri: String,
  private val startMs: Double,
  private val endMs: Double,
  private val onProgress: (Double) -> Unit,
) : Exporter {
  private val handler = ExportQueue.handler
  @Volatile private var done = CompletableDeferred<Media3ExportResult>()

  @Volatile private var cancelled = false

  // Touched only on the export Looper thread.
  private var transformer: Transformer? = null

  protected abstract val label: String

  // The probed source, set before any other hook runs.
  protected lateinit var source: MediaInfo

  protected abstract fun estimatedBytes(durationMs: Double): Double

  protected abstract fun configure(builder: Transformer.Builder): Transformer.Builder

  protected abstract fun composition(item: MediaItem): Composition

  protected abstract fun isPassthrough(result: Media3ExportResult): Boolean

  // Returning true restarts the export from scratch after the subclass changed its configuration.
  protected open fun retryAfter(error: ExportException): Boolean = false

  override fun cancel() {
    cancelled = true
    handler.post {
      transformer?.cancel()
      transformer = null
      done.completeExceptionally(MontraException(CANCELLED, "export cancelled"))
    }
  }

  override suspend fun run(): ExportResult =
    try {
      runUnwrapped()
    } catch (e: MontraException) {
      throw e
    } catch (e: Exception) {
      throw MontraException(ENCODER_FAILED, "$label failed: ${e.message}", e)
    }

  // Probing here, not only in TS, keeps the truncation check even when the caller supplies MediaInfo.
  private suspend fun runUnwrapped(): ExportResult {
    source = Probe.run(uri)
    val start = startMs.toLong()
    val end = minOf(endMs, source.durationMs).toLong()
    Paths.ensureFreeSpace((estimatedBytes((end - start).toDouble()) * 2).toLong())

    val name = "${UUID.randomUUID()}.mp4"
    val partial = File(Paths.directory("tmp"), name)
    try {
      val media3Result = export(start, end, partial)
      val output = File(Paths.directory("exports"), name)
      if (!partial.renameTo(output)) throw MontraException(INSUFFICIENT_STORAGE, "cannot move export into place")
      return try {
        val result = Probe.run(Uri.fromFile(output).toString())
        ExportResult(
          uri = result.uri,
          durationMs = result.durationMs,
          width = result.uprightWidth,
          height = result.uprightHeight,
          fileSize = result.fileSize,
          passthrough = isPassthrough(media3Result),
          hdr = result.isHDR,
        )
      } catch (e: Exception) {
        output.delete()
        throw e
      }
    } finally {
      partial.delete()
    }
  }

  private suspend fun export(startMs: Long, endMs: Long, partial: File): Media3ExportResult {
    while (true) {
      val done = CompletableDeferred<Media3ExportResult>().also { this.done = it }
      if (cancelled) throw MontraException(CANCELLED, "export cancelled")
      handler.post { start(startMs, endMs, partial, done) }
      try {
        return done.await()
      } catch (e: MontraException) {
        if (cancelled) throw MontraException(CANCELLED, "export cancelled")
        val cause = e.cause as? ExportException ?: throw e
        if (!retryAfter(cause)) throw e
        partial.delete()
      }
    }
  }

  private fun start(startMs: Long, endMs: Long, partial: File, done: CompletableDeferred<Media3ExportResult>) {
    if (cancelled) {
      done.completeExceptionally(MontraException(CANCELLED, "export cancelled"))
      return
    }
    // Runs on the export Looper: an exception escaping here would kill the process and leave run() waiting.
    try {
      val clipping = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs).setEndPositionMs(endMs).build()
      val item = MediaItem.Builder().setUri(Uri.parse(uri)).setClippingConfiguration(clipping).build()
      val transformer = configure(Transformer.Builder(Paths.context).setLooper(handler.looper))
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: Media3ExportResult) {
            this@TransformerExporter.transformer = null
            done.complete(exportResult)
          }

          override fun onError(composition: Composition, exportResult: Media3ExportResult, exception: ExportException) {
            this@TransformerExporter.transformer = null
            done.completeExceptionally(mapError(exception))
          }
        })
        .build()
      this.transformer = transformer
      transformer.start(composition(item), partial.path)
      pollProgress()
    } catch (e: Exception) {
      transformer = null
      done.completeExceptionally(MontraException(ENCODER_FAILED, "cannot start $label: ${e.message}", e))
    }
  }

  private fun pollProgress() {
    val holder = ProgressHolder()
    handler.postDelayed(object : Runnable {
      override fun run() {
        val transformer = transformer ?: return
        if (transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) onProgress(holder.progress / 100.0)
        handler.postDelayed(this, 100)
      }
    }, 100)
  }

  private fun mapError(e: ExportException): MontraException = when (e.errorCode) {
    ExportException.ERROR_CODE_IO_FILE_NOT_FOUND -> MontraException(SOURCE_NOT_FOUND, "source disappeared", e)
    ExportException.ERROR_CODE_IO_NO_PERMISSION -> MontraException(PERMISSION_DENIED, "no read permission", e)
    ExportException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
    ExportException.ERROR_CODE_DECODING_FAILED,
    -> MontraException(UNSUPPORTED_FORMAT, "cannot decode media: ${e.errorCodeName}", e)
    else -> MontraException(ENCODER_FAILED, "$label failed: ${e.errorCodeName}", e)
  }
}
