import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
import { storedSamplerPreset } from '../../../test-support/stored-sampler-preset.js';
import type { UserSettingsRecord } from '../application/user-settings-document.js';
import { chooseSamplerPreset } from '../domain/sampler-settings.js';
import { SamplerSettingsRepository } from './sampler-settings-repository.js';

function repositoryOver(stored: UserSettingsRecord) {
  const document = createInMemoryUserSettings(stored);
  const logs = createCapturingLogger();

  return { document, logs, repository: new SamplerSettingsRepository({ document, logger: logs.logger }) };
}

describe('SamplerSettingsRepository', () => {
  it('logs each degraded field once, by preset and key, and never its value', async () => {
    const { document, logs, repository } = repositoryOver({
      samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый', { max_length: 'сколько угодно' })],
    });

    repository.read();
    repository.read();
    await repository.update((current) => chooseSamplerPreset(current, 'тёплый'));
    await document.update((stored) => ({ ...stored, modelPresetMap: 'нет' }));
    repository.read();

    expect(logs.lines.map((line) => line.fields)).toEqual([['samplerPresets.тёплый.max_length'], ['modelPresetMap']]);
    expect(JSON.stringify(logs.lines)).not.toContain('сколько угодно');
  });

  it('logs another bad entry at a position it already reported, never its content', async () => {
    const { document, logs, repository } = repositoryOver({ samplerPresets: [{ id: 'тёплый', name: '' }] });

    repository.read();
    repository.read();
    await document.update(() => ({ samplerPresets: ['другая запись'] }));
    repository.read();

    expect(logs.lines.map((line) => line.fields)).toEqual([['samplerPresets.0'], ['samplerPresets.0']]);
    expect(JSON.stringify(logs.lines)).not.toMatch(/тёплый|другая запись/u);
  });

  it('logs nothing for settings that decode', () => {
    const { logs, repository } = repositoryOver({ samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый')] });

    repository.read();

    expect(logs.lines).toEqual([]);
  });
});
