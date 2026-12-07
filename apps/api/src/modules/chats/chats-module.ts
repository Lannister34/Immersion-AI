import type { ChatSessionDto, ChatSummaryDto, GetChatSessionResponse } from '@immersion/contracts/chats';
import type { FastifyPluginAsync } from 'fastify';

import type { LogPort } from '../../platform/logging/log-port.js';
import { appendChatMessages } from './application/append-chat-messages.js';
import { type AppendUserMessageInput, appendUserMessage } from './application/append-user-message.js';
import { readChatAttachmentDataUrl } from './application/chat-attachments.js';
import type { AppendChatMessageInput } from './application/chat-records.js';
import type {
  AppendContinuationToLastAssistantMessageInput,
  AppendGenericChatMessagesOptions,
} from './application/chat-repository.js';
import { appendAssistantMessageContinuation } from './application/continue-last-assistant-message.js';
import { getChatSession } from './application/get-chat-session.js';
import {
  type RecordModelWorldNotesInput,
  type RecordModelWorldNotesOutcome,
  recordModelWorldNotes,
} from './application/record-model-world-notes.js';
import { type TruncateChatMessagesCommand, truncateChatMessages } from './application/truncate-chat-messages.js';
import { type UpdateChatTitleInput, updateChatTitle } from './application/update-chat-title.js';
import { type ChatsRoutesDependencies, createChatsRoutes } from './interface/http/routes.js';

export interface ChatsModuleDependencies extends ChatsRoutesDependencies {
  readonly logger: LogPort;
}

export interface ChatsModule {
  readonly routes: FastifyPluginAsync;
  appendAssistantMessageContinuation(
    chatId: string,
    input: AppendContinuationToLastAssistantMessageInput,
  ): Promise<ChatSessionDto>;
  appendChatMessages(
    chatId: string,
    messages: AppendChatMessageInput[],
    options?: AppendGenericChatMessagesOptions,
  ): Promise<ChatSessionDto>;
  appendUserMessage(chatId: string, input: AppendUserMessageInput): Promise<ChatSessionDto>;
  getChatSession(chatId: string): Promise<GetChatSessionResponse | null>;
  readChatAttachmentDataUrl(chatId: string, attachmentId: string): Promise<string | null>;
  recordModelWorldNotes(input: RecordModelWorldNotesInput): Promise<RecordModelWorldNotesOutcome>;
  truncateChatMessages(command: TruncateChatMessagesCommand): Promise<ChatSessionDto>;
  updateChatTitle(input: UpdateChatTitleInput): Promise<ChatSummaryDto>;
}

export function createChatsModule(dependencies: ChatsModuleDependencies): ChatsModule {
  return {
    routes: createChatsRoutes(dependencies),
    appendAssistantMessageContinuation: (chatId, input) =>
      appendAssistantMessageContinuation({ ...input, chatId }, dependencies),
    appendChatMessages: (chatId, messages, options = {}) =>
      appendChatMessages({ ...options, chatId, messages }, dependencies),
    appendUserMessage: (chatId, input) => appendUserMessage({ ...input, chatId }, dependencies),
    getChatSession: (chatId) => getChatSession({ chatId }, dependencies),
    readChatAttachmentDataUrl: (chatId, attachmentId) =>
      readChatAttachmentDataUrl({ attachmentId, chatId }, dependencies),
    recordModelWorldNotes: (input) => recordModelWorldNotes(input, dependencies),
    truncateChatMessages: (command) => truncateChatMessages(command, dependencies),
    updateChatTitle: (input) => updateChatTitle(input, dependencies),
  };
}
