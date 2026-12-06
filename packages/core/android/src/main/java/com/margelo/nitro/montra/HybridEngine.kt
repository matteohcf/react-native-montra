package com.margelo.nitro.montra

import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers

@DoNotStrip
class HybridEngine : HybridEngineSpec() {
  private val io = CoroutineScope(Dispatchers.IO)

  init {
    CacheStore.sweepTmpOnce()
  }

  override val version: String
    get() = "0.0.0"

  override val cacheDirectory: String
    get() = Paths.root.path

  // allowNetwork is iOS-only (iCloud); content:// providers fetch on their own.
  override fun probe(uri: String, allowNetwork: Boolean): Promise<MediaInfo> =
    Promise.async(io) { Probe.run(uri) }

  override fun thumbnails(
    uri: String,
    timesMs: DoubleArray,
    maxSize: Double,
    onThumbnail: (thumbnail: Thumbnail) -> Unit,
  ): Promise<Array<Thumbnail>> =
    Promise.async(io) { Thumbnails.generate(uri, Thumbnails.Request(timesMs, maxSize.toInt(), exact = false), onThumbnail) }

  override fun frameAt(uri: String, timeMs: Double, maxSize: Double): Promise<Thumbnail> =
    Promise.async(io) {
      Thumbnails.generate(uri, Thumbnails.Request(doubleArrayOf(timeMs), maxSize.toInt(), exact = true), null).firstOrNull()
        ?: throw MontraException(MontraException.UNSUPPORTED_FORMAT, "no frame at $timeMs ms")
    }

  override fun createPassthroughSession(request: PassthroughRequest): HybridExportSessionSpec =
    HybridExportSession { PassthroughExporter(request, it) }

  override fun createTranscodeSession(request: TranscodeRequest): HybridExportSessionSpec =
    HybridExportSession { Transcoder(request, it) }

  override fun processImage(request: ImageRequest): Promise<ImageResult> =
    Promise.async(io) { ImageProcessor.run(request) }

  override fun capabilities(): Capabilities = EncoderSupport.current

  override fun cacheSize(): Promise<CacheSize> = Promise.async(io) { CacheStore.size() }

  override fun clearCache(scope: CacheScope): Promise<Unit> = Promise.async(io) { CacheStore.clear(scope) }

  override fun removeFile(uri: String): Promise<Unit> = Promise.async(io) {
    val file = java.io.File(android.net.Uri.parse(uri).path ?: uri).canonicalFile
    if (!file.path.startsWith(Paths.root.canonicalPath + java.io.File.separator))
      throw MontraException(MontraException.INVALID_ARGUMENT, "only files inside the Montra cache can be removed")
    file.delete()
  }

  override fun configureCache(config: CacheConfig): Promise<Unit> = Promise.async(io) { CacheStore.configure(config) }
}
