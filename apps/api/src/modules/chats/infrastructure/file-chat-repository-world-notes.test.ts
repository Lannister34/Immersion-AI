import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { z } from 'zod';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createTemporaryProject } from '../../../test-support/temporary-project.js';
import {
  type AppendChatMessageInput,
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
} from '../application/chat-records.js';
import { transcriptPreconditionOf } from '../application/transcript-precondition-of.js';
import { isWorldNotesBehindTranscript, worldNotesCoverageOf } from '../application/world-notes-coverage.js';
import { FileChatRepository } from './file-chat-repository.js';

const CREATED_AT = '2026-12-03T09:00:00.000Z';
const LATER = '2026-12-03T09:30:00.000Z';

const OPENING: AppendChatMessageInput = { content: 'Картинка: маяк 🌫️', createdAt: CREATED_AT, role: 'user' };
const FIRST_REPLY: AppendChatMessageInput = {
  content: 'Смотритель — Ингрид, седая.',
  createdAt: CREATED_AT,
  role: 'assistant',
};
const SECOND_QUESTION: AppendChatMessageInput = { content: 'Стучу в дверь.', createdAt: CREATED_AT, role: 'user' };
const SECOND_REPLY: AppendChatMessageInput = {
  content: 'Ингрид открывает: повязка на глазу.',
  createdAt: CREATED_AT,
  role: 'assistant',
};
const TRANSCRIPT = [OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY];

const EARLY_NOTES = 'Ингрид — смотритель маяка.';
const LATE_NOTES = 'Ингрид — смотритель маяка, повязка на левом глазу.';

const EARLY_COVERAGE = worldNotesCoverageOf([OPENING, FIRST_REPLY]);

function modelNotesAfterSecondReply(): ChatWorldNotesRecord {
  return {
    anchor: worldNotesCoverageOf(TRANSCRIPT),
    chronicle: { from: 0, to: 0 },
    coverage: worldNotesCoverageOf(TRANSCRIPT),
    enabled: true,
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
    pinned: 'Игрок — археолог Вера.',
    revision: 3,
    text: LATE_NOTES,
    updatedAt: CREATED_AT,
    updatedBy: 'model',
  };
}

describe('FileChatRepository world notes', () => {
  let chatsDirectory = '';
  let logs: CapturingLogger;

  beforeEach(async () => {
    const project = await createTemporaryProject('empty');
    onTestFinished(() => project.remove());
    chatsDirectory = path.join(project.dataRoot, 'чаты');
    logs = createCapturingLogger();
  });

  function createRepository(): FileChatRepository {
    return new FileChatRepository({ chatsDirectory, logger: logs.logger, writeQueue: createKeyedSerialQueue() });
  }

  async function createChatWithNotes(repository: FileChatRepository, chatId: string): Promise<void> {
    await repository.createGenericChat({
      createdAt: CREATED_AT,
      id: chatId,
      seedMessages: TRANSCRIPT,
      title: 'Маяк',
      userName: 'Вера',
      worldNotes: modelNotesAfterSecondReply(),
    });
  }

  async function readHeader(chatId: string): Promise<Record<string, unknown>> {
    const [header = '{}'] = (await fs.readFile(path.join(chatsDirectory, `${chatId}.jsonl`), 'utf8')).split('\n');
    return JSON.parse(header) as Record<string, unknown>;
  }

  it('stores notes with the chat and reads them back after a fresh start', async () => {
    await createChatWithNotes(createRepository(), 'notes-chat');

    const session = await createRepository().getGenericChatSession('notes-chat');

    expect(session?.worldNotes).toEqual(modelNotesAfterSecondReply());
  });

  it('keeps the notes through writes that do not touch them', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'busy-chat');

    await repository.appendGenericChatMessages('busy-chat', [{ content: 'Ещё', createdAt: LATER, role: 'user' }]);
    await repository.updateGenericChatTitle('busy-chat', 'Маяк на скале', LATER);
    await repository.updateGenericChatLorebooks('busy-chat', ['Остров.json'], LATER);

    expect((await repository.getGenericChatSession('busy-chat'))?.worldNotes).toEqual(modelNotesAfterSecondReply());
  });

  it('applies a notes change inside the chat queue and skips the write when nothing changes', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'edit-chat');

    const unchanged = await repository.updateGenericChatWorldNotes('edit-chat', (current) => current, LATER);
    const changed = await repository.updateGenericChatWorldNotes(
      'edit-chat',
      (current) => ({ ...current, revision: current.revision + 1, text: 'Новые заметки' }),
      LATER,
    );

    expect(unchanged?.chat.updatedAt).toBe(CREATED_AT);
    expect(changed?.worldNotes).toMatchObject({ revision: 4, text: 'Новые заметки' });
    expect(await readHeader('edit-chat')).toMatchObject({ world_notes: { revision: 4, text: 'Новые заметки' } });
  });

  it('writes nothing when the change refuses', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'refusing-chat');

    await expect(
      repository.updateGenericChatWorldNotes(
        'refusing-chat',
        () => {
          throw new Error('Версия устарела');
        },
        LATER,
      ),
    ).rejects.toThrow('Версия устарела');
    expect((await repository.getGenericChatSession('refusing-chat'))?.worldNotes).toEqual(modelNotesAfterSecondReply());
  });

  it('does not bring a deleted chat back when its notes are written', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'gone-chat');
    await repository.deleteGenericChat('gone-chat');

    const result = await repository.updateGenericChatWorldNotes('gone-chat', (current) => current, LATER);

    expect(result).toBeNull();
    await expect(fs.access(path.join(chatsDirectory, 'gone-chat.jsonl'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each([
    [
      'truncating the reply away',
      (repository: FileChatRepository) => repository.truncateGenericChatMessagesFromIndex('rollback-chat', 4, LATER),
    ],
    [
      'replacing the reply with a regenerated one',
      (repository: FileChatRepository) =>
        repository.replaceTrailingGenericChatMessages('rollback-chat', {
          answered: SECOND_QUESTION,
          expected: transcriptPreconditionOf(TRANSCRIPT),
          replaced: [SECOND_REPLY],
          replacement: { content: 'Дверь открывает мальчик Тим.', createdAt: LATER, role: 'assistant' },
        }),
    ],
    [
      'deleting the reply',
      (repository: FileChatRepository) => repository.deleteGenericChatMessage('rollback-chat', 4, LATER),
    ],
    [
      'editing the reply',
      (repository: FileChatRepository) =>
        repository.updateGenericChatMessage('rollback-chat', 4, 'Дверь открывает мальчик Тим.', LATER),
    ],
  ])('rolls model notes back to the version before the last reply on %s', async (_name, change) => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'rollback-chat');

    const session = await change(repository);

    expect(session?.worldNotes).toEqual({
      ...modelNotesAfterSecondReply(),
      anchor: EARLY_COVERAGE,
      coverage: EARLY_COVERAGE,
      history: [],
      revision: 4,
      text: EARLY_NOTES,
    });
  });

  it('keeps the notes anchored to a reply that is continued, and still calls them behind it', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'continued-chat');

    const session = await repository.appendContinuationToLastAssistantMessage('continued-chat', {
      continuation: ' Она улыбается.',
      expectedContentPrefix: SECOND_REPLY.content,
      expectedMessageIndex: 4,
      stoppedAtTokenLimit: false,
      updatedAt: LATER,
    });

    expect(session?.worldNotes).toMatchObject({ coverage: worldNotesCoverageOf(TRANSCRIPT), text: LATE_NOTES });
    expect(session?.worldNotes.anchor).toEqual(worldNotesCoverageOf(session?.messages ?? []));
    expect(session && isWorldNotesBehindTranscript(session.worldNotes, session.messages)).toBe(true);
  });

  it('skips a damaged history entry with one warning and drops it on the next notes write', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'damaged-history');
    const filePath = path.join(chatsDirectory, 'damaged-history.jsonl');
    const [headerLine = '{}', ...rest] = (await fs.readFile(filePath, 'utf8')).split('\n');
    const header = JSON.parse(headerLine) as { world_notes: { history: { snapshots: unknown[] } } };
    header.world_notes.history.snapshots.push({ anchor: 'сломано' });
    await fs.writeFile(filePath, [JSON.stringify(header), ...rest].join('\n'));

    const first = await repository.getGenericChatSession('damaged-history');
    await repository.getGenericChatSession('damaged-history');
    await repository.updateGenericChatWorldNotes(
      'damaged-history',
      (current) => ({ ...current, revision: current.revision + 1, text: 'Новые заметки' }),
      LATER,
    );

    expect(first?.worldNotes).toEqual(modelNotesAfterSecondReply());
    expect(logs.lines.filter((line) => line.level === 'warn' && line.chatId === 'damaged-history')).toHaveLength(1);
    expect(await readHeader('damaged-history')).toMatchObject({
      world_notes: { history: { snapshots: [expect.objectContaining({ anchor: expect.any(Object) })] } },
    });
  });

  it('copies the notes into a branch, rolled back when the branch ends before the last covered reply', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'source-chat');

    const fullBranch = await repository.forkGenericChat({
      createdAt: LATER,
      newChatId: 'full-branch',
      sourceChatId: 'source-chat',
      throughIndex: 4,
      title: 'Ветка',
    });
    const shortBranch = await repository.forkGenericChat({
      createdAt: LATER,
      newChatId: 'short-branch',
      sourceChatId: 'source-chat',
      throughIndex: 2,
      title: 'Ветка',
    });

    expect(fullBranch).not.toBeNull();
    expect(shortBranch).not.toBeNull();
    expect((await repository.getGenericChatSession('full-branch'))?.worldNotes).toEqual(modelNotesAfterSecondReply());
    expect((await repository.getGenericChatSession('short-branch'))?.worldNotes).toMatchObject({
      enabled: true,
      pinned: 'Игрок — археолог Вера.',
      text: EARLY_NOTES,
    });
  });

  it('reads malformed stored notes as disabled, warns once per chat, and leaves the stored block alone', async () => {
    const repository = createRepository();
    await repository.createGenericChat({
      createdAt: CREATED_AT,
      id: 'broken-chat',
      title: 'Сломано',
      userName: 'Вера',
    });
    const filePath = path.join(chatsDirectory, 'broken-chat.jsonl');
    const [headerLine = '{}', ...rest] = (await fs.readFile(filePath, 'utf8')).split('\n');
    const brokenNotes = { enabled: true, revision: 1, text: 'Ж'.repeat(6_001) };
    await fs.writeFile(
      filePath,
      [JSON.stringify({ ...JSON.parse(headerLine), world_notes: brokenNotes }), ...rest].join('\n'),
    );

    const first = await repository.getGenericChatSession('broken-chat');
    await repository.getGenericChatSession('broken-chat');
    await repository.updateGenericChatTitle('broken-chat', 'Всё ещё сломано', LATER);

    expect(first?.worldNotes).toEqual(createDefaultChatWorldNotes());
    expect(logs.lines.filter((line) => line.level === 'warn' && line.chatId === 'broken-chat')).toHaveLength(1);
    expect((await readHeader('broken-chat')).world_notes).toEqual(brokenNotes);
  });

  async function rewriteStoredNotes(chatId: string, notes: unknown): Promise<void> {
    const filePath = path.join(chatsDirectory, `${chatId}.jsonl`);
    const [headerLine = '{}', ...rest] = (await fs.readFile(filePath, 'utf8')).split('\n');
    await fs.writeFile(
      filePath,
      [JSON.stringify({ ...JSON.parse(headerLine), world_notes: notes }), ...rest].join('\n'),
    );
  }

  it('never empties notes stored before the history whose coverage an older build left stale', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'legacy-chat');
    const staleCoverage = worldNotesCoverageOf([OPENING, FIRST_REPLY, SECOND_QUESTION, FIRST_REPLY]);
    await rewriteStoredNotes('legacy-chat', {
      coverage: { last_message_hash: staleCoverage.lastMessageHash, message_count: 4 },
      enabled: false,
      previous: null,
      revision: 5,
      text: 'Факты, записанные игроком.',
      updated_at: CREATED_AT,
      updated_by: 'user',
    });

    const session = await repository.updateGenericChatMessage('legacy-chat', 1, 'Картинка: замок', LATER);

    expect(session?.worldNotes).toMatchObject({ anchor: null, revision: 5, text: 'Факты, записанные игроком.' });
  });

  it('keeps the stored notes byte for byte, damaged history included, through a change that touches no anchor', async () => {
    const repository = createRepository();
    await createChatWithNotes(repository, 'untouched-chat');
    const header = await readHeader('untouched-chat');
    const stored = z
      .looseObject({ history: z.looseObject({ snapshots: z.array(z.unknown()) }) })
      .parse(header.world_notes);
    const damaged = { ...stored, history: { ...stored.history, snapshots: [...stored.history.snapshots, 'сломано'] } };
    await rewriteStoredNotes('untouched-chat', damaged);

    await repository.updateGenericChatMessage('untouched-chat', 3, 'Стучу громче.', LATER);
    await repository.appendGenericChatMessages('untouched-chat', [{ content: 'Ещё', createdAt: LATER, role: 'user' }]);

    expect((await readHeader('untouched-chat')).world_notes).toEqual(damaged);
  });
});
