import { JSON_FILE_INDENT, jsonFileText } from './json-file-text.js';

export const BOUNDED_JSON_FILE_MAX_DEPTH = 64;
export const BOUNDED_JSON_FILE_MAX_MEGABYTES = 30;
export const BOUNDED_JSON_FILE_MAX_BYTES = BOUNDED_JSON_FILE_MAX_MEGABYTES * 1024 * 1024;

export type JsonFileOverrun = 'too_deep' | 'too_large';

export type BoundedJsonFileText =
  | { readonly kind: 'overrun'; readonly overrun: JsonFileOverrun }
  | { readonly kind: 'text'; readonly text: string };

function findOverrunBeforeWriting(payload: unknown): JsonFileOverrun | null {
  let indentationBytes = 0;

  function visit(value: unknown, depth: number): JsonFileOverrun | null {
    if (typeof value !== 'object' || value === null) return null;
    if (depth > BOUNDED_JSON_FILE_MAX_DEPTH) return 'too_deep';

    for (const child of Object.values(value)) {
      indentationBytes += depth * JSON_FILE_INDENT;
      if (indentationBytes > BOUNDED_JSON_FILE_MAX_BYTES) return 'too_large';
      const overrun = visit(child, depth + 1);
      if (overrun) return overrun;
    }
    return null;
  }

  return visit(payload, 1);
}

export function boundedJsonFileText(payload: unknown): BoundedJsonFileText {
  const overrun = findOverrunBeforeWriting(payload);
  if (overrun) return { kind: 'overrun', overrun };

  const text = jsonFileText(payload);
  return Buffer.byteLength(text, 'utf8') > BOUNDED_JSON_FILE_MAX_BYTES
    ? { kind: 'overrun', overrun: 'too_large' }
    : { kind: 'text', text };
}
