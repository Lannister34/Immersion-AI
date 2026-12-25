import type { SettingsProfile } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS_PROFILE } from '../domain/default-settings-profile.js';
import { decodeProfileSettings, encodeProfileSettings } from './stored-profile-settings.js';

const PROFILE: SettingsProfile = {
  userName: 'Алексей 🌙',
  userPersona: 'Смотритель маяка.',
  systemPromptTemplate: 'Отвечай как {{char}}.',
  responseLanguage: 'none',
  streamingEnabled: false,
  thinkingEnabled: false,
  messageFormatting: { actionsItalic: false, quotesHighlighted: true },
};

describe('decodeProfileSettings', () => {
  it('reads a fully valid profile as stored, reporting nothing', () => {
    expect(decodeProfileSettings({ ...PROFILE, backendMode: 'builtin' })).toEqual({
      profile: PROFILE,
      ignoredFields: [],
    });
  });

  it('reads an empty document as the defaults, reporting nothing', () => {
    expect(decodeProfileSettings({})).toEqual({ profile: DEFAULT_SETTINGS_PROFILE, ignoredFields: [] });
  });

  it.each(['', '   ', '\t\n '])('reads the blank user name %j as User, reporting nothing', (userName) => {
    expect(decodeProfileSettings({ ...PROFILE, userName })).toEqual({
      profile: { ...PROFILE, userName: 'User' },
      ignoredFields: [],
    });
  });

  it('reads a user name without its surrounding whitespace', () => {
    expect(decodeProfileSettings({ userName: '  Алексей 🌙\n' }).profile.userName).toBe('Алексей 🌙');
  });

  it('keeps texts longer than the profile form accepts', () => {
    const longTexts = {
      userName: 'Я'.repeat(500),
      userPersona: 'п'.repeat(30_000),
      systemPromptTemplate: 'с'.repeat(30_000),
    };

    expect(decodeProfileSettings({ ...PROFILE, ...longTexts })).toEqual({
      profile: { ...PROFILE, ...longTexts },
      ignoredFields: [],
    });
  });

  it.each([
    ['userName', 42],
    ['userPersona', { текст: 'Смотритель' }],
    ['systemPromptTemplate', null],
    ['responseLanguage', 'de'],
    ['streamingEnabled', 'false'],
    ['thinkingEnabled', 0],
    ['messageFormatting', ['actionsItalic']],
  ] as const)('falls back to the default of %s alone when it is stored as %j', (field, value) => {
    expect(decodeProfileSettings({ ...PROFILE, [field]: value })).toEqual({
      profile: { ...PROFILE, [field]: DEFAULT_SETTINGS_PROFILE[field] },
      ignoredFields: [field],
    });
  });

  it('decodes each message formatting field on its own', () => {
    expect(decodeProfileSettings({ messageFormatting: { quotesHighlighted: true } })).toEqual({
      profile: { ...DEFAULT_SETTINGS_PROFILE, messageFormatting: { actionsItalic: true, quotesHighlighted: true } },
      ignoredFields: [],
    });
    expect(decodeProfileSettings({ messageFormatting: { actionsItalic: false, quotesHighlighted: 'да' } })).toEqual({
      profile: { ...DEFAULT_SETTINGS_PROFILE, messageFormatting: { actionsItalic: false, quotesHighlighted: false } },
      ignoredFields: ['messageFormatting.quotesHighlighted'],
    });
  });
});

describe('encodeProfileSettings', () => {
  it('replaces the profile keys and keeps every other key, unknown message formatting keys included', () => {
    const document = {
      backendMode: 'builtin',
      messageFormatting: { actionsItalic: 'да', цветРеплик: 'синий' },
      samplerPresets: ['сломано'],
      userName: 42,
    };

    expect(encodeProfileSettings(PROFILE, document)).toEqual({
      ...PROFILE,
      backendMode: 'builtin',
      messageFormatting: { actionsItalic: false, quotesHighlighted: true, цветРеплик: 'синий' },
      samplerPresets: ['сломано'],
    });
  });

  it('replaces message formatting that is not an object and reads back what it wrote', () => {
    const written = encodeProfileSettings(PROFILE, { messageFormatting: 'курсив' });

    expect(written).toEqual(PROFILE);
    expect(decodeProfileSettings(written)).toEqual({ profile: PROFILE, ignoredFields: [] });
  });
});
