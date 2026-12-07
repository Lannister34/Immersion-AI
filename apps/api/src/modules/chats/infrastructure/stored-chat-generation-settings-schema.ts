import { ChatGenerationSettingsDtoSchema, ChatSamplingOverridesDtoSchema } from '@immersion/contracts/chats';
import { z } from 'zod';

const sampling = ChatSamplingOverridesDtoSchema.shape;

export const StoredObjectSchema = z.record(z.string(), z.unknown());

export const StoredChatSamplingOverridesSchema = z.object({
  contextTrimStrategy: sampling.contextTrimStrategy.catch(null),
  maxContextLength: sampling.maxContextLength.catch(null),
  maxTokens: sampling.maxTokens.catch(null),
  minP: sampling.minP.catch(null),
  presencePenalty: sampling.presencePenalty.catch(null),
  repeatPenalty: sampling.repeatPenalty.catch(null),
  repeatPenaltyRange: sampling.repeatPenaltyRange.catch(null),
  temperature: sampling.temperature.catch(null),
  topK: sampling.topK.catch(null),
  topP: sampling.topP.catch(null),
});

export const StoredChatGenerationTextsSchema = z.object({
  additional_instructions: z.string().nullable().catch(null),
  sampler_preset_id: ChatGenerationSettingsDtoSchema.shape.samplerPresetId.catch(null),
  system_prompt: z.string().nullable().catch(null),
});
