import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { type GenerationSettingsDraft, INHERIT_PRESET_VALUE } from '../view-models/generation-settings-draft';
import { createEmptySamplingDraft } from '../view-models/sampling-overrides';
import { FinalPromptSection } from './final-prompt-section';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '1111111111111111',
  baselineText: 'Копия из библиотеки.',
  promptId: 'Ведущий.json',
};

function formWith(prompt: Pick<GenerationSettingsDraft, 'systemPrompt' | 'systemPromptOrigin'>) {
  const replaceSystemPrompt = vi.fn();
  const form: AutoSavedGenerationSettings = {
    adoptSamplerPreset: vi.fn(),
    draft: {
      additionalInstructions: '',
      samplerPresetId: INHERIT_PRESET_VALUE,
      sampling: createEmptySamplingDraft(),
      ...prompt,
    },
    errors: {},
    relinkSystemPrompt: vi.fn(),
    replaceSystemPrompt,
    resetModelOverrides: vi.fn(),
    saveError: null,
    setAdditionalInstructions: vi.fn(),
    setSampling: vi.fn(),
    setSamplerPresetId: vi.fn(),
    setSystemPrompt: vi.fn(),
  };
  return { form, replaceSystemPrompt };
}

function openSection() {
  fireEvent.click(screen.getByRole('button', { name: /Итоговый промпт/ }));
}

describe('FinalPromptSection', () => {
  it('asks before rebuilding over a hand-written prompt and keeps it on cancel', () => {
    const { form, replaceSystemPrompt } = formWith({ systemPrompt: 'Свой текст', systemPromptOrigin: null });
    render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));
    expect(replaceSystemPrompt).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Текст промпта в этом чате пропадёт');
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(replaceSystemPrompt).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Собрать заново' }));
    expect(replaceSystemPrompt).toHaveBeenCalledWith('', null);
  });

  it('asks before rebuilding over a library copy edited in the chat', () => {
    const { form, replaceSystemPrompt } = formWith({ systemPrompt: 'Правка', systemPromptOrigin: ORIGIN });
    render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(replaceSystemPrompt).not.toHaveBeenCalled();
  });

  it('drops the rebuild warning once the chat no longer holds text of its own', () => {
    const { form } = formWith({ systemPrompt: 'Свой текст', systemPromptOrigin: null });
    const { rerender } = render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();
    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));
    expect(screen.getByRole('alert')).toBeTruthy();

    const untouched = formWith({ systemPrompt: ORIGIN.baselineText, systemPromptOrigin: ORIGIN });
    rerender(<FinalPromptSection assembledPrompt="" form={untouched.form} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByRole('button', { name: 'Собрать заново' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('rebuilds an untouched library copy at once, since the library still holds it', () => {
    const { form, replaceSystemPrompt } = formWith({
      systemPrompt: ORIGIN.baselineText,
      systemPromptOrigin: ORIGIN,
    });
    render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(replaceSystemPrompt).toHaveBeenCalledWith('', null);
  });
});
