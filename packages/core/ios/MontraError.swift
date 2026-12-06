import Foundation
import NitroModules

// Errors cross into JS as "montra/<CODE>: <message>"; the TS layer parses that into MontraError.
enum MontraCode: String {
  case sourceNotFound = "SOURCE_NOT_FOUND"
  case unsupportedFormat = "UNSUPPORTED_FORMAT"
  case permissionDenied = "PERMISSION_DENIED"
  case icloudDownloadFailed = "ICLOUD_DOWNLOAD_FAILED"
  case insufficientStorage = "INSUFFICIENT_STORAGE"
  case encoderFailed = "ENCODER_FAILED"
  case cancelled = "CANCELLED"
  case unsupportedOperation = "UNSUPPORTED_OPERATION"
  case unsupportedOutputFormat = "UNSUPPORTED_OUTPUT_FORMAT"
  case invalidArgument = "INVALID_ARGUMENT"
}

func montraError(_ code: MontraCode, _ message: String) -> Error {
  RuntimeError.error(withMessage: "montra/\(code.rawValue): \(message)")
}

// Keeps an error that already carries a montra code; wraps anything else (AVFoundation, Foundation) in `code`.
func montraError(orWrap error: Error, as code: MontraCode, _ context: String) -> Error {
  if case RuntimeError.error(let message) = error, message.hasPrefix("montra/") { return error }
  return montraError(code, "\(context): \(error.localizedDescription)")
}
