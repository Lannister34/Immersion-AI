import { describe, expect, it } from 'vitest';

import { blankTranscriptHeader } from './blank-transcript-header.js';
import { projectChatSession } from './chat-session-projection.js';
import type { ChatTranscript, ChatTranscriptHeader } from './chat-transcript.js';
import { newTranscriptMessage } from './new-transcript-message.js';

const FILE_TIMES = { createdAt: '2026-05-01T00:00:00.000Z', modifiedAt: '2026-05-02T00:00:00.000Z' };

function transcript(header: Partial<ChatTranscriptHeader>, ...contents: string[]): ChatTranscript {
  return {
    chatId: '0123456789abcdef',
    header: { ...blankTranscriptHeader(), ...header },
    messages: contents.map((content) => ({
      ...newTranscriptMessage({ content, createdAt: '', role: 'user' }),
      createdAt: null,
    })),
  };
}

describe('projectChatSession', () => {
  it('dates a chat that stores no dates by its file', () => {
    const { chat, messages } = projectChatSession(transcript({}, 'Привет'), FILE_TIMES);

    expect(chat).toMatchObject({ createdAt: FILE_TIMES.createdAt, updatedAt: FILE_TIMES.createdAt });
    expect(messages).toMatchObject([{ createdAt: FILE_TIMES.createdAt, id: '0123456789abcdef:1' }]);
    expect(projectChatSession(transcript({}), FILE_TIMES).chat.updatedAt).toBe(FILE_TIMES.modifiedAt);
  });

  it('takes the later of the stored update time and the last message as the last activity', () => {
    const chat = transcript({ createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }, 'Да');
    const answered = {
      ...chat,
      messages: chat.messages.map((one) => ({ ...one, createdAt: '2026-01-03T00:00:00.000Z' })),
    };

    expect(projectChatSession(answered, FILE_TIMES).chat).toMatchObject({
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-03T00:00:00.000Z',
    });
  });

  it.each([
    ['the stored title', { title: 'Маяк' }, ['Привет'], 'Маяк'],
    ['the first message that has text', { title: null }, ['  ', 'Привет, маяк'], 'Привет, маяк'],
    ['the first message for a blank stored title', { title: '' }, ['Привет'], 'Привет'],
    ['a message cut without splitting an emoji', {}, [`${'я'.repeat(79)}🌊 и дальше`], `${'я'.repeat(79)}🌊`],
    ['the chat id without any message', {}, [], 'Новый чат 01234567'],
  ])('titles a chat by %s', (_name, header, contents, expected) => {
    expect(projectChatSession(transcript(header, ...contents), FILE_TIMES).chat.title).toBe(expected);
  });
});
