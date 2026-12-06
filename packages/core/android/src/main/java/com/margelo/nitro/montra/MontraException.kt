package com.margelo.nitro.montra

// Errors cross into JS as "montra/<CODE>: <message>"; the TS layer parses that into MontraError.
class MontraException(code: String, message: String, cause: Throwable? = null) :
  Exception("montra/$code: $message", cause) {
  companion object {
    const val SOURCE_NOT_FOUND = "SOURCE_NOT_FOUND"
    const val UNSUPPORTED_FORMAT = "UNSUPPORTED_FORMAT"
    const val PERMISSION_DENIED = "PERMISSION_DENIED"
    const val UNSUPPORTED_OPERATION = "UNSUPPORTED_OPERATION"
    const val UNSUPPORTED_OUTPUT_FORMAT = "UNSUPPORTED_OUTPUT_FORMAT"
    const val CANCELLED = "CANCELLED"
    const val ENCODER_FAILED = "ENCODER_FAILED"
    const val INSUFFICIENT_STORAGE = "INSUFFICIENT_STORAGE"
    const val INVALID_ARGUMENT = "INVALID_ARGUMENT"
  }
}
