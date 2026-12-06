import { WORLD_NOTES_PINNED_MAX_LENGTH, WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { z } from 'zod';

export const StoredWorldNotesCoverageSchema = z.object({
  last_message_hash: z.string(),
  message_count: z.number().int().nonnegative(),
});

export const StoredWorldNotesChronicleSchema = z
  .object({ from: z.number().int().nonnegative(), to: z.number().int().nonnegative() })
  .refine(({ from, to }) => from <= to)
  .nullable();

const StoredWorldNotesAuthorSchema = z.enum(['model', 'user']);

export const StoredWorldNotesTextSchema = z.string().max(WORLD_NOTES_TEXT_MAX_LENGTH);

export const StoredWorldNotesSnapshotSchema = z.object({
  anchor: StoredWorldNotesCoverageSchema.nullable(),
  chronicle: z.unknown().optional(),
  coverage: StoredWorldNotesCoverageSchema.nullable(),
  text: z.string().min(1),
  updated_at: z.string().min(1).nullable().default(null),
  updated_by: StoredWorldNotesAuthorSchema.nullable().default(null),
});

export const StoredWorldNotesHistorySchema = z.object({
  snapshots: z.array(z.unknown()),
  texts: z.record(z.string(), z.unknown()),
});

export const StoredWorldNotesPreviousSchema = z.object({
  coverage: StoredWorldNotesCoverageSchema.nullable(),
  text: StoredWorldNotesTextSchema,
});

export const StoredWorldNotesSchema = z.object({
  anchor: StoredWorldNotesCoverageSchema.nullable().optional(),
  chronicle: z.unknown().optional(),
  coverage: StoredWorldNotesCoverageSchema.nullable().default(null),
  enabled: z.boolean(),
  history: z.unknown().optional(),
  pinned: z.string().max(WORLD_NOTES_PINNED_MAX_LENGTH).default(''),
  previous: z.unknown().optional(),
  revision: z.number().int().nonnegative(),
  text: StoredWorldNotesTextSchema,
  updated_at: z.string().min(1).nullable().default(null),
  updated_by: StoredWorldNotesAuthorSchema.nullable().default(null),
});

export type StoredWorldNotes = z.input<typeof StoredWorldNotesSchema>;

export type StoredWorldNotesChronicle = z.infer<typeof StoredWorldNotesChronicleSchema>;

export type StoredWorldNotesCoverage = z.infer<typeof StoredWorldNotesCoverageSchema>;

export type StoredWorldNotesHistory = z.infer<typeof StoredWorldNotesHistorySchema>;

export type StoredWorldNotesSnapshot = z.input<typeof StoredWorldNotesSnapshotSchema>;
