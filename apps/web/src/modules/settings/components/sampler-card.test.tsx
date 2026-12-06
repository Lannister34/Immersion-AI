import {
  DEFAULT_SAMPLING_PARAMETERS,
  type SamplerPresetInput,
  type SamplerPresetSummary,
  type SettingsOverviewResponse,
} from '@immersion/contracts/settings';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { SamplerCard } from './sampler-card';

const PRESET_DEFAULTS = {
  contextTrimStrategy: 'trim_middle',
  maxContextLength: 32_256,
  minP: 0.02,
  presencePenalty: 0,
  repeatPenalty: 1.05,
  repeatPenaltyRange: 2048,
  temperature: 1,
  topK: 0,
  topP: 1,
} as const;

const LONG_PRESET: SamplerPresetSummary = { ...PRESET_DEFAULTS, id: 'dlinnyy', maxTokens: 3000, name: 'Длинный' };

const SETTINGS: SettingsOverviewResponse = {
  profile: {
    messageFormatting: { actionsItalic: true, quotesHighlighted: false },
    responseLanguage: 'ru',
    streamingEnabled: true,
    systemPromptTemplate: '',
    thinkingEnabled: true,
    userName: 'Тестер',
    userPersona: '',
  },
  sampler: {
    activePresetId: 'dlinnyy',
    modelBindingCount: 0,
    modelBindings: [],
    presets: [LONG_PRESET, { ...PRESET_DEFAULTS, id: 'artemis', maxTokens: 'unlimited', name: 'Artemis' }],
  },
};

interface PresetServer {
  created: SamplerPresetInput[];
  saved: SamplerPresetInput[];
}

function servePresetSaves(): PresetServer {
  const server: PresetServer = { created: [], saved: [] };
  stubFetch().mockImplementation((input, init) => {
    const method = init?.method ?? 'GET';
    if (String(input).endsWith('/api/settings/sampler/presets') && method === 'POST') {
      const command = JSON.parse(String(init?.body)) as SamplerPresetInput;
      server.created.push(command);
      const preset = { ...command, id: 'novyy' };
      return Promise.resolve(
        Response.json({ preset, sampler: { ...SETTINGS.sampler, presets: [...SETTINGS.sampler.presets, preset] } }),
      );
    }
    if (String(input).endsWith('/api/settings/sampler/presets/dlinnyy') && method === 'PUT') {
      const command = JSON.parse(String(init?.body)) as SamplerPresetInput;
      server.saved.push(command);
      const preset = { ...command, id: 'dlinnyy', name: command.name.trim() };
      return Promise.resolve(Response.json({ preset, sampler: { ...SETTINGS.sampler, presets: [preset] } }));
    }
    return new Promise<Response>(() => {});
  });
  return server;
}

function input(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

function edit(label: string, value: string) {
  const field = input(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Сохранить preset' }) as HTMLButtonElement;
}

function plain(text: string | null | undefined): string {
  return (text ?? '').replace(/ /gu, ' ');
}

describe('SamplerCard', () => {
  it("does not carry one preset's reply limit into another when «Без лимита» is unticked after switching", async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    expect(input('Max Length').value).toBe('3000');

    fireEvent.click(screen.getByRole('button', { name: 'Artemis' }));
    expect(input('Max Length').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));

    expect(input('Max Length').value).toBe('1024');
  });

  it('saves values off the old step grid, such as a 32257 context, a 0.73 temperature and 600 tokens', async () => {
    const server = servePresetSaves();
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Temperature', '0,73');
    edit('Context', '32257');
    edit('Max Length', '600');
    expect(input('Temperature').closest('form')?.noValidate).toBe(true);
    fireEvent.click(saveButton());

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(server.saved[0]).toMatchObject({ maxContextLength: 32_257, maxTokens: 600, temperature: 0.73 });
    await waitFor(() => expect(input('Temperature').value).toBe('0.73'));
    expect(saveButton().disabled).toBe(true);
  });

  it('shows a cleared field as an error on that field and does not save it as zero', async () => {
    const server = servePresetSaves();
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Temperature', '');

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Заполните поле');
    expect(input('Temperature').getAttribute('aria-invalid')).toBe('true');
    expect(input('Temperature').getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);

    fireEvent.click(saveButton());
    await screen.findByRole('alert');
    expect(server.saved).toEqual([]);
  });

  it('explains a value above the contract limit in Russian and does not save it', async () => {
    const server = servePresetSaves();
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Top P', '1.5');
    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Не больше 1');
    expect(server.saved).toEqual([]);
  });

  it('shows a cleared or fractional reply limit as an error instead of keeping the old limit', async () => {
    const server = servePresetSaves();
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Max Length', '');
    expect((await screen.findByRole('alert')).textContent).toBe('Заполните поле');

    edit('Max Length', '1.5');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Нужно целое число'));

    fireEvent.click(saveButton());
    await screen.findByRole('alert');
    expect(server.saved).toEqual([]);
  });

  it('shows how many tokens stay for the history, zero when the limit takes the whole context', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    expect(plain(document.body.textContent)).toContain('На историю остаётся 29 256 из 32 256 токенов');

    edit('Max Length', '32256');

    await waitFor(() => expect(plain(document.body.textContent)).toContain('На историю остаётся 0 из 32 256 токенов'));
  });

  it('returns the sampler values to the contract defaults and keeps the name', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Название', 'Мой пресет');
    fireEvent.click(screen.getByRole('button', { name: /К умолчаниям/ }));

    expect(input('Название').value).toBe('Мой пресет');
    expect(input('Temperature').value).toBe(String(DEFAULT_SAMPLING_PARAMETERS.temperature));
    expect(input('Context').value).toBe(String(DEFAULT_SAMPLING_PARAMETERS.maxContextLength));
    expect(input('Max Length').disabled).toBe(true);
    expect(saveButton().disabled).toBe(false);
  });

  it('steps a value with the plus button and leaves the form dirty', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    fireEvent.click(screen.getByRole('button', { name: 'Увеличить Top K на 1' }));

    expect(input('Top K').value).toBe('1');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
  });

  it('drops a stale reply-limit error once «Без лимита» is ticked and shows it again when unticked', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Max Length', '');
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(plain(document.body.textContent)).toContain('Без лимита: модель пишет');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Заполните поле');
  });

  it("switches to no limit and back to the preset's saved limit", async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));
    expect(input('Max Length').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));

    expect(input('Max Length').value).toBe('3000');
    expect(saveButton().disabled).toBe(true);
  });

  it('clears the reply-limit error once a valid limit is typed', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Max Length', '1.5');
    await screen.findByRole('alert');
    edit('Max Length', '700');

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('«Отменить» returns the edited preset to its saved values', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    edit('Temperature', '');
    edit('Max Length', '600');
    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));

    await waitFor(() => expect(input('Temperature').value).toBe('1'));
    expect(input('Max Length').value).toBe('3000');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saveButton().disabled).toBe(true);
  });

  it('a new preset needs a name, then is created and selected', async () => {
    const server = servePresetSaves();
    const view = await renderWithProviders(<SamplerCard data={SETTINGS} />);

    fireEvent.click(screen.getByRole('button', { name: /Новый preset/ }));
    expect(input('Название').value).toBe('');
    expect(input('Temperature').value).toBe(String(DEFAULT_SAMPLING_PARAMETERS.temperature));
    fireEvent.click(screen.getByRole('button', { name: 'Создать preset' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Заполните поле');
    expect(server.created).toEqual([]);

    edit('Название', 'Новый');
    fireEvent.click(screen.getByRole('button', { name: 'Создать preset' }));
    await waitFor(() => expect(server.created).toHaveLength(1));
    expect(server.created[0]).toEqual({ ...DEFAULT_SAMPLING_PARAMETERS, name: 'Новый' });

    view.rerender(
      <SamplerCard
        data={{
          ...SETTINGS,
          sampler: {
            ...SETTINGS.sampler,
            presets: [...SETTINGS.sampler.presets, { ...LONG_PRESET, id: 'novyy', name: 'Новый' }],
          },
        }}
      />,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Сохранить preset' })).toBeTruthy());
    expect(input('Название').value).toBe('Новый');
  });

  it('cancelling a new preset returns to the selected preset', async () => {
    await renderWithProviders(<SamplerCard data={SETTINGS} />);

    fireEvent.click(screen.getByRole('button', { name: /Новый preset/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Отменить создание' }));

    expect(input('Название').value).toBe('Длинный');
  });

  it('does not carry unsaved edits of a preset whose id is new-preset into a new preset', async () => {
    const withLookalike: SettingsOverviewResponse = {
      ...SETTINGS,
      sampler: {
        ...SETTINGS.sampler,
        activePresetId: 'new-preset',
        presets: [{ ...LONG_PRESET, id: 'new-preset', name: 'New preset' }],
      },
    };
    await renderWithProviders(<SamplerCard data={withLookalike} />);

    edit('Temperature', '0.5');
    fireEvent.click(screen.getByRole('button', { name: /Новый preset/ }));

    expect(input('Temperature').value).toBe(String(DEFAULT_SAMPLING_PARAMETERS.temperature));
  });

  it('shows the first preset when the active preset id names no preset', async () => {
    const orphanActive: SettingsOverviewResponse = {
      ...SETTINGS,
      sampler: { ...SETTINGS.sampler, activePresetId: 'udalyonnyy' },
    };
    await renderWithProviders(<SamplerCard data={orphanActive} />);

    expect(input('Название').value).toBe('Длинный');
  });
});
