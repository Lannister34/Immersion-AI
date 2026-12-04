export const UTF8_BYTE_ORDER_MARK = Uint8Array.of(0xef, 0xbb, 0xbf);

export const MISHA_IN_CP1251 = Uint8Array.of(0xcc, 0xe8, 0xf8, 0xe0);

export function textBytes(...parts: readonly (string | Uint8Array)[]): Uint8Array {
  const encoder = new TextEncoder();

  return Uint8Array.from(parts.flatMap((part) => [...(typeof part === 'string' ? encoder.encode(part) : part)]));
}
