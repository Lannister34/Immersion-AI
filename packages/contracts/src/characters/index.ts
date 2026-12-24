import { z } from 'zod';

import { base64LengthFor } from '../fields/base64-length.js';
import { CHARACTER_FIELD_MAX_LENGTH } from '../fields/library-limits.js';
import { TagListSchema } from '../fields/tag-list.js';
import { IMAGE_UPLOAD_MAX_BYTES } from '../fields/upload-limits.js';
import { createFileIdSchema } from '../file-ids/file-id-schema.js';

export { characterAvatarUrl } from './character-avatar-url.js';

export const CharacterIdSchema = createFileIdSchema('Character id');
export type CharacterId = z.infer<typeof CharacterIdSchema>;

export const CharacterSummaryDtoSchema = z.object({
  avatarUrl: z.string().nullable(),
  chatCount: z.number().int().min(0),
  id: CharacterIdSchema,
  lastChatAt: z.string().nullable(),
  name: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type CharacterSummaryDto = z.infer<typeof CharacterSummaryDtoSchema>;

export const CharacterListResponseSchema = z.object({
  items: z.array(CharacterSummaryDtoSchema),
});
export type CharacterListResponse = z.infer<typeof CharacterListResponseSchema>;

export const CharacterDetailDtoSchema = z.object({
  avatarUrl: z.string().nullable(),
  createdAt: z.string().nullable(),
  description: z.string(),
  exampleDialogue: z.string(),
  firstMessage: z.string(),
  id: CharacterIdSchema,
  name: z.string().min(1),
  personality: z.string(),
  scenario: z.string(),
  systemPrompt: z.string(),
  tags: z.array(z.string()),
  updatedAt: z.string().min(1),
});
export type CharacterDetailDto = z.infer<typeof CharacterDetailDtoSchema>;

export const CharacterDetailResponseSchema = z.object({
  character: CharacterDetailDtoSchema,
});
export type CharacterDetailResponse = z.infer<typeof CharacterDetailResponseSchema>;

export const ImportCharacterCardCommandSchema = z.object({
  contentBase64: z.string().min(1).max(10_000_000),
  fileName: z.string().trim().min(1).max(200),
});
export type ImportCharacterCardCommand = z.infer<typeof ImportCharacterCardCommandSchema>;

export const CharacterAvatarMimeTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp']);
export type CharacterAvatarMimeType = z.infer<typeof CharacterAvatarMimeTypeSchema>;

export const CharacterAvatarQuerySchema = z.object({
  v: z
    .string()
    .regex(/^[0-9]+$/u)
    .optional(),
});
export type CharacterAvatarQuery = z.infer<typeof CharacterAvatarQuerySchema>;

export const UploadCharacterAvatarCommandSchema = z.object({
  contentBase64: z.string().min(1).max(base64LengthFor(IMAGE_UPLOAD_MAX_BYTES)),
  mimeType: CharacterAvatarMimeTypeSchema,
});
export type UploadCharacterAvatarCommand = z.infer<typeof UploadCharacterAvatarCommandSchema>;

export const SaveCharacterCommandSchema = z.object({
  description: z.string().max(CHARACTER_FIELD_MAX_LENGTH.description).default(''),
  exampleDialogue: z.string().max(CHARACTER_FIELD_MAX_LENGTH.exampleDialogue).default(''),
  firstMessage: z.string().max(CHARACTER_FIELD_MAX_LENGTH.firstMessage).default(''),
  name: z.string().trim().min(1).max(CHARACTER_FIELD_MAX_LENGTH.name),
  personality: z.string().max(CHARACTER_FIELD_MAX_LENGTH.personality).default(''),
  scenario: z.string().max(CHARACTER_FIELD_MAX_LENGTH.scenario).default(''),
  systemPrompt: z.string().max(CHARACTER_FIELD_MAX_LENGTH.systemPrompt).default(''),
  tags: TagListSchema.default([]),
});
export type SaveCharacterCommand = z.infer<typeof SaveCharacterCommandSchema>;
