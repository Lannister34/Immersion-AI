import type { ImportLorebookCommand, LorebookDetailDto } from '@immersion/contracts/lorebooks';

import { toLorebookDetailDto } from './lorebook-dto.js';
import type { LorebookStore } from './lorebook-store.js';

export interface ImportLorebookDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'importFile'>;
}

export async function importLorebook(
  { contentBase64, fileName }: ImportLorebookCommand,
  { lorebookStore }: ImportLorebookDependencies,
): Promise<LorebookDetailDto> {
  return toLorebookDetailDto(await lorebookStore.importFile({ bytes: Buffer.from(contentBase64, 'base64'), fileName }));
}
