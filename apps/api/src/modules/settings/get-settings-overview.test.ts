import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../test-support/capturing-logger.js';
import { createInMemoryUserSettings } from '../../test-support/in-memory-user-settings.js';
import { createSettingsModule } from './settings-module.js';

describe('getSettingsOverview', () => {
  it('defaults to italic actions and unhighlighted quotes when the stored profile has no message formatting', () => {
    const { profile } = createSettingsModule({
      logger: createCapturingLogger().logger,
      userSettings: createInMemoryUserSettings({ userName: 'Tester' }),
    }).getSettingsOverview();

    expect(profile.userName).toBe('Tester');
    expect(profile.messageFormatting).toEqual({ actionsItalic: true, quotesHighlighted: false });
  });
});
