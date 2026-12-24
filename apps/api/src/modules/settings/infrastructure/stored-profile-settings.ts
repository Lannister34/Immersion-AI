import type { SettingsProfile } from '@immersion/contracts/settings';
import type { z } from 'zod';

import type { IgnoredField } from '../../../platform/storage/ignored-field.js';
import { readStoredField } from '../../../platform/storage/read-stored-field.js';
import { storedObjectOrEmpty } from '../../../platform/storage/stored-object-or-empty.js';
import { StoredObjectSchema } from '../../../platform/storage/stored-object-schema.js';
import type { UserSettingsRecord } from '../application/user-settings-document.js';
import { DEFAULT_SETTINGS_PROFILE as defaults } from '../domain/default-settings-profile.js';
import { StoredProfileFieldSchemas as fields, StoredMessageFormattingFieldSchemas } from './stored-profile-schema.js';

export interface DecodedProfileSettings {
  readonly profile: SettingsProfile;
  readonly ignoredFields: readonly IgnoredField[];
}

const FORMATTING_KEY = 'messageFormatting';

export function decodeProfileSettings(document: UserSettingsRecord): DecodedProfileSettings {
  const ignoredFields: string[] = [];
  const formatting = readStoredField(StoredObjectSchema, document[FORMATTING_KEY], FORMATTING_KEY, ignoredFields) ?? {};
  const read = <T>(schema: z.ZodType<T>, key: Exclude<keyof SettingsProfile, typeof FORMATTING_KEY>, fallback: T): T =>
    readStoredField(schema, document[key], key, ignoredFields) ?? fallback;
  const readFormatting = (key: keyof SettingsProfile['messageFormatting']): boolean =>
    readStoredField(
      StoredMessageFormattingFieldSchemas[key],
      formatting[key],
      `${FORMATTING_KEY}.${key}`,
      ignoredFields,
    ) ?? defaults.messageFormatting[key];

  return {
    profile: {
      userName: read(fields.userName, 'userName', '').trim() || defaults.userName,
      userPersona: read(fields.userPersona, 'userPersona', defaults.userPersona),
      systemPromptTemplate: read(fields.systemPromptTemplate, 'systemPromptTemplate', defaults.systemPromptTemplate),
      responseLanguage: read(fields.responseLanguage, 'responseLanguage', defaults.responseLanguage),
      streamingEnabled: read(fields.streamingEnabled, 'streamingEnabled', defaults.streamingEnabled),
      thinkingEnabled: read(fields.thinkingEnabled, 'thinkingEnabled', defaults.thinkingEnabled),
      messageFormatting: {
        actionsItalic: readFormatting('actionsItalic'),
        quotesHighlighted: readFormatting('quotesHighlighted'),
      },
    },
    ignoredFields,
  };
}

export function encodeProfileSettings(profile: SettingsProfile, document: UserSettingsRecord): UserSettingsRecord {
  return {
    ...document,
    ...profile,
    [FORMATTING_KEY]: { ...storedObjectOrEmpty(document[FORMATTING_KEY]), ...profile.messageFormatting },
  };
}
