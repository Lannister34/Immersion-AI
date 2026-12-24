import {
  BranchChatCommandSchema,
  UpdateChatGenerationSettingsCommandSchema,
  UpdateChatMessageCommandSchema,
  UpdateChatTitleCommandSchema,
} from '@immersion/contracts/chats';
import { StartChatReplyCommandSchema } from '@immersion/contracts/generation';
import { SamplerPresetInputSchema } from '@immersion/contracts/settings';

import { maxLengthOf } from '../../../shared/lib/schema-limits';

function contractMaxLength(schema: Parameters<typeof maxLengthOf>[0]): number {
  const maxLength = maxLengthOf(schema);
  if (maxLength === null) {
    throw new TypeError('A chat text field has no maximum length in its contract.');
  }
  return maxLength;
}

export const CHAT_TEXT_LIMITS = {
  additionalInstructions: contractMaxLength(UpdateChatGenerationSettingsCommandSchema.shape.additionalInstructions),
  branchTitle: contractMaxLength(BranchChatCommandSchema.shape.title),
  message: contractMaxLength(StartChatReplyCommandSchema.shape.message),
  messageEdit: contractMaxLength(UpdateChatMessageCommandSchema.shape.content),
  presetName: contractMaxLength(SamplerPresetInputSchema.shape.name),
  systemPrompt: contractMaxLength(UpdateChatGenerationSettingsCommandSchema.shape.systemPrompt),
  title: contractMaxLength(UpdateChatTitleCommandSchema.shape.title),
} as const;
