import { describe, expect, it } from 'vitest';

import { ChatTranscriptChangedError } from '../domain/chat-errors.js';
import { assertTrailingMessages } from './assert-trailing-messages.js';
import type { TranscriptMessageFingerprint } from './transcript-precondition.js';

const TRANSCRIPT = [
  { content: 'Расскажи анекдот.', role: 'user' },
  { content: 'Заходит как-то улитка в бар,', role: 'assistant' },
  { content: 'а бармен её выставляет.', role: 'assistant' },
] as const satisfies readonly TranscriptMessageFingerprint[];

const PLANNED_REPLIES: readonly TranscriptMessageFingerprint[] = TRANSCRIPT.slice(1);

describe('assertTrailingMessages', () => {
  it('accepts exactly the trailing replies it was planned for', () => {
    expect(() => assertTrailingMessages('анекдот', TRANSCRIPT, PLANNED_REPLIES)).not.toThrow();
  });

  it('accepts an empty plan', () => {
    expect(() => assertTrailingMessages('анекдот', TRANSCRIPT, [])).not.toThrow();
  });

  it.each([
    {
      name: 'another reply was appended',
      messages: [...TRANSCRIPT, { content: 'Через неделю она возвращается.', role: 'assistant' as const }],
    },
    {
      name: 'one of the planned replies was edited',
      messages: [
        TRANSCRIPT[0],
        { content: 'Заходит как-то черепаха в бар,', role: 'assistant' as const },
        TRANSCRIPT[2],
      ],
    },
    {
      name: 'one of the planned replies was deleted',
      messages: TRANSCRIPT.slice(0, 2),
    },
    {
      name: 'the transcript is shorter than the plan',
      messages: [],
    },
  ])('refuses a replacement when $name', ({ messages }) => {
    expect(() => assertTrailingMessages('анекдот', messages, PLANNED_REPLIES)).toThrow(
      new ChatTranscriptChangedError('анекдот'),
    );
  });
});
