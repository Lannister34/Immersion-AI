import { WORLD_NOTES_PINNED_MAX_LENGTH, WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { z } from 'zod';

export const StoredWorldNotesCoverageSchema = z.object({
  last_message_hash: z.string(),
  message_count: z.number().int().nonnegative(),
});

export const StoredWorldNotesSchema = z.object({
  coverage: StoredWorldNotesCoverageSchema.nullable().default(null),
  enabled: z.boolean(),
  pinned: z.string().max(WORLD_NOTES_PINNED_MAX_LENGTH).default(''),
  previous: z
    .object({
      coverage: StoredWorldNotesCoverageSchema.nullable(),
      text: z.string().max(WORLD_NOTES_TEXT_MAX_LENGTH),
    })
    .nullable()
    .default(null),
  revision: z.number().int().nonnegative(),
  text: z.string().max(WORLD_NOTES_TEXT_MAX_LENGTH),
  updated_at: z.string().min(1).nullable().default(null),
  updated_by: z.enum(['model', 'user']).nullable().default(null),
});

export type StoredWorldNotes = z.input<typeof StoredWorldNotesSchema>;

export type StoredWorldNotesCoverage = z.infer<typeof StoredWorldNotesCoverageSchema>;
