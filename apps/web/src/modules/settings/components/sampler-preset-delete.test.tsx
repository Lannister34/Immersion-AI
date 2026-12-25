import {
  DEFAULT_SAMPLING_PARAMETERS,
  type SamplerPresetSummary,
  type SettingsOverviewResponse,
} from '@immersion/contracts/settings';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { SamplerCard } from './sampler-card';

const LONG: SamplerPresetSummary = { ...DEFAULT_SAMPLING_PARAMETERS, id: 'dlinnyy', name: 'Длинный' };
const SHORT: SamplerPresetSummary = { ...DEFAULT_SAMPLING_PARAMETERS, id: 'kratkiy', name: 'Краткий' };
const REFUSAL = 'Preset занят.';

function settingsWith(presets: SamplerPresetSummary[]): SettingsOverviewResponse {
  return {
    profile: {
      messageFormatting: { actionsItalic: true, quotesHighlighted: false },
      responseLanguage: 'ru',
      streamingEnabled: true,
      systemPromptTemplate: '',
      thinkingEnabled: true,
      userName: 'Тестер',
      userPersona: '',
    },
    sampler: { activePresetId: LONG.id, modelBindingCount: 0, modelBindings: [], presets },
  };
}

const refuse = () => Response.json({ code: 'sampler_preset_busy', message: REFUSAL }, { status: 409 });

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function askAndConfirm() {
  fireEvent.click(button('Удалить preset'));
  fireEvent.click(button('Подтвердить удаление'));
}

describe('SamplerCard preset delete', () => {
  it('a refused delete keeps the question open and shows the server message once', async () => {
    stubFetch().mockResolvedValue(refuse());
    await renderWithProviders(<SamplerCard data={settingsWith([LONG, SHORT])} />);

    askAndConfirm();

    expect((await screen.findByRole('alert')).textContent).toBe(REFUSAL);
    expect(button('Подтвердить удаление').disabled).toBe(false);
  });

  it('does not carry the question or the error over to another preset', async () => {
    stubFetch().mockResolvedValue(refuse());
    await renderWithProviders(<SamplerCard data={settingsWith([LONG, SHORT])} />);
    askAndConfirm();
    await screen.findByRole('alert');

    fireEvent.click(button('Краткий'));

    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button('Удалить preset'));
    expect(button('Подтвердить удаление')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still reports a delete that fails after another preset was picked', async () => {
    const answer = createDeferred<Response>();
    const fetch = stubFetch().mockReturnValue(answer.promise);
    await renderWithProviders(<SamplerCard data={settingsWith([LONG, SHORT])} />);
    askAndConfirm();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

    fireEvent.click(button('Краткий'));
    expect(button('Удалить preset').disabled).toBe(true);
    answer.resolve(refuse());

    expect((await screen.findByRole('alert')).textContent).toBe(REFUSAL);
    expect(button('Удалить preset').disabled).toBe(false);
  });

  it('says why the last preset cannot be deleted', async () => {
    await renderWithProviders(<SamplerCard data={settingsWith([LONG])} />);

    expect(button('Удалить preset').disabled).toBe(true);
    expect(button('Удалить preset').title).toBe('Нельзя удалить последний preset');
  });
});
