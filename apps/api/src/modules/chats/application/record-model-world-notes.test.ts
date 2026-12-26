import path from 'node:path';

import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { createTemporaryProject } from '../../../test-support/temporary-project.js';
import {
  type AppendChatMessageInput,
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
} from '../domain/chat-records.js';
import { touchTranscript } from '../domain/transcript-header-edits.js';
import { replaceMessageContent } from '../domain/transcript-message-edits.js';
import { worldNotesCoverageOf } from '../domain/world-notes-coverage.js';
import { FileChatRepository } from '../infrastructure/file-chat-repository.js';
import { recordModelWorldNotes } from './record-model-world-notes.js';

const CREATED_AT = '2026-12-03T09:00:00.000Z';
const CHAT_ID = 'notes-chat';
const OPENING: AppendChatMessageInput = { content: 'Картинка: маяк 🌫️', createdAt: CREATED_AT, role: 'user' };
const FIRST_REPLY: AppendChatMessageInput = {
  content: 'Смотритель — Ингрид.',
  createdAt: CREATED_AT,
  role: 'assistant',
};
const SECOND_QUESTION: AppendChatMessageInput = { content: 'Стучу в дверь.', createdAt: CREATED_AT, role: 'user' };
const SECOND_REPLY: AppendChatMessageInput = {
  content: 'Ингрид открывает: повязка на глазу.',
  createdAt: CREATED_AT,
  role: 'assistant',
};
const EARLY_NOTES = 'Ингрид — смотритель маяка.';
const LATE_NOTES = 'Ингрид — смотритель маяка, повязка на левом глазу.';

const EARLY_COVERAGE = worldNotesCoverageOf([OPENING, FIRST_REPLY]);
const FULL_COVERAGE = worldNotesCoverageOf([OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY]);

function notesAfterFirstReply(): ChatWorldNotesRecord {
  return {
    ...createDefaultChatWorldNotes(),
    anchor: EARLY_COVERAGE,
    coverage: EARLY_COVERAGE,
    enabled: true,
    pinned: 'Игрок — археолог Вера.',
    revision: 2,
    text: EARLY_NOTES,
    updatedAt: CREATED_AT,
    updatedBy: 'model',
  };
}

describe('recordModelWorldNotes', () => {
  let repository: FileChatRepository;
  const clock = createManualClock({ start: new Date('2026-12-03T10:00:00.000Z'), stepMs: 0 });

  beforeEach(async () => {
    const project = await createTemporaryProject('empty');
    onTestFinished(() => project.remove());
    repository = new FileChatRepository({
      chatsDirectory: path.join(project.dataRoot, 'chats'),
      logger: createCapturingLogger().logger,
      writeQueue: createKeyedSerialQueue(),
    });
  });

  async function createChat(worldNotes: ChatWorldNotesRecord): Promise<void> {
    await repository.create({
      createdAt: CREATED_AT,
      id: CHAT_ID,
      seedMessages: [OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY],
      title: 'Маяк',
      userName: 'Вера',
      worldNotes,
    });
  }

  async function storedNotes(): Promise<ChatWorldNotesRecord | undefined> {
    return (await repository.read(CHAT_ID))?.worldNotes;
  }

  function record(text: string | null, expectedRevision = 2, chronicle = { from: 0, to: 0 }) {
    return recordModelWorldNotes(
      {
        chatId: CHAT_ID,
        chronicle,
        coveredMessages: [OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY],
        expectedRevision,
        text,
      },
      { clock, transcripts: repository },
    );
  }

  it('writes new notes as the model, anchored to the transcript it read, and keeps the old ones in the history', async () => {
    await createChat(notesAfterFirstReply());

    expect(await record(LATE_NOTES)).toBe('written');
    expect(await storedNotes()).toEqual({
      ...notesAfterFirstReply(),
      anchor: FULL_COVERAGE,
      coverage: FULL_COVERAGE,
      history: [
        {
          anchor: EARLY_COVERAGE,
          chronicle: { from: 0, to: 0 },
          coverage: EARLY_COVERAGE,
          text: EARLY_NOTES,
          updatedAt: CREATED_AT,
          updatedBy: 'model',
        },
      ],
      revision: 3,
      text: LATE_NOTES,
      updatedAt: '2026-12-03T10:00:00.000Z',
    });
  });

  it('leaves the chat where it is in the list: a model write does not touch its last activity', async () => {
    await createChat(notesAfterFirstReply());
    const before = (await repository.read(CHAT_ID))?.chat.updatedAt;

    await record(LATE_NOTES);
    await record(null, 3);

    expect((await repository.read(CHAT_ID))?.chat.updatedAt).toBe(before);
  });

  it('only moves the coverage forward when the model found nothing new, without a new revision', async () => {
    await createChat(notesAfterFirstReply());

    expect(await record(null)).toBe('unchanged');
    expect(await storedNotes()).toMatchObject({
      anchor: FULL_COVERAGE,
      coverage: FULL_COVERAGE,
      history: [{ anchor: EARLY_COVERAGE, text: EARLY_NOTES }],
      revision: 2,
      text: EARLY_NOTES,
      updatedAt: CREATED_AT,
    });
  });

  it('records nothing when the model confirms notes that already cover the transcript', async () => {
    await createChat({ ...notesAfterFirstReply(), anchor: FULL_COVERAGE, coverage: FULL_COVERAGE });

    expect(await record(null)).toBe('unchanged');
    expect(await storedNotes()).toEqual({ ...notesAfterFirstReply(), anchor: FULL_COVERAGE, coverage: FULL_COVERAGE });
  });

  it('refuses to overwrite notes the user saved while the model was writing', async () => {
    await createChat({ ...notesAfterFirstReply(), revision: 3, text: 'Правка игрока', updatedBy: 'user' });

    expect(await record(LATE_NOTES)).toBe('revision-changed');
    expect(await storedNotes()).toMatchObject({ revision: 3, text: 'Правка игрока', updatedBy: 'user' });
  });

  it.each([
    [4, 'Дверь открывает мальчик Тим.'],
    [1, 'Картинка: замок в горах'],
  ])('refuses notes written from a transcript whose message %i has since been edited', async (index, content) => {
    await createChat(notesAfterFirstReply());
    await repository.mutate(CHAT_ID, (chat) =>
      touchTranscript(replaceMessageContent(chat, index, content), CREATED_AT),
    );
    const afterEdit = await storedNotes();

    expect(await record(LATE_NOTES)).toBe('transcript-changed');
    expect(await storedNotes()).toEqual(afterEdit);
  });

  it('writes nothing once the user has switched the notes off', async () => {
    await createChat({ ...notesAfterFirstReply(), enabled: false });

    expect(await record(LATE_NOTES)).toBe('disabled');
    expect(await storedNotes()).toEqual({ ...notesAfterFirstReply(), enabled: false });
  });

  it('reports a chat deleted before the write', async () => {
    expect(await record(LATE_NOTES)).toBe('missing');
  });

  it('refuses text past the stored cap, so the notes block stays readable, and accepts text at the cap', async () => {
    await createChat(notesAfterFirstReply());

    await expect(record('Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH + 1))).rejects.toThrow(RangeError);
    expect(await storedNotes()).toEqual(notesAfterFirstReply());
    expect(await record('Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH))).toBe('written');
    expect((await storedNotes())?.text).toHaveLength(WORLD_NOTES_TEXT_MAX_LENGTH);
  });

  it('refuses a chronicle range that is inverted or reaches past the messages the model read', async () => {
    await createChat(notesAfterFirstReply());

    await expect(record(LATE_NOTES, 2, { from: 3, to: 2 })).rejects.toThrow(RangeError);
    await expect(record(LATE_NOTES, 2, { from: 0, to: 5 })).rejects.toThrow(RangeError);
    expect(await storedNotes()).toEqual(notesAfterFirstReply());
    expect(await record(LATE_NOTES, 2, { from: 1, to: 4 })).toBe('written');
    expect((await storedNotes())?.chronicle).toEqual({ from: 1, to: 4 });
  });
});
