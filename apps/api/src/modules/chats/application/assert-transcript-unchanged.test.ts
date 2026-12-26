import { describe, expect, it } from 'vitest';

import { ChatTranscriptChangedError } from '../domain/chat-errors.js';
import { assertTranscriptUnchanged } from './assert-transcript-unchanged.js';
import type { TranscriptMessageFingerprint } from './transcript-precondition.js';
import { transcriptPreconditionOf } from './transcript-precondition-of.js';

const READ_TRANSCRIPT = [
  { content: 'Расскажи про маяк.', role: 'user' },
  { content: 'Маяк стоит на скале с 1874 года.', role: 'assistant' },
  { content: 'А кто его смотритель?', role: 'user' },
] as const satisfies readonly TranscriptMessageFingerprint[];

const CHANGED_TRANSCRIPTS: ReadonlyArray<{
  readonly name: string;
  readonly messages: readonly TranscriptMessageFingerprint[];
}> = [
  {
    name: 'the last message changed',
    messages: [...READ_TRANSCRIPT.slice(0, 2), { content: 'А кто его смотритель сейчас?', role: 'user' }],
  },
  {
    name: 'a middle message was removed',
    messages: [READ_TRANSCRIPT[0], READ_TRANSCRIPT[2]],
  },
  {
    name: 'a message was appended',
    messages: [...READ_TRANSCRIPT, { content: 'Ответь, пожалуйста.', role: 'user' }],
  },
  {
    name: 'the last message was deleted and another one appended in its place',
    messages: [...READ_TRANSCRIPT.slice(0, 2), { content: 'Лучше про шторм.', role: 'user' }],
  },
  {
    name: 'the last message kept its text but changed its role',
    messages: [...READ_TRANSCRIPT.slice(0, 2), { content: 'А кто его смотритель?', role: 'assistant' }],
  },
  {
    name: 'every message was removed',
    messages: [],
  },
];

describe('assertTranscriptUnchanged', () => {
  it('accepts the transcript it was read from', () => {
    expect(() =>
      assertTranscriptUnchanged('маяк', [...READ_TRANSCRIPT], transcriptPreconditionOf(READ_TRANSCRIPT)),
    ).not.toThrow();
  });

  it('accepts a middle edit, which the count and the last message cannot see', () => {
    const editedMiddle = [READ_TRANSCRIPT[0], { content: 'Маяк стоит на скале.', role: 'assistant' as const }];

    expect(() =>
      assertTranscriptUnchanged(
        'маяк',
        [...editedMiddle, READ_TRANSCRIPT[2]],
        transcriptPreconditionOf(READ_TRANSCRIPT),
      ),
    ).not.toThrow();
  });

  it.each(CHANGED_TRANSCRIPTS)('refuses when $name', ({ messages }) => {
    expect(() => assertTranscriptUnchanged('маяк', messages, transcriptPreconditionOf(READ_TRANSCRIPT))).toThrow(
      new ChatTranscriptChangedError('маяк'),
    );
  });

  it('accepts an empty transcript that is still empty and refuses one that is not', () => {
    const empty = transcriptPreconditionOf([]);

    expect(() => assertTranscriptUnchanged('пустой', [], empty)).not.toThrow();
    expect(() => assertTranscriptUnchanged('пустой', [READ_TRANSCRIPT[0]], empty)).toThrow(ChatTranscriptChangedError);
  });
});
