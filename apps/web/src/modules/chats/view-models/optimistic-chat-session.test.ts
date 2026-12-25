import type { ChatSessionDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';
import { buildChatMessage } from '../../../test-support/chat-session-fixture';
import { disabledWorldNotes } from '../../../test-support/world-notes-fixture';
import {
  appendOptimisticUserMessage,
  removeOptimisticMessageAtIndex,
  replaceOptimisticMessageContent,
  revertOptimisticChange,
} from './optimistic-chat-session';

const SESSION: ChatSessionDto = {
  characterAvatarUrl: null,
  characterId: 'maria',
  characterName: 'Мария',
  chat: {
    characterAvatarUrl: null,
    characterId: 'maria',
    characterName: 'Мария',
    createdAt: '2026-10-01T10:00:00.000Z',
    id: 'chat-1',
    lastMessagePreview: 'Привет!',
    lorebookIds: [],
    messageCount: 2,
    scenarioId: null,
    scenarioName: null,
    title: 'Прогулка',
    updatedAt: '2026-10-01T10:05:00.000Z',
  },
  generationSettings: {
    additionalInstructions: null,
    samplerPresetId: null,
    sampling: {
      contextTrimStrategy: null,
      maxContextLength: null,
      maxTokens: null,
      minP: null,
      presencePenalty: null,
      repeatPenalty: null,
      repeatPenaltyRange: null,
      temperature: null,
      topK: null,
      topP: null,
    },
    systemPrompt: null,
    systemPromptOrigin: null,
  },
  lorebookIds: [],
  messages: [
    {
      attachments: [],
      content: 'Здравствуй',
      createdAt: '2026-10-01T10:01:00.000Z',
      id: 'message-1',
      reasoning: null,
      stoppedAtTokenLimit: false,
      role: 'user',
    },
    {
      attachments: [],
      content: 'Привет!',
      createdAt: '2026-10-01T10:05:00.000Z',
      id: 'message-2',
      reasoning: null,
      stoppedAtTokenLimit: false,
      role: 'assistant',
    },
  ],
  scenarioId: null,
  scenarioName: null,
  userName: 'Миша',
  worldNotes: disabledWorldNotes(),
};

describe('optimistic chat session updates', () => {
  it.each<[string, (session: ChatSessionDto) => ChatSessionDto]>([
    [
      'append',
      (session) =>
        appendOptimisticUserMessage(session, {
          content: 'Как дела?',
          createdAt: '2026-10-01T10:06:00.000Z',
          id: 'optimistic:1',
        }),
    ],
    ['replace', (session) => replaceOptimisticMessageContent(session, 2, 'Привет, Миша!')],
    ['remove', (session) => removeOptimisticMessageAtIndex(session, 2)],
  ])('%s changes only the transcript and leaves the backend-owned chat summary to the server', (_name, update) => {
    const next = update(SESSION);

    expect(next.messages).not.toEqual(SESSION.messages);
    expect({ ...next, messages: SESSION.messages }).toEqual(SESSION);
  });
});

describe('undoing an optimistic change', () => {
  const EDITED = replaceOptimisticMessageContent(SESSION, 2, 'Привет, Миша!');
  const EDIT = { after: EDITED, before: SESSION };
  const RENAMED_CHAT = { ...SESSION.chat, title: 'Буря', updatedAt: '2026-10-01T10:07:00.000Z' };

  it.each<[string, ChatSessionDto]>([
    ['edit', EDITED],
    ['delete', removeOptimisticMessageAtIndex(SESSION, 1)],
    ['rename', { ...SESSION, chat: RENAMED_CHAT }],
  ])('puts the session from before the %s back', (_name, after) => {
    expect(revertOptimisticChange(after, { after, before: SESSION })).toEqual(SESSION);
  });

  it('keeps what another write changed on top of it', () => {
    const current = { ...EDITED, chat: RENAMED_CHAT };

    expect(revertOptimisticChange(current, EDIT)).toEqual({ ...SESSION, chat: RENAMED_CHAT });
  });

  it('does not bring back a change of another write that was undone meanwhile', () => {
    const renamed = { ...SESSION, chat: RENAMED_CHAT };
    const renamedAndEdited = replaceOptimisticMessageContent(renamed, 2, 'Привет, Миша!');
    const edit = { after: renamedAndEdited, before: renamed };

    expect(revertOptimisticChange({ ...renamedAndEdited, chat: SESSION.chat }, edit)).toEqual(SESSION);
  });

  it('recognises its own change in a copy of the session', () => {
    expect(revertOptimisticChange(structuredClone(EDITED), EDIT)).toEqual(SESSION);
  });

  it('leaves a transcript that has moved on alone', () => {
    const reply = buildChatMessage({ content: 'Сохранённый ответ \u{1F30A}', id: 'message-3', role: 'assistant' });
    const withReply = { ...EDITED, messages: [...EDITED.messages, reply] };

    expect(revertOptimisticChange(withReply, EDIT)).toEqual(withReply);
  });
});
