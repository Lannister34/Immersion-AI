import { LorebookNotFoundError } from './lorebook-errors.js';
import type { LorebookStore } from './lorebook-store.js';

export interface DeleteLorebookDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'delete'>;
}

export async function deleteLorebook(id: string, { lorebookStore }: DeleteLorebookDependencies): Promise<void> {
  const removed = await lorebookStore.delete(id);
  if (!removed) {
    throw new LorebookNotFoundError(id);
  }
}
