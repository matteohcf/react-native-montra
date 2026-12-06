import Foundation

protocol ExportJob: AnyObject {
  func run(completion: @escaping () -> Void)
}

// Exports run one at a time: two concurrent hardware encodes are slower than two in a row and can fail on
// older devices.
final class ExportQueue {
  static let shared = ExportQueue()

  private let lock = NSLock()
  private var pending: [ExportJob] = []
  private var running = false

  func enqueue(_ job: ExportJob) {
    lock.withLock { pending.append(job) }
    next()
  }

  // True when the job was still waiting and is now dropped; false when it is running or finished.
  func remove(_ job: ExportJob) -> Bool {
    lock.withLock {
      guard let index = pending.firstIndex(where: { $0 === job }) else { return false }
      pending.remove(at: index)
      return true
    }
  }

  private func next() {
    let job: ExportJob? = lock.withLock {
      guard !running, !pending.isEmpty else { return nil }
      running = true
      return pending.removeFirst()
    }
    job?.run { [weak self] in
      self?.lock.withLock { self?.running = false }
      self?.next()
    }
  }
}
