import path from 'node:path';

import { nonBlankText } from './non-blank-text.js';

export function storedDocumentName(id: string, storedName: unknown): string {
  return nonBlankText(storedName) ?? path.basename(id, path.extname(id));
}
