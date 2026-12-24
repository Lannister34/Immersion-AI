import { DEFAULT_SAMPLING_PARAMETERS, type SamplerPresetSummary } from '@immersion/contracts/settings';

export const DEFAULT_SAMPLER_PRESET: SamplerPresetSummary = {
  id: 'default',
  name: 'Default',
  ...DEFAULT_SAMPLING_PARAMETERS,
};
