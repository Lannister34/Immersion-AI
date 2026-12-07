import { z } from 'zod';

import { base64LengthFor } from '../fields/base64-length.js';
import { ReplyTokenLimitSchema } from '../fields/reply-token-limit.js';
import { CHAT_IMPORT_MAX_BYTES, IMAGE_UPLOAD_MAX_BYTES } from '../fields/upload-limits.js';
import { createFileIdSchema } from '../file-ids/file-id-schema.js';
import {
  LIBRARY_PROMPT_TEXT_MAX_LENGTH,
  LibraryPromptIdSchema,
  LibraryPromptRevisionSchema,
} from '../prompt-library/index.js';

export const ChatIdSchema = z.string().regex(/^[A-Za-z0-9_-]+$/);
export type ChatId = z.infer<typeof ChatIdSchema>;

export const ChatMessageRoleSchema = z.enum(['user', 'assistant', 'system']);
export type ChatMessageRole = z.infer<typeof ChatMessageRoleSchema>;

export const ChatSummaryDtoSchema = z.object({
  id: ChatIdSchema,
  title: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  messageCount: z.number().int().nonnegative(),
  lastMessagePreview: z.string().nullable(),
  characterId: z.string().nullable(),
  characterAvatarUrl: z.string().nullable(),
  characterName: z.string().nullable(),
  scenarioId: z.string().nullable(),
  scenarioName: z.string().nullable(),
  lorebookIds: z.array(z.string()),
});
export type ChatSummaryDto = z.infer<typeof ChatSummaryDtoSchema>;

export const ChatAttachmentIdSchema = createFileIdSchema('Chat attachment id');
export type ChatAttachmentId = z.infer<typeof ChatAttachmentIdSchema>;

export const ChatAttachmentMimeTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp']);
export type ChatAttachmentMimeType = z.infer<typeof ChatAttachmentMimeTypeSchema>;

export const ChatMessageAttachmentDtoSchema = z.object({
  id: ChatAttachmentIdSchema,
  mimeType: ChatAttachmentMimeTypeSchema,
  url: z.string().min(1),
});
export type ChatMessageAttachmentDto = z.infer<typeof ChatMessageAttachmentDtoSchema>;

export const ChatMessageDtoSchema = z.object({
  attachments: z.array(ChatMessageAttachmentDtoSchema),
  id: z.string().min(1),
  role: ChatMessageRoleSchema,
  content: z.string(),
  createdAt: z.string().min(1),
  reasoning: z.string().nullable(),
  stoppedAtTokenLimit: z.boolean(),
});
export type ChatMessageDto = z.infer<typeof ChatMessageDtoSchema>;

export const UploadChatAttachmentCommandSchema = z.object({
  contentBase64: z.string().min(1).max(base64LengthFor(IMAGE_UPLOAD_MAX_BYTES)),
  mimeType: ChatAttachmentMimeTypeSchema,
});
export type UploadChatAttachmentCommand = z.infer<typeof UploadChatAttachmentCommandSchema>;

export const UploadChatAttachmentResponseSchema = z.object({
  attachment: ChatMessageAttachmentDtoSchema,
});
export type UploadChatAttachmentResponse = z.infer<typeof UploadChatAttachmentResponseSchema>;

export const ChatContextTrimStrategySchema = z.enum(['trim_middle', 'trim_start']);
export type ChatContextTrimStrategy = z.infer<typeof ChatContextTrimStrategySchema>;

export const ChatSamplingOverridesDtoSchema = z.object({
  contextTrimStrategy: ChatContextTrimStrategySchema.nullable(),
  maxContextLength: z.number().int().positive().nullable(),
  maxTokens: ReplyTokenLimitSchema.nullable(),
  minP: z.number().nonnegative().nullable(),
  presencePenalty: z.number().nullable(),
  repeatPenalty: z.number().nonnegative().nullable(),
  repeatPenaltyRange: z.number().int().nonnegative().nullable(),
  temperature: z.number().nonnegative().nullable(),
  topK: z.number().int().nonnegative().nullable(),
  topP: z.number().nonnegative().nullable(),
});
export type ChatSamplingOverridesDto = z.infer<typeof ChatSamplingOverridesDtoSchema>;

export const ChatSystemPromptOriginDtoSchema = z.object({
  baselineRevision: LibraryPromptRevisionSchema,
  baselineText: z.string().max(LIBRARY_PROMPT_TEXT_MAX_LENGTH),
  promptId: LibraryPromptIdSchema,
});
export type ChatSystemPromptOriginDto = z.infer<typeof ChatSystemPromptOriginDtoSchema>;

export const ChatGenerationSettingsDtoSchema = z.object({
  additionalInstructions: z.string().nullable(),
  samplerPresetId: z.string().min(1).nullable(),
  sampling: ChatSamplingOverridesDtoSchema,
  systemPrompt: z.string().nullable(),
  systemPromptOrigin: ChatSystemPromptOriginDtoSchema.nullable(),
});
export type ChatGenerationSettingsDto = z.infer<typeof ChatGenerationSettingsDtoSchema>;

export const WORLD_NOTES_TEXT_MAX_LENGTH = 6_000;
export const WORLD_NOTES_PINNED_MAX_LENGTH = 2_000;

export const WorldNotesAuthorSchema = z.enum(['model', 'user']);
export type WorldNotesAuthor = z.infer<typeof WorldNotesAuthorSchema>;

export const WorldNotesRevisionSchema = z.number().int().nonnegative();
export type WorldNotesRevision = z.infer<typeof WorldNotesRevisionSchema>;

export const ChatWorldNotesDtoSchema = z.object({
  behindTranscript: z.boolean(),
  chronicle: z.object({ from: z.number().int().nonnegative(), to: z.number().int().nonnegative() }).nullable(),
  coveredMessageCount: z.number().int().nonnegative().nullable(),
  enabled: z.boolean(),
  pinned: z.string().max(WORLD_NOTES_PINNED_MAX_LENGTH),
  revision: WorldNotesRevisionSchema,
  text: z.string().max(WORLD_NOTES_TEXT_MAX_LENGTH),
  updatedAt: z.string().min(1).nullable(),
  updatedBy: WorldNotesAuthorSchema.nullable(),
});
export type ChatWorldNotesDto = z.infer<typeof ChatWorldNotesDtoSchema>;

export const ChatSessionDtoSchema = z.object({
  chat: ChatSummaryDtoSchema,
  userName: z.string(),
  characterId: z.string().nullable(),
  characterName: z.string().nullable(),
  characterAvatarUrl: z.string().nullable(),
  scenarioId: z.string().nullable(),
  scenarioName: z.string().nullable(),
  lorebookIds: z.array(z.string()),
  generationSettings: ChatGenerationSettingsDtoSchema,
  messages: z.array(ChatMessageDtoSchema),
  worldNotes: ChatWorldNotesDtoSchema,
});
export type ChatSessionDto = z.infer<typeof ChatSessionDtoSchema>;

export const ChatListResponseSchema = z.object({
  items: z.array(ChatSummaryDtoSchema),
});
export type ChatListResponse = z.infer<typeof ChatListResponseSchema>;

export const CreateChatCommandSchema = z.object({
  characterId: z.string().trim().min(1).max(200).optional(),
  scenarioId: z.string().trim().min(1).max(200).optional(),
  lorebookIds: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  systemPromptId: LibraryPromptIdSchema.optional(),
  title: z.string().trim().min(1).max(120).optional(),
});
export type CreateChatCommand = z.infer<typeof CreateChatCommandSchema>;

export const UpdateChatLorebooksCommandSchema = z.object({
  lorebookIds: z.array(z.string().trim().min(1).max(200)).max(20),
});
export type UpdateChatLorebooksCommand = z.infer<typeof UpdateChatLorebooksCommandSchema>;

export const UpdateChatTitleCommandSchema = z.object({
  title: z.string().trim().min(1).max(120),
});
export type UpdateChatTitleCommand = z.infer<typeof UpdateChatTitleCommandSchema>;

export const UpdateChatTitleResponseSchema = z.object({
  chat: ChatSummaryDtoSchema,
});
export type UpdateChatTitleResponse = z.infer<typeof UpdateChatTitleResponseSchema>;

export const UpdateChatBindingsCommandSchema = z.object({
  characterId: z.string().trim().min(1).max(200).nullable().optional(),
  scenarioId: z.string().trim().min(1).max(200).nullable().optional(),
});
export type UpdateChatBindingsCommand = z.infer<typeof UpdateChatBindingsCommandSchema>;

export const UpdateChatBindingsResponseSchema = ChatSessionDtoSchema;
export type UpdateChatBindingsResponse = z.infer<typeof UpdateChatBindingsResponseSchema>;

export const CreateChatResponseSchema = z.object({
  chat: ChatSummaryDtoSchema,
});
export type CreateChatResponse = z.infer<typeof CreateChatResponseSchema>;

export const GetChatSessionResponseSchema = ChatSessionDtoSchema;
export type GetChatSessionResponse = z.infer<typeof GetChatSessionResponseSchema>;

export const UpdateChatGenerationSettingsCommandSchema = ChatGenerationSettingsDtoSchema.extend({
  additionalInstructions: z.string().max(20_000).nullable(),
  systemPrompt: z.string().max(20_000).nullable(),
  systemPromptOrigin: ChatSystemPromptOriginDtoSchema.nullable().default(null),
});
export type UpdateChatGenerationSettingsCommand = z.infer<typeof UpdateChatGenerationSettingsCommandSchema>;

export const UpdateChatGenerationSettingsResponseSchema = ChatSessionDtoSchema;
export type UpdateChatGenerationSettingsResponse = z.infer<typeof UpdateChatGenerationSettingsResponseSchema>;

export const UpdateChatWorldNotesCommandSchema = z.object({
  expectedRevision: WorldNotesRevisionSchema,
  pinned: z.string().max(WORLD_NOTES_PINNED_MAX_LENGTH),
  text: z.string().max(WORLD_NOTES_TEXT_MAX_LENGTH),
});
export type UpdateChatWorldNotesCommand = z.infer<typeof UpdateChatWorldNotesCommandSchema>;

export const UpdateChatWorldNotesEnabledCommandSchema = z.object({
  enabled: z.boolean(),
});
export type UpdateChatWorldNotesEnabledCommand = z.infer<typeof UpdateChatWorldNotesEnabledCommandSchema>;

export const ChatWorldNotesResponseSchema = ChatSessionDtoSchema;
export type ChatWorldNotesResponse = z.infer<typeof ChatWorldNotesResponseSchema>;

export const UpdateChatMessageCommandSchema = z.object({
  content: z.string().min(1).max(20_000),
});
export type UpdateChatMessageCommand = z.infer<typeof UpdateChatMessageCommandSchema>;

export const ChatMessageMutationResponseSchema = z.object({
  session: ChatSessionDtoSchema,
});
export type ChatMessageMutationResponse = z.infer<typeof ChatMessageMutationResponseSchema>;

export const ImportChatCommandSchema = z.object({
  contentBase64: z.string().min(1).max(base64LengthFor(CHAT_IMPORT_MAX_BYTES)),
  title: z.string().trim().min(1).max(120).optional(),
});
export type ImportChatCommand = z.infer<typeof ImportChatCommandSchema>;

export const ImportChatResponseSchema = z.object({
  chat: ChatSummaryDtoSchema,
  importedMessages: z.number().int().nonnegative(),
  skippedLines: z.number().int().nonnegative(),
});
export type ImportChatResponse = z.infer<typeof ImportChatResponseSchema>;

export const BranchChatCommandSchema = z.object({
  throughMessageIndex: z.number().int().positive(),
  title: z.string().trim().min(1).max(120).optional(),
});
export type BranchChatCommand = z.infer<typeof BranchChatCommandSchema>;

export const BranchChatResponseSchema = z.object({
  chat: ChatSummaryDtoSchema,
});
export type BranchChatResponse = z.infer<typeof BranchChatResponseSchema>;
