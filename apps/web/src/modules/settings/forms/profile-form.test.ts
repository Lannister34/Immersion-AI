import type { SettingsProfile } from '@immersion/contracts/settings';
import type { FieldErrors } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { zodFormResolver } from '../../../shared/forms/zod-form-resolver';
import { type ProfileFormValues, profileFormSchema } from './profile-form';
import { toProfileFormValues } from './profile-form-values';

const PROFILE: SettingsProfile = {
  messageFormatting: { actionsItalic: true, quotesHighlighted: false },
  responseLanguage: 'en',
  streamingEnabled: true,
  systemPromptTemplate: 'Отвечай за {{char}}.\n',
  thinkingEnabled: false,
  userName: 'Маяк',
  userPersona: ' Смотритель\n',
};

function formOf(changes: Partial<ProfileFormValues>): ProfileFormValues {
  return { ...toProfileFormValues(PROFILE), ...changes };
}

async function errorsOf(values: ProfileFormValues): Promise<FieldErrors<ProfileFormValues>> {
  const result = await zodFormResolver(profileFormSchema)(values, undefined, {
    fields: {},
    shouldUseNativeValidation: false,
  });
  return result.errors;
}

describe('profileFormSchema', () => {
  it('a profile round-trips through form values', () => {
    expect(profileFormSchema.parse(toProfileFormValues(PROFILE))).toEqual(PROFILE);
  });

  it('trims the name and keeps the whitespace of the persona and the template', () => {
    expect(profileFormSchema.parse(formOf({ userName: '  Тестер Два ' }))).toEqual({
      ...PROFILE,
      userName: 'Тестер Два',
    });
  });

  it('an empty name is a required-field error', async () => {
    for (const userName of ['', '   ']) {
      const errors = await errorsOf(formOf({ userName }));

      expect(Object.keys(errors)).toEqual(['userName']);
      expect(errors.userName?.message).toBe('Заполните поле');
    }
  });

  it('an unknown language value is rejected', () => {
    const values: unknown = { ...toProfileFormValues(PROFILE), responseLanguage: 'de' };

    const result = profileFormSchema.safeParse(values);

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['responseLanguage']]);
  });

  it('reports a name and a template over their contract length on their own fields', async () => {
    const errors = await errorsOf(formOf({ systemPromptTemplate: 'я'.repeat(20_001), userName: 'ё'.repeat(121) }));

    expect(Object.keys(errors).sort()).toEqual(['systemPromptTemplate', 'userName']);
    expect(errors.userName?.message).toBe('Не длиннее 120 символов');
  });
});
