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
import type { ChatAttachmentStore } from '../application/chat-attachment-store.js';
import type { ChatFileStatRecord, ChatIndexEntryRead } from '../application/chat-read-model.js';
import type {
  ChatExportRecord,
  ChatMutationOptions,
  ChatTranscriptStore,
} from '../application/chat-transcript-store.js';
import {
  ChatAttachmentNotFoundError,
  ChatAttachmentsBusyError,
  ChatNotFoundError,
  MalformedChatFileError,
} from '../domain/chat-errors.js';
import type { ChatSessionRecord, ChatSummaryRecord } from '../domain/chat-records.js';
import { type ChatFileTimes, projectChatSession, projectChatTitle } from '../domain/chat-session-projection.js';
import type { TranscriptEdit } from '../domain/chat-transcript.js';
import { type NewChatInput, newChatTranscript } from '../domain/new-chat-transcript.js';
import { storeDerivedHeaderFacts } from '../domain/transcript-header-edits.js';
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
  type ParsedChatTranscript,
  parseChatTranscript,
  serializeChatTranscript,
} from './chat-jsonl-codec.js';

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

interface ChatFileRead extends ParsedChatTranscript {
  readonly text: string;
  readonly times: ChatFileTimes;
}

function fileTimesOf(stats: Stats): ChatFileTimes {
  const modifiedAt = stats.mtime.toISOString();

  return { createdAt: stats.birthtimeMs > 0 ? stats.birthtime.toISOString() : modifiedAt, modifiedAt };
}

async function readChatFile(filePath: string, chatId: string): Promise<ChatFileRead | null> {
  let text: string;
  let stats: Stats;

  try {
    [text, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) {
      return null;
    }

    throw error;
  }

  return { ...parseChatTranscript(chatId, text), text, times: fileTimesOf(stats) };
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

export class FileChatRepository implements ChatTranscriptStore, ChatAttachmentStore {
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

  async read(chatId: string): Promise<ChatSessionRecord | null> {
    const stored = await this.readStoredChat(chatId);

    return stored ? projectChatSession(stored.transcript, stored.times) : null;
  }

  async mutate(
    chatId: string,
    edit: TranscriptEdit,
    { newAttachmentIds = [] }: ChatMutationOptions = {},
  ): Promise<ChatSessionRecord> {
    return this.writeQueue.run(chatId, async () => {
      await this.assertAttachmentsStored(chatId, newAttachmentIds);
      const { source, times, transcript } = await this.requireStoredChat(chatId);
      const session = projectChatSession(transcript, times);
      const edited = edit(transcript);

      if (edited === transcript) {
        return session;
      }

      const next = storeDerivedHeaderFacts(edited, session.chat);
      await writeFileAtomically(this.chatFilePath(chatId), serializeChatTranscript(next, source));

      return projectChatSession(next, times);
    });
  }

  async fork(sourceChatId: string, derive: TranscriptEdit): Promise<ChatSummaryRecord> {
    return this.writeQueue.run(sourceChatId, async () => {
      const { source, times, transcript } = await this.requireStoredChat(sourceChatId);
      const branch = derive(transcript);
      const attachmentIds = [...new Set(branch.messages.flatMap(({ attachments }) => attachments.map(({ id }) => id)))];

      await fs.mkdir(this.chatsDirectory, { recursive: true });
      await this.linkBranchAttachments(sourceChatId, branch.chatId, attachmentIds);

      try {
        await this.createChatFile(branch.chatId, serializeChatTranscript(branch, { ...source, header: null }));
      } catch (error) {
        if (attachmentIds.length > 0) {
          await this.removeUnclaimedBranchAttachments(branch.chatId);
        }
        throw error;
      }

      return projectChatSession(branch, times).chat;
    });
  }

  async delete(chatId: string): Promise<boolean> {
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

  async create(chat: NewChatInput): Promise<ChatSummaryRecord> {
    const transcript = newChatTranscript(chat);
    await this.createChatFile(chat.id, serializeChatTranscript(transcript));

    return projectChatSession(transcript, { createdAt: chat.createdAt, modifiedAt: chat.createdAt }).chat;
  }

  async chatExists(chatId: string): Promise<boolean> {
    return isStoredFile(this.chatFilePath(chatId));
  }

  async readExport(chatId: string): Promise<ChatExportRecord | null> {
    return this.writeQueue.run(chatId, async () => {
      const stored = await this.readStoredChat(chatId);

      return stored ? { body: stored.text, title: projectChatTitle(stored.transcript) } : null;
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
      session = await this.read(chatId);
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

  private async assertAttachmentsStored(chatId: string, attachmentIds: readonly string[]): Promise<void> {
    for (const attachmentId of new Set(attachmentIds)) {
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

  private async readStoredChat(chatId: string): Promise<ChatFileRead | null> {
    const stored = await readChatFile(this.chatFilePath(chatId), chatId);

    if (stored) {
      this.warnTranscriptDamage(chatId, stored.damage);
    }

    return stored;
  }

  private async requireStoredChat(chatId: string): Promise<ChatFileRead> {
    const stored = await this.readStoredChat(chatId);

    if (!stored) {
      throw new ChatNotFoundError(chatId);
    }

    return stored;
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
