import type { PromptVariableSource } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { renderChatGreeting } from './chat-greeting.js';

const NARRATOR_ONLY: PromptVariableSource = {
  character: null,
  scenario: null,
  user: { name: 'Миша', persona: null },
};

const WITH_KAMILA: PromptVariableSource = {
  ...NARRATOR_ONLY,
  character: { description: null, mesExample: null, name: 'Камила', personality: null },
};

describe('renderChatGreeting', () => {
  it('substitutes the user and character names', () => {
    expect(renderChatGreeting('— Привет, {{user}}. Я {{char}}.', WITH_KAMILA)).toBe('— Привет, Миша. Я Камила.');
  });

  it('keeps a greeting without placeholders as it was written', () => {
    expect(renderChatGreeting('Лёд ещё пустой.', NARRATOR_ONLY)).toBe('Лёд ещё пустой.');
  });

  it('drops a character placeholder when the chat has no character', () => {
    expect(renderChatGreeting('{{char}} молчит, {{user}}.', NARRATOR_ONLY)).toBe('молчит, Миша.');
  });

  it('resolves the scenario placeholder from the bound scenario', () => {
    const greeting = renderChatGreeting('Сцена: {{scenario}}', {
      ...NARRATOR_ONLY,
      scenario: { content: 'Ледовая арена, поздний вечер.' },
    });

    expect(greeting).toBe('Сцена: Ледовая арена, поздний вечер.');
  });
});
