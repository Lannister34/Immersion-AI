import { z } from 'zod';

import { createFileIdSchema } from '../file-ids/file-id-schema.js';

export const LIBRARY_PROMPT_NAME_MAX_LENGTH = 200;
export const LIBRARY_PROMPT_TEXT_MAX_LENGTH = 20_000;

export const LibraryPromptIdSchema = createFileIdSchema('Library prompt id');
export type LibraryPromptId = z.infer<typeof LibraryPromptIdSchema>;

export const LibraryPromptRevisionSchema = z.string().regex(/^[0-9a-f]{16}$/u);
export type LibraryPromptRevision = z.infer<typeof LibraryPromptRevisionSchema>;

export const LibraryPromptNameSchema = z.string().trim().min(1).max(LIBRARY_PROMPT_NAME_MAX_LENGTH);
export type LibraryPromptName = z.infer<typeof LibraryPromptNameSchema>;

export const LibraryPromptTextSchema = z
  .string()
  .max(LIBRARY_PROMPT_TEXT_MAX_LENGTH)
  .refine((text) => text.trim().length > 0, { message: 'Library prompt text must not be blank.' });
export type LibraryPromptText = z.infer<typeof LibraryPromptTextSchema>;

export const LibraryPromptSummaryDtoSchema = z.object({
  builtIn: z.boolean(),
  id: LibraryPromptIdSchema,
  name: z.string().min(1),
  keepWorldNotes: z.boolean(),
  preview: z.string(),
  revision: LibraryPromptRevisionSchema,
  updatedAt: z.string().min(1).nullable(),
});
export type LibraryPromptSummaryDto = z.infer<typeof LibraryPromptSummaryDtoSchema>;

export const LibraryPromptListResponseSchema = z.object({
  items: z.array(LibraryPromptSummaryDtoSchema),
});
export type LibraryPromptListResponse = z.infer<typeof LibraryPromptListResponseSchema>;

export const LibraryPromptDetailDtoSchema = z.object({
  builtIn: z.boolean(),
  createdAt: z.string().min(1).nullable(),
  id: LibraryPromptIdSchema,
  keepWorldNotes: z.boolean(),
  name: z.string().min(1),
  revision: LibraryPromptRevisionSchema,
  text: z.string().max(LIBRARY_PROMPT_TEXT_MAX_LENGTH),
  updatedAt: z.string().min(1).nullable(),
});
export type LibraryPromptDetailDto = z.infer<typeof LibraryPromptDetailDtoSchema>;

export const LibraryPromptDetailResponseSchema = z.object({
  prompt: LibraryPromptDetailDtoSchema,
});
export type LibraryPromptDetailResponse = z.infer<typeof LibraryPromptDetailResponseSchema>;

export const CreateLibraryPromptCommandSchema = z.object({
  keepWorldNotes: z.boolean().default(false),
  name: LibraryPromptNameSchema,
  text: LibraryPromptTextSchema,
});
export type CreateLibraryPromptCommand = z.infer<typeof CreateLibraryPromptCommandSchema>;

export const UpdateLibraryPromptCommandSchema = z.object({
  expectedRevision: LibraryPromptRevisionSchema,
  keepWorldNotes: z.boolean().optional(),
  name: LibraryPromptNameSchema.optional(),
  text: LibraryPromptTextSchema,
});
export type UpdateLibraryPromptCommand = z.infer<typeof UpdateLibraryPromptCommandSchema>;
