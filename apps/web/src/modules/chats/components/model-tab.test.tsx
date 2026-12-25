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
    <ModelTab effectiveSampling={undefined} form={form} modelBindingPresetId={null} settings={SETTINGS} />,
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
      <ModelTab effectiveSampling={undefined} form={form} modelBindingPresetId={null} settings={settings} />,
    );

    const presetSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Предустановка' });

    expect(presetSelect.selectedOptions[0]?.textContent).toBe('Долгий разговор — из настроек');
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
