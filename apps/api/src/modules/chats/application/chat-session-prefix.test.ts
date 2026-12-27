import { describe, expect, it } from 'vitest';

import {
  type ChatMessageRecord,
  type ChatSessionRecord,
  type ChatWorldNotesRecord,
  createDefaultChatGenerationSettings,
  createDefaultChatWorldNotes,
} from '../domain/chat-records.js';
import { worldNotesCoverageOf } from '../domain/world-notes-coverage.js';
import { recordWorldNotesSnapshot } from '../domain/world-notes-history.js';
import { chatSessionPrefixOf } from './chat-session-prefix.js';

const STAMP = '2026-12-07T09:00:00.000Z';

const MESSAGES: readonly ChatMessageRecord[] = [
  ['user', 'Я стучу в дверь маяка.'],
  ['assistant', 'Открывает Ингрид с повязкой на глазу.'],
  ['user', 'Я спрашиваю про корабль.'],
  ['assistant', 'Корабль «Сельма» разбился в шторм.'],
].map(([role, content], index) => ({
  attachments: [],
  content: content ?? '',
  createdAt: STAMP,
  id: `маяк:${index + 1}`,
  reasoning: null,
  role: role === 'user' ? 'user' : 'assistant',
  stoppedAtTokenLimit: false,
}));

function modelNotesThrough(...messageCounts: number[]): ChatWorldNotesRecord {
  return messageCounts.reduce<ChatWorldNotesRecord>(
    (notes, count) => {
      const coverage = worldNotesCoverageOf(MESSAGES.slice(0, count));

      return {
        ...recordWorldNotesSnapshot(notes, {
          anchor: coverage,
          chronicle: { from: 0, to: 0 },
          coverage,
          text: `Заметки после ${count} сообщений`,
          updatedAt: STAMP,
          updatedBy: 'model',
        }),
        revision: notes.revision + 1,
      };
    },
    { ...createDefaultChatWorldNotes(), enabled: true },
  );
}

function storedSession(worldNotes: ChatWorldNotesRecord): ChatSessionRecord {
  return {
    characterId: null,
    characterName: null,
    chat: {
      characterId: null,
      characterName: null,
      createdAt: STAMP,
      id: 'маяк',
      lastMessagePreview: MESSAGES.at(-1)?.content ?? null,
      lorebookIds: [],
      messageCount: MESSAGES.length,
      scenarioId: null,
      scenarioName: null,
      title: 'Маяк',
      updatedAt: STAMP,
    },
    generationSettings: createDefaultChatGenerationSettings(),
    lorebookIds: [],
    messages: [...MESSAGES],
    scenarioId: null,
    scenarioName: null,
    userName: 'Вера',
    worldNotes,
  };
}

describe('chatSessionPrefixOf', () => {
  it('keeps the first messages and describes the chat by the last one it keeps', () => {
    const prefix = chatSessionPrefixOf(storedSession(createDefaultChatWorldNotes()), 3);

    expect(prefix.messages).toEqual(MESSAGES.slice(0, 3));
    expect(prefix.chat).toMatchObject({ lastMessagePreview: 'Я спрашиваю про корабль.', messageCount: 3 });
  });

  it('rolls the world notes back to the version written before the messages it leaves out', () => {
    const session = storedSession(modelNotesThrough(2, 4));

    const prefix = chatSessionPrefixOf(session, 3);

    expect(prefix.worldNotes).toMatchObject({
      anchor: worldNotesCoverageOf(MESSAGES.slice(0, 2)),
      text: 'Заметки после 2 сообщений',
    });
    expect(session.worldNotes.text).toBe('Заметки после 4 сообщений');
    expect(session.messages).toHaveLength(4);
  });
});
