import { DEFAULT_SAMPLING_PARAMETERS, SamplerPresetSummarySchema } from '@immersion/contracts/settings';
import { z } from 'zod';

const preset = SamplerPresetSummarySchema.shape;

export const StoredSamplerPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  contextTrimStrategy: preset.contextTrimStrategy.catch(DEFAULT_SAMPLING_PARAMETERS.contextTrimStrategy),
  maxContextLength: preset.maxContextLength.catch(DEFAULT_SAMPLING_PARAMETERS.maxContextLength),
  maxTokens: preset.maxTokens.catch(DEFAULT_SAMPLING_PARAMETERS.maxTokens),
  minP: preset.minP.catch(DEFAULT_SAMPLING_PARAMETERS.minP),
  presencePenalty: preset.presencePenalty.catch(DEFAULT_SAMPLING_PARAMETERS.presencePenalty),
  repeatPenalty: preset.repeatPenalty.catch(DEFAULT_SAMPLING_PARAMETERS.repeatPenalty),
  repeatPenaltyRange: preset.repeatPenaltyRange.catch(DEFAULT_SAMPLING_PARAMETERS.repeatPenaltyRange),
  temperature: preset.temperature.catch(DEFAULT_SAMPLING_PARAMETERS.temperature),
  topK: preset.topK.catch(DEFAULT_SAMPLING_PARAMETERS.topK),
  topP: preset.topP.catch(DEFAULT_SAMPLING_PARAMETERS.topP),
});
