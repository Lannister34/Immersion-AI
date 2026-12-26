import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import {
  CONSTRUCTOR_SYSTEM_PROMPT,
  relinkSystemPromptChoice,
  type SystemPromptChoice,
  systemPromptChoicesEqual,
  toStoredSystemPrompt,
  toSystemPromptChoice,
  withSystemPromptText,
  wouldLoseChatText,
} from './system-prompt-choice';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '1111111111111111',
  baselineText: 'Версия из библиотеки.',
  promptId: 'Ведущий.json',
};
const NEW_ORIGIN: ChatSystemPromptOriginDto = { ...ORIGIN, baselineRevision: '2222222222222222' };
const EMPTIED: SystemPromptChoice = { kind: 'manual', text: ' \n' };
const MANUAL: SystemPromptChoice = { kind: 'manual', text: 'Свой текст' };
const COPY: SystemPromptChoice = { kind: 'library', origin: ORIGIN, text: ORIGIN.baselineText };

describe('toSystemPromptChoice', () => {
  it.each([
    ['no prompt of its own', { systemPrompt: null, systemPromptOrigin: null }, CONSTRUCTOR_SYSTEM_PROMPT],
    ['a hand-written prompt', { systemPrompt: 'Свой текст', systemPromptOrigin: null }, MANUAL],
    [
      'an empty prompt, which the server sends as it is',
      { systemPrompt: '', systemPromptOrigin: null },
      { kind: 'manual', text: '' },
    ],
    [
      'an emptied library copy',
      { systemPrompt: '', systemPromptOrigin: ORIGIN },
      { kind: 'library', origin: ORIGIN, text: '' },
    ],
  ])('tells %s apart and stores it back unchanged', (_label, stored, choice) => {
    const read = toSystemPromptChoice(stored);

    expect(read).toEqual(choice);
    expect(toStoredSystemPrompt(read)).toEqual(stored);
  });
});

describe('withSystemPromptText', () => {
  it('clearing a manual prompt keeps manual mode, and clearing a library copy keeps its origin', () => {
    expect(withSystemPromptText(MANUAL, '')).toEqual({ kind: 'manual', text: '' });
    expect(withSystemPromptText(COPY, '')).toEqual({ ...COPY, text: '' });
  });

  it('starts a manual prompt from the assembled one', () => {
    expect(withSystemPromptText(CONSTRUCTOR_SYSTEM_PROMPT, 'Собранный, с правкой')).toEqual({
      kind: 'manual',
      text: 'Собранный, с правкой',
    });
  });
});

describe('systemPromptChoicesEqual', () => {
  it('compares by value and tells an emptied manual prompt from the constructor', () => {
    expect(systemPromptChoicesEqual(COPY, { ...COPY, origin: { ...ORIGIN } })).toBe(true);
    expect(systemPromptChoicesEqual(COPY, { ...COPY, origin: NEW_ORIGIN })).toBe(false);
    expect(systemPromptChoicesEqual({ kind: 'manual', text: '' }, CONSTRUCTOR_SYSTEM_PROMPT)).toBe(false);
    expect(systemPromptChoicesEqual({ kind: 'manual', text: ORIGIN.baselineText }, COPY)).toBe(false);
  });
});

describe('wouldLoseChatText', () => {
  it('protects a hand-written prompt and an edited copy, not an emptied one, an untouched copy or the constructor', () => {
    expect(wouldLoseChatText(MANUAL)).toBe(true);
    expect(wouldLoseChatText({ ...COPY, text: 'Правка' })).toBe(true);
    expect(wouldLoseChatText({ ...COPY, text: '' })).toBe(true);
    expect(wouldLoseChatText(EMPTIED)).toBe(false);
    expect(wouldLoseChatText(COPY)).toBe(false);
    expect(wouldLoseChatText(CONSTRUCTOR_SYSTEM_PROMPT)).toBe(false);
  });
});

describe('relinkSystemPromptChoice', () => {
  it('links the text the chat holds by now', () => {
    const typedMeanwhile: SystemPromptChoice = { kind: 'manual', text: 'Свой текст, дальше' };

    expect(relinkSystemPromptChoice(typedMeanwhile, MANUAL, ORIGIN)).toEqual({
      kind: 'library',
      origin: ORIGIN,
      text: 'Свой текст, дальше',
    });
    expect(relinkSystemPromptChoice({ ...COPY, text: '' }, COPY, NEW_ORIGIN)).toEqual({
      kind: 'library',
      origin: NEW_ORIGIN,
      text: '',
    });
  });

  it.each([
    ['moved to the constructor', CONSTRUCTOR_SYSTEM_PROMPT, COPY],
    ['moved to another library prompt', { ...COPY, origin: { ...ORIGIN, promptId: 'Другой.json' } }, COPY],
    ['emptied its manual prompt', EMPTIED, MANUAL],
  ])('leaves a chat alone that %s', (_label, choice, startedFrom) => {
    expect(relinkSystemPromptChoice(choice, startedFrom, NEW_ORIGIN)).toBe(choice);
  });
});
