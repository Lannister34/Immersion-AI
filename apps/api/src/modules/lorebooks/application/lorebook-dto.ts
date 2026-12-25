import type { LorebookDetailDto, LorebookSummaryDto } from '@immersion/contracts/lorebooks';

import type { LorebookRecord } from './lorebook-store.js';

export function toLorebookSummaryDto(record: LorebookRecord): LorebookSummaryDto {
  return {
    entryCount: record.entries.length,
    id: record.id,
    name: record.name,
    tags: record.tags,
    updatedAt: record.updatedAt,
  };
}

export function toLorebookDetailDto(record: LorebookRecord): LorebookDetailDto {
  return {
    createdAt: record.createdAt,
    entries: record.entries,
    id: record.id,
    name: record.name,
    tags: record.tags,
    updatedAt: record.updatedAt,
  };
}
