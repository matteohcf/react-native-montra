import Foundation
import NitroModules

final class HybridExportSession: HybridExportSessionSpec, ExportJob {
  private let makeExporter: (@escaping (Double) -> Void) -> Exporter
  private let lock = NSLock()
  private var listener: ((Double) -> Void)?
  private var promise: Promise<ExportResult>?
  private var exporter: Exporter?
  private var cancelled = false
  private var finished = false
  private var current: Double = 0

  init(makeExporter: @escaping (@escaping (Double) -> Void) -> Exporter) {
    self.makeExporter = makeExporter
    super.init()
  }

  var progress: Double { lock.withLock { current } }

  func setProgressListener(listener: @escaping (Double) -> Void) throws {
    lock.withLock { self.listener = listener }
  }

  func start() throws -> Promise<ExportResult> {
    let promise: Promise<ExportResult> = try lock.withLock {
      guard self.promise == nil else { throw montraError(.unsupportedOperation, "start() was already called") }
      let promise = Promise<ExportResult>()
      self.promise = promise
      return promise
    }
    ExportQueue.shared.enqueue(self)
    return promise
  }

  func cancel() throws {
    let exporter: Exporter? = lock.withLock {
      cancelled = true
      return self.exporter
    }
    if ExportQueue.shared.remove(self) {
      finish(.failure(montraError(.cancelled, "export cancelled")))
    } else {
      exporter?.cancel()
    }
  }

  func run(completion: @escaping () -> Void) {
    let exporter = makeExporter { [weak self] in self?.report($0) }
    let cancelled: Bool = lock.withLock {
      self.exporter = exporter
      return self.cancelled
    }
    if cancelled {
      finish(.failure(montraError(.cancelled, "export cancelled")))
      completion()
      return
    }
    Task {
      do {
        let result = try await exporter.run()
        report(1, final: true)
        finish(.success(result))
      } catch {
        finish(.failure(error))
      }
      completion()
    }
  }

  // Never goes backwards, and 1 is reserved for success.
  private func report(_ value: Double, final: Bool = false) {
    let next = final ? 1 : min(value, 0.99)
    let listener: ((Double) -> Void)? = lock.withLock {
      guard next > current, !finished else { return nil }
      current = next
      return self.listener
    }
    listener?(next)
  }

  private func finish(_ result: Result<ExportResult, Error>) {
    let promise: Promise<ExportResult>? = lock.withLock {
      guard !finished else { return nil }
      finished = true
      return self.promise
    }
    switch result {
    case .success(let value): promise?.resolve(withResult: value)
    case .failure(let error): promise?.reject(withError: error)
    }
  }
}
