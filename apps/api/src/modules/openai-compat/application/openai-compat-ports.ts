import type { ReplyTokenLimit } from '@immersion/contracts/fields';
import type { ProviderConnectionResponse } from '@immersion/contracts/providers';
import type { ProviderSamplingParameters } from '@immersion/contracts/settings';

import type { ChatCompletionEndpoint } from '../../generation/index.js';

export interface OpenAiCompatProvidersPort {
  resolveGenerationProviderEndpoint(): Promise<ChatCompletionEndpoint>;
  testConnection(): Promise<ProviderConnectionResponse>;
}

export interface OpenAiCompatSamplerPreset extends ProviderSamplingParameters {
  readonly maxTokens: ReplyTokenLimit;
}

export interface OpenAiCompatSettingsPort {
  resolveSamplerPresetForModel(modelName: string): OpenAiCompatSamplerPreset;
}
