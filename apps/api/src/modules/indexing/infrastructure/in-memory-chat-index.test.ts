import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { createSerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { createTemporaryProject } from '../../../test-support/temporary-project.js';
import { FileChatRepository } from '../../chats/index.js';
import type { ChatIndexSource } from '../application/chat-index-source.js';
import { InMemoryChatIndex } from './in-memory-chat-index.js';

interface ChatFileInput {
  characterId?: string;
  characterName?: string;
  createdAt: string;
  messages: Array<{ content: string; isUser: boolean; sentAt: string }>;
  title: string;
  updatedAt: string;
}

describe('InMemoryChatIndex', () => {
  let chatsDirectory = '';
  let logs: CapturingLogger;
  let repository: FileChatRepository;

  beforeEach(async () => {
    const project = await createTemporaryProject('empty');
    onTestFinished(() => project.remove());
    chatsDirectory = path.join(project.dataRoot, 'чаты без персонажа');
    logs = createCapturingLogger();
    repository = new FileChatRepository({ chatsDirectory, logger: logs.logger, writeQueue: createKeyedSerialQueue() });
  });

  function createIndex(source: ChatIndexSource): InMemoryChatIndex {
    return new InMemoryChatIndex({ source, logger: logs.logger, refreshQueue: createSerialQueue() });
  }

  function resolveChatFilePath(chatId: string) {
    return path.join(chatsDirectory, `${chatId}.jsonl`);
  }

  async function writeRawChatFile(chatId: string, lines: string[]) {
    await fs.mkdir(path.dirname(resolveChatFilePath(chatId)), { recursive: true });
    await fs.writeFile(resolveChatFilePath(chatId), `${lines.join('\n')}\n`, 'utf8');
  }

  async function writeChatFile(chatId: string, input: ChatFileInput) {
    await writeRawChatFile(chatId, [
      JSON.stringify({
        chat_metadata: {
          createdAt: input.createdAt,
          title: input.title,
          updatedAt: input.updatedAt,
        },
        character_id: input.characterId ?? '',
        character_name: input.characterName ?? '',
        user_name: 'Тестер',
      }),
      ...input.messages.map((message) =>
        JSON.stringify({ is_user: message.isUser, mes: message.content, send_date: message.sentAt }),
      ),
    ]);
  }

  function createCountingSource() {
    const parsedChatIds: string[] = [];
    const source: ChatIndexSource = {
      listChatFileStats: () => repository.listChatFileStats(),
      readChatIndexEntry: async (chatId) => {
        parsedChatIds.push(chatId);
        return repository.readChatIndexEntry(chatId);
      },
    };

    return { parsedChatIds, source };
  }

  function createLockableSource() {
    const failures = new Map<string, Error>();
    const source: ChatIndexSource = {
      listChatFileStats: () => repository.listChatFileStats(),
      readChatIndexEntry: async (chatId) => {
        const failure = failures.get(chatId);
        if (failure) {
          failures.delete(chatId);
          throw failure;
        }
        return repository.readChatIndexEntry(chatId);
      },
    };

    return {
      failNextReadOf: (chatId: string): void => {
        failures.set(chatId, Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' }));
      },
      source,
    };
  }

  it('parses every chat on the first query and nothing when files are unchanged', async () => {
    await writeChatFile('alpha', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Первое', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Альфа',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('beta', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Второе', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Бета',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });

    const { parsedChatIds, source } = createCountingSource();
    const index = createIndex(source);

    const firstListing = await index.listChatSummaries();
    expect(firstListing.map((summary) => summary.id)).toEqual(['beta', 'alpha']);
    expect([...parsedChatIds].sort()).toEqual(['alpha', 'beta']);

    const secondListing = await index.listChatSummaries();
    expect(secondListing.map((summary) => summary.id)).toEqual(['beta', 'alpha']);
    expect(parsedChatIds).toHaveLength(2);
  });

  it('reparses only the file whose mtime/size changed', async () => {
    await writeChatFile('stable', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Не меняюсь', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Стабильный',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('touched', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Старый текст', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Изменяемый',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });

    const { parsedChatIds, source } = createCountingSource();
    const index = createIndex(source);
    await index.listChatSummaries();
    expect(parsedChatIds).toHaveLength(2);

    await writeChatFile('touched', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [
        { content: 'Старый текст', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' },
        { content: 'Новый текст', isUser: false, sentAt: '2026-01-02T00:00:02.000Z' },
      ],
      title: 'Изменяемый',
      updatedAt: '2026-01-02T00:00:02.000Z',
    });

    const listing = await index.listChatSummaries();
    expect(parsedChatIds).toHaveLength(3);
    expect(parsedChatIds.slice(2)).toEqual(['touched']);
    expect(listing.find((summary) => summary.id === 'touched')?.messageCount).toBe(2);
    expect(listing.find((summary) => summary.id === 'touched')?.lastMessagePreview).toBe('Новый текст');
  });

  it('drops chats whose files were deleted', async () => {
    await writeChatFile('kept', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Остаюсь', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Оставшийся',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('removed', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Удаляюсь', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Удаляемый',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });

    const index = createIndex(createCountingSource().source);
    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['removed', 'kept']);

    await fs.unlink(resolveChatFilePath('removed'));

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['kept']);
  });

  it('reads a chat again on the next query when its file was missing at read time, without waiting for a change', async () => {
    await writeChatFile('flaky', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Пропадал', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Пропадавший',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    const missedOnce = new Set<string>();
    const index = createIndex({
      listChatFileStats: () => repository.listChatFileStats(),
      readChatIndexEntry: async (chatId) => {
        if (!missedOnce.has(chatId)) {
          missedOnce.add(chatId);
          return { kind: 'missing' };
        }
        return repository.readChatIndexEntry(chatId);
      },
    });

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual([]);
    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['flaky']);
  });

  it('retries a chat whose read failed transiently on the next query, without waiting for a change', async () => {
    await writeChatFile('steady', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'На месте', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Доступный',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('locked', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Занят антивирусом', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Занятый',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });
    const { failNextReadOf, source } = createLockableSource();
    const index = createIndex(source);
    failNextReadOf('locked');

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['steady']);
    expect(logs.lines).toContainEqual(
      expect.objectContaining({ chatId: 'locked', err: expect.objectContaining({ code: 'EBUSY' }), level: 'warn' }),
    );

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['locked', 'steady']);
  });

  it('keeps the last good summary while a re-read fails transiently, then picks up the change', async () => {
    const chat: ChatFileInput = {
      characterId: 'Aria.json',
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Старый текст', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Изменяемый',
      updatedAt: '2026-01-01T00:00:01.000Z',
    };
    await writeChatFile('edited', chat);
    const { failNextReadOf, source } = createLockableSource();
    const index = createIndex(source);
    const [lastGood] = await index.listChatSummaries();

    await writeChatFile('edited', {
      ...chat,
      messages: [...chat.messages, { content: 'Новый текст', isUser: false, sentAt: '2026-01-01T00:00:02.000Z' }],
    });
    failNextReadOf('edited');

    expect(await index.listChatSummaries()).toEqual([lastGood]);
    failNextReadOf('edited');
    expect((await index.getCharacterChatStats()).get('Aria.json')).toEqual({
      chatCount: 1,
      lastChatAt: '2026-01-01T00:00:01.000Z',
    });

    expect(await index.listChatSummaries()).toMatchObject([
      { id: 'edited', lastMessagePreview: 'Новый текст', messageCount: 2 },
    ]);
  });

  it('reads at most 16 chat files at once and still reads every one', async () => {
    const chatIds = Array.from({ length: 40 }, (_, index) => `chat-${index}`);
    const gate = createDeferred();
    const limitReached = createDeferred();
    let reading = 0;
    let mostAtOnce = 0;
    const readChatIds: string[] = [];
    const index = createIndex({
      listChatFileStats: async () => chatIds.map((chatId) => ({ chatId, fileMtimeMs: 1, fileSize: 1 })),
      readChatIndexEntry: async (chatId) => {
        readChatIds.push(chatId);
        reading += 1;
        mostAtOnce = Math.max(mostAtOnce, reading);
        if (reading === 16) {
          limitReached.resolve();
        }
        await gate.promise;
        reading -= 1;

        return { kind: 'missing' };
      },
    });

    const listing = index.listChatSummaries();
    await limitReached.promise;
    gate.resolve();
    await listing;

    expect(mostAtOnce).toBe(16);
    expect(readChatIds).toEqual(chatIds);
  });

  it('parses each changed file once when queries arrive concurrently', async () => {
    await writeChatFile('alpha', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Первое', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Альфа',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('beta', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Второе', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Бета',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });

    const { parsedChatIds, source } = createCountingSource();
    const index = createIndex(source);

    const listings = await Promise.all([index.listChatSummaries(), index.listChatSummaries()]);

    expect(listings.map((listing) => listing.map((summary) => summary.id))).toEqual([
      ['beta', 'alpha'],
      ['beta', 'alpha'],
    ]);
    expect([...parsedChatIds].sort()).toEqual(['alpha', 'beta']);
  });

  it('matches the search needle against title, character name, and message content', async () => {
    await writeChatFile('with-aria', {
      characterId: 'Aria.json',
      characterName: 'Ария',
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Поговорим про глину', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Планы на осень',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('other', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Совсем другой разговор', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Второй чат',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });

    const index = createIndex(createCountingSource().source);

    const byTitle = await index.listChatSummaries({ searchText: 'ОСЕНЬ' });
    expect(byTitle.map((summary) => summary.id)).toEqual(['with-aria']);

    const byCharacter = await index.listChatSummaries({ searchText: 'ария' });
    expect(byCharacter.map((summary) => summary.id)).toEqual(['with-aria']);

    const byContent = await index.listChatSummaries({ searchText: 'глину' });
    expect(byContent.map((summary) => summary.id)).toEqual(['with-aria']);

    const noMatch = await index.listChatSummaries({ searchText: 'ничего похожего' });
    expect(noMatch).toEqual([]);
  });

  it('computes per-character chat stats from indexed summaries', async () => {
    await writeChatFile('aria-early', {
      characterId: 'Aria.json',
      characterName: 'Ария',
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Первый чат', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Ранний',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeChatFile('aria-late', {
      characterId: 'Aria.json',
      characterName: 'Ария',
      createdAt: '2026-01-03T00:00:00.000Z',
      messages: [{ content: 'Поздний чат', isUser: true, sentAt: '2026-01-03T00:00:01.000Z' }],
      title: 'Поздний',
      updatedAt: '2026-01-03T00:00:01.000Z',
    });
    await writeChatFile('ember-only', {
      characterId: 'Ember.png',
      characterName: 'Эмбер',
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Дракон', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Дракон',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });
    await writeChatFile('generic', {
      createdAt: '2026-01-04T00:00:00.000Z',
      messages: [{ content: 'Без персонажа', isUser: true, sentAt: '2026-01-04T00:00:01.000Z' }],
      title: 'Свободный',
      updatedAt: '2026-01-04T00:00:01.000Z',
    });

    const index = createIndex(createCountingSource().source);
    const stats = await index.getCharacterChatStats();

    expect(stats.get('Aria.json')).toEqual({ chatCount: 2, lastChatAt: '2026-01-03T00:00:01.000Z' });
    expect(stats.get('Ember.png')).toEqual({ chatCount: 1, lastChatAt: '2026-01-02T00:00:01.000Z' });
    expect(stats.size).toBe(2);
  });

  it('excludes malformed files without failing, skips reparsing them until they change, and heals after a fix', async () => {
    await writeChatFile('healthy', {
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [{ content: 'Живой', isUser: true, sentAt: '2026-01-01T00:00:01.000Z' }],
      title: 'Живой',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    await writeRawChatFile('broken', [JSON.stringify({ user_name: 'Тестер', character_name: '' }), 'not-json']);

    const { parsedChatIds, source } = createCountingSource();
    const index = createIndex(source);

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['healthy']);
    expect(parsedChatIds).toHaveLength(2);
    expect(logs.lines).toContainEqual(
      expect.objectContaining({ chatId: 'broken', level: 'warn', lineNumber: 2, reason: 'invalid-json' }),
    );

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['healthy']);
    expect(parsedChatIds).toHaveLength(2);

    await writeChatFile('broken', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Починили', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Починенный',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });

    expect((await index.listChatSummaries()).map((summary) => summary.id)).toEqual(['broken', 'healthy']);
  });

  it('lists every chat on a cold start newest first and filters by title, character name and message text', async () => {
    await writeChatFile('aria-studio', {
      characterId: 'Aria.json',
      characterName: 'Ария',
      createdAt: '2026-01-01T00:00:00.000Z',
      messages: [
        { content: 'Привет, ты в студии впервые?', isUser: false, sentAt: '2026-01-01T00:00:01.000Z' },
        { content: 'Да, расскажи про печь', isUser: true, sentAt: '2026-01-01T00:00:02.000Z' },
      ],
      title: 'Студия керамики',
      updatedAt: '2026-01-01T00:00:02.000Z',
    });
    await writeChatFile('generic-talk', {
      createdAt: '2026-01-02T00:00:00.000Z',
      messages: [{ content: 'Свободный разговор', isUser: true, sentAt: '2026-01-02T00:00:01.000Z' }],
      title: 'Без персонажа',
      updatedAt: '2026-01-02T00:00:01.000Z',
    });
    await writeRawChatFile('legacy-headerless', [
      JSON.stringify({ is_user: true, mes: 'Первая строка без заголовка', send_date: '2026-01-03T00:00:01.000Z' }),
      JSON.stringify({ is_user: false, mes: 'Ответ модели', send_date: '2026-01-03T00:00:02.000Z' }),
    ]);
    const ariaStudio = {
      characterId: 'Aria.json',
      characterName: 'Ария',
      createdAt: '2026-01-01T00:00:00.000Z',
      id: 'aria-studio',
      lastMessagePreview: 'Да, расскажи про печь',
      lorebookIds: [],
      messageCount: 2,
      scenarioId: null,
      scenarioName: null,
      title: 'Студия керамики',
      updatedAt: '2026-01-01T00:00:02.000Z',
    };
    const genericTalk = {
      characterId: null,
      characterName: null,
      createdAt: '2026-01-02T00:00:00.000Z',
      id: 'generic-talk',
      lastMessagePreview: 'Свободный разговор',
      lorebookIds: [],
      messageCount: 1,
      scenarioId: null,
      scenarioName: null,
      title: 'Без персонажа',
      updatedAt: '2026-01-02T00:00:01.000Z',
    };
    const legacyHeaderless = {
      characterId: null,
      characterName: null,
      createdAt: expect.any(String),
      id: 'legacy-headerless',
      lastMessagePreview: 'Ответ модели',
      lorebookIds: [],
      messageCount: 2,
      scenarioId: null,
      scenarioName: null,
      title: 'Первая строка без заголовка',
      updatedAt: '2026-01-03T00:00:02.000Z',
    };

    const index = createIndex(createCountingSource().source);

    expect(await index.listChatSummaries()).toEqual([legacyHeaderless, genericTalk, ariaStudio]);
    expect(await index.listChatSummaries({ searchText: 'БЕЗ ПЕРСОНАЖА' })).toEqual([genericTalk]);
    expect(await index.listChatSummaries({ searchText: 'ария' })).toEqual([ariaStudio]);
    expect(await index.listChatSummaries({ searchText: 'печь' })).toEqual([ariaStudio]);
    expect(await index.listChatSummaries({ searchText: 'ответ модели' })).toEqual([legacyHeaderless]);
  });
});
