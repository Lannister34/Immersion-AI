import { z } from 'zod';

import { ImportFileCommandSchema } from '../fields/import-file.js';
import {
  LOREBOOK_ENTRY_CONTENT_MAX_LENGTH,
  LOREBOOK_ENTRY_ID_MAX_LENGTH,
  LOREBOOK_ENTRY_KEY_MAX_COUNT,
  LOREBOOK_ENTRY_KEY_MAX_LENGTH,
  LOREBOOK_ENTRY_MAX_COUNT,
  LOREBOOK_ENTRY_PRIORITY_MAX,
  LOREBOOK_ENTRY_PRIORITY_MIN,
  LOREBOOK_NAME_MAX_LENGTH,
} from '../fields/library-limits.js';
import { TagListSchema } from '../fields/tag-list.js';
import { createFileIdSchema } from '../file-ids/file-id-schema.js';

export const LorebookIdSchema = createFileIdSchema('Lorebook id');
export type LorebookId = z.infer<typeof LorebookIdSchema>;

export const LorebookSummaryDtoSchema = z.object({
  entryCount: z.number().int().nonnegative(),
  id: LorebookIdSchema,
  name: z.string().min(1),
  tags: z.array(z.string()),
  updatedAt: z.string().min(1),
});
export type LorebookSummaryDto = z.infer<typeof LorebookSummaryDtoSchema>;

export const LorebookListResponseSchema = z.object({
  items: z.array(LorebookSummaryDtoSchema),
});
export type LorebookListResponse = z.infer<typeof LorebookListResponseSchema>;

export const LorebookEntryIdSchema = z.string().min(1).max(LOREBOOK_ENTRY_ID_MAX_LENGTH);
export type LorebookEntryId = z.infer<typeof LorebookEntryIdSchema>;

export const LorebookEntryDtoSchema = z.object({
  content: z.string(),
  enabled: z.boolean(),
  id: LorebookEntryIdSchema,
  keys: z.array(z.string()),
  priority: z.number().int(),
});
export type LorebookEntryDto = z.infer<typeof LorebookEntryDtoSchema>;

export const LorebookDetailDtoSchema = z.object({
  createdAt: z.string().nullable(),
  entries: z.array(LorebookEntryDtoSchema),
  id: LorebookIdSchema,
  name: z.string().min(1),
  tags: z.array(z.string()),
  updatedAt: z.string().min(1),
});
export type LorebookDetailDto = z.infer<typeof LorebookDetailDtoSchema>;

export const LorebookDetailResponseSchema = z.object({
  lorebook: LorebookDetailDtoSchema,
});
export type LorebookDetailResponse = z.infer<typeof LorebookDetailResponseSchema>;

export const SaveLorebookEntryCommandSchema = z.object({
  content: z.string().max(LOREBOOK_ENTRY_CONTENT_MAX_LENGTH).default(''),
  enabled: z.boolean().default(true),
  id: LorebookEntryIdSchema.nullish(),
  keys: z
    .array(z.string().trim().min(1).max(LOREBOOK_ENTRY_KEY_MAX_LENGTH))
    .max(LOREBOOK_ENTRY_KEY_MAX_COUNT)
    .default([]),
  priority: z.number().int().min(LOREBOOK_ENTRY_PRIORITY_MIN).max(LOREBOOK_ENTRY_PRIORITY_MAX).default(0),
});
export type SaveLorebookEntryCommand = z.infer<typeof SaveLorebookEntryCommandSchema>;

export const SaveLorebookCommandSchema = z.object({
  entries: z.array(SaveLorebookEntryCommandSchema).max(LOREBOOK_ENTRY_MAX_COUNT).default([]),
  name: z.string().trim().min(1).max(LOREBOOK_NAME_MAX_LENGTH),
  tags: TagListSchema.default([]),
});
export type SaveLorebookCommand = z.infer<typeof SaveLorebookCommandSchema>;

export const ImportLorebookCommandSchema = ImportFileCommandSchema;
export type ImportLorebookCommand = z.infer<typeof ImportLorebookCommandSchema>;
