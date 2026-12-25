import { DEFAULT_SAMPLING_PARAMETERS, SamplingParametersSchema } from '@immersion/contracts/settings';
import { z } from 'zod';

const parameters = SamplingParametersSchema.shape;

export const StoredSamplerPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  contextTrimStrategy: parameters.contextTrimStrategy.catch(DEFAULT_SAMPLING_PARAMETERS.contextTrimStrategy),
  maxContextLength: parameters.maxContextLength.catch(DEFAULT_SAMPLING_PARAMETERS.maxContextLength),
  maxTokens: parameters.maxTokens.catch(DEFAULT_SAMPLING_PARAMETERS.maxTokens),
  minP: parameters.minP.catch(DEFAULT_SAMPLING_PARAMETERS.minP),
  presencePenalty: parameters.presencePenalty.catch(DEFAULT_SAMPLING_PARAMETERS.presencePenalty),
  repeatPenalty: parameters.repeatPenalty.catch(DEFAULT_SAMPLING_PARAMETERS.repeatPenalty),
  repeatPenaltyRange: parameters.repeatPenaltyRange.catch(DEFAULT_SAMPLING_PARAMETERS.repeatPenaltyRange),
  temperature: parameters.temperature.catch(DEFAULT_SAMPLING_PARAMETERS.temperature),
  topK: parameters.topK.catch(DEFAULT_SAMPLING_PARAMETERS.topK),
  topP: parameters.topP.catch(DEFAULT_SAMPLING_PARAMETERS.topP),
});
