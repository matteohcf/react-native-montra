const MONTRA_ERROR_CODES = [
  'SOURCE_NOT_FOUND',
  'UNSUPPORTED_FORMAT',
  'PERMISSION_DENIED',
  'ICLOUD_DOWNLOAD_FAILED',
  'INSUFFICIENT_STORAGE',
  'ENCODER_FAILED',
  'CANCELLED',
  'INVALID_PROJECT',
  'INVALID_ARGUMENT',
  'UNSUPPORTED_OUTPUT_FORMAT',
  'UNSUPPORTED_OPERATION',
  'BACKGROUND_INTERRUPTED',
  'FILE_TOO_LARGE',
  'UNKNOWN',
] as const;

export type MontraErrorCode = (typeof MONTRA_ERROR_CODES)[number];

export class MontraError extends Error {
  readonly code: MontraErrorCode;
  readonly nativeMessage?: string;

  constructor(code: MontraErrorCode, message: string, nativeMessage?: string) {
    super(message);
    this.name = 'MontraError';
    this.code = code;
    this.nativeMessage = nativeMessage;
  }
}

// Native layers reject with "montra/<CODE>: <message>"; Nitro may prefix it with its own text.
const NATIVE_PATTERN = /montra\/([A-Z_]+): ?([\s\S]*)/;

export function fromNative(error: unknown): MontraError {
  if (error instanceof MontraError) return error;
  const raw = error instanceof Error ? error.message : String(error);
  const match = NATIVE_PATTERN.exec(raw);
  const code = match?.[1] as MontraErrorCode | undefined;
  if (match && code && (MONTRA_ERROR_CODES as readonly string[]).includes(code)) {
    return new MontraError(code, match[2] ?? '', raw);
  }
  return new MontraError('UNKNOWN', raw, raw);
}
