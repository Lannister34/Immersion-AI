import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { createTemporaryProject } from '../../../test-support/temporary-project.js';
import { ChatNotFoundError, ChatTranscriptChangedError, MalformedChatFileError } from '../domain/chat-errors.js';
import type { ChatSessionRecord } from '../domain/chat-records.js';
import { transcriptPreconditionOf } from '../domain/transcript-precondition-of.js';
import { FileChatRepository } from '../infrastructure/file-chat-repository.js';
import { appendChatMessages } from './append-chat-messages.js';
import { branchChat } from './branch-chat.js';
import { appendAssistantMessageContinuation } from './continue-last-assistant-message.js';
import { deleteChatMessage } from './delete-chat-message.js';
import { replaceTrailingAssistantMessages } from './replace-trailing-assistant-messages.js';
import { setChatWorldNotesEnabled } from './set-chat-world-notes-enabled.js';
import { truncateChatMessages } from './truncate-chat-messages.js';
import { updateChatLorebooks } from './update-chat-lorebooks.js';
import { updateChatMessage } from './update-chat-message.js';
import { updateChatTitle } from './update-chat-title.js';

const CHAT_ID = 'mutated-chat';
const NOW = '2026-12-26T10:00:00.000Z';
const REPLIED_AT = '2026-01-01T00:00:05.000Z';
const HEADER = JSON.stringify({
  chat_metadata: { createdAt: '1 января 2026 г.', note: 'моё', title: 'Маяк', updatedAt: '2026-01-01T00:00:02.000Z' },
  user_name: 'Вера',
});
const QUESTION = JSON.stringify({
  is_user: true,
  mes: 'Кто живёт на маяке?',
  send_date: '1 января, 12:00',
  swipe_id: 0,
});
const REPLY = JSON.stringify({
  extra: { api: 'local' },
  is_user: false,
  mes: 'Смотритель',
  send_date: '2026-01-01T00:00:02.000Z',
});
const EXPECTED = transcriptPreconditionOf([
  { content: 'Кто живёт на маяке?', role: 'user' },
  { content: 'Смотритель', role: 'assistant' },
]);

describe('chat mutations', () => {
  let chatsDirectory = '';
  let transcripts: FileChatRepository;
  const clock = createManualClock({ start: new Date(NOW), stepMs: 0 });
  const profile = { getProfileUserName: () => 'Вера' };

  beforeEach(async () => {
    const project = await createTemporaryProject('empty');
    onTestFinished(() => project.remove());
    chatsDirectory = path.join(project.dataRoot, 'чаты');
    await fs.mkdir(chatsDirectory, { recursive: true });
    transcripts = new FileChatRepository({
      chatsDirectory,
      logger: createCapturingLogger().logger,
      writeQueue: createKeyedSerialQueue(),
    });
  });

  function chatFilePath(): string {
    return path.join(chatsDirectory, `${CHAT_ID}.jsonl`);
  }

  function readFile(): Promise<string> {
    return fs.readFile(chatFilePath(), 'utf8');
  }

  async function storeChat(...lines: string[]): Promise<string> {
    const text = `${lines.join('\n')}\n`;
    await fs.writeFile(chatFilePath(), text);
    return text;
  }

  async function readChat(): Promise<ChatSessionRecord> {
    const session = await transcripts.read(CHAT_ID);
    if (!session) {
      throw new Error('The chat file is gone.');
    }
    return session;
  }

  const editFirst = (content: string) =>
    updateChatMessage({ chatId: CHAT_ID, content, messageIndex: 1 }, { clock, profile, transcripts });
  const append = (content: string) =>
    appendChatMessages(
      { chatId: CHAT_ID, messages: [{ content, createdAt: REPLIED_AT, role: 'user' }] },
      { profile, transcripts },
    );

  const MUTATIONS: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['appending', () => append('Один?')],
    ['editing', () => editFirst('Кто там?')],
    [
      'deleting a message',
      () => deleteChatMessage({ chatId: CHAT_ID, messageIndex: 1 }, { clock, profile, transcripts }),
    ],
    ['truncating', () => truncateChatMessages({ chatId: CHAT_ID, fromIndex: 2 }, { clock, profile, transcripts })],
    [
      'continuing',
      () =>
        appendAssistantMessageContinuation(
          {
            chatId: CHAT_ID,
            continuation: ' Ингрид',
            expectedContentPrefix: 'Смотритель',
            expectedMessageIndex: 2,
            stoppedAtTokenLimit: false,
            updatedAt: REPLIED_AT,
          },
          { profile, transcripts },
        ),
    ],
    [
      'regenerating',
      () =>
        replaceTrailingAssistantMessages(
          {
            answeredContent: 'Кто живёт на маяке?',
            chatId: CHAT_ID,
            expected: EXPECTED,
            replacedContents: ['Смотритель'],
            reply: { content: 'Тим', createdAt: REPLIED_AT, reasoning: null, stoppedAtTokenLimit: false },
          },
          { profile, transcripts },
        ),
    ],
    ['renaming', () => updateChatTitle({ chatId: CHAT_ID, title: 'Остров' }, { clock, transcripts })],
    [
      'binding lorebooks',
      () => updateChatLorebooks({ chatId: CHAT_ID, lorebookIds: ['мир.json'] }, { clock, profile, transcripts }),
    ],
    [
      'switching the notes',
      () => setChatWorldNotesEnabled({ chatId: CHAT_ID, enabled: true }, { clock, profile, transcripts }),
    ],
    ['branching', () => branchChat({ sourceChatId: CHAT_ID, throughIndex: 1 }, { clock, transcripts })],
  ];

  it.each(MUTATIONS)('answers chat not found when %s is queued behind a delete', async (_name, mutate) => {
    await storeChat(HEADER, QUESTION, REPLY);

    const deleted = transcripts.delete(CHAT_ID);
    const mutated = mutate();

    await expect(mutated).rejects.toBeInstanceOf(ChatNotFoundError);
    await expect(deleted).resolves.toBe(true);
    expect(await fs.readdir(chatsDirectory)).toEqual([]);
  });

  it.each(MUTATIONS)('refuses %s on a chat with a null or a torn line and leaves its bytes', async (_name, mutate) => {
    for (const damaged of ['null', '{"mes":"обор']) {
      const before = await storeChat(HEADER, QUESTION, REPLY, damaged);

      await expect(mutate()).rejects.toBeInstanceOf(MalformedChatFileError);
      expect(await readFile()).toBe(before);
    }
  });

  it('leaves the bytes of the file as they were when an edit refuses', async () => {
    const before = await storeChat(HEADER, QUESTION, REPLY);
    const refused = [
      updateChatMessage({ chatId: CHAT_ID, content: 'х', messageIndex: 9 }, { clock, profile, transcripts }),
      updateChatTitle({ chatId: CHAT_ID, expectedCurrentTitle: 'Порт', title: 'Остров' }, { clock, transcripts }),
      branchChat({ sourceChatId: CHAT_ID, throughIndex: 9 }, { clock, transcripts }),
    ];

    expect((await Promise.allSettled(refused)).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
    ]);
    expect(await readFile()).toBe(before);
    expect(await fs.readdir(chatsDirectory)).toEqual([`${CHAT_ID}.jsonl`]);
  });

  it('writes nothing when an edit changes nothing', async () => {
    const before = await storeChat(HEADER, QUESTION, REPLY);

    await appendChatMessages({ chatId: CHAT_ID, messages: [] }, { profile, transcripts });
    await setChatWorldNotesEnabled({ chatId: CHAT_ID, enabled: false }, { clock, profile, transcripts });

    expect(await readFile()).toBe(before);
  });

  it('keeps the lines it does not touch and every stored date and unknown field', async () => {
    await storeChat(HEADER, QUESTION, REPLY);

    await updateChatMessage({ chatId: CHAT_ID, content: 'Тим', messageIndex: 2 }, { clock, profile, transcripts });
    const [header = '', question, reply = ''] = (await readFile()).split('\n');

    expect(question).toBe(QUESTION);
    expect(JSON.parse(reply)).toEqual({ ...JSON.parse(REPLY), mes: 'Тим' });
    expect(JSON.parse(header)).toMatchObject({
      chat_metadata: { createdAt: '1 января 2026 г.', note: 'моё', title: 'Маяк', updatedAt: NOW },
      user_name: 'Вера',
    });
  });

  it('lands both of two edits made at once, in the order they came', async () => {
    await storeChat(HEADER, QUESTION, REPLY);

    await Promise.all([editFirst('Кто там?'), append('Один?')]);

    expect((await readChat()).messages.map(({ content }) => content)).toEqual(['Кто там?', 'Смотритель', 'Один?']);
  });

  it('stores the creation date shown for a file without a header once and keeps it through later edits', async () => {
    await storeChat(QUESTION, REPLY);
    const shown = (await readChat()).chat;

    await editFirst('Кто там?');
    const storedOnce = JSON.parse((await readFile()).split('\n')[0] ?? '') as { chat_metadata: { createdAt: string } };
    await fs.copyFile(chatFilePath(), `${chatFilePath()}.copy`);
    await fs.rm(chatFilePath());
    await fs.rename(`${chatFilePath()}.copy`, chatFilePath());
    await append('Один?');

    expect(storedOnce.chat_metadata.createdAt).toBe(shown.createdAt);
    expect((await readChat()).chat).toMatchObject({ createdAt: shown.createdAt, title: shown.title });
  });

  it.each(MUTATIONS.slice(0, 6))('answers %s with the messages the next read shows', async (_name, mutate) => {
    await storeChat(HEADER, QUESTION, REPLY);

    const answered = await mutate();
    const { chat, messages } = await readChat();

    expect(answered).toMatchObject({
      chat: { messageCount: messages.length, title: chat.title, updatedAt: chat.updatedAt },
      messages: messages.map(({ content, createdAt }) => ({ content, createdAt })),
    });
  });

  it.each([
    ['starts with spaces', '  Привет', 'Привет'],
    ['has a space as the last character kept', `${'ж'.repeat(79)} маяк`, 'ж'.repeat(79)],
  ])('answers the title the next read shows when the first message %s', async (_name, content, title) => {
    const firstMessage = JSON.stringify({ is_user: true, mes: content, send_date: '2026-01-01T00:00:01.000Z' });
    const untitledHeader = JSON.stringify({ chat_metadata: { note: 'моё' }, user_name: 'Вера' });

    for (const lines of [[firstMessage], [untitledHeader, firstMessage]]) {
      await storeChat(...lines);

      const answered = await append('Один?');

      expect(answered.chat.title).toBe(title);
      expect((await readChat()).chat.title).toBe(title);
    }
  });

  it('appends onto the transcript it was read from and refuses one that changed since', async () => {
    await storeChat(HEADER, QUESTION, REPLY);
    const guardedAppend = () =>
      appendChatMessages(
        {
          chatId: CHAT_ID,
          expected: EXPECTED,
          messages: [{ content: 'Один?', createdAt: REPLIED_AT, role: 'user' }],
        },
        { profile, transcripts },
      );

    await guardedAppend();
    const before = await readFile();

    await expect(guardedAppend()).rejects.toBeInstanceOf(ChatTranscriptChangedError);
    expect(await readFile()).toBe(before);
  });

  it('names a branch after the title the source has when its turn comes', async () => {
    await storeChat(HEADER, QUESTION, REPLY);

    const [, branch] = await Promise.all([
      updateChatTitle({ chatId: CHAT_ID, title: 'Остров' }, { clock, transcripts }),
      branchChat({ sourceChatId: CHAT_ID, throughIndex: 1 }, { clock, transcripts }),
    ]);

    expect(branch).toMatchObject({ createdAt: NOW, messageCount: 1, title: 'Остров (ветка)' });
  });
});
