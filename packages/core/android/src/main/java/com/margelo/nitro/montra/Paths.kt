package com.margelo.nitro.montra

import android.content.Context
import android.os.StatFs
import com.margelo.nitro.NitroModules
import java.io.File

object Paths {
  val context: Context
    get() = NitroModules.applicationContext ?: error("React context not initialized")

  val root: File
    get() = File(context.cacheDir, "montra")

  // In-progress files live outside the cache: Android clears app caches by itself when storage runs low.
  fun location(name: String): File =
    if (name == "tmp") File(context.noBackupFilesDir, "montra/tmp") else File(root, name)

  fun directory(name: String): File = location(name).apply { mkdirs() }

  fun ensureFreeSpace(bytes: Long) {
    val available = StatFs(root.apply { mkdirs() }.path).availableBytes
    if (available < bytes) {
      throw MontraException(MontraException.INSUFFICIENT_STORAGE, "need $bytes bytes, $available available")
    }
  }
}
