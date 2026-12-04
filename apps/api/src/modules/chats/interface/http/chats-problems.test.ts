import { describe, expect, it } from 'vitest';

import { ChatMessageNotFoundError, ChatNotFoundError } from '../../application/append-chat-messages.js';
import { ChatTitleConflictError, ChatTranscriptChangedError } from '../../application/chat-conflicts.js';
import { chatsProblems } from './chats-problems.js';

describe('chatsProblems', () => {
  it('answers a missing chat with 404 chat_not_found in Russian, without echoing the id', () => {
    expect(chatsProblems.map(new ChatNotFoundError('ceramics-chat'))).toEqual({
      statusCode: 404,
      body: { code: 'chat_not_found', message: 'Чат не найден.' },
    });
  });

  it('answers a missing chat message with 404 chat_message_not_found in Russian', () => {
    expect(chatsProblems.map(new ChatMessageNotFoundError('ceramics-chat', 7))).toEqual({
      statusCode: 404,
      body: { code: 'chat_message_not_found', message: 'Сообщение чата не найдено.' },
    });
  });

  it('answers a chat renamed while its title was generated with 409 chat_title_conflict in Russian', () => {
    expect(chatsProblems.map(new ChatTitleConflictError('ceramics-chat'))).toEqual({
      statusCode: 409,
      body: { code: 'chat_title_conflict', message: 'Чат переименовали, пока генерировалось название.' },
    });
  });

  it('answers a transcript changed since it was read with 409 chat_transcript_changed, saying nothing was removed', () => {
    expect(chatsProblems.map(new ChatTranscriptChangedError('ceramics-chat'))).toEqual({
      statusCode: 409,
      body: {
        code: 'chat_transcript_changed',
        message: 'Чат изменился во время запроса — ничего не удалено. Повторите попытку.',
      },
    });
  });
});
