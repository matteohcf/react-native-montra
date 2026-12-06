package com.margelo.nitro.montra

import android.os.Handler
import android.os.HandlerThread

interface ExportJob {
  fun run(completion: () -> Unit)
}

// Exports run one at a time: two concurrent hardware encodes are slower than two in a row and can fail on
// older devices.
object ExportQueue {
  private val pending = ArrayDeque<ExportJob>()
  private var running = false

  // Media3 Transformer must be created and driven from one Looper thread.
  val handler: Handler by lazy { Handler(HandlerThread("montra-export").apply { start() }.looper) }

  fun enqueue(job: ExportJob) {
    synchronized(this) { pending.addLast(job) }
    next()
  }

  // True when the job was still waiting and is now dropped; false when it is running or finished.
  fun remove(job: ExportJob): Boolean = synchronized(this) { pending.remove(job) }

  private fun next() {
    val job = synchronized(this) {
      if (running || pending.isEmpty()) return
      running = true
      pending.removeFirst()
    }
    job.run {
      synchronized(this) { running = false }
      next()
    }
  }
}
