import { type LorebookListResponse, LorebookListResponseSchema } from '@immersion/contracts/lorebooks';

import { toLorebookSummaryDto } from './lorebook-dto.js';
import type { LorebookStore } from './lorebook-store.js';

export interface ListLorebooksDependencies {
  readonly lorebookStore: Pick<LorebookStore, 'list'>;
}

export async function listLorebooks({ lorebookStore }: ListLorebooksDependencies): Promise<LorebookListResponse> {
  const records = await lorebookStore.list();
  return LorebookListResponseSchema.parse({ items: records.map(toLorebookSummaryDto) });
}
