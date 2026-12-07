import { describe, expect, it } from 'vitest';

import { ChatTranscriptChangedError, transcriptPreconditionOf } from '../modules/chats/index.js';
import { InMemoryChatSessions } from './in-memory-chat-sessions.js';
import { createManualClock } from './manual-clock.js';

const CREATED_AT = '2026-04-01T11:00:00.000Z';

describe('InMemoryChatSessions', () => {
  it('appends messages in order and summarizes the chat from the last one', async () => {
    const chats = new InMemoryChatSessions();
    chats.create('chat-1', CREATED_AT);

    const session = await chats.appendChatMessages('chat-1', [
      {
        attachments: [{ id: 'a.png', mimeType: 'image/png' }],
        content: 'Привет.',
        createdAt: CREATED_AT,
        role: 'user',
      },
      { content: 'Здравствуй.', createdAt: '2026-04-01T11:00:01.000Z', reasoning: 'мысль', role: 'assistant' },
    ]);

    expect(session.messages).toEqual([
      {
        attachments: [{ id: 'a.png', mimeType: 'image/png', url: '/api/chats/chat-1/attachments/a.png' }],
        content: 'Привет.',
        createdAt: CREATED_AT,
        id: 'chat-1-1',
        reasoning: null,
        stoppedAtTokenLimit: false,
        role: 'user',
      },
      {
        attachments: [],
        content: 'Здравствуй.',
        createdAt: '2026-04-01T11:00:01.000Z',
        id: 'chat-1-2',
        reasoning: 'мысль',
        stoppedAtTokenLimit: false,
        role: 'assistant',
      },
    ]);
    expect(session.chat).toMatchObject({
      lastMessagePreview: 'Здравствуй.',
      messageCount: 2,
      updatedAt: '2026-04-01T11:00:01.000Z',
    });
    expect(await chats.getChatSession('chat-1')).toEqual(session);
  });

  it('refuses an append onto a transcript that changed since it was read', async () => {
    const chats = new InMemoryChatSessions();
    chats.create('chat-2', CREATED_AT);
    await chats.appendChatMessages('chat-2', [{ content: 'Первое.', createdAt: CREATED_AT, role: 'user' }]);

    await expect(
      chats.appendChatMessages('chat-2', [{ content: 'Второе.', createdAt: CREATED_AT, role: 'assistant' }], {
        expected: transcriptPreconditionOf([]),
      }),
    ).rejects.toThrow(new ChatTranscriptChangedError('chat-2'));
    expect((await chats.getChatSession('chat-2'))?.messages).toHaveLength(1);
  });

  it('replaces the trailing replies only while they are still the ones the caller read', async () => {
    const chats = new InMemoryChatSessions();
    chats.create('chat-6', CREATED_AT);
    const read = await chats.appendChatMessages('chat-6', [
      { content: 'Расскажи сказку.', createdAt: CREATED_AT, role: 'user' },
      { content: 'Жили-были', createdAt: CREATED_AT, role: 'assistant' },
    ]);
    const replacement = {
      answeredContent: 'Расскажи сказку.',
      expected: transcriptPreconditionOf(read.messages),
      replacedContents: ['Жили-были'],
      reply: {
        content: 'В тридевятом царстве',
        createdAt: '2026-04-01T11:00:07.000Z',
        reasoning: null,
        stoppedAtTokenLimit: false,
      },
    };

    const replaced = await chats.replaceTrailingAssistantMessages('chat-6', replacement);

    expect(replaced.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { content: 'Расскажи сказку.', role: 'user' },
      { content: 'В тридевятом царстве', role: 'assistant' },
    ]);
    await expect(chats.replaceTrailingAssistantMessages('chat-6', replacement)).rejects.toThrow(
      new ChatTranscriptChangedError('chat-6'),
    );
  });

  it('refuses to replace the trailing replies once the user message they answer has changed', async () => {
    const chats = new InMemoryChatSessions();
    chats.create('chat-7', CREATED_AT);
    const read = await chats.appendChatMessages('chat-7', [
      { content: 'Расскажи сказку.', createdAt: CREATED_AT, role: 'user' },
      { content: 'Жили-были', createdAt: CREATED_AT, role: 'assistant' },
    ]);

    await expect(
      chats.replaceTrailingAssistantMessages('chat-7', {
        answeredContent: 'Расскажи былину.',
        expected: transcriptPreconditionOf(read.messages),
        replacedContents: ['Жили-были'],
        reply: {
          content: 'В тридевятом царстве',
          createdAt: '2026-04-01T11:00:07.000Z',
          reasoning: null,
          stoppedAtTokenLimit: false,
        },
      }),
    ).rejects.toThrow(new ChatTranscriptChangedError('chat-7'));
    expect((await chats.getChatSession('chat-7'))?.messages.map(({ content }) => content)).toEqual([
      'Расскажи сказку.',
      'Жили-были',
    ]);
  });

  it('appends a user message with the images it names', async () => {
    const chats = new InMemoryChatSessions();
    chats.create('chat-5', CREATED_AT);

    const session = await chats.appendUserMessage('chat-5', {
      attachmentIds: ['фото.png'],
      content: 'Что на картинке?',
      createdAt: CREATED_AT,
    });

    expect(session.messages).toEqual([
      expect.objectContaining({
        attachments: [{ id: 'фото.png', mimeType: 'image/png', url: '/api/chats/chat-5/attachments/фото.png' }],
        content: 'Что на картинке?',
        role: 'user',
      }),
    ]);
  });

  it('continues the last assistant message only while it is still the one the caller read', async () => {
    const chats = new InMemoryChatSessions();
    chats.create('chat-3', CREATED_AT);
    await chats.appendChatMessages('chat-3', [{ content: 'Жили-были', createdAt: CREATED_AT, role: 'assistant' }]);

    const continued = await chats.appendAssistantMessageContinuation('chat-3', {
      continuation: ' дед и баба.',
      expectedContentPrefix: 'Жили-были',
      expectedMessageIndex: 1,
      stoppedAtTokenLimit: false,
      updatedAt: '2026-04-01T11:00:05.000Z',
    });

    expect(continued.messages.at(-1)?.content).toBe('Жили-были дед и баба.');
    await expect(
      chats.appendAssistantMessageContinuation('chat-3', {
        continuation: ' Конец.',
        expectedContentPrefix: 'Жили-были',
        expectedMessageIndex: 2,
        stoppedAtTokenLimit: false,
        updatedAt: '2026-04-01T11:00:06.000Z',
      }),
    ).rejects.toThrow(new ChatTranscriptChangedError('chat-3'));
  });

  it('renames a chat only while its title is still the one the caller read, stamped by its clock', async () => {
    const chats = new InMemoryChatSessions({
      clock: createManualClock({ start: new Date('2026-04-01T12:00:00.000Z') }),
    });
    chats.create('chat-4', CREATED_AT);

    const renamed = await chats.updateChatTitle({
      chatId: 'chat-4',
      expectedCurrentTitle: 'Чат в памяти',
      title: 'Сказка о репке',
    });

    expect(renamed).toMatchObject({ title: 'Сказка о репке', updatedAt: '2026-04-01T12:00:00.000Z' });
    expect((await chats.getChatSession('chat-4'))?.chat).toEqual(renamed);
    await expect(
      chats.updateChatTitle({ chatId: 'chat-4', expectedCurrentTitle: 'Чат в памяти', title: 'Другое' }),
    ).rejects.toThrow('The title of chat chat-4 changed.');
  });

  it('knows no chat it did not create', async () => {
    const chats = new InMemoryChatSessions();

    expect(await chats.getChatSession('missing')).toBeNull();
    await expect(chats.appendChatMessages('missing', [])).rejects.toThrow('Chat missing does not exist in memory.');
  });
});
