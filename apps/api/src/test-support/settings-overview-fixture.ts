import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

export interface SettingsOverviewFixtureOverrides {
  readonly profile?: Partial<SettingsOverviewResponse['profile']>;
  readonly sampler?: Partial<SettingsOverviewResponse['sampler']>;
}

export function settingsOverviewFixture({
  profile = {},
  sampler = {},
}: SettingsOverviewFixtureOverrides = {}): SettingsOverviewResponse {
  return {
    profile: {
      messageFormatting: { actionsItalic: true, quotesHighlighted: false },
      responseLanguage: 'none',
      streamingEnabled: false,
      systemPromptTemplate: '',
      thinkingEnabled: true,
      userName: 'Tester',
      userPersona: '',
      ...profile,
    },
    sampler: {
      activePresetId: 'default',
      modelBindingCount: 0,
      modelBindings: [],
      presets: [],
      ...sampler,
    },
  };
}
