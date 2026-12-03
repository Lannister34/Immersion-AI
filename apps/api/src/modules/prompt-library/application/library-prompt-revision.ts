import { createHash } from 'node:crypto';

const REVISION_HEX_LENGTH = 16;

export function libraryPromptRevision(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, REVISION_HEX_LENGTH);
}
