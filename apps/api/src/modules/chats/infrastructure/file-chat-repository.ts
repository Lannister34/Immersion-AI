import { randomUUID } from 'node:crypto';
import type { RmOptions, Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { KeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath, UnsafeRepositoryFileIdError } from '../../../platform/storage/contained-path.js';
import { claimFileName } from '../../../platform/storage/exclusive-file.js';
import { linkOrCopyFile } from '../../../platform/storage/link-or-copy-file.js';
import {
  type RenameDependencies,
  RenameStillLockedError,
  renameRefusingTransientLock,
} from '../../../platform/storage/rename-with-retry.js';
import { SYSTEM_RENAME_RETRY } from '../../../platform/storage/system-rename-retry.js';
import { assertTrailingMessages } from '../application/assert-trailing-messages.js';
import { assertTranscriptUnchanged } from '../application/assert-transcript-unchanged.js';
import type { ChatAttachmentStore } from '../application/chat-attachment-store.js';
import type { ChatFileStatRecord, ChatIndexEntryRead } from '../application/chat-read-model.js';
import type {
  AppendContinuationToLastAssistantMessageInput,
  AppendGenericChatMessagesOptions,
  ChatExportRecord,
  ChatRepository,
  ForkGenericChatInput,
  GenericChatBindingsUpdate,
  ReplaceTrailingGenericChatMessagesInput,
  UpdateGenericChatGenerationSettingsOptions,
  UpdateGenericChatTitleOptions,
  WorldNotesTransform,
} from '../application/chat-repository.js';
import { joinContinuationContent } from '../application/continuation-content.js';
import { deriveLastMessagePreview } from '../application/last-message-preview.js';
import {
  reconcileWorldNotesWithTranscript,
  type WorldNotesTranscriptChange,
} from '../application/world-notes-rollback.js';
import {
  ChatAttachmentNotFoundError,
  ChatAttachmentsBusyError,
  ChatTitleConflictError,
  ChatTranscriptChangedError,
  ChatWorldNotesUnreadableError,
  MalformedChatFileError,
} from '../domain/chat-errors.js';
import type {
  AppendChatMessageInput,
  ChatGenerationSettingsRecord,
  ChatMessageRecord,
  ChatSessionRecord,
  ChatSummaryRecord,
  ChatWorldNotesRecord,
  CreateGenericChatInput,
} from '../domain/chat-records.js';
import { createDefaultChatGenerationSettings, createDefaultChatWorldNotes } from '../domain/chat-records.js';
import type { ChatTranscript, StoredFields } from '../domain/chat-transcript.js';
import {
  chatAttachmentsDirectoryName,
  chatFileName,
  chatIdFromFileName,
  deletedChatAttachmentsDirectoryName,
  deletedChatFileName,
  hasChatFileExtension,
  isStorableChatId,
} from './chat-file-names.js';
import {
  type ChatTranscriptDamage,
  parseChatTranscript,
  parseStoredRecord,
  readStoredChatLines,
  toStoredChatLine,
} from './chat-jsonl-codec.js';
import { encodeStoredChatGenerationSettings } from './stored-chat-generation-settings.js';
import { serializeWorldNotes } from './stored-world-notes.js';

const DEFAULT_CHAT_TITLE_PREFIX = 'Новый чат';

// TODO: delete when mutations go through the store's mutate (CH-06)
interface StoredChatMetadata {
  createdAt?: string;
  title?: string;
  updatedAt?: string;
}

// TODO: delete when mutations go through the store's mutate (CH-06)
interface StoredChatHeader {
  chat_metadata?: StoredChatMetadata;
  character_id?: string;
  character_name?: string;
  scenario_id?: string;
  scenario_name?: string;
  lorebook_ids?: string[];
  generation_settings?: unknown;
  user_name?: string;
  world_notes?: unknown;
}

// TODO: delete when mutations go through the store's mutate (CH-06)
function getString(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function storableChatId(chatId: string): string {
  if (!isStorableChatId(chatId)) {
    throw new UnsafeRepositoryFileIdError(chatId);
  }

  return chatId;
}

async function isStoredFile(filePath: string): Promise<boolean> {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) {
      return false;
    }

    throw error;
  }
}

async function isStoredEntry(entryPath: string): Promise<boolean> {
  try {
    await fs.lstat(entryPath);
    return true;
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) {
      return false;
    }

    throw error;
  }
}

const UNUSABLE_FILE_NAME_CODES = ['ERR_INVALID_ARG_VALUE', 'EINVAL', 'ENAMETOOLONG'] as const;
function isUnusableFileName(error: unknown): boolean {
  return (
    error instanceof UnsafeRepositoryFileIdError || UNUSABLE_FILE_NAME_CODES.some((code) => hasErrnoCode(error, code))
  );
}

function withStoppedAtTokenLimit(extra: unknown, stoppedAtTokenLimit: boolean): unknown {
  const isForeignShape = extra !== undefined && (typeof extra !== 'object' || extra === null || Array.isArray(extra));

  if (isForeignShape) {
    return extra;
  }

  const { stopped_at_token_limit: _previous, ...rest } = getRecord(extra);
  const next = stoppedAtTokenLimit ? { ...rest, stopped_at_token_limit: true } : rest;

  return Object.keys(next).length > 0 ? next : undefined;
}

function rewriteStoredMessageLine(
  chatId: string,
  line: string,
  lineNumber: number,
  content: string,
  stoppedAtTokenLimit: boolean,
): string {
  const { extra: storedExtra, ...stored } = parseStoredRecord(chatId, line, lineNumber);
  const extra = withStoppedAtTokenLimit(storedExtra, stoppedAtTokenLimit);

  return JSON.stringify({ ...stored, ...(extra !== undefined ? { extra } : {}), mes: content });
}

// TODO: delete when mutations go through the store's mutate (CH-06)
function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// TODO: delete when mutations go through the store's mutate (CH-06)
function updateHeaderRecord(
  existingHeader: StoredFields | null,
  session: ChatSessionRecord,
  updatedAt: string,
  generationSettings = session.generationSettings,
  worldNotes: ChatWorldNotesRecord | null = null,
) {
  const header = existingHeader ?? {};
  const metadata = getRecord(header.chat_metadata);

  return {
    ...header,
    chat_metadata: {
      ...metadata,
      createdAt: getString(metadata.createdAt, session.chat.createdAt),
      title: getString(metadata.title, session.chat.title),
      updatedAt,
    },
    character_id: getString(header.character_id, session.characterId ?? ''),
    character_name: getString(header.character_name, session.characterName ?? ''),
    scenario_id: getString(header.scenario_id, session.scenarioId ?? ''),
    scenario_name: getString(header.scenario_name, session.scenarioName ?? ''),
    lorebook_ids: Array.isArray(header.lorebook_ids) ? header.lorebook_ids : (session.lorebookIds ?? []),
    generation_settings: encodeStoredChatGenerationSettings(generationSettings, header.generation_settings),
    user_name: getString(header.user_name, session.userName ?? ''),
    ...(worldNotes ? { world_notes: serializeWorldNotes(worldNotes) } : {}),
  } satisfies StoredChatHeader;
}

function changedWorldNotes(
  session: ChatSessionRecord,
  messages: readonly ChatMessageRecord[],
  change: WorldNotesTranscriptChange | null,
): ChatWorldNotesRecord | null {
  const reconciled = reconcileWorldNotesWithTranscript(session.worldNotes, messages, change);

  return reconciled === session.worldNotes ? null : reconciled;
}

function getFallbackTitle(chatId: string, messages: ChatMessageRecord[]) {
  const firstMessage = messages.find((message) => message.content.trim().length > 0);

  if (firstMessage) {
    return firstMessage.content.slice(0, 80);
  }

  return `${DEFAULT_CHAT_TITLE_PREFIX} ${chatId.slice(0, 8)}`;
}

function getLatestIsoDate(...values: Array<string | null | undefined>) {
  const candidates = values.map((value) => value?.trim()).filter((value): value is string => Boolean(value));

  if (candidates.length === 0) {
    return null;
  }

  return candidates.sort((left, right) => right.localeCompare(left))[0] ?? null;
}

function projectSession({ chatId, header, messages: storedMessages }: ChatTranscript, stats: Stats): ChatSessionRecord {
  const fallbackCreatedAt = stats.birthtimeMs > 0 ? stats.birthtime.toISOString() : stats.mtime.toISOString();
  const messages = storedMessages.map(
    (message, index) =>
      ({
        attachments: [...message.attachments],
        id: `${chatId}:${index + 1}`,
        reasoning: message.reasoning,
        role: message.role,
        stoppedAtTokenLimit: message.stoppedAtTokenLimit,
        content: message.content,
        createdAt: message.createdAt ?? fallbackCreatedAt,
      }) satisfies ChatMessageRecord,
  );
  const updatedAt = getLatestIsoDate(messages.at(-1)?.createdAt, header?.updatedAt) ?? stats.mtime.toISOString();
  const createdAt = header?.createdAt?.trim() || fallbackCreatedAt;
  const title = header?.title ?? getFallbackTitle(chatId, messages);
  const lorebookIds = [...(header?.lorebookIds ?? [])];
  const summary: ChatSummaryRecord = {
    id: chatId,
    title,
    createdAt,
    updatedAt,
    messageCount: messages.length,
    lastMessagePreview: deriveLastMessagePreview(messages.at(-1)?.content),
    characterId: header?.characterId ?? null,
    characterName: header?.characterName ?? null,
    scenarioId: header?.scenarioId ?? null,
    scenarioName: header?.scenarioName ?? null,
    lorebookIds,
  };

  return {
    chat: summary,
    userName: header?.userName ?? null,
    characterId: summary.characterId,
    characterName: summary.characterName,
    scenarioId: summary.scenarioId,
    scenarioName: summary.scenarioName,
    lorebookIds,
    generationSettings: header?.generationSettings ?? createDefaultChatGenerationSettings(),
    messages,
    worldNotes: header?.worldNotes ?? createDefaultChatWorldNotes(),
  };
}

interface ChatFileRead {
  readonly damage: ChatTranscriptDamage;
  readonly session: ChatSessionRecord;
}

async function readChatFile(filePath: string, chatId: string): Promise<ChatFileRead | null> {
  let rawContent: string;
  let stats: Stats;

  try {
    [rawContent, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) {
      return null;
    }

    throw error;
  }

  const { damage, transcript } = parseChatTranscript(chatId, rawContent);

  return { damage, session: projectSession(transcript, stats) };
}

interface AttachmentsSetAside {
  readonly moved: boolean;
  readonly nestedLeftoverPath: string | null;
}

export interface FileChatRepositoryDependencies {
  readonly chatsDirectory: string;
  readonly logger: LogPort;
  readonly fileRenames?: RenameDependencies;
  readonly writeQueue: KeyedSerialQueue<string>;
}

export class FileChatRepository implements ChatRepository, ChatAttachmentStore {
  private readonly chatsDirectory: string;
  private readonly logger: LogPort;
  private readonly fileRenames: RenameDependencies;
  private readonly writeQueue: KeyedSerialQueue<string>;
  private readonly warnedAttachments = new Set<string>();
  private readonly warnedChatFileNames = new Set<string>();
  private readonly warnedGenerationSettings = new Set<string>();
  private readonly warnedWorldNotes = new Set<string>();
  private readonly warnedWorldNotesChronicles = new Set<string>();
  private readonly warnedWorldNotesHistories = new Set<string>();

  constructor({ chatsDirectory, fileRenames, logger, writeQueue }: FileChatRepositoryDependencies) {
    this.chatsDirectory = chatsDirectory;
    this.logger = logger;
    this.fileRenames = fileRenames ?? SYSTEM_RENAME_RETRY;
    this.writeQueue = writeQueue;
  }

  async appendGenericChatMessages(
    chatId: string,
    messages: AppendChatMessageInput[],
    options?: AppendGenericChatMessagesOptions,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      await this.assertAttachmentsStored(chatId, messages);
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      if (options?.expected) {
        assertTranscriptUnchanged(chatId, currentSession.messages, options.expected);
      }

      if (messages.length === 0) {
        return currentSession;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const updatedAt = messages[messages.length - 1]!.createdAt;
      const nextLines = [
        JSON.stringify(updateHeaderRecord(existingHeader, currentSession, updatedAt)),
        ...existingMessageLines,
        ...messages.map((message) => JSON.stringify(toStoredChatLine(message))),
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async appendContinuationToLastAssistantMessage(
    chatId: string,
    input: AppendContinuationToLastAssistantMessageInput,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      const lastMessage = currentSession.messages.at(-1);
      const lastMessageStillMatches =
        lastMessage !== undefined &&
        lastMessage.role === 'assistant' &&
        currentSession.messages.length === input.expectedMessageIndex &&
        lastMessage.content.startsWith(input.expectedContentPrefix);

      if (!lastMessageStillMatches) {
        throw new ChatTranscriptChangedError(chatId);
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const targetIndex = input.expectedMessageIndex - 1;
      const targetLine = existingMessageLines[targetIndex];

      if (targetLine === undefined) {
        throw new ChatTranscriptChangedError(chatId);
      }

      const content = joinContinuationContent(lastMessage.content, input.continuation);
      existingMessageLines[targetIndex] = rewriteStoredMessageLine(
        chatId,
        targetLine,
        targetIndex + (existingHeader ? 2 : 1),
        content,
        input.stoppedAtTokenLimit,
      );
      const nextMessages = currentSession.messages.map((message, index) =>
        index === targetIndex ? { ...message, content } : message,
      );
      const nextLines = [
        JSON.stringify(
          updateHeaderRecord(
            existingHeader,
            currentSession,
            input.updatedAt,
            currentSession.generationSettings,
            changedWorldNotes(currentSession, nextMessages, {
              kind: 'extended',
              messageIndex: input.expectedMessageIndex,
              previous: lastMessage,
            }),
          ),
        ),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async forkGenericChat(input: ForkGenericChatInput): Promise<ChatSummaryRecord | null> {
    return this.writeQueue.run(input.sourceChatId, async () => {
      const sourceSession = await this.readChat(input.sourceChatId);
      if (!sourceSession) {
        return null;
      }
      if (input.throughIndex < 1 || input.throughIndex > sourceSession.messages.length) {
        return null;
      }

      const sourceFilePath = this.chatFilePath(input.sourceChatId);
      const { messageLines: sourceMessageLines } = readStoredChatLines(
        input.sourceChatId,
        await fs.readFile(sourceFilePath, 'utf8'),
      );
      const keptMessageLines = sourceMessageLines.slice(0, input.throughIndex);
      const newHeader: StoredChatHeader = {
        chat_metadata: {
          createdAt: input.createdAt,
          title: input.title,
          updatedAt: input.createdAt,
        },
        character_id: sourceSession.characterId ?? '',
        character_name: sourceSession.characterName ?? '',
        scenario_id: sourceSession.scenarioId ?? '',
        scenario_name: sourceSession.scenarioName ?? '',
        lorebook_ids: sourceSession.lorebookIds ?? [],
        generation_settings: encodeStoredChatGenerationSettings(sourceSession.generationSettings),
        user_name: sourceSession.userName ?? '',
        world_notes: serializeWorldNotes(
          reconcileWorldNotesWithTranscript(
            sourceSession.worldNotes,
            sourceSession.messages.slice(0, input.throughIndex),
          ),
        ),
      };
      const nextLines = [JSON.stringify(newHeader), ...keptMessageLines];
      const attachmentIds = [
        ...new Set(
          sourceSession.messages
            .slice(0, input.throughIndex)
            .flatMap(({ attachments }) => attachments.map(({ id }) => id)),
        ),
      ];

      await fs.mkdir(this.chatsDirectory, { recursive: true });
      await this.linkBranchAttachments(input.sourceChatId, input.newChatId, attachmentIds);

      try {
        await this.createChatFile(input.newChatId, `${nextLines.join('\n')}\n`);
      } catch (error) {
        if (attachmentIds.length > 0) {
          await this.removeUnclaimedBranchAttachments(input.newChatId);
        }
        throw error;
      }

      const newSession = await this.readChat(input.newChatId);
      return newSession?.chat ?? null;
    });
  }

  async deleteGenericChat(chatId: string): Promise<boolean> {
    return this.writeQueue.run(chatId, async () => {
      if (!(await isStoredFile(this.chatFilePath(chatId)))) {
        return false;
      }

      const setAside = await this.setAttachmentsAside(chatId);

      try {
        await renameRefusingTransientLock(
          this.chatFilePath(chatId),
          this.deletedChatFilePath(chatId),
          this.fileRenames,
        );
      } catch (error) {
        await this.restoreAttachmentsSetAside(chatId, setAside);
        if (hasErrnoCode(error, 'ENOENT')) {
          return false;
        }
        throw error;
      }

      await this.removeDeletedChatEntry(chatId, this.deletedChatAttachmentsDirectory(chatId), {
        maxRetries: 5,
        recursive: true,
        retryDelay: 100,
      });
      await this.removeDeletedChatEntry(chatId, this.deletedChatFilePath(chatId), {});
      return true;
    });
  }

  async createGenericChat(input: CreateGenericChatInput): Promise<ChatSummaryRecord> {
    const header: StoredChatHeader = {
      chat_metadata: {
        createdAt: input.createdAt,
        title: input.title,
        updatedAt: input.createdAt,
      },
      generation_settings: encodeStoredChatGenerationSettings(
        input.generationSettings ?? createDefaultChatGenerationSettings(),
      ),
      user_name: input.userName,
      character_id: input.characterId ?? '',
      character_name: input.characterName ?? '',
      scenario_id: input.scenarioId ?? '',
      scenario_name: input.scenarioName ?? '',
      lorebook_ids: input.lorebookIds ?? [],
      ...(input.worldNotes ? { world_notes: serializeWorldNotes(input.worldNotes) } : {}),
    };

    const seedMessages = input.seedMessages ?? [];
    const lines = [JSON.stringify(header), ...seedMessages.map((message) => JSON.stringify(toStoredChatLine(message)))];
    await this.createChatFile(input.id, `${lines.join('\n')}\n`);

    const lastSeed = seedMessages.at(-1);

    return {
      id: input.id,
      title: input.title,
      createdAt: input.createdAt,
      updatedAt: lastSeed?.createdAt ?? input.createdAt,
      messageCount: seedMessages.length,
      lastMessagePreview: deriveLastMessagePreview(lastSeed?.content),
      characterId: input.characterId ?? null,
      characterName: input.characterName ?? null,
      scenarioId: input.scenarioId ?? null,
      scenarioName: input.scenarioName ?? null,
      lorebookIds: input.lorebookIds ?? [],
    };
  }

  async chatExists(chatId: string): Promise<boolean> {
    return isStoredFile(this.chatFilePath(chatId));
  }

  async getGenericChatSession(chatId: string): Promise<ChatSessionRecord | null> {
    return this.readChat(chatId);
  }

  async readChatExport(chatId: string): Promise<ChatExportRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const session = await this.readChat(chatId);

      if (!session) {
        return null;
      }

      return { body: await fs.readFile(this.chatFilePath(chatId), 'utf8'), title: session.chat.title };
    });
  }

  async saveAttachment(chatId: string, attachmentId: string, bytes: Buffer): Promise<boolean> {
    return this.writeQueue.run(chatId, async () => {
      if (!(await this.chatExists(chatId))) {
        return false;
      }

      await fs.mkdir(this.chatAttachmentsDirectory(chatId), { recursive: true });
      await writeFileAtomically(this.chatAttachmentPath(chatId, attachmentId), bytes);
      return true;
    });
  }

  async readAttachment(chatId: string, attachmentId: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.chatAttachmentPath(chatId, attachmentId));
    } catch (error) {
      const candidate = error as NodeJS.ErrnoException;
      if (candidate.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async listChatFileStats(): Promise<ChatFileStatRecord[]> {
    const chatIds = await this.listStoredChatIds();
    const stats = await Promise.all(
      chatIds.map(async (chatId) => {
        try {
          const fileStats = await fs.stat(this.chatFilePath(chatId));
          if (!fileStats.isFile()) {
            return null;
          }

          return {
            chatId,
            fileMtimeMs: fileStats.mtimeMs,
            fileSize: fileStats.size,
          } satisfies ChatFileStatRecord;
        } catch (error) {
          if (!hasErrnoCode(error, 'ENOENT')) {
            this.logger.warn(
              { chatId, err: error },
              'Chat list: failed to read chat file metadata; excluding it from the listing',
            );
          }
          return null;
        }
      }),
    );

    return stats.filter((stat): stat is ChatFileStatRecord => stat !== null);
  }

  async readChatIndexEntry(chatId: string): Promise<ChatIndexEntryRead> {
    let session: ChatSessionRecord | null;
    try {
      session = await this.readChat(chatId);
    } catch (error) {
      if (error instanceof MalformedChatFileError) {
        return { kind: 'malformed', reason: error.reason, lineNumber: error.lineNumber };
      }

      throw error;
    }

    if (!session) {
      return { kind: 'missing' };
    }

    return {
      kind: 'entry',
      entry: {
        searchText: {
          characterNameLower: session.characterName?.toLowerCase() ?? null,
          messageTextsLower: session.messages.map((message) => message.content.toLowerCase()),
          titleLower: session.chat.title.toLowerCase(),
        },
        summary: session.chat,
      },
    };
  }

  async updateGenericChatGenerationSettings(
    chatId: string,
    settings: ChatGenerationSettingsRecord,
    updatedAt: string,
    options?: UpdateGenericChatGenerationSettingsOptions,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      options?.assertWritable?.(currentSession.generationSettings);

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const nextLines = [
        JSON.stringify(updateHeaderRecord(existingHeader, currentSession, updatedAt, settings)),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async updateGenericChatWorldNotes(
    chatId: string,
    transform: WorldNotesTransform,
    chatUpdatedAt: string | null,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const read = await this.readChatFileOf(chatId);

      if (!read) {
        return null;
      }

      if (read.damage.malformedWorldNotes) {
        throw new ChatWorldNotesUnreadableError(chatId);
      }

      const currentSession = read.session;
      const nextNotes = transform(currentSession.worldNotes, currentSession.messages);

      if (nextNotes === currentSession.worldNotes) {
        return currentSession;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const nextLines = [
        JSON.stringify(
          updateHeaderRecord(
            existingHeader,
            currentSession,
            chatUpdatedAt ?? currentSession.chat.updatedAt,
            currentSession.generationSettings,
            nextNotes,
          ),
        ),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async updateGenericChatLorebooks(
    chatId: string,
    lorebookIds: string[],
    updatedAt: string,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const nextHeaderRecord = {
        ...(existingHeader ?? {}),
        lorebook_ids: [...lorebookIds],
      };
      const nextLines = [
        JSON.stringify(updateHeaderRecord(nextHeaderRecord, currentSession, updatedAt)),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async updateGenericChatTitle(
    chatId: string,
    title: string,
    updatedAt: string,
    options?: UpdateGenericChatTitleOptions,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      if (options?.expectedCurrentTitle !== undefined && currentSession.chat.title !== options.expectedCurrentTitle) {
        throw new ChatTitleConflictError(chatId);
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const existingMetadata = getRecord(existingHeader?.chat_metadata);
      const nextHeaderRecord = {
        ...(existingHeader ?? {}),
        chat_metadata: {
          ...existingMetadata,
          title,
        },
      };
      const nextLines = [
        JSON.stringify(updateHeaderRecord(nextHeaderRecord, currentSession, updatedAt)),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async updateGenericChatBindings(
    chatId: string,
    bindings: GenericChatBindingsUpdate,
    updatedAt: string,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);
      if (!currentSession) {
        return null;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );

      const nextHeaderRecord = { ...(existingHeader ?? {}) };
      if (bindings.characterId !== undefined) {
        nextHeaderRecord.character_id = bindings.characterId ?? '';
      }
      if (bindings.characterName !== undefined) {
        nextHeaderRecord.character_name = bindings.characterName ?? '';
      }
      if (bindings.scenarioId !== undefined) {
        nextHeaderRecord.scenario_id = bindings.scenarioId ?? '';
      }
      if (bindings.scenarioName !== undefined) {
        nextHeaderRecord.scenario_name = bindings.scenarioName ?? '';
      }

      const projectedCharacterId = getString(nextHeaderRecord.character_id).trim() || null;
      const projectedCharacterName = getString(nextHeaderRecord.character_name).trim() || null;
      const projectedScenarioId = getString(nextHeaderRecord.scenario_id).trim() || null;
      const projectedScenarioName = getString(nextHeaderRecord.scenario_name).trim() || null;
      const sessionWithNewBindings: ChatSessionRecord = {
        ...currentSession,
        characterId: projectedCharacterId,
        characterName: projectedCharacterName,
        scenarioId: projectedScenarioId,
        scenarioName: projectedScenarioName,
        chat: {
          ...currentSession.chat,
          characterId: projectedCharacterId,
          characterName: projectedCharacterName,
          scenarioId: projectedScenarioId,
          scenarioName: projectedScenarioName,
        },
      };

      const nextLines = [
        JSON.stringify(updateHeaderRecord(nextHeaderRecord, sessionWithNewBindings, updatedAt)),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async updateGenericChatMessage(
    chatId: string,
    messageIndex: number,
    content: string,
    updatedAt: string,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      if (messageIndex < 1 || messageIndex > currentSession.messages.length) {
        return null;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const targetIndex = messageIndex - 1;
      const targetLine = existingMessageLines[targetIndex];

      if (targetLine === undefined) {
        return null;
      }

      existingMessageLines[targetIndex] = rewriteStoredMessageLine(
        chatId,
        targetLine,
        targetIndex + (existingHeader ? 2 : 1),
        content,
        false,
      );
      const nextMessages = currentSession.messages.map((message, index) =>
        index === targetIndex ? { ...message, content } : message,
      );
      const nextLines = [
        JSON.stringify(
          updateHeaderRecord(
            existingHeader,
            currentSession,
            updatedAt,
            currentSession.generationSettings,
            changedWorldNotes(currentSession, nextMessages, null),
          ),
        ),
        ...existingMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async deleteGenericChatMessage(
    chatId: string,
    messageIndex: number,
    updatedAt: string,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      if (messageIndex < 1 || messageIndex > currentSession.messages.length) {
        return null;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const keptMessageLines = [
        ...existingMessageLines.slice(0, messageIndex - 1),
        ...existingMessageLines.slice(messageIndex),
      ];
      const nextMessages = currentSession.messages.filter((_, index) => index !== messageIndex - 1);
      const nextLines = [
        JSON.stringify(
          updateHeaderRecord(
            existingHeader,
            currentSession,
            updatedAt,
            currentSession.generationSettings,
            changedWorldNotes(currentSession, nextMessages, { kind: 'deleted', messageIndex }),
          ),
        ),
        ...keptMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async replaceTrailingGenericChatMessages(
    chatId: string,
    { answered, expected, replaced, replacement }: ReplaceTrailingGenericChatMessagesInput,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      await this.assertAttachmentsStored(chatId, [replacement]);
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      assertTranscriptUnchanged(chatId, currentSession.messages, expected);
      assertTrailingMessages(chatId, currentSession.messages, [answered, ...replaced]);

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const keptMessages = currentSession.messages.slice(0, currentSession.messages.length - replaced.length);
      const nextLines = [
        JSON.stringify(
          updateHeaderRecord(
            existingHeader,
            currentSession,
            replacement.createdAt,
            currentSession.generationSettings,
            changedWorldNotes(currentSession, keptMessages, null),
          ),
        ),
        ...existingMessageLines.slice(0, keptMessages.length),
        JSON.stringify(toStoredChatLine(replacement)),
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  async truncateGenericChatMessagesFromIndex(
    chatId: string,
    fromIndex: number,
    updatedAt: string,
  ): Promise<ChatSessionRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      if (fromIndex < 1 || fromIndex > currentSession.messages.length) {
        return null;
      }

      const filePath = this.chatFilePath(chatId);
      const { header: existingHeader, messageLines: existingMessageLines } = readStoredChatLines(
        chatId,
        await fs.readFile(filePath, 'utf8'),
      );
      const keptMessageLines = existingMessageLines.slice(0, fromIndex - 1);
      const nextLines = [
        JSON.stringify(
          updateHeaderRecord(
            existingHeader,
            currentSession,
            updatedAt,
            currentSession.generationSettings,
            changedWorldNotes(currentSession, currentSession.messages.slice(0, fromIndex - 1), null),
          ),
        ),
        ...keptMessageLines,
      ];

      await writeFileAtomically(filePath, `${nextLines.join('\n')}\n`);

      return this.readChat(chatId);
    });
  }

  private chatFilePath(chatId: string): string {
    return resolveContainedFilePath(this.chatsDirectory, chatFileName(storableChatId(chatId)));
  }

  private chatAttachmentsDirectory(chatId: string): string {
    return resolveContainedFilePath(this.chatsDirectory, chatAttachmentsDirectoryName(storableChatId(chatId)));
  }

  private deletedChatFilePath(chatId: string): string {
    return resolveContainedFilePath(this.chatsDirectory, deletedChatFileName(storableChatId(chatId)));
  }

  private deletedChatAttachmentsDirectory(chatId: string): string {
    return resolveContainedFilePath(this.chatsDirectory, deletedChatAttachmentsDirectoryName(storableChatId(chatId)));
  }

  private async createChatFile(chatId: string, content: string): Promise<void> {
    await claimFileName({
      candidates: [chatFileName(storableChatId(chatId))],
      content,
      directory: this.chatsDirectory,
      logger: this.logger,
    });
  }

  private async setAttachmentsAside(chatId: string): Promise<AttachmentsSetAside> {
    const nestedLeftoverPath = await this.foldSetAsideAttachmentsBack(chatId);

    try {
      const moved = await this.moveAttachments(
        chatId,
        this.chatAttachmentsDirectory(chatId),
        this.deletedChatAttachmentsDirectory(chatId),
      );
      return { moved, nestedLeftoverPath };
    } catch (error) {
      if (nestedLeftoverPath) {
        await this.unnestLeftoverAttachments(chatId, nestedLeftoverPath);
      }
      throw error;
    }
  }

  private async foldSetAsideAttachmentsBack(chatId: string): Promise<string | null> {
    const setAsidePath = this.deletedChatAttachmentsDirectory(chatId);
    if (!(await isStoredEntry(setAsidePath))) {
      return null;
    }

    const livePath = this.chatAttachmentsDirectory(chatId);
    if (!(await isStoredEntry(livePath))) {
      await this.moveAttachments(chatId, setAsidePath, livePath);
      return null;
    }

    const nestedPath = path.join(livePath, deletedChatAttachmentsDirectoryName(randomUUID()));
    return (await this.moveAttachments(chatId, setAsidePath, nestedPath)) ? nestedPath : null;
  }

  private async unnestLeftoverAttachments(chatId: string, nestedPath: string): Promise<void> {
    try {
      await renameRefusingTransientLock(nestedPath, this.deletedChatAttachmentsDirectory(chatId), this.fileRenames);
    } catch (error) {
      this.logger.warn(
        { chatId, err: error },
        'Chat delete failed and the images set aside by an earlier delete could not be moved back out of its image folder',
      );
    }
  }

  private async moveAttachments(chatId: string, fromPath: string, toPath: string): Promise<boolean> {
    try {
      await renameRefusingTransientLock(fromPath, toPath, this.fileRenames);
      return true;
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) {
        return false;
      }
      if (error instanceof RenameStillLockedError) {
        throw new ChatAttachmentsBusyError(chatId, error);
      }
      throw error;
    }
  }

  private async restoreAttachmentsSetAside(chatId: string, setAside: AttachmentsSetAside): Promise<void> {
    if (!setAside.moved) {
      return;
    }

    try {
      await renameRefusingTransientLock(
        this.deletedChatAttachmentsDirectory(chatId),
        this.chatAttachmentsDirectory(chatId),
        this.fileRenames,
      );
    } catch (error) {
      this.logger.warn(
        { chatId, err: error },
        'Chat delete failed and its image folder could not be moved back; the images stay in the set-aside folder',
      );
      return;
    }

    if (setAside.nestedLeftoverPath) {
      await this.unnestLeftoverAttachments(chatId, setAside.nestedLeftoverPath);
    }
  }

  private async removeDeletedChatEntry(
    chatId: string,
    entryPath: string,
    options: Pick<RmOptions, 'maxRetries' | 'recursive' | 'retryDelay'>,
  ): Promise<void> {
    try {
      await fs.rm(entryPath, { ...options, force: true });
    } catch (error) {
      this.logger.warn(
        { chatId, entry: path.basename(entryPath), err: error },
        'Chat deleted, but a leftover of its files could not be removed; it stays until it is removed by hand',
      );
    }
  }

  private async listStoredChatIds(): Promise<string[]> {
    let entries: string[];

    try {
      entries = await fs.readdir(this.chatsDirectory);
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) {
        return [];
      }

      throw error;
    }

    return entries.flatMap((fileName) => {
      if (!hasChatFileExtension(fileName)) return [];

      const chatId = chatIdFromFileName(fileName);
      if (chatId === null) {
        this.warnSkippedChatFile(fileName);
        return [];
      }

      return [chatId];
    });
  }

  private chatAttachmentPath(chatId: string, attachmentId: string): string {
    return resolveContainedFilePath(this.chatAttachmentsDirectory(chatId), attachmentId);
  }

  private async assertAttachmentsStored(chatId: string, messages: readonly AppendChatMessageInput[]): Promise<void> {
    const attachmentIds = new Set(messages.flatMap((message) => (message.attachments ?? []).map(({ id }) => id)));

    for (const attachmentId of attachmentIds) {
      if (!(await isStoredFile(this.chatAttachmentPath(chatId, attachmentId)))) {
        throw new ChatAttachmentNotFoundError(attachmentId);
      }
    }
  }

  private async linkBranchAttachments(
    sourceChatId: string,
    newChatId: string,
    attachmentIds: readonly string[],
  ): Promise<void> {
    if (attachmentIds.length === 0) {
      return;
    }

    await fs.mkdir(this.chatAttachmentsDirectory(newChatId));

    try {
      for (const attachmentId of attachmentIds) {
        await this.linkBranchAttachment(sourceChatId, newChatId, attachmentId);
      }
    } catch (error) {
      await this.removeUnclaimedBranchAttachments(newChatId);
      throw error;
    }
  }

  private async linkBranchAttachment(sourceChatId: string, newChatId: string, attachmentId: string): Promise<void> {
    try {
      await linkOrCopyFile(
        this.chatAttachmentPath(sourceChatId, attachmentId),
        this.chatAttachmentPath(newChatId, attachmentId),
      );
    } catch (error) {
      if (hasErrnoCode(error, 'EEXIST')) {
        return;
      }
      if (hasErrnoCode(error, 'ENOENT')) {
        this.logger.warn(
          { attachmentId, chatId: sourceChatId },
          'Branch source attachment is missing; the branch keeps a dangling reference',
        );
        return;
      }
      if (isUnusableFileName(error)) {
        this.logger.warn(
          { attachmentId, chatId: sourceChatId },
          'Branch source attachment name is not a plain file name; the branch keeps a dangling reference',
        );
        return;
      }
      throw error;
    }
  }

  private async removeUnclaimedBranchAttachments(newChatId: string): Promise<void> {
    try {
      await fs.rm(this.chatAttachmentsDirectory(newChatId), { force: true, recursive: true });
    } catch (error) {
      this.logger.warn(
        { chatId: newChatId, err: error },
        'Could not remove the attachment folder of a branch that was not created',
      );
    }
  }

  private async readChat(chatId: string): Promise<ChatSessionRecord | null> {
    return (await this.readChatFileOf(chatId))?.session ?? null;
  }

  private async readChatFileOf(chatId: string): Promise<ChatFileRead | null> {
    const read = await readChatFile(this.chatFilePath(chatId), chatId);

    if (read) {
      this.warnTranscriptDamage(chatId, read.damage);
    }

    return read;
  }

  private warnTranscriptDamage(chatId: string, damage: ChatTranscriptDamage): void {
    for (const fileName of damage.skippedAttachmentFiles) this.warnSkippedAttachment(chatId, fileName);
    for (const key of damage.degradedGenerationSettingKeys) this.warnDegradedGenerationSetting(chatId, key);
    if (damage.malformedWorldNotes) this.warnMalformedWorldNotes(chatId);
    if (damage.damagedWorldNotesHistorySnapshots > 0) {
      this.warnDamagedWorldNotesHistory(chatId, damage.damagedWorldNotesHistorySnapshots);
    }
    if (damage.damagedWorldNotesChronicleRanges > 0) {
      this.warnDamagedWorldNotesChronicle(chatId, damage.damagedWorldNotesChronicleRanges);
    }
  }

  private warnDamagedWorldNotesChronicle(chatId: string, damagedRanges: number): void {
    if (this.warnedWorldNotesChronicles.has(chatId)) return;

    this.warnedWorldNotesChronicles.add(chatId);
    this.logger.warn(
      { chatId, damagedRanges },
      'Chat read: world notes chronicle ranges do not match their schema; they restart at the current trim',
    );
  }

  private warnDamagedWorldNotesHistory(chatId: string, skippedSnapshots: number): void {
    if (this.warnedWorldNotesHistories.has(chatId)) return;

    this.warnedWorldNotesHistories.add(chatId);
    this.logger.warn(
      { chatId, skippedSnapshots },
      'Chat read: skipped world notes history entries that do not match their schema; the next notes write drops them',
    );
  }

  private warnMalformedWorldNotes(chatId: string): void {
    if (this.warnedWorldNotes.has(chatId)) return;

    this.warnedWorldNotes.add(chatId);
    this.logger.warn(
      { chatId },
      'Chat read: stored world notes do not match their schema; they read as empty and disabled, and notes writes are refused',
    );
  }

  private warnDegradedGenerationSetting(chatId: string, key: string): void {
    const warning = JSON.stringify([chatId, key]);
    if (this.warnedGenerationSettings.has(warning)) return;

    this.warnedGenerationSettings.add(warning);
    this.logger.warn(
      { chatId, key },
      'Chat read: a stored generation setting does not match its schema; it reads as unset and the next write stores that',
    );
  }

  private warnSkippedChatFile(fileName: string): void {
    if (this.warnedChatFileNames.has(fileName)) return;

    this.warnedChatFileNames.add(fileName);
    this.logger.warn({ fileName }, 'Chat list: left out a chat file whose name is not a chat id');
  }

  private warnSkippedAttachment(chatId: string, fileName: string): void {
    const key = JSON.stringify([chatId, fileName]);
    if (this.warnedAttachments.has(key)) return;

    this.warnedAttachments.add(key);
    this.logger.warn(
      { chatId, fileName },
      'Chat read: left out a stored attachment whose name is not a plain file name',
    );
  }
}
