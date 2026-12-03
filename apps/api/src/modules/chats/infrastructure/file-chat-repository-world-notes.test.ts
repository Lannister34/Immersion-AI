import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createTemporaryProject } from '../../../test-support/temporary-project.js';
import {
  type AppendChatMessageInput,
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
} from '../application/chat-records.js';
import { worldNotesCoverageOf } from '../application/world-notes-coverage.js';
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

function modelNotesAfterSecondReply(): ChatWorldNotesRecord {
  return {
    coverage: worldNotesCoverageOf(TRANSCRIPT),
    enabled: true,
    pinned: 'Игрок — археолог Вера.',
    previous: { coverage: worldNotesCoverageOf([OPENING, FIRST_REPLY]), text: EARLY_NOTES },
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
      coverage: worldNotesCoverageOf([OPENING, FIRST_REPLY]),
      previous: null,
      revision: 4,
      text: EARLY_NOTES,
      updatedAt: LATER,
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
});
