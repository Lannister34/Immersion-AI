import type { LorebookDetailDto } from '@immersion/contracts/lorebooks';

import { toLorebookDetailDto } from './lorebook-dto.js';
import { LorebookNotFoundError } from './lorebook-errors.js';
import type { LorebookStore } from './lorebook-store.js';

export interface GetLorebookDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'read'>;
}

export async function getLorebook(id: string, { lorebookStore }: GetLorebookDependencies): Promise<LorebookDetailDto> {
  const record = await lorebookStore.read(id);
  if (!record) {
    throw new LorebookNotFoundError(id);
  }
  return toLorebookDetailDto(record);
}
