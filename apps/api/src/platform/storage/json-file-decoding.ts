import type { z } from 'zod';

import { InvalidJsonTextError, type InvalidJsonTextReason, parseJsonText } from './json-text.js';
import { isStoredObject } from './stored-object.js';

export type JsonFileDamage = InvalidJsonTextReason | 'not_an_object' | 'schema_mismatch';

export type JsonFileDecoding<T> =
  | { readonly kind: 'damaged'; readonly damage: JsonFileDamage }
  | { readonly kind: 'decoded'; readonly content: Readonly<Record<string, unknown>>; readonly stored: T };

export function decodeJsonFile<T>(bytes: Uint8Array, storedSchema: z.ZodType<T>): JsonFileDecoding<T> {
  let content: unknown;
  try {
    content = parseJsonText(bytes);
  } catch (error) {
    if (error instanceof InvalidJsonTextError) return { kind: 'damaged', damage: error.reason };
    throw error;
  }
  if (!isStoredObject(content)) return { kind: 'damaged', damage: 'not_an_object' };

  const stored = storedSchema.safeParse(content);
  return stored.success
    ? { kind: 'decoded', content, stored: stored.data }
    : { kind: 'damaged', damage: 'schema_mismatch' };
}
