import type { LorebookDetailDto } from '@immersion/contracts/lorebooks';

import { toLorebookDetailDto } from './lorebook-dto.js';
import { LorebookNotFoundError } from './lorebook-errors.js';
import type { LorebookFields, LorebookStore } from './lorebook-store.js';

export interface UpdateLorebookDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'replace'>;
}

export interface CreateLorebookDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'create'>;
}

export async function updateLorebook(
  id: string,
  fields: LorebookFields,
  { lorebookStore }: UpdateLorebookDependencies,
): Promise<LorebookDetailDto> {
  const record = await lorebookStore.replace(id, fields);
  if (!record) {
    throw new LorebookNotFoundError(id);
  }
  return toLorebookDetailDto(record);
}

export async function createLorebook(
  fields: LorebookFields,
  { lorebookStore }: CreateLorebookDependencies,
): Promise<LorebookDetailDto> {
  return toLorebookDetailDto(await lorebookStore.create(fields));
}
