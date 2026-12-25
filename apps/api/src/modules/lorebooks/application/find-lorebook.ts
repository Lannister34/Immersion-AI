import type { LorebookDetailDto } from '@immersion/contracts/lorebooks';

import { toLorebookDetailDto } from './lorebook-dto.js';
import { LorebookUnreadableError } from './lorebook-errors.js';
import type { LorebookStore } from './lorebook-store.js';

export interface FindLorebookDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'read'>;
}

export async function findLorebook(
  id: string,
  { lorebookStore }: FindLorebookDependencies,
): Promise<LorebookDetailDto | null> {
  try {
    const record = await lorebookStore.read(id);
    return record ? toLorebookDetailDto(record) : null;
  } catch (error) {
    if (error instanceof LorebookUnreadableError) return null;
    throw error;
  }
}
