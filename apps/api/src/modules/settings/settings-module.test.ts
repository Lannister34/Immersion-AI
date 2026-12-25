import { describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../test-support/capturing-logger.js';
import { createInMemoryUserSettings } from '../../test-support/in-memory-user-settings.js';
import { storedSamplerPreset } from '../../test-support/stored-sampler-preset.js';
import type { UserSettingsDocument, UserSettingsRecord } from './application/user-settings-document.js';
import { createSettingsModule } from './settings-module.js';

function settingsOver(stored: UserSettingsRecord) {
  const document = createInMemoryUserSettings(stored);
  const read = vi.fn<UserSettingsDocument['read']>(document.read);
  const settings = createSettingsModule({
    logger: createCapturingLogger().logger,
    userSettings: { read, update: document.update },
  });

  return { read, settings };
}

describe('settings module reads', () => {
  it('defaults to italic actions and unhighlighted quotes when the stored profile has no message formatting', () => {
    const { profile } = settingsOver({ userName: 'Tester' }).settings.getSettingsOverview();

    expect(profile.userName).toBe('Tester');
    expect(profile.messageFormatting).toEqual({ actionsItalic: true, quotesHighlighted: false });
  });

  it('answers the profile and the sampler of the overview from one read of the document', () => {
    const { read, settings } = settingsOver({
      samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый')],
      userName: 'Вера',
    });

    const { profile, sampler } = settings.getSettingsOverview();

    expect(profile.userName).toBe('Вера');
    expect(sampler.activePresetId).toBe('тёплый');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('resolves the preset of a model from one read of the document', () => {
    const { read, settings } = settingsOver({
      modelPresetMap: { 'Квен.gguf': 'холодный' },
      samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый'), storedSamplerPreset('холодный', 'Холодный')],
    });

    expect(settings.resolveSamplerPresetForModel('Квен.gguf').preset.id).toBe('холодный');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('answers the same user name from the overview and from getProfileUserName', () => {
    const { settings } = settingsOver({ userName: ' \t ' });

    expect(settings.getProfileUserName()).toBe('User');
    expect(settings.getSettingsOverview().profile.userName).toBe('User');
  });
});
