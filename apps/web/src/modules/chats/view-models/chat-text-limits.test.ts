import {
  BranchChatCommandSchema,
  UpdateChatGenerationSettingsCommandSchema,
  UpdateChatMessageCommandSchema,
  UpdateChatTitleCommandSchema,
} from '@immersion/contracts/chats';
import { StartChatReplyCommandSchema } from '@immersion/contracts/generation';
import { SamplerPresetInputSchema } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { CHAT_TEXT_LIMITS } from './chat-text-limits';

const CONTRACT_FIELDS = {
  additionalInstructions: UpdateChatGenerationSettingsCommandSchema.shape.additionalInstructions,
  branchTitle: BranchChatCommandSchema.shape.title,
  message: StartChatReplyCommandSchema.shape.message,
  messageEdit: UpdateChatMessageCommandSchema.shape.content,
  presetName: SamplerPresetInputSchema.shape.name,
  systemPrompt: UpdateChatGenerationSettingsCommandSchema.shape.systemPrompt,
  title: UpdateChatTitleCommandSchema.shape.title,
};

describe('CHAT_TEXT_LIMITS', () => {
  it.each(
    Object.keys(CONTRACT_FIELDS) as (keyof typeof CONTRACT_FIELDS)[],
  )('the %s limit is the longest text its contract field accepts', (name) => {
    const field = CONTRACT_FIELDS[name];
    const limit = CHAT_TEXT_LIMITS[name];

    expect(field.safeParse('ё'.repeat(limit)).success).toBe(true);
    expect(field.safeParse('ё'.repeat(limit + 1)).success).toBe(false);
  });
});
