import { describe, expect, it } from 'vitest';

import { ChatMessageNotFoundError, ChatTranscriptChangedError } from './chat-errors.js';
import { type ChatWorldNotesRecord, createDefaultChatWorldNotes } from './chat-records.js';
import type { ChatTranscript } from './chat-transcript.js';
import { newChatTranscript } from './new-chat-transcript.js';
import {
  appendMessages,
  continueLastAssistantMessage,
  removeMessage,
  replaceMessageContent,
  replaceTrailingMessages,
  truncateMessagesFrom,
} from './transcript-message-edits.js';
import { transcriptPreconditionOf } from './transcript-precondition-of.js';
import { worldNotesCoverageOf } from './world-notes-coverage.js';

const AT = '2026-01-01T00:00:00.000Z';
const QUESTION = { content: 'Кто живёт на маяке?', createdAt: AT, role: 'user' } as const;
const REPLY = { content: 'Смотритель', createdAt: AT, role: 'assistant', stoppedAtTokenLimit: true } as const;

function transcript(): ChatTranscript {
  const coverage = worldNotesCoverageOf([QUESTION, REPLY]);
  const worldNotes: ChatWorldNotesRecord = {
    ...createDefaultChatWorldNotes(),
    anchor: coverage,
    coverage,
    enabled: true,
    revision: 1,
    text: 'На маяке живёт смотритель.',
    updatedAt: AT,
    updatedBy: 'model',
  };

  return newChatTranscript({
    createdAt: AT,
    id: 'чат',
    seedMessages: [QUESTION, REPLY],
    title: 'Маяк',
    userName: 'Вера',
    worldNotes,
  });
}

function contentsOf({ messages }: ChatTranscript): string[] {
  return messages.map(({ content }) => content);
}

function continuation(overrides: { expectedContentPrefix?: string; expectedMessageIndex?: number } = {}) {
  return {
    continuation: ' Ингрид.',
    expectedContentPrefix: REPLY.content,
    expectedMessageIndex: 2,
    stoppedAtTokenLimit: false,
    ...overrides,
  };
}

describe('transcript message edits', () => {
  it('appends messages after the ones it keeps, and nothing for an empty list', () => {
    const before = transcript();
    const appended = appendMessages(before, [{ content: 'Один?', createdAt: AT, role: 'user' }]);

    expect(contentsOf(appended)).toEqual([QUESTION.content, REPLY.content, 'Один?']);
    expect(appended.messages[0]).toBe(before.messages[0]);
    expect(appendMessages(before, [])).toBe(before);
  });

  it('edits one message, clearing its token-limit mark and leaving the others as the same objects', () => {
    const before = transcript();
    const edited = replaceMessageContent(before, 2, 'Мальчик Тим');

    expect(edited.messages[0]).toBe(before.messages[0]);
    expect(edited.messages[1]).toMatchObject({ content: 'Мальчик Тим', stoppedAtTokenLimit: false });
  });

  it('continues the last reply and moves the notes anchor along with it', () => {
    const continued = continueLastAssistantMessage(transcript(), continuation());

    expect(contentsOf(continued)).toEqual([QUESTION.content, 'Смотритель Ингрид.']);
    expect(continued.header.worldNotes).toMatchObject({
      anchor: worldNotesCoverageOf(continued.messages),
      text: 'На маяке живёт смотритель.',
    });
  });

  it.each([
    ['its text no longer starts as it did', transcript(), continuation({ expectedContentPrefix: 'Мальчик' })],
    ['it moved', transcript(), continuation({ expectedMessageIndex: 1 })],
    ['a user message follows it', appendMessages(transcript(), [QUESTION]), continuation({ expectedMessageIndex: 3 })],
    ['the chat is empty', truncateMessagesFrom(transcript(), 1), continuation({ expectedMessageIndex: 0 })],
  ])('refuses to continue the last reply when %s', (_name, chat, input) => {
    expect(() => continueLastAssistantMessage(chat, input)).toThrow(ChatTranscriptChangedError);
  });

  it('removes one message and drops everything from a message on', () => {
    expect(contentsOf(removeMessage(transcript(), 1))).toEqual([REPLY.content]);
    expect(contentsOf(truncateMessagesFrom(transcript(), 2))).toEqual([QUESTION.content]);
  });

  it.each([
    ['editing', (chat: ChatTranscript) => replaceMessageContent(chat, 2, 'Мальчик Тим')],
    ['removing', (chat: ChatTranscript) => removeMessage(chat, 2)],
    ['truncating', (chat: ChatTranscript) => truncateMessagesFrom(chat, 2)],
  ])('takes back the notes written after a reply when %s it', (_name, edit) => {
    expect(edit(transcript()).header.worldNotes.text).toBe('');
  });

  it.each([0, 3, 1.5, Number.NaN])('refuses message %d, which the chat does not have', (index) => {
    for (const edit of [
      () => replaceMessageContent(transcript(), index, 'х'),
      () => removeMessage(transcript(), index),
      () => truncateMessagesFrom(transcript(), index),
    ]) {
      expect(edit).toThrow(ChatMessageNotFoundError);
    }
  });

  it('replaces the trailing replies it was planned for and refuses a transcript that changed since', () => {
    const chat = transcript();
    const replacement = { content: 'Мальчик Тим', createdAt: AT, role: 'assistant' } as const;
    const plan = {
      answered: QUESTION,
      expected: transcriptPreconditionOf(chat.messages),
      replaced: [REPLY],
      replacement,
    };

    expect(contentsOf(replaceTrailingMessages(chat, plan))).toEqual([QUESTION.content, 'Мальчик Тим']);
    expect(() => replaceTrailingMessages(replaceMessageContent(chat, 1, 'Кто там?'), plan)).toThrow(
      ChatTranscriptChangedError,
    );
  });
});
