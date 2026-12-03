import { ChatSystemPromptOriginDtoSchema } from '@immersion/contracts/chats';

import type { ChatSystemPromptOriginRecord } from '../application/chat-records.js';

export interface StoredSystemPromptOrigin {
  baseline_revision: string;
  baseline_text: string;
  prompt_id: string;
}

export function parseStoredSystemPromptOrigin(value: unknown): ChatSystemPromptOriginRecord | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const source = value as Record<string, unknown>;
  const parsed = ChatSystemPromptOriginDtoSchema.safeParse({
    baselineRevision: source.baseline_revision,
    baselineText: source.baseline_text,
    promptId: source.prompt_id,
  });
  return parsed.success ? parsed.data : null;
}

export function serializeSystemPromptOrigin(
  origin: ChatSystemPromptOriginRecord | null,
): StoredSystemPromptOrigin | null {
  if (!origin) {
    return null;
  }
  return {
    baseline_revision: origin.baselineRevision,
    baseline_text: origin.baselineText,
    prompt_id: origin.promptId,
  };
}
