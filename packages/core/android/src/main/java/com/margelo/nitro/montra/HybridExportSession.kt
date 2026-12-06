package com.margelo.nitro.montra

import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@DoNotStrip
class HybridExportSession(private val makeExporter: ((Double) -> Unit) -> Exporter) :
  HybridExportSessionSpec(),
  ExportJob {
  private val lock = Any()
  private var listener: ((Double) -> Unit)? = null
  private var promise: Promise<ExportResult>? = null
  private var exporter: Exporter? = null
  private var cancelled = false
  private var finished = false
  private var current = 0.0

  override val progress: Double
    get() = synchronized(lock) { current }

  override fun setProgressListener(listener: (progress: Double) -> Unit) {
    synchronized(lock) { this.listener = listener }
  }

  override fun start(): Promise<ExportResult> {
    val promise = synchronized(lock) {
      if (promise != null) throw MontraException("UNSUPPORTED_OPERATION", "start() was already called")
      Promise<ExportResult>().also { promise = it }
    }
    ExportQueue.enqueue(this)
    return promise
  }

  override fun cancel() {
    val exporter = synchronized(lock) {
      cancelled = true
      exporter
    }
    if (ExportQueue.remove(this)) fail(MontraException("CANCELLED", "export cancelled")) else exporter?.cancel()
  }

  override fun run(completion: () -> Unit) {
    val exporter = makeExporter { report(it) }
    val cancelled = synchronized(lock) {
      this.exporter = exporter
      cancelled
    }
    if (cancelled) {
      fail(MontraException("CANCELLED", "export cancelled"))
      completion()
      return
    }
    scope.launch {
      try {
        val result = exporter.run()
        report(1.0, final = true)
        val promise = finish() ?: return@launch
        promise.resolve(result)
      } catch (e: Throwable) {
        fail(e)
      } finally {
        completion()
      }
    }
  }

  // Never goes backwards, and 1 is reserved for success.
  private fun report(value: Double, final: Boolean = false) {
    val next = if (final) 1.0 else minOf(value, 0.99)
    val listener = synchronized(lock) {
      if (next <= current || finished) return
      current = next
      listener
    }
    listener?.invoke(next)
  }

  private fun fail(error: Throwable) {
    finish()?.reject(error)
  }

  private fun finish(): Promise<ExportResult>? = synchronized(lock) {
    if (finished) return null
    finished = true
    promise
  }

  private companion object {
    val scope = CoroutineScope(Dispatchers.IO)
  }
}
