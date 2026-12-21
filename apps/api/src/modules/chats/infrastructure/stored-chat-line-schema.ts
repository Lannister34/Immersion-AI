import { z } from 'zod';

import type { ChatAttachmentMimeTypeRecord } from '../domain/chat-attachment-record.js';
import type { StoredFields } from '../domain/chat-transcript.js';

const StoredTextSchema = z.string().nullable().catch(null);

export const StoredChatRecordSchema = z.custom<StoredFields>(
  (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
);

export const StoredChatMetadataSchema = z.looseObject({
  createdAt: StoredTextSchema,
  title: StoredTextSchema,
  updatedAt: StoredTextSchema,
});

export const StoredChatHeaderSchema = z.looseObject({
  character_id: StoredTextSchema,
  character_name: StoredTextSchema,
  lorebook_ids: z.array(z.unknown()).catch([]),
  scenario_id: StoredTextSchema,
  scenario_name: StoredTextSchema,
  user_name: StoredTextSchema,
});

export const StoredChatLineSchema = z.looseObject({
  is_user: z.boolean().catch(false),
  mes: z.string().catch(''),
  send_date: StoredTextSchema,
});

export const StoredChatLineExtraSchema = z.looseObject({
  attachments: z.array(z.unknown()).catch([]),
  reasoning: StoredTextSchema,
  stopped_at_token_limit: z.boolean().catch(false),
  type: StoredTextSchema,
});

export const StoredChatAttachmentSchema = z.looseObject({
  file: z.string().min(1),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp'] as const satisfies readonly ChatAttachmentMimeTypeRecord[]),
});
