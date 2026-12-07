import crypto from 'node:crypto';

import { type ImportChatCommand, type ImportChatResponse, ImportChatResponseSchema } from '@immersion/contracts/chats';
import { CHAT_IMPORT_MAX_BYTES, CHAT_IMPORT_MAX_MEGABYTES } from '@immersion/contracts/fields';

import type { Clock } from '../../../platform/clock/clock.js';
import { parseChatTranscriptLeniently } from '../infrastructure/file-chat-repository.js';
import { createDefaultChatGenerationSettings } from './chat-records.js';
import type { ChatRepository } from './chat-repository.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';
import { reconcileWorldNotesWithTranscript } from './world-notes-rollback.js';

const DEFAULT_IMPORTED_CHAT_TITLE = 'Импортированный чат';

export class InvalidChatFileError extends Error {
  constructor() {
    super('В загруженном файле не нашлось ни одного сообщения чата.');
    this.name = 'InvalidChatFileError';
  }
}

export class ChatFileTooLargeError extends Error {
  constructor() {
    super(`Файл чата больше ${CHAT_IMPORT_MAX_MEGABYTES} МБ.`);
    this.name = 'ChatFileTooLargeError';
  }
}

export interface ImportChatDependencies {
  readonly chatRepository: Pick<ChatRepository, 'createGenericChat'>;
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
}

export async function importChat(
  command: ImportChatCommand,
  { chatRepository, clock, profile }: ImportChatDependencies,
): Promise<ImportChatResponse> {
  const decoded = Buffer.from(command.contentBase64, 'base64');
  if (decoded.length > CHAT_IMPORT_MAX_BYTES) {
    throw new ChatFileTooLargeError();
  }

  const importedAt = clock.now().toISOString();
  const transcript = parseChatTranscriptLeniently(decoded.toString('utf8'), 'imported chat file', importedAt);

  if (transcript.messages.length === 0) {
    throw new InvalidChatFileError();
  }

  const summary = await chatRepository.createGenericChat({
    characterName: transcript.header?.characterName ?? null,
    createdAt: transcript.header?.createdAt ?? importedAt,
    generationSettings: transcript.header?.generationSettings ?? createDefaultChatGenerationSettings(),
    id: crypto.randomUUID(),
    lorebookIds: transcript.header?.lorebookIds ?? [],
    scenarioName: transcript.header?.scenarioName ?? null,
    seedMessages: transcript.messages,
    title: command.title?.trim() || transcript.header?.title || DEFAULT_IMPORTED_CHAT_TITLE,
    userName: transcript.header?.userName ?? profile.getProfileUserName(),
    ...(transcript.header
      ? { worldNotes: reconcileWorldNotesWithTranscript(transcript.header.worldNotes, transcript.messages) }
      : {}),
  });

  return ImportChatResponseSchema.parse({
    chat: toChatSummaryDto(summary),
    importedMessages: transcript.messages.length,
    skippedLines: transcript.skippedLines,
  });
}
