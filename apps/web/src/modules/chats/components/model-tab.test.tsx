import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { CONTEXT_TRIM_FIELD, SAMPLER_PARAMETER_FIELDS } from '../../settings';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { INHERIT_PRESET_VALUE } from '../view-models/generation-settings-draft';
import { createEmptySamplingDraft } from '../view-models/sampling-overrides';
import { ModelTab } from './model-tab';

const DEFAULT_PRESET: SettingsOverviewResponse['sampler']['presets'][number] = {
  contextTrimStrategy: 'trim_middle',
  id: 'default',
  maxContextLength: 8192,
  maxTokens: 512,
  minP: 0.05,
  name: 'Основной',
  presencePenalty: 0,
  repeatPenalty: 1.1,
  repeatPenaltyRange: 2048,
  temperature: 0.8,
  topK: 40,
  topP: 0.95,
};

const SETTINGS: SettingsOverviewResponse = {
  profile: {
    messageFormatting: { actionsItalic: true, quotesHighlighted: true },
    responseLanguage: 'ru',
    streamingEnabled: true,
    systemPromptTemplate: '',
    thinkingEnabled: false,
    userName: 'Миша',
    userPersona: '',
  },
  sampler: { activePresetId: 'default', modelBindingCount: 0, modelBindings: [], presets: [DEFAULT_PRESET] },
};

function createForm(): AutoSavedGenerationSettings {
  return {
    adoptSamplerPreset: vi.fn(),
    draft: {
      additionalInstructions: '',
      samplerPresetId: INHERIT_PRESET_VALUE,
      sampling: createEmptySamplingDraft(),
      systemPrompt: '',
      systemPromptOrigin: null,
    },
    errors: {},
    resetModelOverrides: vi.fn(),
    relinkSystemPrompt: vi.fn(),
    replaceSystemPrompt: vi.fn(),
    saveError: null,
    setAdditionalInstructions: vi.fn(),
    setSampling: vi.fn(),
    setSamplerPresetId: vi.fn(),
    setSystemPrompt: vi.fn(),
  };
}

async function renderModelTab(form: AutoSavedGenerationSettings) {
  return renderWithProviders(
    <ModelTab
      effectiveSampling={undefined}
      form={form}
      ignoredPresetId={null}
      modelBindingPresetId={null}
      settings={SETTINGS}
    />,
  );
}

describe('ModelTab', () => {
  it('labels every sampling row and the trim select from the sampler catalog', async () => {
    await renderModelTab(createForm());

    for (const field of SAMPLER_PARAMETER_FIELDS) {
      expect(screen.getByText(field.label).closest('label')?.htmlFor).toBe(`chat-sampling-${field.key}`);
      expect(screen.getByText(field.hint)).toBeTruthy();
    }
    const trimSelect = screen.getByRole('combobox', { name: new RegExp(CONTEXT_TRIM_FIELD.label) });
    const offered = within(trimSelect)
      .getAllByRole('option')
      .map((option) => option.textContent);

    expect(screen.getByText(CONTEXT_TRIM_FIELD.hint)).toBeTruthy();
    expect(offered).toEqual(CONTEXT_TRIM_FIELD.options.map((option) => option.label));
  });

  it('shows the chosen preset while it is also the inherited one, as when a restart hides the model binding', async () => {
    const chosen = { ...DEFAULT_PRESET, id: 'dolgiy', name: 'Долгий разговор' };
    const form = createForm();
    form.draft.samplerPresetId = chosen.id;
    const settings = {
      ...SETTINGS,
      sampler: { ...SETTINGS.sampler, activePresetId: chosen.id, presets: [DEFAULT_PRESET, chosen] },
    };
    await renderWithProviders(
      <ModelTab
        effectiveSampling={undefined}
        form={form}
        ignoredPresetId={null}
        modelBindingPresetId={null}
        settings={settings}
      />,
    );

    const presetSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Предустановка' });

    expect(presetSelect.selectedOptions[0]?.textContent).toBe('Долгий разговор — из настроек');
  });

  describe('while the preset chosen for the chat is gone', () => {
    const FIRST = { ...DEFAULT_PRESET, id: 'pervyy', name: 'Первый' };
    const BOUND = { ...DEFAULT_PRESET, id: 'dlya-modeli', maxTokens: 1024, name: 'Для модели' };
    const PRESETS = [FIRST, DEFAULT_PRESET, BOUND];

    async function renderWithMissingPreset(
      modelBindingPresetId: string | null,
      settings: SettingsOverviewResponse | undefined = {
        ...SETTINGS,
        sampler: { ...SETTINGS.sampler, presets: PRESETS },
      },
      ignoredPresetId: string | null = 'udalennyy',
    ) {
      const form = createForm();
      form.draft.samplerPresetId = 'udalennyy';
      await renderWithProviders(
        <ModelTab
          effectiveSampling={DEFAULT_PRESET}
          form={form}
          ignoredPresetId={ignoredPresetId}
          modelBindingPresetId={modelBindingPresetId}
          settings={settings}
        />,
      );

      return { form, select: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Предустановка' }) };
    }

    it.each([
      { modelBindingPresetId: 'dlya-modeli', replyLimit: '1024', used: '«Для модели» — от модели' },
      { modelBindingPresetId: null, replyLimit: '512', used: '«Основной» — из настроек' },
      { modelBindingPresetId: 'tozhe-udalennyy', replyLimit: '512', used: '«Основной» — из настроек' },
    ])('says it was not found and shows the values of $used', async ({ modelBindingPresetId, replyLimit, used }) => {
      const { select } = await renderWithMissingPreset(modelBindingPresetId);

      expect(select.selectedOptions[0]?.textContent).toBe('Предустановка не найдена');
      expect(
        screen.getByText(`Предустановка, выбранная для этого чата, не найдена. Вместо неё используется ${used}.`),
      ).toBeTruthy();
      expect((document.getElementById('chat-sampling-maxTokens') as HTMLInputElement).value).toBe(replyLimit);
    });

    it('names no replacement while the prompt preview has not reported the preset as ignored', async () => {
      await renderWithMissingPreset(null, undefined, null);

      expect(screen.getByText('Предустановка, выбранная для этого чата, не найдена.')).toBeTruthy();
      expect(screen.queryByText(/Вместо неё/u)).toBeNull();
    });

    it('lets the user agree with the preset used instead', async () => {
      const { form, select } = await renderWithMissingPreset('dlya-modeli');

      fireEvent.change(select, { target: { value: INHERIT_PRESET_VALUE } });

      expect(form.setSamplerPresetId).toHaveBeenCalledWith(INHERIT_PRESET_VALUE);
    });

    it('offers the name of the preset used instead for a new preset', async () => {
      await renderWithMissingPreset('dlya-modeli');

      fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения как предустановку' }));

      expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Название новой предустановки' }).value).toBe(
        'Для модели — свой',
      );
    });
  });

  it('does not call the chosen preset missing before the settings are read', async () => {
    const form = createForm();
    form.draft.samplerPresetId = 'dolgiy';
    await renderWithProviders(
      <ModelTab
        effectiveSampling={undefined}
        form={form}
        ignoredPresetId={null}
        modelBindingPresetId={null}
        settings={undefined}
      />,
    );

    expect(screen.queryByText(/не найдена/u)).toBeNull();
  });

  it('steps a row by its catalog step from the inherited preset value', async () => {
    const form = createForm();
    await renderModelTab(form);

    fireEvent.click(screen.getByRole('button', { name: 'Уменьшить Max Length на 16' }));

    expect(form.setSampling).toHaveBeenCalledWith('maxTokens', '496');
  });

  it('overrides the reply limit with no limit and shows what stays for the history', async () => {
    const form = createForm();
    await renderModelTab(form);

    expect((document.body.textContent ?? '').replace(/\u00a0/gu, ' ')).toContain(
      'На историю остаётся 7 680 из 8 192 токенов',
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));

    expect(form.setSampling).toHaveBeenCalledWith('maxTokens', 'unlimited', { immediate: true });
  });

  it('shows an overridden no limit as checked with an empty field, and unchecking returns to the preset', async () => {
    const form = createForm();
    form.draft.sampling.maxTokens = 'unlimited';
    await renderModelTab(form);
    const checkbox = screen.getByRole('checkbox', { name: 'Без лимита' }) as HTMLInputElement;

    expect(checkbox.checked).toBe(true);
    expect((document.getElementById('chat-sampling-maxTokens') as HTMLInputElement).value).toBe('');

    fireEvent.click(checkbox);

    expect(form.setSampling).toHaveBeenCalledWith('maxTokens', '', { immediate: true });
  });
});
