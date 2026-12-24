import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
import { DEFAULT_SETTINGS_PROFILE } from '../domain/default-settings-profile.js';
import { ProfileSettingsRepository } from './profile-settings-repository.js';

describe('ProfileSettingsRepository', () => {
  it('logs each field that does not decode once by its path and never logs a value', async () => {
    const document = createInMemoryUserSettings({
      messageFormatting: { actionsItalic: 'секрет' },
      userName: ['секрет'],
    });
    const logs = createCapturingLogger();
    const repository = new ProfileSettingsRepository({ document, logger: logs.logger });

    repository.read();
    repository.read();
    await document.update((stored) => ({ ...stored, userPersona: { секрет: 1 } }));
    repository.read();

    expect(logs.lines.map(({ fields, level }) => ({ fields, level }))).toEqual([
      { fields: ['userName', 'messageFormatting.actionsItalic'], level: 'warn' },
      { fields: ['userPersona'], level: 'warn' },
    ]);
    expect(JSON.stringify(logs.lines)).not.toContain('секрет');
  });

  it('answers a replaced profile as it is read back and repairs what did not decode', async () => {
    const document = createInMemoryUserSettings({ thinkingEnabled: 'да', userName: 42 });
    const logs = createCapturingLogger();
    const repository = new ProfileSettingsRepository({ document, logger: logs.logger });
    const profile = { ...DEFAULT_SETTINGS_PROFILE, userName: 'Вера' };

    await expect(repository.replace(profile)).resolves.toEqual(profile);
    expect(repository.read()).toEqual(profile);
    expect(logs.lines).toEqual([]);
  });
});
