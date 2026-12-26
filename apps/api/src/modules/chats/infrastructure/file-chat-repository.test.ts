import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { FileNameUnavailableError } from '../../../platform/storage/exclusive-file.js';
import { RenameStillLockedError } from '../../../platform/storage/rename-with-retry.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { failFileStatOf } from '../../../test-support/failing-file-operations.js';
import { readStoredChatFile } from '../../../test-support/stored-chat-file.js';
import { createTemporaryProject } from '../../../test-support/temporary-project.js';
import {
  ChatAttachmentNotFoundError,
  ChatAttachmentsBusyError,
  ChatMessageNotFoundError,
  ChatNotFoundError,
  ChatTranscriptChangedError,
  MalformedChatFileError,
} from '../domain/chat-errors.js';
import type { AppendChatMessageInput, ChatMessageRecord, ChatSessionRecord } from '../domain/chat-records.js';
import { forkChatTranscript } from '../domain/fork-chat-transcript.js';
import { setTranscriptGenerationSettings, touchTranscript } from '../domain/transcript-header-edits.js';
import {
  appendMessages,
  continueLastAssistantMessage,
  replaceMessageContent,
  replaceTrailingMessages,
  truncateMessagesFrom,
} from '../domain/transcript-message-edits.js';
import { transcriptPreconditionOf } from '../domain/transcript-precondition-of.js';
import { FileChatRepository } from './file-chat-repository.js';

function errnoError(code: string, syscall: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${syscall}`), { code });
}

async function readDirectoryTree(directory: string): Promise<Record<string, string>> {
  const tree: Record<string, string> = {};
  for (const entry of await fs.readdir(directory, { recursive: true, withFileTypes: true })) {
    const entryPath = path.join(entry.parentPath, entry.name);
    tree[path.relative(directory, entryPath)] = entry.isFile() ? await fs.readFile(entryPath, 'utf8') : '<folder>';
  }
  return tree;
}

async function append(
  repository: FileChatRepository,
  chatId: string,
  messages: readonly AppendChatMessageInput[],
): Promise<ChatSessionRecord> {
  return repository.mutate(
    chatId,
    (chat) => touchTranscript(appendMessages(chat, messages), messages.at(-1)?.createdAt ?? ''),
    { newAttachmentIds: messages.flatMap(({ attachments = [] }) => attachments.map(({ id }) => id)) },
  );
}

type StoredMessage = Pick<ChatMessageRecord, 'content' | 'role'>;

interface ReplaceGuardCase {
  readonly name: string;
  readonly messagesRead: readonly StoredMessage[];
  readonly messagesOnDisk: readonly StoredMessage[];
}

const REPLACE_GUARD_CASES: readonly ReplaceGuardCase[] = [
  {
    name: 'the reply was edited since the read',
    messagesRead: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
    ],
    messagesOnDisk: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ после правки' },
    ],
  },
  {
    name: 'a message was appended since the read',
    messagesRead: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
    ],
    messagesOnDisk: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
      { role: 'user', content: 'новый вопрос' },
    ],
  },
  {
    name: 'a reply to replace was deleted since the read',
    messagesRead: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
      { role: 'assistant', content: 'продолжение' },
    ],
    messagesOnDisk: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
    ],
  },
  {
    name: 'a reply to replace before the last one was edited since the read',
    messagesRead: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
      { role: 'assistant', content: 'продолжение' },
    ],
    messagesOnDisk: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ после правки' },
      { role: 'assistant', content: 'продолжение' },
    ],
  },
  {
    name: 'the answered user message was edited since the read',
    messagesRead: [
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'ответ' },
    ],
    messagesOnDisk: [
      { role: 'user', content: 'вопрос после правки' },
      { role: 'assistant', content: 'ответ' },
    ],
  },
];

describe('FileChatRepository', () => {
  let chatsDirectory = '';
  let logs: CapturingLogger;

  beforeEach(async () => {
    const project = await createTemporaryProject('empty');
    onTestFinished(() => project.remove());
    chatsDirectory = path.join(project.dataRoot, 'чаты без персонажа');
    logs = createCapturingLogger();
  });

  function createRepository(platform: NodeJS.Platform = 'win32'): FileChatRepository {
    return new FileChatRepository({
      chatsDirectory,
      logger: logs.logger,
      fileRenames: { platform, rename: (from, to) => fs.rename(from, to) },
      writeQueue: createKeyedSerialQueue(),
    });
  }

  function resolveChatFilePath(chatId: string) {
    return path.join(chatsDirectory, `${chatId}.jsonl`);
  }

  it('serializes concurrent appends and leaves a coherent JSONL chat file', async () => {
    const chatId = 'concurrent-chat';
    const repository = createRepository();
    const expectedMessages = Array.from({ length: 24 }, (_, index) => ({
      content: `message-${index.toString().padStart(2, '0')}`,
      createdAt: `2026-01-01T00:00:${index.toString().padStart(2, '0')}.000Z`,
    }));

    await repository.create({
      id: chatId,
      title: 'Concurrent chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    await Promise.all(
      expectedMessages.map((message) =>
        append(repository, chatId, [
          {
            role: 'user',
            content: message.content,
            createdAt: message.createdAt,
          },
        ]),
      ),
    );

    const session = await repository.read(chatId);

    if (!session) {
      throw new Error('Expected chat session to exist after concurrent appends.');
    }

    expect(session.messages.map((message) => message.content)).toEqual(
      expectedMessages.map((message) => message.content),
    );
    expect(session.chat.messageCount).toBe(expectedMessages.length);
    expect(session.chat.lastMessagePreview).toBe(expectedMessages.at(-1)?.content);
    expect(session.chat.updatedAt).toBe(expectedMessages.at(-1)?.createdAt);

    const chatFilePath = resolveChatFilePath(chatId);
    const storedChat = await readStoredChatFile(chatFilePath);

    expect(storedChat.header.chat_metadata.title).toBe('Concurrent chat');
    expect(storedChat.messages.map((line) => line.mes)).toEqual(expectedMessages.map((message) => message.content));

    const directoryEntries = await fs.readdir(path.dirname(chatFilePath));
    expect(directoryEntries.filter((entry) => entry.endsWith('.tmp'))).toEqual([]);
  });

  it('rewrites a single message content and preserves siblings and ordering', async () => {
    const chatId = 'edit-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Edit chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [
      { role: 'user', content: 'first', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'assistant', content: 'second', createdAt: '2026-01-01T00:00:02.000Z' },
      { role: 'user', content: 'third', createdAt: '2026-01-01T00:00:03.000Z' },
    ]);

    const updatedSession = await repository.mutate(chatId, (chat) =>
      touchTranscript(replaceMessageContent(chat, 2, 'second-edited'), '2026-01-01T00:00:10.000Z'),
    );

    expect(updatedSession.messages.map((message) => message.content)).toEqual(['first', 'second-edited', 'third']);
    expect(updatedSession.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    expect(updatedSession.chat.updatedAt).toBe('2026-01-01T00:00:10.000Z');
    expect(updatedSession.chat.messageCount).toBe(3);

    const chatFilePath = resolveChatFilePath(chatId);
    const { messages } = await readStoredChatFile(chatFilePath);

    expect(messages.map((line) => line.mes)).toEqual(['first', 'second-edited', 'third']);
    expect(messages[1]?.send_date).toBe('2026-01-01T00:00:02.000Z');

    const directoryEntries = await fs.readdir(path.dirname(chatFilePath));
    expect(directoryEntries.filter((entry) => entry.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses to edit a message index the chat does not have', async () => {
    const chatId = 'missing-edit-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Missing edit chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [{ role: 'user', content: 'only', createdAt: '2026-01-01T00:00:01.000Z' }]);

    await expect(
      repository.mutate(chatId, (chat) =>
        touchTranscript(replaceMessageContent(chat, 7, 'oops'), '2026-01-01T00:00:02.000Z'),
      ),
    ).rejects.toBeInstanceOf(ChatMessageNotFoundError);
    await expect(
      repository.mutate(chatId, (chat) =>
        touchTranscript(replaceMessageContent(chat, 0, 'oops'), '2026-01-01T00:00:02.000Z'),
      ),
    ).rejects.toBeInstanceOf(ChatMessageNotFoundError);

    const session = await repository.read(chatId);
    expect(session?.messages.map((message) => message.content)).toEqual(['only']);
  });

  it('truncates messages from a given index and bumps the header timestamp', async () => {
    const chatId = 'truncate-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Truncate chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [
      { role: 'user', content: 'keep-1', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'assistant', content: 'keep-2', createdAt: '2026-01-01T00:00:02.000Z' },
      { role: 'user', content: 'drop-1', createdAt: '2026-01-01T00:00:03.000Z' },
      { role: 'assistant', content: 'drop-2', createdAt: '2026-01-01T00:00:04.000Z' },
    ]);

    const truncatedSession = await repository.mutate(chatId, (chat) =>
      touchTranscript(truncateMessagesFrom(chat, 3), '2026-01-01T00:01:39.000Z'),
    );

    expect(truncatedSession.messages.map((message) => message.content)).toEqual(['keep-1', 'keep-2']);
    expect(truncatedSession.chat.messageCount).toBe(2);
    expect(truncatedSession.chat.updatedAt).toBe('2026-01-01T00:01:39.000Z');
    expect(truncatedSession.chat.lastMessagePreview).toBe('keep-2');

    const chatFilePath = resolveChatFilePath(chatId);
    expect((await readStoredChatFile(chatFilePath)).messages.map((line) => line.mes)).toEqual(['keep-1', 'keep-2']);

    const directoryEntries = await fs.readdir(path.dirname(chatFilePath));
    expect(directoryEntries.filter((entry) => entry.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses to truncate from an index the chat does not have', async () => {
    const chatId = 'missing-truncate-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Missing truncate chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [{ role: 'user', content: 'only', createdAt: '2026-01-01T00:00:01.000Z' }]);

    await expect(
      repository.mutate(chatId, (chat) => touchTranscript(truncateMessagesFrom(chat, 5), '2026-01-01T00:00:02.000Z')),
    ).rejects.toBeInstanceOf(ChatMessageNotFoundError);
    await expect(
      repository.mutate(chatId, (chat) => touchTranscript(truncateMessagesFrom(chat, 0), '2026-01-01T00:00:02.000Z')),
    ).rejects.toBeInstanceOf(ChatMessageNotFoundError);

    const session = await repository.read(chatId);
    expect(session?.messages.map((message) => message.content)).toEqual(['only']);
  });

  it.each(
    REPLACE_GUARD_CASES,
  )('refuses to replace the trailing replies when $name, leaving the file untouched', async ({
    messagesOnDisk,
    messagesRead,
  }) => {
    const chatId = 'guarded-replace-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Guarded replace chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(
      repository,
      chatId,
      messagesOnDisk.map((message) => ({ ...message, createdAt: '2026-01-01T00:00:01.000Z' })),
    );
    const fileBefore = await fs.readFile(resolveChatFilePath(chatId), 'utf8');
    const [answered = { role: 'user', content: '' }, ...replaced] = messagesRead;

    await expect(
      repository.mutate(chatId, (chat) =>
        touchTranscript(
          replaceTrailingMessages(chat, {
            answered,
            expected: transcriptPreconditionOf(messagesRead),
            replaced,
            replacement: { role: 'assistant', content: 'новый ответ', createdAt: '2026-01-01T00:00:03.000Z' },
          }),
          '2026-01-01T00:00:03.000Z',
        ),
      ),
    ).rejects.toBeInstanceOf(ChatTranscriptChangedError);

    expect(await fs.readFile(resolveChatFilePath(chatId), 'utf8')).toBe(fileBefore);
  });

  it('replaces exactly the trailing replies it was planned for in one write', async () => {
    const chatId = 'matching-replace-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Matching replace chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const read = await append(repository, chatId, [
      { role: 'user', content: 'вопрос', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'assistant', content: 'ответ', createdAt: '2026-01-01T00:00:02.000Z' },
      { role: 'assistant', content: 'продолжение', createdAt: '2026-01-01T00:00:03.000Z' },
    ]);

    const replaced = await repository.mutate(chatId, (chat) =>
      touchTranscript(
        replaceTrailingMessages(chat, {
          answered: { role: 'user', content: 'вопрос' },
          expected: transcriptPreconditionOf(read.messages),
          replaced: [
            { role: 'assistant', content: 'ответ' },
            { role: 'assistant', content: 'продолжение' },
          ],
          replacement: {
            role: 'assistant',
            content: 'новый ответ 🌊',
            createdAt: '2026-01-01T00:00:04.000Z',
            reasoning: 'размышление',
          },
        }),
        '2026-01-01T00:00:04.000Z',
      ),
    );

    expect(replaced.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { role: 'user', content: 'вопрос' },
      { role: 'assistant', content: 'новый ответ 🌊' },
    ]);
    expect(replaced.messages.at(-1)?.reasoning).toBe('размышление');
    expect(replaced.chat).toMatchObject({ messageCount: 2, updatedAt: '2026-01-01T00:00:04.000Z' });
    expect((await readStoredChatFile(resolveChatFilePath(chatId))).messages.map((line) => line.mes)).toEqual([
      'вопрос',
      'новый ответ 🌊',
    ]);
  });

  it('refuses to replace the replies of a chat file with a non-object line and leaves its bytes unchanged', async () => {
    const chatId = 'non-object-line-replace-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Non-object line replace chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [
      { role: 'user', content: 'вопрос', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'assistant', content: 'ответ', createdAt: '2026-01-01T00:00:02.000Z' },
    ]);
    const read = await repository.read(chatId);
    const [header = '', question = '', answer = ''] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8'))
      .split('\n')
      .filter((line) => line.length > 0);
    const corrupted = [header, question, '123', answer, '[]', ''].join('\n');
    await fs.writeFile(resolveChatFilePath(chatId), corrupted);

    await expect(
      repository.mutate(chatId, (chat) =>
        touchTranscript(
          replaceTrailingMessages(chat, {
            answered: { role: 'user', content: 'вопрос' },
            expected: transcriptPreconditionOf(read?.messages ?? []),
            replaced: [{ role: 'assistant', content: 'ответ' }],
            replacement: { role: 'assistant', content: 'новый ответ', createdAt: '2026-01-01T00:00:03.000Z' },
          }),
          '2026-01-01T00:00:03.000Z',
        ),
      ),
    ).rejects.toMatchObject({ name: 'MalformedChatFileError', reason: 'not-an-object', lineNumber: 3 });
    expect(await fs.readFile(resolveChatFilePath(chatId), 'utf8')).toBe(corrupted);
  });

  it('refuses to edit a chat file that has a null line and leaves its bytes unchanged', async () => {
    const chatId = 'null-line-edit-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Null line edit chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [
      { role: 'user', content: 'вопрос', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'assistant', content: 'ответ', createdAt: '2026-01-01T00:00:02.000Z' },
    ]);
    const [header = '', question = '', answer = ''] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8'))
      .split('\n')
      .filter((line) => line.length > 0);
    const corrupted = [header, 'null', question, answer, ''].join('\n');
    await fs.writeFile(resolveChatFilePath(chatId), corrupted);

    await expect(
      repository.mutate(chatId, (chat) =>
        touchTranscript(replaceMessageContent(chat, 2, 'правка'), '2026-01-01T00:00:03.000Z'),
      ),
    ).rejects.toBeInstanceOf(MalformedChatFileError);
    expect(await fs.readFile(resolveChatFilePath(chatId), 'utf8')).toBe(corrupted);
  });

  it('keeps unknown line fields when a message is edited or continued', async () => {
    const chatId = 'unknown-line-fields-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Unknown line fields chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const [header = ''] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8')).split('\n');
    const storedLine = (mes: string, isUser: boolean) =>
      JSON.stringify({
        extra: { api: 'local', reasoning: 'мысль' },
        is_user: isUser,
        mes,
        name: isUser ? 'Тестер' : 'Ассистент',
        send_date: '2026-01-01T00:00:01.000Z',
        swipe_id: 0,
        swipes: [mes, 'другой вариант'],
      });
    await fs.writeFile(
      resolveChatFilePath(chatId),
      [header, storedLine('вопрос', true), storedLine('ответ', false), ''].join('\n'),
    );

    await repository.mutate(chatId, (chat) =>
      touchTranscript(replaceMessageContent(chat, 1, 'новый вопрос'), '2026-01-01T00:00:02.000Z'),
    );
    await repository.mutate(chatId, (chat) =>
      touchTranscript(
        continueLastAssistantMessage(chat, {
          continuation: ' и продолжение',
          expectedContentPrefix: 'ответ',
          expectedMessageIndex: 2,
          stoppedAtTokenLimit: true,
        }),
        '2026-01-01T00:00:03.000Z',
      ),
    );
    const [, edited, continued] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8'))
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as unknown);

    expect(edited).toEqual({
      extra: { api: 'local', reasoning: 'мысль' },
      is_user: true,
      mes: 'новый вопрос',
      name: 'Тестер',
      send_date: '2026-01-01T00:00:01.000Z',
      swipe_id: 0,
      swipes: ['вопрос', 'другой вариант'],
    });
    expect(continued).toEqual({
      extra: { api: 'local', reasoning: 'мысль', stopped_at_token_limit: true },
      is_user: false,
      mes: 'ответ и продолжение',
      name: 'Ассистент',
      send_date: '2026-01-01T00:00:01.000Z',
      swipe_id: 0,
      swipes: ['ответ', 'другой вариант'],
    });
  });

  it('keeps an own __proto__ key of the header, its metadata and message lines through an append, an edit and a continuation', async () => {
    const chatId = 'proto-key-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Proto key chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const [createdHeader = ''] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8')).split('\n');
    const header = createdHeader
      .replace(/^\{/u, '{"__proto__":{"keep":1},')
      .replace('"chat_metadata":{', '"chat_metadata":{"__proto__":{"мета":2},');
    const question = '{"__proto__":{"keep":3},"is_user":true,"mes":"вопрос","send_date":"2026-01-01T00:00:01.000Z"}';
    const answer =
      '{"__proto__":{"keep":4},"extra":{"__proto__":{"доп":5}},"is_user":false,"mes":"ответ","send_date":"2026-01-01T00:00:02.000Z"}';
    await fs.writeFile(resolveChatFilePath(chatId), [header, question, answer, ''].join('\n'));

    await repository.mutate(chatId, (chat) =>
      touchTranscript(replaceMessageContent(chat, 1, 'новый вопрос'), '2026-01-01T00:00:03.000Z'),
    );
    await repository.mutate(chatId, (chat) =>
      touchTranscript(
        continueLastAssistantMessage(chat, {
          continuation: ' и продолжение',
          expectedContentPrefix: 'ответ',
          expectedMessageIndex: 2,
          stoppedAtTokenLimit: true,
        }),
        '2026-01-01T00:00:04.000Z',
      ),
    );
    await append(repository, chatId, [{ role: 'user', content: 'ещё вопрос', createdAt: '2026-01-01T00:00:05.000Z' }]);
    const [storedHeader, edited, continued] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8')).split('\n');

    expect(storedHeader).toContain('{"__proto__":{"keep":1},');
    expect(storedHeader).toContain('"chat_metadata":{"__proto__":{"мета":2},');
    expect(edited).toContain('{"__proto__":{"keep":3},');
    expect(continued).toContain('{"__proto__":{"keep":4},');
    expect(continued).toContain('"extra":{"__proto__":{"доп":5},"stopped_at_token_limit":true}');
  });

  it.each([
    ['a string', 'строка'],
    ['an array', [1]],
    ['null', null],
  ])('answers a continuation cut at the token limit as the next read shows it when the stored extra is %s', async (_name, extra) => {
    const chatId = 'odd-extra-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Odd extra chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const answer = { extra, is_user: false, mes: 'ответ', send_date: '2026-01-01T00:00:01.000Z' };
    await fs.appendFile(resolveChatFilePath(chatId), `${JSON.stringify(answer)}\n`);

    const answered = await repository.mutate(chatId, (chat) =>
      continueLastAssistantMessage(chat, {
        continuation: ' и продолжение',
        expectedContentPrefix: 'ответ',
        expectedMessageIndex: 1,
        stoppedAtTokenLimit: true,
      }),
    );
    const [, continued = ''] = (await fs.readFile(resolveChatFilePath(chatId), 'utf8')).split('\n');

    expect(answered).toEqual(await repository.read(chatId));
    expect(answered.messages).toMatchObject([{ content: 'ответ и продолжение', stoppedAtTokenLimit: false }]);
    expect(JSON.parse(continued)).toEqual({ ...answer, mes: 'ответ и продолжение' });
  });

  it('answers chat not found when mutating a chat that does not exist, without running the edit', async () => {
    const edit = vi.fn();

    await expect(createRepository().mutate('missing-chat', edit)).rejects.toBeInstanceOf(ChatNotFoundError);
    expect(edit).not.toHaveBeenCalled();
  });

  it('forks a chat with messages up to the chosen index without touching the source', async () => {
    const sourceChatId = 'source-chat';
    const newChatId = 'forked-chat';
    const repository = createRepository();

    await repository.create({
      id: sourceChatId,
      title: 'Source chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, sourceChatId, [
      { role: 'user', content: 'shared-1', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'assistant', content: 'shared-2', createdAt: '2026-01-01T00:00:02.000Z' },
      { role: 'user', content: 'shared-3', createdAt: '2026-01-01T00:00:03.000Z' },
      { role: 'assistant', content: 'tail', createdAt: '2026-01-01T00:00:04.000Z' },
    ]);

    const forkSummary = await repository.fork(sourceChatId, (source) =>
      forkChatTranscript(source, {
        createdAt: '2026-01-01T01:00:00.000Z',
        newChatId,
        throughIndex: 3,
        title: 'Source chat (ветка)',
      }),
    );

    expect(forkSummary.id).toBe(newChatId);
    expect(forkSummary.title).toBe('Source chat (ветка)');
    expect(forkSummary.createdAt).toBe('2026-01-01T01:00:00.000Z');
    expect(forkSummary.messageCount).toBe(3);

    const forkedSession = await repository.read(newChatId);
    expect(forkedSession?.messages.map((message) => message.content)).toEqual(['shared-1', 'shared-2', 'shared-3']);
    expect(forkedSession?.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);

    const sourceSession = await repository.read(sourceChatId);
    expect(sourceSession?.messages.map((message) => message.content)).toEqual([
      'shared-1',
      'shared-2',
      'shared-3',
      'tail',
    ]);
    expect(sourceSession?.chat.title).toBe('Source chat');

    const directoryEntries = await fs.readdir(path.dirname(resolveChatFilePath(newChatId)));
    expect(directoryEntries.filter((entry) => entry.endsWith('.tmp'))).toEqual([]);
    expect(directoryEntries).toEqual(expect.arrayContaining([`${sourceChatId}.jsonl`, `${newChatId}.jsonl`]));
  });

  it('refuses to fork through an index the chat does not have and creates no file', async () => {
    const sourceChatId = 'fork-missing-source';
    const repository = createRepository();

    await repository.create({
      id: sourceChatId,
      title: 'Source',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, sourceChatId, [{ role: 'user', content: 'only', createdAt: '2026-01-01T00:00:01.000Z' }]);

    await expect(
      repository.fork(sourceChatId, (source) =>
        forkChatTranscript(source, {
          createdAt: '2026-01-01T00:00:02.000Z',
          newChatId: 'fork-out-of-range',
          throughIndex: 99,
          title: 'Source (ветка)',
        }),
      ),
    ).rejects.toBeInstanceOf(ChatMessageNotFoundError);

    await expect(
      repository.fork(sourceChatId, (source) =>
        forkChatTranscript(source, {
          createdAt: '2026-01-01T00:00:02.000Z',
          newChatId: 'fork-zero-index',
          throughIndex: 0,
          title: 'Source (ветка)',
        }),
      ),
    ).rejects.toBeInstanceOf(ChatMessageNotFoundError);

    const directoryEntries = await fs.readdir(chatsDirectory);
    expect(directoryEntries).toEqual([`${sourceChatId}.jsonl`]);
  });

  it('answers chat not found when forking a chat that does not exist', async () => {
    const repository = createRepository();

    await expect(
      repository.fork('does-not-exist', (source) =>
        forkChatTranscript(source, {
          createdAt: '2026-01-01T00:00:00.000Z',
          newChatId: 'orphan-fork',
          throughIndex: 1,
          title: 'Orphan (ветка)',
        }),
      ),
    ).rejects.toBeInstanceOf(ChatNotFoundError);
  });

  describe('forking a chat with images', () => {
    const SOURCE_CHAT_ID = 'source-with-images';
    const BRANCH_CHAT_ID = 'branch-with-images';

    afterEach(() => {
      vi.restoreAllMocks();
    });

    function attachmentsDirectoryOf(chatId: string) {
      return path.join(chatsDirectory, `${chatId}.files`);
    }

    async function createSourceChat(
      repository: FileChatRepository,
      storedFiles: Readonly<Record<string, string>>,
      messageAttachmentIds: readonly (readonly string[])[],
    ) {
      await repository.create({
        id: SOURCE_CHAT_ID,
        title: 'Картинки',
        userName: 'Tester',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      for (const [attachmentId, content] of Object.entries(storedFiles)) {
        await repository.saveAttachment(SOURCE_CHAT_ID, attachmentId, Buffer.from(content));
      }
      const messageLines = messageAttachmentIds.map((attachmentIds, index) => ({
        ...(attachmentIds.length > 0
          ? { extra: { attachments: attachmentIds.map((file) => ({ file, mime: 'image/png' })) } }
          : {}),
        is_user: index % 2 === 0,
        mes: `message ${index + 1}`,
        send_date: `2026-01-01T00:00:0${index + 1}.000Z`,
      }));
      await fs.appendFile(
        resolveChatFilePath(SOURCE_CHAT_ID),
        messageLines.map((line) => `${JSON.stringify(line)}\n`).join(''),
        'utf8',
      );
    }

    function forkThrough(repository: FileChatRepository, throughIndex: number) {
      return repository.fork(SOURCE_CHAT_ID, (source) =>
        forkChatTranscript(source, {
          createdAt: '2026-01-01T01:00:00.000Z',
          newChatId: BRANCH_CHAT_ID,
          throughIndex,
          title: 'Картинки (ветка)',
        }),
      );
    }

    function warningsAbout(attachmentId: string) {
      return logs.lines.filter((line) => line.level === 'warn' && Object.values(line).includes(attachmentId));
    }

    it('forks a chat together with the attachment files its kept messages reference', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image', 'b.png': 'second image', 'tail.png': 'tail' }, [
        ['a.png'],
        ['a.png', 'b.png'],
        ['tail.png'],
      ]);

      await expect(forkThrough(repository, 2)).resolves.toMatchObject({ id: BRANCH_CHAT_ID });

      expect((await fs.readdir(attachmentsDirectoryOf(BRANCH_CHAT_ID))).sort()).toEqual(['a.png', 'b.png']);
      expect((await fs.stat(path.join(attachmentsDirectoryOf(BRANCH_CHAT_ID), 'a.png'))).nlink).toBe(2);
      const branch = await repository.read(BRANCH_CHAT_ID);
      expect(branch?.messages.map((message) => message.attachments.map((attachment) => attachment.id))).toEqual([
        ['a.png'],
        ['a.png', 'b.png'],
      ]);

      await expect(repository.delete(SOURCE_CHAT_ID)).resolves.toBe(true);

      expect((await repository.readAttachment(BRANCH_CHAT_ID, 'a.png'))?.toString()).toBe('first image');
      expect((await repository.readAttachment(BRANCH_CHAT_ID, 'b.png'))?.toString()).toBe('second image');
    });

    it('keeps the source images when the branch is deleted', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png']]);
      await forkThrough(repository, 1);

      await expect(repository.delete(BRANCH_CHAT_ID)).resolves.toBe(true);

      expect((await repository.readAttachment(SOURCE_CHAT_ID, 'a.png'))?.toString()).toBe('first image');
    });

    it('copies the attachment files when the filesystem cannot hard-link them', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png']]);
      vi.spyOn(fs, 'link').mockRejectedValue(Object.assign(new Error('EXDEV: link'), { code: 'EXDEV' }));

      await forkThrough(repository, 1);
      await repository.delete(SOURCE_CHAT_ID);

      expect((await fs.stat(path.join(attachmentsDirectoryOf(BRANCH_CHAT_ID), 'a.png'))).nlink).toBe(1);
      expect((await repository.readAttachment(BRANCH_CHAT_ID, 'a.png'))?.toString()).toBe('first image');
    });

    it('forks a chat whose source attachment is already missing and logs the dangling reference', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png', 'missing.png']]);

      await expect(forkThrough(repository, 1)).resolves.toMatchObject({ id: BRANCH_CHAT_ID });

      expect(await fs.readdir(attachmentsDirectoryOf(BRANCH_CHAT_ID))).toEqual(['a.png']);
      const branch = await repository.read(BRANCH_CHAT_ID);
      expect(branch?.messages[0]?.attachments.map((attachment) => attachment.id)).toEqual(['a.png', 'missing.png']);
      expect(warningsAbout('missing.png')).toEqual([
        expect.objectContaining({
          chatId: SOURCE_CHAT_ID,
          msg: 'Branch source attachment is missing; the branch keeps a dangling reference',
        }),
      ]);
    });

    it('forks a chat without images without creating an attachment folder', async () => {
      const repository = createRepository();
      await createSourceChat(repository, {}, [[], []]);

      await forkThrough(repository, 2);

      expect((await fs.readdir(chatsDirectory)).sort()).toEqual([`${BRANCH_CHAT_ID}.jsonl`, `${SOURCE_CHAT_ID}.jsonl`]);
    });

    it.each([
      '../outside.png',
      '..\\outside.png',
      'nested/inner.png',
      'C:outside.png',
      '.hidden.png',
      'x\u0000.png',
      `${'ж'.repeat(130)}.png`,
      `${'a'.repeat(300)}.png`,
    ])('forks a chat whose stored attachment name %j is not a plain file name, and writes nothing outside the branch folder', async (hostileId) => {
      const repository = createRepository();
      await fs.mkdir(chatsDirectory, { recursive: true });
      await fs.writeFile(path.join(chatsDirectory, 'outside.png'), 'planted');
      await createSourceChat(repository, { 'фото 1.png': 'plain image' }, [['фото 1.png', hostileId]]);
      const entriesBefore = (await fs.readdir(chatsDirectory)).sort();

      await expect(forkThrough(repository, 1)).resolves.toMatchObject({ id: BRANCH_CHAT_ID });

      expect(await fs.readdir(attachmentsDirectoryOf(BRANCH_CHAT_ID))).toEqual(['фото 1.png']);
      expect((await fs.readdir(chatsDirectory)).sort()).toEqual(
        [...entriesBefore, `${BRANCH_CHAT_ID}.files`, `${BRANCH_CHAT_ID}.jsonl`].sort(),
      );
      await expect(fs.readFile(path.join(chatsDirectory, 'outside.png'), 'utf8')).resolves.toBe('planted');
      expect(warningsAbout(hostileId)).not.toEqual([]);
    });

    it('forks a chat whose stored attachment name is longer than the filesystem allows', async () => {
      const repository = createRepository();
      const longId = `${'ж'.repeat(130)}.png`;
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png', longId]]);
      const realLink = fs.link;
      vi.spyOn(fs, 'link').mockImplementation(async (existingPath, newPath) =>
        path.basename(String(newPath)) === longId
          ? Promise.reject(Object.assign(new Error('ENAMETOOLONG: link'), { code: 'ENAMETOOLONG' }))
          : realLink(existingPath, newPath),
      );

      await expect(forkThrough(repository, 1)).resolves.toMatchObject({ id: BRANCH_CHAT_ID });

      expect(await fs.readdir(attachmentsDirectoryOf(BRANCH_CHAT_ID))).toEqual(['a.png']);
      expect(warningsAbout(longId)).toEqual([
        expect.objectContaining({
          msg: 'Branch source attachment name is not a plain file name; the branch keeps a dangling reference',
        }),
      ]);
    });

    it('forks a chat whose messages name one image in two letter cases', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'Photo.png': 'image' }, [['Photo.png'], ['photo.png']]);

      await expect(forkThrough(repository, 2)).resolves.toMatchObject({ id: BRANCH_CHAT_ID });

      expect((await repository.readAttachment(BRANCH_CHAT_ID, 'Photo.png'))?.toString()).toBe('image');
    });

    it('removes the branch attachment folder and creates no branch when an image cannot be linked', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image', 'b.png': 'second image' }, [['a.png', 'b.png']]);
      const realLink = fs.link;
      vi.spyOn(fs, 'link').mockImplementation(async (existingPath, newPath) =>
        path.basename(String(newPath)) === 'b.png'
          ? Promise.reject(Object.assign(new Error('EIO: link'), { code: 'EIO' }))
          : realLink(existingPath, newPath),
      );

      await expect(forkThrough(repository, 1)).rejects.toMatchObject({ code: 'EIO' });

      expect((await fs.readdir(chatsDirectory)).sort()).toEqual([`${SOURCE_CHAT_ID}.files`, `${SOURCE_CHAT_ID}.jsonl`]);
      expect((await fs.readdir(attachmentsDirectoryOf(SOURCE_CHAT_ID))).sort()).toEqual(['a.png', 'b.png']);
    });

    it('removes the branch attachment folder when the branch transcript cannot be written', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png']]);
      const realLink = fs.link;
      vi.spyOn(fs, 'link').mockImplementation(async (existingPath, newPath) =>
        path.basename(String(newPath)) === `${BRANCH_CHAT_ID}.jsonl`
          ? Promise.reject(errnoError('EIO', 'link'))
          : realLink(existingPath, newPath),
      );

      await expect(forkThrough(repository, 1)).rejects.toMatchObject({ code: 'EIO' });

      expect((await fs.readdir(chatsDirectory)).sort()).toEqual([`${SOURCE_CHAT_ID}.files`, `${SOURCE_CHAT_ID}.jsonl`]);
    });

    it('refuses to fork onto an existing chat file, leaves it unchanged and removes the attachment folder it made', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png']]);
      await fs.writeFile(resolveChatFilePath(BRANCH_CHAT_ID), 'чужой чат\n');

      await expect(forkThrough(repository, 1)).rejects.toBeInstanceOf(FileNameUnavailableError);

      await expect(fs.readFile(resolveChatFilePath(BRANCH_CHAT_ID), 'utf8')).resolves.toBe('чужой чат\n');
      expect((await fs.readdir(chatsDirectory)).sort()).toEqual([
        `${BRANCH_CHAT_ID}.jsonl`,
        `${SOURCE_CHAT_ID}.files`,
        `${SOURCE_CHAT_ID}.jsonl`,
      ]);
    });

    it('refuses to fork into an attachment folder it did not create and leaves that folder alone', async () => {
      const repository = createRepository();
      await createSourceChat(repository, { 'a.png': 'first image' }, [['a.png']]);
      await fs.mkdir(attachmentsDirectoryOf(BRANCH_CHAT_ID));
      await fs.writeFile(path.join(attachmentsDirectoryOf(BRANCH_CHAT_ID), 'kept.png'), 'not ours');

      await expect(forkThrough(repository, 1)).rejects.toMatchObject({ code: 'EEXIST' });

      expect(await fs.readdir(attachmentsDirectoryOf(BRANCH_CHAT_ID))).toEqual(['kept.png']);
      await expect(fs.access(resolveChatFilePath(BRANCH_CHAT_ID))).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });

  describe('attachment files', () => {
    const CHAT_ID = 'chat-with-images';

    afterEach(() => {
      vi.restoreAllMocks();
    });

    async function createChat(repository: FileChatRepository) {
      await repository.create({
        id: CHAT_ID,
        title: 'Картинки',
        userName: 'Tester',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    }

    function userMessageWithImages(attachmentIds: readonly string[]) {
      return {
        attachments: attachmentIds.map((id) => ({ id, mimeType: 'image/png' as const })),
        content: 'Что на картинке?',
        createdAt: '2026-01-01T00:00:01.000Z',
        role: 'user' as const,
      };
    }

    it('saves an image with a non-ASCII name into the folder of an existing chat', async () => {
      const repository = createRepository();
      await createChat(repository);

      await expect(repository.saveAttachment(CHAT_ID, 'фото 1.png', Buffer.from('image'))).resolves.toBe(true);

      expect((await repository.readAttachment(CHAT_ID, 'фото 1.png'))?.toString()).toBe('image');
    });

    it('refuses an upload to a deleted chat without recreating its attachment folder', async () => {
      const repository = createRepository();
      await createChat(repository);

      const deleted = repository.delete(CHAT_ID);
      const saved = repository.saveAttachment(CHAT_ID, 'a.png', Buffer.from('image'));

      await expect(deleted).resolves.toBe(true);
      await expect(saved).resolves.toBe(false);
      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });

    it('refuses to append a message that references an image missing from the chat folder and leaves the file unchanged', async () => {
      const repository = createRepository();
      await createChat(repository);
      await repository.saveAttachment(CHAT_ID, 'есть.png', Buffer.from('image'));
      const before = await fs.readFile(resolveChatFilePath(CHAT_ID));

      await expect(
        append(repository, CHAT_ID, [userMessageWithImages(['есть.png', 'нет.png'])]),
      ).rejects.toBeInstanceOf(ChatAttachmentNotFoundError);

      expect((await fs.readFile(resolveChatFilePath(CHAT_ID))).equals(before)).toBe(true);
    });

    it('reports a missing image before a missing chat, as the reply flow did before the check moved into the queue', async () => {
      const repository = createRepository();

      await expect(append(repository, 'absent-chat', [userMessageWithImages(['a.png'])])).rejects.toBeInstanceOf(
        ChatAttachmentNotFoundError,
      );
      await expect(append(repository, 'absent-chat', [userMessageWithImages([])])).rejects.toBeInstanceOf(
        ChatNotFoundError,
      );
    });

    it('refuses an append when an image cannot be checked, instead of reading it as missing', async () => {
      const repository = createRepository();
      await createChat(repository);
      await repository.saveAttachment(CHAT_ID, 'a.png', Buffer.from('image'));
      const before = await fs.readFile(resolveChatFilePath(CHAT_ID));
      failFileStatOf('a.png', 'EACCES');

      await expect(append(repository, CHAT_ID, [userMessageWithImages(['a.png'])])).rejects.toMatchObject({
        code: 'EACCES',
      });

      expect((await fs.readFile(resolveChatFilePath(CHAT_ID))).equals(before)).toBe(true);
    });
  });

  it('deletes a chat file and reports true', async () => {
    const chatId = 'delete-me';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Delete me',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [{ role: 'user', content: 'bye', createdAt: '2026-01-01T00:00:01.000Z' }]);

    const deleted = await repository.delete(chatId);
    expect(deleted).toBe(true);

    await expect(fs.access(resolveChatFilePath(chatId))).rejects.toMatchObject({ code: 'ENOENT' });

    const session = await repository.read(chatId);
    expect(session).toBeNull();
  });

  it('returns false when deleting a chat that does not exist', async () => {
    const repository = createRepository();
    await expect(repository.delete('never-existed')).resolves.toBe(false);
  });

  it('refuses to create a chat over an existing chat file and leaves that file unchanged', async () => {
    const repository = createRepository();
    await fs.mkdir(chatsDirectory, { recursive: true });
    await fs.writeFile(resolveChatFilePath('taken'), 'чужой чат\n');

    await expect(
      repository.create({
        id: 'taken',
        title: 'Новый',
        userName: 'Tester',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(FileNameUnavailableError);

    expect(await readDirectoryTree(chatsDirectory)).toEqual({ 'taken.jsonl': 'чужой чат\n' });
  });

  it('creates a chat into a chats directory that does not exist yet and leaves no temporary file', async () => {
    const repository = createRepository();

    await repository.create({
      id: 'first',
      title: 'Первый',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    expect(await fs.readdir(chatsDirectory)).toEqual(['first.jsonl']);
    await expect(repository.read('first')).resolves.toMatchObject({ chat: { title: 'Первый' } });
  });

  describe('deleting a chat', () => {
    const CHAT_ID = 'delete-with-images';

    afterEach(() => {
      vi.restoreAllMocks();
    });

    async function createChatWithImages(repository: FileChatRepository, chatId = CHAT_ID) {
      await repository.create({
        id: chatId,
        title: 'Картинки',
        userName: 'Tester',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      await repository.saveAttachment(chatId, 'фото.png', Buffer.from('image'));
      await append(repository, chatId, [
        {
          attachments: [{ id: 'фото.png', mimeType: 'image/png' }],
          content: 'Смотри',
          createdAt: '2026-01-01T00:00:01.000Z',
          role: 'user',
        },
      ]);
    }

    function failRenameOf(entryName: string, code: string) {
      const realRename = fs.rename;
      return vi
        .spyOn(fs, 'rename')
        .mockImplementation(async (oldPath, newPath) =>
          path.basename(String(oldPath)) === entryName
            ? Promise.reject(errnoError(code, 'rename'))
            : realRename(oldPath, newPath),
        );
    }

    function warnings() {
      return logs.lines.filter((line) => line.level === 'warn');
    }

    it('deletes a chat through a tombstone and leaves neither the tombstone nor its attachment folder', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);

      expect(await fs.readdir(chatsDirectory)).toEqual([]);
      expect(warnings()).toEqual([]);
      await expect(repository.delete(CHAT_ID)).resolves.toBe(false);
    });

    it('deletes a chat whose id is at the length limit, together with its images', async () => {
      const repository = createRepository();
      const longestChatId = 'a'.repeat(194);
      await createChatWithImages(repository, longestChatId);

      await expect(repository.delete(longestChatId)).resolves.toBe(true);

      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });

    it.each([
      'EBUSY',
      'EPERM',
      'EACCES',
    ])('keeps the whole chat when its image folder is held open on Windows (%s) and deletes it once the folder is free', async (code) => {
      const repository = createRepository('win32');
      await createChatWithImages(repository);
      const before = await readDirectoryTree(chatsDirectory);
      const lockedRename = failRenameOf(`${CHAT_ID}.files`, code);

      const refused = repository.delete(CHAT_ID);

      await expect(refused).rejects.toBeInstanceOf(ChatAttachmentsBusyError);
      await expect(refused).rejects.toMatchObject({ cause: { attempts: 1, cause: { code } } });
      expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
      await expect(repository.read(CHAT_ID)).resolves.toMatchObject({ chat: { messageCount: 1 } });

      lockedRename.mockRestore();

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });

    it('answers a lock on its image folder at the first refusal on Windows, without retrying the rename', async () => {
      const repository = createRepository('win32');
      await createChatWithImages(repository);
      const before = await readDirectoryTree(chatsDirectory);
      const realRename = fs.rename;
      let folderRenames = 0;
      vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
        if (path.basename(String(oldPath)) === `${CHAT_ID}.files`) {
          folderRenames += 1;
          if (folderRenames === 1) return Promise.reject(errnoError('EBUSY', 'rename'));
        }
        return realRename(oldPath, newPath);
      });

      await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);

      expect(folderRenames).toBe(1);
      expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
    });

    it.each([
      'EBUSY',
      'EPERM',
      'EACCES',
    ])('off Windows rethrows %s on its image folder at once, as a failure and not a lock, and keeps the whole chat', async (code) => {
      const repository = createRepository('linux');
      await createChatWithImages(repository);
      const before = await readDirectoryTree(chatsDirectory);
      failRenameOf(`${CHAT_ID}.files`, code);

      const refused = repository.delete(CHAT_ID);

      await expect(refused).rejects.toMatchObject({ code });
      await expect(refused).rejects.not.toBeInstanceOf(ChatAttachmentsBusyError);
      expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
    });

    it('moves the image folder back and keeps the whole chat when its transcript stays held open on Windows', async () => {
      const repository = createRepository('win32');
      await createChatWithImages(repository);
      const before = await readDirectoryTree(chatsDirectory);
      failRenameOf(`${CHAT_ID}.jsonl`, 'EBUSY');

      const refused = repository.delete(CHAT_ID);

      await expect(refused).rejects.toBeInstanceOf(RenameStillLockedError);
      await expect(refused).rejects.toMatchObject({ attempts: 1 });

      expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
      expect(warnings()).toEqual([]);
    });

    it.runIf(process.platform === 'win32')(
      'keeps the whole chat while one of its images is open on Windows, where the folder cannot be renamed',
      async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        const before = await readDirectoryTree(chatsDirectory);
        const openImage = await fs.open(path.join(chatsDirectory, `${CHAT_ID}.files`, 'фото.png'), 'r');

        try {
          await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);
          expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
        } finally {
          await openImage.close();
        }

        await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
        expect(await fs.readdir(chatsDirectory)).toEqual([]);
      },
    );

    it('deletes the images an earlier delete left set aside together with the live ones', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);
      await fs.mkdir(path.join(chatsDirectory, `${CHAT_ID}.fdel`));
      await fs.writeFile(path.join(chatsDirectory, `${CHAT_ID}.fdel`, 'старое.png'), 'old image');

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);

      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });

    describe('with images an earlier delete left set aside', () => {
      async function strandImages() {
        await fs.rename(path.join(chatsDirectory, `${CHAT_ID}.files`), path.join(chatsDirectory, `${CHAT_ID}.fdel`));
      }

      async function strandImagesAndUploadAnother(repository: FileChatRepository) {
        await strandImages();
        await repository.saveAttachment(CHAT_ID, 'новое.png', Buffer.from('new image'));
      }

      async function imagesOfLiveChat(): Promise<string[]> {
        const tree = await readDirectoryTree(chatsDirectory);
        return Object.entries(tree)
          .filter(([entry, content]) => entry.startsWith(`${CHAT_ID}.files${path.sep}`) && content !== '<folder>')
          .map(([entry, content]) => `${path.basename(entry)}=${content}`)
          .sort();
      }

      const LEFTOVER = '<leftover>.fdel';

      async function imagesIn(folderName: string): Promise<string[]> {
        const tree = await readDirectoryTree(path.join(chatsDirectory, folderName));
        return Object.entries(tree)
          .filter(([, content]) => content !== '<folder>')
          .map(([entry, content]) => {
            const segments = entry
              .split(path.sep)
              .map((segment) => (/^[0-9a-f-]{36}\.fdel$/.test(segment) ? LEFTOVER : segment));
            return `${segments.join(path.sep)}=${content}`;
          })
          .sort();
      }

      async function transcript(): Promise<string> {
        return fs.readFile(path.join(chatsDirectory, `${CHAT_ID}.jsonl`), 'utf8');
      }

      it('moves them back into the chat when the transcript cannot be moved', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        const healthy = await readDirectoryTree(chatsDirectory);
        await strandImages();
        failRenameOf(`${CHAT_ID}.jsonl`, 'EIO');

        await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

        expect(await readDirectoryTree(chatsDirectory)).toEqual(healthy);
      });

      it('leaves them and the new uploads where they were when the transcript cannot be moved', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const before = await readDirectoryTree(chatsDirectory);
        failRenameOf(`${CHAT_ID}.jsonl`, 'EIO');

        await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

        expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
        expect(warnings()).toEqual([]);
      });

      it.each(['EBUSY', 'EPERM', 'EACCES'])('keeps the whole chat when one of them is held open (%s)', async (code) => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImages();
        const before = await readDirectoryTree(chatsDirectory);
        const lockedRename = failRenameOf(`${CHAT_ID}.fdel`, code);

        await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);

        expect(await readDirectoryTree(chatsDirectory)).toEqual(before);

        lockedRename.mockRestore();

        await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
        expect(await fs.readdir(chatsDirectory)).toEqual([]);
      });

      it('off Windows rethrows EPERM on them at once, as a failure and not a lock, and keeps the whole chat', async () => {
        const repository = createRepository('linux');
        await createChatWithImages(repository);
        await strandImages();
        const before = await readDirectoryTree(chatsDirectory);
        failRenameOf(`${CHAT_ID}.fdel`, 'EPERM');

        const refused = repository.delete(CHAT_ID);

        await expect(refused).rejects.toMatchObject({ code: 'EPERM' });
        await expect(refused).rejects.not.toBeInstanceOf(ChatAttachmentsBusyError);
        expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
      });

      it('keeps the whole chat when one of them is held open beside a live image folder', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const before = await readDirectoryTree(chatsDirectory);
        failRenameOf(`${CHAT_ID}.fdel`, 'EBUSY');

        await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);

        expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
      });

      it('answers 503 and leaves the transcript, the live image folder and them in place when the live folder is held open', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const before = await readDirectoryTree(chatsDirectory);
        const transcriptBefore = await transcript();
        failRenameOf(`${CHAT_ID}.files`, 'EBUSY');

        await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);

        expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
        expect(await transcript()).toBe(transcriptBefore);
        expect(await imagesOfLiveChat()).toEqual(['новое.png=new image']);
        expect(await fs.readFile(path.join(chatsDirectory, `${CHAT_ID}.fdel`, 'фото.png'), 'utf8')).toBe('image');
        expect(warnings()).toEqual([]);
        await expect(repository.read(CHAT_ID)).resolves.toMatchObject({ chat: { messageCount: 1 } });
      });

      it('logs them and keeps them inside the live image folder when they cannot be moved back out after a refusal', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const realRename = fs.rename;
        vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
          if (path.basename(String(oldPath)) === `${CHAT_ID}.files`)
            return Promise.reject(errnoError('EBUSY', 'rename'));
          if (path.basename(String(newPath)) === `${CHAT_ID}.fdel`) return Promise.reject(errnoError('EIO', 'rename'));
          return realRename(oldPath, newPath);
        });

        await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);

        expect(await imagesOfLiveChat()).toEqual(['новое.png=new image', 'фото.png=image']);
        expect(await fs.readdir(chatsDirectory)).not.toContain(`${CHAT_ID}.fdel`);
        expect(warnings()).toEqual([expect.objectContaining({ chatId: CHAT_ID, err: expect.anything() })]);
      });

      it('logs once and keeps them nested in the set-aside folder when the transcript and then the live folder cannot be moved back', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const transcriptBefore = await transcript();
        const realRename = fs.rename;
        const renames = vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
          if (path.basename(String(oldPath)) === `${CHAT_ID}.jsonl`) return Promise.reject(errnoError('EIO', 'rename'));
          if (path.basename(String(newPath)) === `${CHAT_ID}.files`)
            return Promise.reject(errnoError('EPERM', 'rename'));
          return realRename(oldPath, newPath);
        });

        await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

        expect(warnings()).toEqual([expect.objectContaining({ chatId: CHAT_ID, err: expect.anything() })]);
        expect((await fs.readdir(chatsDirectory)).sort()).toEqual([`${CHAT_ID}.fdel`, `${CHAT_ID}.jsonl`]);
        expect(await imagesIn(`${CHAT_ID}.fdel`)).toEqual([
          `${LEFTOVER}${path.sep}фото.png=image`,
          'новое.png=new image',
        ]);
        expect(await transcript()).toBe(transcriptBefore);

        renames.mockRestore();

        await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
        expect(await fs.readdir(chatsDirectory)).toEqual([]);
      });

      it('logs once and keeps them nested in the live image folder when the transcript fails and they cannot be moved back out', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const transcriptBefore = await transcript();
        const realRename = fs.rename;
        const renames = vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
          if (path.basename(String(oldPath)) === `${CHAT_ID}.jsonl`) return Promise.reject(errnoError('EIO', 'rename'));
          if (
            path.basename(path.dirname(String(oldPath))) === `${CHAT_ID}.files` &&
            path.basename(String(newPath)) === `${CHAT_ID}.fdel`
          )
            return Promise.reject(errnoError('EIO', 'rename'));
          return realRename(oldPath, newPath);
        });

        await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

        expect(warnings()).toEqual([expect.objectContaining({ chatId: CHAT_ID, err: expect.anything() })]);
        expect((await fs.readdir(chatsDirectory)).sort()).toEqual([`${CHAT_ID}.files`, `${CHAT_ID}.jsonl`]);
        expect(await imagesIn(`${CHAT_ID}.files`)).toEqual([
          `${LEFTOVER}${path.sep}фото.png=image`,
          'новое.png=new image',
        ]);
        expect(await transcript()).toBe(transcriptBefore);

        renames.mockRestore();

        await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
        expect(await fs.readdir(chatsDirectory)).toEqual([]);
      });

      it('removes nothing before the transcript is tombstoned', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImagesAndUploadAnother(repository);
        const steps: string[] = [];
        const realRename = fs.rename;
        const realRm = fs.rm;
        vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
          steps.push(`rename ${path.basename(String(oldPath))}`);
          return realRename(oldPath, newPath);
        });
        vi.spyOn(fs, 'rm').mockImplementation(async (entryPath, options) => {
          steps.push(`rm ${path.basename(String(entryPath))}`);
          return realRm(entryPath, options);
        });

        await expect(repository.delete(CHAT_ID)).resolves.toBe(true);

        expect(steps).toEqual([
          `rename ${CHAT_ID}.fdel`,
          `rename ${CHAT_ID}.files`,
          `rename ${CHAT_ID}.jsonl`,
          `rm ${CHAT_ID}.fdel`,
          `rm ${CHAT_ID}.jdel`,
        ]);
        expect(await fs.readdir(chatsDirectory)).toEqual([]);
      });

      it.runIf(process.platform === 'win32')(
        'leaves every folder where it was while an image of the live folder is open on Windows',
        async () => {
          const repository = createRepository();
          await createChatWithImages(repository);
          await strandImagesAndUploadAnother(repository);
          const before = await readDirectoryTree(chatsDirectory);
          const openImage = await fs.open(path.join(chatsDirectory, `${CHAT_ID}.files`, 'новое.png'), 'r');

          try {
            await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);
            expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
            expect(warnings()).toEqual([]);
          } finally {
            await openImage.close();
          }

          await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
          expect(await fs.readdir(chatsDirectory)).toEqual([]);
        },
      );

      it.runIf(process.platform === 'win32')('keeps the whole chat while one of them is open on Windows', async () => {
        const repository = createRepository();
        await createChatWithImages(repository);
        await strandImages();
        const before = await readDirectoryTree(chatsDirectory);
        const openImage = await fs.open(path.join(chatsDirectory, `${CHAT_ID}.fdel`, 'фото.png'), 'r');

        try {
          await expect(repository.delete(CHAT_ID)).rejects.toBeInstanceOf(ChatAttachmentsBusyError);
          expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
        } finally {
          await openImage.close();
        }

        await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
        expect(await fs.readdir(chatsDirectory)).toEqual([]);
      });
    });

    it('rethrows any other failure to move the image folder and keeps the whole chat', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);
      const before = await readDirectoryTree(chatsDirectory);
      failRenameOf(`${CHAT_ID}.files`, 'EIO');

      await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

      expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
    });

    it('moves the image folder back and keeps the whole chat when the transcript cannot be moved', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);
      const before = await readDirectoryTree(chatsDirectory);
      failRenameOf(`${CHAT_ID}.jsonl`, 'EIO');

      await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

      expect(await readDirectoryTree(chatsDirectory)).toEqual(before);
      expect(warnings()).toEqual([]);
    });

    it('logs images it could not move back, and a later delete removes them with the chat', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);
      const realRename = fs.rename;
      const renames = vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
        const oldName = path.basename(String(oldPath));
        if (oldName === `${CHAT_ID}.jsonl`) return Promise.reject(errnoError('EIO', 'rename'));
        if (oldName === `${CHAT_ID}.fdel`) return Promise.reject(errnoError('EPERM', 'rename'));
        return realRename(oldPath, newPath);
      });

      await expect(repository.delete(CHAT_ID)).rejects.toMatchObject({ code: 'EIO' });

      expect((await fs.readdir(chatsDirectory)).sort()).toEqual([`${CHAT_ID}.fdel`, `${CHAT_ID}.jsonl`]);
      expect(warnings()).toEqual([expect.objectContaining({ chatId: CHAT_ID, err: expect.anything() })]);

      renames.mockRestore();

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);
      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });

    it('answers true and logs a set-aside image folder it cannot remove once the transcript is gone', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);
      const realRm = fs.rm;
      vi.spyOn(fs, 'rm').mockImplementation(async (entryPath, options) =>
        path.basename(String(entryPath)) === `${CHAT_ID}.fdel` && options?.maxRetries !== undefined
          ? Promise.reject(errnoError('EBUSY', 'rmdir'))
          : realRm(entryPath, options),
      );

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);

      expect(await fs.readdir(chatsDirectory)).toEqual([`${CHAT_ID}.fdel`]);
      expect(warnings()).toEqual([expect.objectContaining({ chatId: CHAT_ID, entry: `${CHAT_ID}.fdel` })]);
      await expect(repository.read(CHAT_ID)).resolves.toBeNull();
      await expect(repository.saveAttachment(CHAT_ID, 'a.png', Buffer.from('image'))).resolves.toBe(false);
    });

    it('deletes a chat over a tombstone left by an earlier delete that stopped partway', async () => {
      const repository = createRepository();
      await createChatWithImages(repository);
      await fs.writeFile(path.join(chatsDirectory, `${CHAT_ID}.jdel`), 'old tombstone');

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);

      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });

    it('leaves a chat without an image folder no image folder after the delete', async () => {
      const repository = createRepository();
      await repository.create({
        id: CHAT_ID,
        title: 'Без картинок',
        userName: 'Tester',
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      await expect(repository.delete(CHAT_ID)).resolves.toBe(true);

      expect(await fs.readdir(chatsDirectory)).toEqual([]);
    });
  });

  it('updates generation settings without dropping existing messages', async () => {
    const chatId = 'settings-chat';
    const repository = createRepository();

    await repository.create({
      id: chatId,
      title: 'Settings chat',
      userName: 'Tester',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await append(repository, chatId, [
      {
        role: 'user',
        content: 'Keep me.',
        createdAt: '2026-01-01T00:00:01.000Z',
      },
    ]);

    const updatedSession = await repository.mutate(chatId, (chat) =>
      touchTranscript(
        setTranscriptGenerationSettings(chat, {
          additionalInstructions: null,
          samplerPresetId: 'default',
          systemPrompt: 'Chat prompt.',
          systemPromptOrigin: null,
          sampling: {
            contextTrimStrategy: 'trim_start',
            maxContextLength: 2048,
            maxTokens: 300,
            minP: null,
            presencePenalty: null,
            repeatPenalty: null,
            repeatPenaltyRange: null,
            temperature: 0.4,
            topK: null,
            topP: null,
          },
        }),
        '2026-01-01T00:00:02.000Z',
      ),
    );

    expect(updatedSession.messages.map((message) => message.content)).toEqual(['Keep me.']);
    expect(updatedSession.generationSettings).toMatchObject({
      samplerPresetId: 'default',
      systemPrompt: 'Chat prompt.',
      sampling: {
        contextTrimStrategy: 'trim_start',
        maxContextLength: 2048,
        maxTokens: 300,
        temperature: 0.4,
      },
    });
    expect(updatedSession.chat.updatedAt).toBe('2026-01-01T00:00:02.000Z');

    const chatFilePath = resolveChatFilePath(chatId);
    const storedChat = await readStoredChatFile(chatFilePath);

    expect(storedChat.messages.map((line) => line.mes)).toEqual(['Keep me.']);
    expect(storedChat.header.generation_settings).toMatchObject({
      sampler_preset_id: 'default',
      system_prompt: 'Chat prompt.',
    });

    const directoryEntries = await fs.readdir(path.dirname(chatFilePath));
    expect(directoryEntries.filter((entry) => entry.endsWith('.tmp'))).toEqual([]);
  });

  it('an out-of-range override is logged once however often the index reads the chat', async () => {
    const repository = createRepository();
    await fs.mkdir(chatsDirectory, { recursive: true });
    for (const chatId of ['first-bad', 'second-bad']) {
      await fs.writeFile(
        resolveChatFilePath(chatId),
        `${JSON.stringify({
          chat_metadata: { createdAt: '2026-01-01T00:00:00.000Z', title: 'Старый чат' },
          generation_settings: { sampler_preset_id: '', sampling: { max_context_length: -4096 } },
          user_name: 'Тестер',
        })}\n`,
        'utf8',
      );
    }

    for (let read = 0; read < 3; read += 1) {
      for (const chatId of ['first-bad', 'second-bad']) {
        expect(await repository.readChatIndexEntry(chatId)).toMatchObject({
          kind: 'entry',
          entry: { summary: { id: chatId } },
        });
      }
      expect((await repository.read('first-bad'))?.generationSettings).toMatchObject({
        samplerPresetId: null,
        sampling: { maxContextLength: null },
      });
    }

    const warnings = logs.lines
      .filter((line) => line.level === 'warn')
      .map((line) => `${String(line.chatId)} ${String(line.key)}`)
      .sort();
    expect(warnings).toEqual([
      'first-bad generation_settings.sampler_preset_id',
      'first-bad generation_settings.sampling.max_context_length',
      'second-bad generation_settings.sampler_preset_id',
      'second-bad generation_settings.sampling.max_context_length',
    ]);
    expect(JSON.stringify(logs.lines)).not.toContain('-4096');
  });

  it('exports the transcript only after the write queued before the export has landed', async () => {
    const repository = createRepository();
    await repository.create({
      createdAt: '2026-01-01T00:00:00.000Z',
      id: 'export-chat',
      title: 'Экспорт',
      userName: 'Tester',
    });

    const appended = append(repository, 'export-chat', [
      { content: 'Последнее слово.', createdAt: '2026-01-01T00:00:01.000Z', role: 'user' },
    ]);
    const exported = await repository.readExport('export-chat');
    await appended;

    expect(exported?.title).toBe('Экспорт');
    expect(exported?.body).toContain('Последнее слово.');
    expect(exported?.body).toBe(await fs.readFile(resolveChatFilePath('export-chat'), 'utf8'));
    await expect(repository.readExport('never-existed')).resolves.toBeNull();
  });

  describe('readChatIndexEntry', () => {
    it('reads the summary with lower-cased search text', async () => {
      const repository = createRepository();
      await repository.create({
        createdAt: '2026-01-01T00:00:00.000Z',
        id: 'readable',
        title: 'Студия Керамики',
        userName: 'Tester',
      });
      await append(repository, 'readable', [
        { content: 'Расскажи про ПЕЧЬ', createdAt: '2026-01-01T00:00:01.000Z', role: 'user' },
      ]);

      expect(await repository.readChatIndexEntry('readable')).toMatchObject({
        kind: 'entry',
        entry: {
          searchText: {
            characterNameLower: null,
            messageTextsLower: ['расскажи про печь'],
            titleLower: 'студия керамики',
          },
          summary: { id: 'readable', messageCount: 1, title: 'Студия Керамики' },
        },
      });
    });

    it('answers missing for a chat without a file', async () => {
      await expect(createRepository().readChatIndexEntry('never-existed')).resolves.toEqual({ kind: 'missing' });
    });

    it.each([
      { name: 'an empty file', content: '', expected: { reason: 'empty-file', lineNumber: null } },
      {
        name: 'a torn line',
        content: '{"user_name":"Тестер"}\n{"mes":"обор',
        expected: { reason: 'invalid-json', lineNumber: 2 },
      },
    ])('answers malformed with the reason and the line for $name', async ({ content, expected }) => {
      const repository = createRepository();
      await fs.mkdir(chatsDirectory, { recursive: true });
      await fs.writeFile(resolveChatFilePath('broken'), content, 'utf8');

      await expect(repository.readChatIndexEntry('broken')).resolves.toEqual({ kind: 'malformed', ...expected });
    });

    it.each(['EBUSY', 'EPERM', 'EMFILE'])('rejects when the disk refuses the read with %s', async (code) => {
      const repository = createRepository();
      await fs.mkdir(chatsDirectory, { recursive: true });
      await fs.writeFile(resolveChatFilePath('locked'), '{"user_name":"Тестер"}\n', 'utf8');
      vi.spyOn(fs, 'readFile').mockRejectedValueOnce(errnoError(code, 'open'));

      await expect(repository.readChatIndexEntry('locked')).rejects.toMatchObject({ code });
    });
  });

  describe('listChatFileStats', () => {
    async function createChats(repository: FileChatRepository, chatIds: string[]) {
      for (const chatId of chatIds) {
        await repository.create({
          createdAt: '2026-01-01T00:00:00.000Z',
          id: chatId,
          title: chatId,
          userName: 'Tester',
        });
      }
    }

    it('leaves out a chat file deleted after the directory listing without logging it', async () => {
      const repository = createRepository();
      await createChats(repository, ['kept', 'gone']);
      failFileStatOf('gone.jsonl', 'ENOENT');

      const stats = await repository.listChatFileStats();

      expect(stats.map((stat) => stat.chatId)).toEqual(['kept']);
      expect(logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
    });

    it('leaves out a chat file whose metadata cannot be read and logs why instead of hiding the error', async () => {
      const repository = createRepository();
      await createChats(repository, ['kept', 'locked']);
      failFileStatOf('locked.jsonl', 'EPERM');

      const stats = await repository.listChatFileStats();

      expect(stats.map((stat) => stat.chatId)).toEqual(['kept']);
      expect(logs.lines).toContainEqual(expect.objectContaining({ chatId: 'locked', level: 'warn' }));
    });

    it('leaves out chat files whose names are not chat ids and warns once per name', async () => {
      const repository = createRepository();
      await createChats(repository, ['kept']);
      await fs.writeFile(path.join(chatsDirectory, 'old chat.jsonl'), '{}\n', 'utf8');
      await fs.writeFile(path.join(chatsDirectory, 'upper.JSONL'), '{}\n', 'utf8');
      await fs.writeFile(path.join(chatsDirectory, 'notes.txt'), 'notes', 'utf8');
      await fs.mkdir(path.join(chatsDirectory, 'kept.files'));

      const firstListing = await repository.listChatFileStats();
      const secondListing = await repository.listChatFileStats();

      expect(firstListing.map((stat) => stat.chatId)).toEqual(['kept']);
      expect(secondListing.map((stat) => stat.chatId)).toEqual(['kept']);
      const warnedNames = logs.lines.filter((line) => line.level === 'warn').map((line) => String(line.fileName));
      expect(warnedNames.sort()).toEqual(['old chat.jsonl', 'upper.JSONL']);
    });
  });
});
