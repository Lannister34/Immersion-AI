import type { SettingsProfile } from '@immersion/contracts/settings';

export const DEFAULT_SETTINGS_PROFILE: SettingsProfile = {
  userName: 'User',
  userPersona: '',
  systemPromptTemplate: '',
  responseLanguage: 'ru',
  streamingEnabled: true,
  thinkingEnabled: true,
  messageFormatting: { actionsItalic: true, quotesHighlighted: false },
};
