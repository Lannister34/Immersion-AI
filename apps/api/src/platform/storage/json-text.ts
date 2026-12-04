export type InvalidJsonTextReason = 'invalid_utf8' | 'invalid_json';

export interface InvalidJsonTextErrorOptions {
  readonly cause: unknown;
}

export class InvalidJsonTextError extends Error {
  constructor(
    readonly reason: InvalidJsonTextReason,
    options: InvalidJsonTextErrorOptions,
  ) {
    super(
      reason === 'invalid_utf8' ? 'The JSON text is not valid UTF-8.' : 'The JSON text does not parse as JSON.',
      options,
    );
    this.name = 'InvalidJsonTextError';
  }
}

const BYTE_ORDER_MARK = [0xef, 0xbb, 0xbf] as const;

function withoutByteOrderMark(bytes: Uint8Array): Uint8Array {
  const [first, second, third] = BYTE_ORDER_MARK;

  return bytes[0] === first && bytes[1] === second && bytes[2] === third
    ? bytes.subarray(BYTE_ORDER_MARK.length)
    : bytes;
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    throw new InvalidJsonTextError('invalid_utf8', { cause: error });
  }
}

export function parseJsonText(bytes: Uint8Array): unknown {
  const text = decodeUtf8(withoutByteOrderMark(bytes));

  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new InvalidJsonTextError('invalid_json', { cause: error });
  }
}
