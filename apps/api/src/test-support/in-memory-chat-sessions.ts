import type {
  ChatMessageAttachmentDto,
  ChatMessageDto,
  ChatSessionDto,
  ChatSummaryDto,
} from '@immersion/contracts/chats';

import {
  assertTrailingMessages,
  assertTranscriptUnchanged,
  ChatTranscriptChangedError,
} from '../modules/chats/index.js';
import type {
  AssistantMessageContinuation,
  AssistantRepliesReplacement,
  ChatMessageAppend,
  ChatMessagesAppendOptions,
  ChatSessionPort,
  ChatTitleUpdate,
  UserMessageAppend,
} from '../modules/generation/index.js';
import type { Clock } from '../platform/clock/clock.js';
import { createManualClock } from './manual-clock.js';
import { disabledWorldNotes } from './world-notes-fixture.js';

type InMemoryChatSessionPort = Pick<
  ChatSessionPort,
  | 'appendAssistantMessageContinuation'
  | 'appendChatMessages'
  | 'appendUserMessage'
  | 'getChatSession'
  | 'readChatAttachmentDataUrl'
  | 'replaceTrailingAssistantMessages'
  | 'updateChatTitle'
>;

export interface InMemoryChatSessionsOptions {
  readonly clock?: Clock;
}

const NO_SAMPLING_OVERRIDES: ChatSessionDto['generationSettings']['sampling'] = {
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
};

export class InMemoryChatSessions implements InMemoryChatSessionPort {
  readonly #clock: Clock;
  readonly #sessions = new Map<string, ChatSessionDto>();

  constructor({ clock = createManualClock() }: InMemoryChatSessionsOptions = {}) {
    this.#clock = clock;
  }

  create(chatId: string, createdAt: string): ChatSessionDto {
    const session: ChatSessionDto = {
      characterAvatarUrl: null,
      characterId: null,
      characterName: null,
      chat: {
        characterAvatarUrl: null,
        characterId: null,
        characterName: null,
        createdAt,
        id: chatId,
        lastMessagePreview: null,
        lorebookIds: [],
        messageCount: 0,
        scenarioId: null,
        scenarioName: null,
        title: 'Чат в памяти',
        updatedAt: createdAt,
      },
      generationSettings: {
        additionalInstructions: null,
        samplerPresetId: null,
        sampling: NO_SAMPLING_OVERRIDES,
        systemPrompt: null,
        systemPromptOrigin: null,
      },
      lorebookIds: [],
      messages: [],
      scenarioId: null,
      scenarioName: null,
      userName: 'Алексей',
      worldNotes: disabledWorldNotes(),
    };
    this.#sessions.set(chatId, session);

    return structuredClone(session);
  }

  getChatSession(chatId: string): Promise<ChatSessionDto | null> {
    const session = this.#sessions.get(chatId);

    return Promise.resolve(session ? structuredClone(session) : null);
  }

  async appendChatMessages(
    chatId: string,
    messages: ChatMessageAppend[],
    options: ChatMessagesAppendOptions = {},
  ): Promise<ChatSessionDto> {
    const session = this.#require(chatId);

    if (options.expected) {
      assertTranscriptUnchanged(chatId, session.messages, options.expected);
    }

    for (const message of messages) {
      session.messages.push(this.#toMessage(chatId, session.messages.length + 1, message));
      session.chat.updatedAt = message.createdAt;
    }

    return this.#summarize(session);
  }

  async appendUserMessage(
    chatId: string,
    { attachmentIds, content, createdAt }: UserMessageAppend,
  ): Promise<ChatSessionDto> {
    const session = this.#require(chatId);
    const attachments = attachmentIds.map((id) => ({
      id,
      mimeType: 'image/png' as const,
      url: `/api/chats/${chatId}/attachments/${id}`,
    }));

    session.messages.push(
      this.#toMessage(chatId, session.messages.length + 1, { content, createdAt, role: 'user' }, attachments),
    );
    session.chat.updatedAt = createdAt;

    return this.#summarize(session);
  }

  async appendAssistantMessageContinuation(
    chatId: string,
    input: AssistantMessageContinuation,
  ): Promise<ChatSessionDto> {
    const session = this.#require(chatId);
    const lastMessage = session.messages.at(-1);

    if (
      session.messages.length !== input.expectedMessageIndex ||
      lastMessage?.role !== 'assistant' ||
      !lastMessage.content.startsWith(input.expectedContentPrefix)
    ) {
      throw new ChatTranscriptChangedError(chatId);
    }

    lastMessage.content += input.continuation;
    lastMessage.stoppedAtTokenLimit = input.stoppedAtTokenLimit;
    session.chat.updatedAt = input.updatedAt;

    return this.#summarize(session);
  }

  async replaceTrailingAssistantMessages(
    chatId: string,
    { answeredContent, expected, replacedContents, reply }: AssistantRepliesReplacement,
  ): Promise<ChatSessionDto> {
    const session = this.#require(chatId);

    assertTranscriptUnchanged(chatId, session.messages, expected);
    assertTrailingMessages(chatId, session.messages, [
      { content: answeredContent, role: 'user' },
      ...replacedContents.map((content) => ({ content, role: 'assistant' as const })),
    ]);
    session.messages.splice(session.messages.length - replacedContents.length);
    session.messages.push(this.#toMessage(chatId, session.messages.length + 1, { ...reply, role: 'assistant' }));
    session.chat.updatedAt = reply.createdAt;

    return this.#summarize(session);
  }

  async updateChatTitle({ chatId, expectedCurrentTitle, title }: ChatTitleUpdate): Promise<ChatSummaryDto> {
    const session = this.#require(chatId);

    if (expectedCurrentTitle !== undefined && session.chat.title !== expectedCurrentTitle) {
      throw new Error(`The title of chat ${chatId} changed.`);
    }

    session.chat.title = title;
    session.chat.updatedAt = this.#clock.now().toISOString();

    return structuredClone(session.chat);
  }

  readChatAttachmentDataUrl(): Promise<string | null> {
    return Promise.resolve(null);
  }

  #require(chatId: string): ChatSessionDto {
    const session = this.#sessions.get(chatId);

    if (!session) {
      throw new Error(`Chat ${chatId} does not exist in memory.`);
    }

    return session;
  }

  #toMessage(
    chatId: string,
    position: number,
    message: ChatMessageAppend,
    attachments: ChatMessageAttachmentDto[] = [],
  ): ChatMessageDto {
    return {
      attachments,
      content: message.content,
      createdAt: message.createdAt,
      id: `${chatId}-${position}`,
      reasoning: message.reasoning ?? null,
      stoppedAtTokenLimit: message.stoppedAtTokenLimit ?? false,
      role: message.role,
    };
  }

  #summarize(session: ChatSessionDto): ChatSessionDto {
    session.chat.messageCount = session.messages.length;
    session.chat.lastMessagePreview = session.messages.at(-1)?.content ?? null;

    return structuredClone(session);
  }
}
