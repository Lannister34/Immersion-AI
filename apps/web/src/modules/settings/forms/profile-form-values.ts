import type { SettingsProfile } from '@immersion/contracts/settings';

import type { ProfileFormValues } from './profile-form';

export function toProfileFormValues(profile: SettingsProfile): ProfileFormValues {
  return {
    actionsItalic: profile.messageFormatting.actionsItalic,
    quotesHighlighted: profile.messageFormatting.quotesHighlighted,
    responseLanguage: profile.responseLanguage,
    streamingEnabled: profile.streamingEnabled,
    systemPromptTemplate: profile.systemPromptTemplate,
    thinkingEnabled: profile.thinkingEnabled,
    userName: profile.userName,
    userPersona: profile.userPersona,
  };
}
