import { describe, expect, it } from 'vitest';

import {
  ChatAttachmentsBusyError,
  ChatMessageNotFoundError,
  ChatNotFoundError,
  ChatTitleConflictError,
  ChatTranscriptChangedError,
  MalformedChatFileError,
} from '../../domain/chat-errors.js';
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

  it('answers a chat file that cannot be read with 500 chat_file_malformed in Russian, without the reason or line', () => {
    expect(chatsProblems.map(new MalformedChatFileError('ceramics-chat', 'not-an-object', 3))).toEqual({
      statusCode: 500,
      body: { code: 'chat_file_malformed', message: 'Файл чата повреждён и не читается.' },
    });
  });

  it('answers a delete refused by a locked image folder with a retryable 503 chat_attachments_busy in Russian', () => {
    const lock = Object.assign(new Error('EBUSY: rename'), { code: 'EBUSY' });

    expect(chatsProblems.map(new ChatAttachmentsBusyError('ceramics-chat', lock))).toEqual({
      statusCode: 503,
      body: {
        code: 'chat_attachments_busy',
        message: 'Не удалось удалить чат: папка с изображениями занята другой программой. Закройте её и повторите.',
      },
    });
  });
});
