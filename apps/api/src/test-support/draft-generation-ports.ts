import type { SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';

import type { ChatCompletionEndpoint, DraftGenerationDependencies } from '../modules/generation/index.js';
import { FakeChatCompletionClient } from './fake-chat-completion-client.js';
import { samplerPresetFixture } from './sampler-preset-fixture.js';
import { settingsOverviewFixture } from './settings-overview-fixture.js';

export interface DraftGenerationSettings {
  readonly preset: Partial<SamplerPresetSummary>;
  readonly profile: Partial<SettingsOverviewResponse['profile']>;
}

export interface DraftGenerationPorts {
  readonly client: FakeChatCompletionClient;
  readonly dependencies: DraftGenerationDependencies;
  readonly endpoint: ChatCompletionEndpoint;
}

export function createDraftGenerationPorts({ preset, profile }: DraftGenerationSettings): DraftGenerationPorts {
  const client = new FakeChatCompletionClient();
  const endpoint: ChatCompletionEndpoint = {
    apiKey: null,
    apiKind: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:6007',
    contextSize: null,
    model: 'настроенная-модель',
  };
  const settings = settingsOverviewFixture({ profile, sampler: { presets: [samplerPresetFixture(preset)] } });

  return {
    client,
    dependencies: {
      chatCompletionClient: client,
      providers: { resolveGenerationProviderEndpoint: () => Promise.resolve(endpoint) },
      settings: { getSettingsOverview: () => settings },
    },
    endpoint,
  };
}
