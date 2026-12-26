import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { offeredVariables } from '../../../test-support/offered-variables';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { INHERITED_SAMPLER_PRESET } from '../view-models/sampler-preset-choice';
import { createEmptySamplingDraft } from '../view-models/sampling-overrides';
import { CONSTRUCTOR_SYSTEM_PROMPT, type SystemPromptChoice } from '../view-models/system-prompt-choice';
import { FinalPromptSection } from './final-prompt-section';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '1111111111111111',
  baselineText: 'Копия из библиотеки.',
  promptId: 'Ведущий.json',
};

function formWith(prompt: SystemPromptChoice) {
  const replaceSystemPrompt = vi.fn();
  const setSystemPrompt = vi.fn();
  const form: AutoSavedGenerationSettings = {
    adoptSamplerPreset: vi.fn(),
    draft: {
      additionalInstructions: '',
      preset: INHERITED_SAMPLER_PRESET,
      prompt,
      sampling: createEmptySamplingDraft(),
    },
    errors: {},
    promptInEffect: prompt,
    relinkSystemPrompt: vi.fn(),
    replaceSystemPrompt,
    resetModelOverrides: vi.fn(),
    saveError: null,
    setAdditionalInstructions: vi.fn(),
    setSampling: vi.fn(),
    setSamplerPreset: vi.fn(),
    setSystemPrompt,
  };
  return { form, replaceSystemPrompt, setSystemPrompt };
}

function openSection() {
  fireEvent.click(screen.getByRole('button', { name: /Итоговый промпт/ }));
}

function promptInput(): HTMLTextAreaElement {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Итоговый промпт' });
}

describe('FinalPromptSection', () => {
  it.each<SystemPromptChoice>([
    { kind: 'manual', text: 'Ты . {{User}} и {{char}}' },
    { kind: 'library', origin: ORIGIN, text: 'Ты . {{User}} и {{char}}' },
  ])('offers and marks the template variables in the $kind prompt', (prompt) => {
    const { form, setSystemPrompt } = formWith(prompt);
    const { container } = render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();

    expect(offeredVariables(promptInput())).toEqual(TEMPLATE_VARIABLE_ALIASES.map((alias) => `{{${alias}}}`));
    expect([...container.querySelectorAll('mark')].map(({ textContent }) => textContent)).toEqual(['{{char}}']);

    promptInput().setSelectionRange(3, 3);
    fireEvent.click(screen.getByRole('button', { name: '{{scenario}}' }));
    expect(setSystemPrompt).toHaveBeenCalledWith('Ты {{scenario}}. {{User}} и {{char}}');
  });

  it('offers and marks nothing in the assembled prompt, where an insert would override it', () => {
    const { form } = formWith(CONSTRUCTOR_SYSTEM_PROMPT);
    const { container } = render(<FinalPromptSection assembledPrompt="Дословно: {{user}}" form={form} />);
    openSection();

    expect(promptInput().value).toBe('Дословно: {{user}}');
    expect(offeredVariables(promptInput())).toEqual([]);
    expect(container.querySelectorAll('mark')).toHaveLength(0);
  });

  it('keeps the textarea, and so the caret, when the first edit turns the assembled prompt into an own one', () => {
    const { rerender } = render(
      <FinalPromptSection assembledPrompt="Собранный" form={formWith(CONSTRUCTOR_SYSTEM_PROMPT).form} />,
    );
    openSection();
    const typedInto = promptInput();

    rerender(
      <FinalPromptSection assembledPrompt="Собранный" form={formWith({ kind: 'manual', text: 'Собранный!' }).form} />,
    );

    expect(promptInput()).toBe(typedInto);
    expect(offeredVariables(promptInput())).toHaveLength(TEMPLATE_VARIABLE_ALIASES.length);
  });

  it('asks before rebuilding over a hand-written prompt and keeps it on cancel', () => {
    const { form, replaceSystemPrompt } = formWith({ kind: 'manual', text: 'Свой текст' });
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
    expect(replaceSystemPrompt).toHaveBeenCalledWith(CONSTRUCTOR_SYSTEM_PROMPT);
  });

  it('asks before rebuilding over a library copy edited in the chat', () => {
    const { form, replaceSystemPrompt } = formWith({ kind: 'library', origin: ORIGIN, text: 'Правка' });
    render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(replaceSystemPrompt).not.toHaveBeenCalled();
  });

  it('drops the rebuild warning once the chat no longer holds text of its own', () => {
    const { form } = formWith({ kind: 'manual', text: 'Свой текст' });
    const { rerender } = render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();
    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));
    expect(screen.getByRole('alert')).toBeTruthy();

    const untouched = formWith({ kind: 'library', origin: ORIGIN, text: ORIGIN.baselineText });
    rerender(<FinalPromptSection assembledPrompt="" form={untouched.form} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByRole('button', { name: 'Собрать заново' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says an emptied hand-written prompt waits for text, and rebuilds it at once', () => {
    const { form, replaceSystemPrompt } = formWith({ kind: 'manual', text: '' });
    render(<FinalPromptSection assembledPrompt="Собранный промпт" form={form} />);
    openSection();

    expect(screen.getByText('Промпт сохранится, когда в нём появится текст')).toBeTruthy();
    expect(screen.queryByText(/собирается только из этого текста|больше не подставляются/u)).toBeNull();
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Итоговый промпт' }).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(replaceSystemPrompt).toHaveBeenCalledWith(CONSTRUCTOR_SYSTEM_PROMPT);
  });

  it('keeps an emptied library copy a library copy', () => {
    const { form } = formWith({ kind: 'library', origin: ORIGIN, text: '' });
    render(<FinalPromptSection assembledPrompt="Собранный промпт" form={form} />);
    openSection();

    expect(screen.getByText(/Промпт взят из библиотеки/u)).toBeTruthy();
    expect(screen.queryByText('Промпт сохранится, когда в нём появится текст')).toBeNull();
  });

  it('rebuilds an untouched library copy at once, since the library still holds it', () => {
    const { form, replaceSystemPrompt } = formWith({
      kind: 'library',
      origin: ORIGIN,
      text: ORIGIN.baselineText,
    });
    render(<FinalPromptSection assembledPrompt="" form={form} />);
    openSection();

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(replaceSystemPrompt).toHaveBeenCalledWith(CONSTRUCTOR_SYSTEM_PROMPT);
  });
});
