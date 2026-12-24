import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

import { DEFAULT_USER_NAME } from './get-profile-user-name.js';
import type { SamplerSettingsStore } from './sampler-settings-store.js';
import { toSettingsSamplerOverview } from './settings-sampler-overview.js';
import type { UserSettingsDocument } from './user-settings-document.js';

export interface GetSettingsOverviewDependencies {
  readonly samplerSettings: Pick<SamplerSettingsStore, 'read'>;
  readonly userSettings: Pick<UserSettingsDocument, 'read'>;
}

function getString(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function getBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function getMessageFormatting(value: unknown) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

  return {
    actionsItalic: getBoolean(source.actionsItalic, true),
    quotesHighlighted: getBoolean(source.quotesHighlighted, false),
  };
}

function getResponseLanguage(value: unknown) {
  return value === 'en' || value === 'none' ? value : 'ru';
}

export function getSettingsOverview({
  samplerSettings,
  userSettings,
}: GetSettingsOverviewDependencies): SettingsOverviewResponse {
  const source = userSettings.read();

  return {
    profile: {
      userName: getString(source.userName, DEFAULT_USER_NAME),
      userPersona: getString(source.userPersona),
      systemPromptTemplate: getString(source.systemPromptTemplate),
      responseLanguage: getResponseLanguage(source.responseLanguage),
      streamingEnabled: getBoolean(source.streamingEnabled, true),
      thinkingEnabled: getBoolean(source.thinkingEnabled, true),
      messageFormatting: getMessageFormatting(source.messageFormatting),
    },
    sampler: toSettingsSamplerOverview(samplerSettings.read()),
  };
}
