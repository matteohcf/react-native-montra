package com.margelo.nitro.montra

import java.io.File

// Owns <cache>/montra/{thumbs,exports} and <noBackupFilesDir>/montra/tmp: sizes, clearing and the limits set by cache.configure.
object CacheStore {
  @Volatile
  var current = CacheConfig(maxBytes = 100.0 * 1024 * 1024, maxAgeMs = 7.0 * 24 * 3600 * 1000, exportsMaxAgeMs = 0.0)
    private set

  // Thumbnail directories a running call reads or writes; eviction leaves them alone, so a call never loses the
  // files it is about to return.
  private val inUse = HashMap<String, Int>()

  // Leftovers of a crash or a killed app. Once per process: a JS reload must not delete a running export's file.
  private val tmpSwept = java.util.concurrent.atomic.AtomicBoolean(false)

  fun sweepTmpOnce() {
    if (!tmpSwept.compareAndSet(false, true)) return
    // Only what existed before this process started: an export may already be writing in tmp.
    val started = System.currentTimeMillis()
    Thread { files("tmp").filter { it.lastModified() < started }.forEach { it.delete() } }.start()
  }

  fun size(): CacheSize {
    val thumbs = bytes("thumbs")
    val exports = bytes("exports")
    val tmp = bytes("tmp")
    return CacheSize(thumbs.toDouble(), exports.toDouble(), tmp.toDouble(), (thumbs + exports + tmp).toDouble())
  }

  // Directories of running thumbnail calls are kept: their files are being written or about to be returned.
  fun clear(scope: CacheScope) {
    if (scope != CacheScope.EXPORTS) synchronized(inUse) { removeContents("thumbs", inUse.keys.toSet()) }
    if (scope != CacheScope.THUMBS) removeContents("exports", emptySet())
  }

  fun configure(config: CacheConfig) {
    current = config
    evictThumbs()
    sweepExports()
  }

  // Registers the directory before creating it, so an eviction running concurrently never sees it empty and idle.
  fun <T> using(directory: File, body: () -> T): T {
    val key = directory.canonicalPath
    synchronized(inUse) { inUse[key] = (inUse[key] ?: 0) + 1 }
    try {
      directory.mkdirs()
      return body()
    } finally {
      synchronized(inUse) {
        val left = inUse.getValue(key) - 1
        if (left == 0) inUse.remove(key) else inUse[key] = left
      }
    }
  }

  // Marks a cache hit as recently used.
  fun touch(file: File) {
    file.setLastModified(System.currentTimeMillis())
  }

  // Drops thumbnails unused for maxAgeMs, then the least recently used ones until the cache fits maxBytes.
  // Recency is the file's modification time, so there is no index file that could drift or corrupt.
  // Holds the lock throughout: a call starting meanwhile waits in using(), so its directory is never evicted.
  fun evictThumbs() = synchronized(inUse) {
    val limits = current
    val busy = inUse.keys.toSet()
    val cutoff = System.currentTimeMillis() - limits.maxAgeMs.toLong()
    val all = files("thumbs").map { Triple(it, it.length(), it.lastModified()) }
    var total = all.sumOf { it.second }
    val candidates = all.filter { it.first.parentFile?.canonicalPath !in busy }.sortedBy { it.third }
    for ((file, size, modified) in candidates) {
      if (modified >= cutoff && total <= limits.maxBytes) break
      if (file.delete()) total -= size
    }
    File(Paths.root, "thumbs").listFiles()?.forEach {
      if (it.isDirectory && it.canonicalPath !in busy && it.list()?.isEmpty() == true) it.delete()
    }
  }

  fun sweepExports() {
    val maxAge = current.exportsMaxAgeMs
    if (maxAge <= 0) return
    val cutoff = System.currentTimeMillis() - maxAge.toLong()
    files("exports").filter { it.lastModified() < cutoff }.forEach { it.delete() }
  }

  fun files(name: String): List<File> = Paths.location(name).walkTopDown().filter { it.isFile }.toList()

  private fun bytes(name: String): Long = files(name).sumOf { it.length() }

  private fun removeContents(name: String, busy: Set<String>) {
    File(Paths.root, name).listFiles()?.filter { it.canonicalPath !in busy }?.forEach { it.deleteRecursively() }
  }
}
