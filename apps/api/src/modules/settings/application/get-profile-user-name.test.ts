import { describe, expect, it } from 'vitest';

import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
import { getProfileUserName } from './get-profile-user-name.js';

describe('getProfileUserName', () => {
  it('resolves an empty or whitespace profile name to User', () => {
    for (const userName of [undefined, '', '   ', '\t\n ', 42]) {
      const userSettings = createInMemoryUserSettings(userName === undefined ? {} : { userName });

      expect(getProfileUserName({ userSettings })).toBe('User');
    }
  });

  it('returns the stored profile name without surrounding whitespace', () => {
    const userSettings = createInMemoryUserSettings({ userName: '  Алексей 🌙  ' });

    expect(getProfileUserName({ userSettings })).toBe('Алексей 🌙');
  });
});
