import type { InheritedSamplerPreset } from '@immersion/contracts/generation';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { buildSamplerPreset } from '../../../test-support/sampler-preset-fixture';
import { CONTEXT_TRIM_FIELD, DEFAULT_REPLY_TOKEN_LIMIT, SAMPLER_PARAMETER_FIELDS } from '../../settings';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { INHERITED_SAMPLER_PRESET } from '../view-models/sampler-preset-choice';
import { createEmptySamplingDraft } from '../view-models/sampling-overrides';
import { CONSTRUCTOR_SYSTEM_PROMPT } from '../view-models/system-prompt-choice';
import { ModelTab } from './model-tab';

const DEFAULT_PRESET = buildSamplerPreset({ id: 'default', name: 'Основной' });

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

const DEFAULT_INHERITED: InheritedSamplerPreset = { id: 'default', source: 'active_preset' };

function createForm(): AutoSavedGenerationSettings {
  return {
    adoptSamplerPreset: vi.fn(),
    draft: {
      additionalInstructions: '',
      preset: INHERITED_SAMPLER_PRESET,
      prompt: CONSTRUCTOR_SYSTEM_PROMPT,
      sampling: createEmptySamplingDraft(),
    },
    errors: {},
    promptInEffect: CONSTRUCTOR_SYSTEM_PROMPT,
    resetModelOverrides: vi.fn(),
    relinkSystemPrompt: vi.fn(),
    replaceSystemPrompt: vi.fn(),
    saveError: null,
    setAdditionalInstructions: vi.fn(),
    setSampling: vi.fn(),
    setSamplerPreset: vi.fn(),
    setSystemPrompt: vi.fn(),
  };
}

async function renderModelTab(form: AutoSavedGenerationSettings) {
  return renderWithProviders(
    <ModelTab
      effectiveSampling={undefined}
      form={form}
      ignoredPresetId={null}
      inheritedPreset={DEFAULT_INHERITED}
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

  it('shows a pinned preset as pinned while it is also the inherited one, as when a restart hides the model', async () => {
    const chosen = { ...DEFAULT_PRESET, id: 'dolgiy', name: 'Долгий разговор' };
    const form = createForm();
    form.draft.preset = { kind: 'pinned', presetId: chosen.id };
    const settings = {
      ...SETTINGS,
      sampler: { ...SETTINGS.sampler, activePresetId: chosen.id, presets: [DEFAULT_PRESET, chosen] },
    };
    await renderWithProviders(
      <ModelTab
        effectiveSampling={undefined}
        form={form}
        ignoredPresetId={null}
        inheritedPreset={{ id: chosen.id, source: 'active_preset' }}
        settings={settings}
      />,
    );

    const presetSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Предустановка' });

    expect(presetSelect.selectedOptions[0]?.textContent).toBe('Долгий разговор');
  });

  describe('while the preset chosen for the chat is gone', () => {
    const FIRST = { ...DEFAULT_PRESET, id: 'pervyy', name: 'Первый' };
    const BOUND = { ...DEFAULT_PRESET, id: 'dlya-modeli', maxTokens: 1024, name: 'Для модели' };
    const PRESETS = [FIRST, DEFAULT_PRESET, BOUND];
    const MISSING_ID = 'udalennyy';
    const BOUND_INHERITED: InheritedSamplerPreset = { id: BOUND.id, source: 'model_binding' };

    async function renderWithMissingPreset(
      inheritedPreset: InheritedSamplerPreset,
      ignoredPresetId: string | null = MISSING_ID,
    ) {
      const form = createForm();
      form.draft.preset = { kind: 'pinned', presetId: MISSING_ID };
      await renderWithProviders(
        <ModelTab
          effectiveSampling={DEFAULT_PRESET}
          form={form}
          ignoredPresetId={ignoredPresetId}
          inheritedPreset={inheritedPreset}
          settings={{ ...SETTINGS, sampler: { ...SETTINGS.sampler, presets: PRESETS } }}
        />,
      );

      return { form, select: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Предустановка' }) };
    }

    it.each([
      { inheritedPreset: BOUND_INHERITED, replyLimit: '1024', used: '«Для модели» — от модели' },
      { inheritedPreset: DEFAULT_INHERITED, replyLimit: '512', used: '«Основной» — из настроек' },
    ])('says it was not found and shows the values of $used', async ({ inheritedPreset, replyLimit, used }) => {
      const { select } = await renderWithMissingPreset(inheritedPreset);

      expect(select.selectedOptions[0]?.textContent).toBe('Предустановка не найдена');
      expect(
        screen.getByText(`Предустановка, выбранная для этого чата, не найдена. Вместо неё используется ${used}.`),
      ).toBeTruthy();
      expect((document.getElementById('chat-sampling-maxTokens') as HTMLInputElement).value).toBe(replyLimit);
    });

    it('names no replacement while the prompt preview has not reported the preset as ignored', async () => {
      await renderWithMissingPreset(DEFAULT_INHERITED, null);

      expect(screen.getByText('Предустановка, выбранная для этого чата, не найдена.')).toBeTruthy();
      expect(screen.queryByText(/Вместо неё/u)).toBeNull();
    });

    it('lets the user agree with the preset used instead', async () => {
      const { form, select } = await renderWithMissingPreset(BOUND_INHERITED);

      const agreed = Array.from(select.options).find((option) => option.text === 'Для модели — от модели');
      fireEvent.change(select, { target: { value: agreed?.value } });

      expect(form.setSamplerPreset).toHaveBeenCalledWith(INHERITED_SAMPLER_PRESET);
    });

    it('offers the name of the preset used instead for a new preset', async () => {
      await renderWithMissingPreset(BOUND_INHERITED);

      fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения как предустановку' }));

      expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Название новой предустановки' }).value).toBe(
        'Для модели — свой',
      );
    });
  });

  it('does not call the chosen preset missing before the settings are read', async () => {
    const form = createForm();
    form.draft.preset = { kind: 'pinned', presetId: 'dolgiy' };
    await renderWithProviders(
      <ModelTab
        effectiveSampling={undefined}
        form={form}
        ignoredPresetId={null}
        inheritedPreset={undefined}
        settings={undefined}
      />,
    );

    expect(screen.queryByText(/не найдена/u)).toBeNull();
  });

  it('changes no value by a button or the checkbox while the inherited one is unknown, but takes a typed one', async () => {
    const form = createForm();
    await renderWithProviders(
      <ModelTab
        effectiveSampling={undefined}
        form={form}
        ignoredPresetId={null}
        inheritedPreset={undefined}
        settings={SETTINGS}
      />,
    );
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: /Temperature/u });

    fireEvent.click(screen.getByRole('button', { name: /Увеличить Temperature/u }));
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Без лимита' }).disabled).toBe(true);
    expect(form.setSampling).not.toHaveBeenCalled();
    expect(field.value).toBe('');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: new RegExp(CONTEXT_TRIM_FIELD.label) }).value).toBe(
      '',
    );

    fireEvent.change(field, { target: { value: '0.7' } });
    expect(form.setSampling).toHaveBeenCalledWith('temperature', '0.7');
  });

  it.each([
    ['nothing is known about the inherited one', { effectiveSampling: undefined, settings: SETTINGS }],
    [
      'only the limit of the chat itself is known',
      { effectiveSampling: { ...DEFAULT_PRESET, maxTokens: 'unlimited' as const }, settings: undefined },
    ],
  ])('returns an unchecked no limit to the preset while %s', async (_label, known) => {
    const form = createForm();
    form.draft.sampling.maxTokens = 'unlimited';
    await renderWithProviders(<ModelTab form={form} ignoredPresetId={null} inheritedPreset={undefined} {...known} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));

    expect(form.setSampling).toHaveBeenCalledExactlyOnceWith('maxTokens', '', { immediate: true });
  });

  it.each([
    '',
    'unlimited',
  ])('sets the default limit when no limit is unchecked over a preset without one', async (own) => {
    const form = createForm();
    form.draft.sampling.maxTokens = own;
    await renderWithProviders(
      <ModelTab
        effectiveSampling={undefined}
        form={form}
        ignoredPresetId={null}
        inheritedPreset={DEFAULT_INHERITED}
        settings={{
          ...SETTINGS,
          sampler: { ...SETTINGS.sampler, presets: [{ ...DEFAULT_PRESET, maxTokens: 'unlimited' }] },
        }}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Без лимита' }));

    expect(form.setSampling).toHaveBeenCalledExactlyOnceWith('maxTokens', String(DEFAULT_REPLY_TOKEN_LIMIT), {
      immediate: true,
    });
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
