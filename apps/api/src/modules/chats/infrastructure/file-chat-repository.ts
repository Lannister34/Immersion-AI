import { randomUUID } from 'node:crypto';
import type { RmOptions } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { ChatGenerationSettingsDtoSchema } from '@immersion/contracts/chats';
import { isPlainFileName } from '@immersion/contracts/common';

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
import { readStoredReplyTokenLimit } from '../../settings/index.js';
import { assertTrailingMessages } from '../application/assert-trailing-messages.js';
import { assertTranscriptUnchanged } from '../application/assert-transcript-unchanged.js';
import type { ChatAttachmentStore } from '../application/chat-attachment-store.js';
import { ChatAttachmentNotFoundError } from '../application/chat-attachments.js';
import { ChatAttachmentsBusyError } from '../application/chat-attachments-busy-error.js';
import { ChatTitleConflictError, ChatTranscriptChangedError } from '../application/chat-conflicts.js';
import type { ChatFileStatRecord, ChatSummaryWithSearchText } from '../application/chat-read-model.js';
import type {
  AppendChatMessageInput,
  ChatGenerationSettingsRecord,
  ChatMessageAttachmentRecord,
  ChatMessageRecord,
  ChatMessageRoleRecord,
  ChatSessionRecord,
  ChatSummaryRecord,
  ChatWorldNotesRecord,
  CreateGenericChatInput,
} from '../application/chat-records.js';
import {
  createDefaultChatGenerationSettings,
  createDefaultChatSamplingOverrides,
  createDefaultChatWorldNotes,
} from '../application/chat-records.js';
import type {
  AppendContinuationToLastAssistantMessageInput,
  AppendGenericChatMessagesOptions,
  ChatExportRecord,
  ChatRepository,
  ForkGenericChatInput,
  GenericChatBindingsUpdate,
  ListGenericChatsOptions,
  ReplaceTrailingGenericChatMessagesInput,
  UpdateGenericChatGenerationSettingsOptions,
  UpdateGenericChatTitleOptions,
  WorldNotesTransform,
} from '../application/chat-repository.js';
import { joinContinuationContent } from '../application/continuation-content.js';
import { deriveLastMessagePreview } from '../application/last-message-preview.js';
import { ChatWorldNotesUnreadableError } from '../application/world-notes-errors.js';
import {
  reconcileWorldNotesWithTranscript,
  type WorldNotesTranscriptChange,
} from '../application/world-notes-rollback.js';
import {
  chatAttachmentsDirectoryName,
  chatFileName,
  chatIdFromFileName,
  deletedChatAttachmentsDirectoryName,
  deletedChatFileName,
  hasChatFileExtension,
  isStorableChatId,
} from './chat-file-names.js';
import { parseStoredSystemPromptOrigin, serializeSystemPromptOrigin } from './stored-system-prompt-origin.js';
import { parseStoredWorldNotes, serializeWorldNotes } from './stored-world-notes.js';

const DEFAULT_CHAT_TITLE_PREFIX = 'Новый чат';

interface StoredChatMetadata {
  createdAt?: string;
  title?: string;
  updatedAt?: string;
}

interface StoredChatHeader {
  chat_metadata?: StoredChatMetadata;
  character_id?: string;
  character_name?: string;
  scenario_id?: string;
  scenario_name?: string;
  lorebook_ids?: string[];
  generation_settings?: StoredChatGenerationSettings;
  user_name?: string;
  world_notes?: unknown;
}

interface StoredChatSamplingOverrides {
  context_trim_strategy?: unknown;
  max_context_length?: unknown;
  max_length?: unknown;
  min_p?: unknown;
  presence_penalty?: unknown;
  rep_pen?: unknown;
  rep_pen_range?: unknown;
  temperature?: unknown;
  top_k?: unknown;
  top_p?: unknown;
}

interface StoredChatGenerationSettings {
  additional_instructions?: unknown;
  sampler_preset_id?: unknown;
  sampling?: StoredChatSamplingOverrides;
  system_prompt?: unknown;
  system_prompt_origin?: unknown;
}

interface StoredChatAttachment {
  file?: unknown;
  mime?: unknown;
}

interface StoredChatLine {
  extra?: unknown;
  is_user?: boolean;
  mes?: string;
  send_date?: string;
}

function getString(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function getNullableString(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }

  return typeof value === 'string' ? value : null;
}

function getNullableNumber(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }

  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseJsonRecord(line: string, filePath: string, lineNumber: number) {
  if (!line.trim()) {
    return null;
  }

  try {
    const parsed = JSON.parse(line) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    return parsed as Record<string, unknown>;
  } catch {
    throw new Error(`Malformed chat file: ${filePath}:${lineNumber}`);
  }
}

function ignoreMalformedPromptOrigin(): void {}

function ignoreMalformedWorldNotes(): void {}

function parseStoredGenerationSettings(
  value: unknown,
  filePath: string,
  onMalformedPromptOrigin: () => void = ignoreMalformedPromptOrigin,
): ChatGenerationSettingsRecord {
  if (value === null || value === undefined) {
    return createDefaultChatGenerationSettings();
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Malformed chat generation settings: ${filePath}:1`);
  }

  const source = value as StoredChatGenerationSettings;
  const systemPrompt = getNullableString(source.system_prompt);
  const storedOrigin = source.system_prompt_origin;
  const systemPromptOrigin = systemPrompt === null ? null : parseStoredSystemPromptOrigin(storedOrigin);
  if (systemPrompt !== null && systemPromptOrigin === null && storedOrigin !== null && storedOrigin !== undefined) {
    onMalformedPromptOrigin();
  }
  const samplingSource =
    source.sampling && typeof source.sampling === 'object' && !Array.isArray(source.sampling) ? source.sampling : {};
  const parsed = ChatGenerationSettingsDtoSchema.safeParse({
    additionalInstructions: getNullableString(source.additional_instructions),
    samplerPresetId: getNullableString(source.sampler_preset_id),
    sampling: {
      ...createDefaultChatSamplingOverrides(),
      contextTrimStrategy:
        samplingSource.context_trim_strategy === 'trim_start' || samplingSource.context_trim_strategy === 'trim_middle'
          ? samplingSource.context_trim_strategy
          : null,
      maxContextLength: getNullableNumber(samplingSource.max_context_length),
      maxTokens: readStoredReplyTokenLimit(samplingSource.max_length),
      minP: getNullableNumber(samplingSource.min_p),
      presencePenalty: getNullableNumber(samplingSource.presence_penalty),
      repeatPenalty: getNullableNumber(samplingSource.rep_pen),
      repeatPenaltyRange: getNullableNumber(samplingSource.rep_pen_range),
      temperature: getNullableNumber(samplingSource.temperature),
      topK: getNullableNumber(samplingSource.top_k),
      topP: getNullableNumber(samplingSource.top_p),
    },
    systemPrompt,
    systemPromptOrigin,
  });

  if (!parsed.success) {
    throw new Error(`Malformed chat generation settings: ${filePath}:1`);
  }

  return parsed.data;
}

function serializeGenerationSettings(settings: ChatGenerationSettingsRecord): StoredChatGenerationSettings {
  return {
    additional_instructions: settings.additionalInstructions,
    sampler_preset_id: settings.samplerPresetId,
    sampling: {
      context_trim_strategy: settings.sampling.contextTrimStrategy,
      max_context_length: settings.sampling.maxContextLength,
      max_length: settings.sampling.maxTokens,
      min_p: settings.sampling.minP,
      presence_penalty: settings.sampling.presencePenalty,
      rep_pen: settings.sampling.repeatPenalty,
      rep_pen_range: settings.sampling.repeatPenaltyRange,
      temperature: settings.sampling.temperature,
      top_k: settings.sampling.topK,
      top_p: settings.sampling.topP,
    },
    system_prompt: settings.systemPrompt,
    system_prompt_origin: serializeSystemPromptOrigin(settings.systemPromptOrigin),
  };
}

function parseStoredHeader(
  line: string,
  filePath: string,
  onMalformedPromptOrigin: () => void = ignoreMalformedPromptOrigin,
) {
  const parsed = parseJsonRecord(line, filePath, 1);
  if (!parsed) {
    return null;
  }

  if (!('chat_metadata' in parsed) && !('user_name' in parsed) && !('character_name' in parsed)) {
    return null;
  }

  const metadataSource =
    parsed.chat_metadata && typeof parsed.chat_metadata === 'object' && !Array.isArray(parsed.chat_metadata)
      ? (parsed.chat_metadata as Record<string, unknown>)
      : {};

  const generationSettings = parseStoredGenerationSettings(
    parsed.generation_settings,
    filePath,
    onMalformedPromptOrigin,
  );

  const storedLorebookIds = Array.isArray(parsed.lorebook_ids)
    ? parsed.lorebook_ids.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    : [];

  return {
    chat_metadata: {
      createdAt: getString(metadataSource.createdAt),
      title: getString(metadataSource.title),
      updatedAt: getString(metadataSource.updatedAt),
    },
    character_id: getString(parsed.character_id),
    character_name: getString(parsed.character_name),
    scenario_id: getString(parsed.scenario_id),
    scenario_name: getString(parsed.scenario_name),
    lorebook_ids: storedLorebookIds,
    generation_settings: serializeGenerationSettings(generationSettings),
    user_name: getString(parsed.user_name),
    world_notes: parsed.world_notes,
  } satisfies StoredChatHeader;
}

function parseStoredHeaderRecord(line: string, filePath: string) {
  const parsed = parseJsonRecord(line, filePath, 1);
  if (!parsed) {
    return null;
  }

  if (!('chat_metadata' in parsed) && !('user_name' in parsed) && !('character_name' in parsed)) {
    return null;
  }

  return parsed;
}

function parseStoredChatLine(line: string, filePath: string, lineNumber: number) {
  const parsed = parseJsonRecord(line, filePath, lineNumber);
  if (!parsed) {
    return null;
  }
  if ('chat_metadata' in parsed) {
    throw new Error(`Unexpected chat header outside first line: ${filePath}:${lineNumber}`);
  }

  return {
    extra: parsed.extra,
    is_user: parsed.is_user === true,
    mes: getString(parsed.mes),
    send_date: getString(parsed.send_date),
  } satisfies StoredChatLine;
}

type SkippedAttachmentListener = (fileName: string) => void;

function getStoredAttachments(
  line: StoredChatLine,
  onSkippedAttachment: SkippedAttachmentListener,
): ChatMessageAttachmentRecord[] {
  const extra = line.extra;
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
    return [];
  }

  const stored = (extra as Record<string, unknown>).attachments;
  if (!Array.isArray(stored)) {
    return [];
  }

  return stored.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return [];
    }

    const attachment = entry as StoredChatAttachment;
    const file = getNullableString(attachment.file);
    const mime = getNullableString(attachment.mime);

    if (!file || (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp')) {
      return [];
    }

    if (!isPlainFileName(file)) {
      onSkippedAttachment(file);
      return [];
    }

    return [{ id: file, mimeType: mime } satisfies ChatMessageAttachmentRecord];
  });
}

function collectStoredAttachmentIds(
  messageLines: readonly string[],
  filePath: string,
  firstLineNumber: number,
  onSkippedAttachment: SkippedAttachmentListener,
) {
  const attachmentIds = new Set<string>();

  messageLines.forEach((line, index) => {
    const storedLine = parseStoredChatLine(line, filePath, firstLineNumber + index);

    for (const attachment of storedLine ? getStoredAttachments(storedLine, onSkippedAttachment) : []) {
      attachmentIds.add(attachment.id);
    }
  });

  return [...attachmentIds];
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

function getStoredReasoning(line: StoredChatLine): string | null {
  const extra = line.extra;

  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
    return null;
  }

  return getNullableString((extra as Record<string, unknown>).reasoning);
}

function getStoredStoppedAtTokenLimit(line: StoredChatLine): boolean {
  const extra = line.extra;

  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
    return false;
  }

  return (extra as Record<string, unknown>).stopped_at_token_limit === true;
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

function getMessageRole(line: StoredChatLine): ChatMessageRoleRecord {
  if (line.extra && typeof line.extra === 'object' && !Array.isArray(line.extra)) {
    const extraSource = line.extra as Record<string, unknown>;
    if (extraSource.type === 'system') {
      return 'system';
    }
  }

  return line.is_user ? 'user' : 'assistant';
}

function createStoredChatLine(message: AppendChatMessageInput): StoredChatLine {
  const attachments = (message.attachments ?? []).map((attachment) => ({
    file: attachment.id,
    mime: attachment.mimeType,
  }));
  const reasoning = message.reasoning?.trim() ? message.reasoning : null;
  const extra = {
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(reasoning ? { reasoning } : {}),
    ...(message.stoppedAtTokenLimit ? { stopped_at_token_limit: true } : {}),
  };

  if (message.role === 'system') {
    return {
      extra: {
        type: 'system',
      },
      is_user: false,
      mes: message.content,
      send_date: message.createdAt,
    };
  }

  return {
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
    is_user: message.role === 'user',
    mes: message.content,
    send_date: message.createdAt,
  };
}

function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function updateHeaderRecord(
  existingHeader: Record<string, unknown> | null,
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
    generation_settings: serializeGenerationSettings(generationSettings),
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

export interface ParsedChatTranscriptHeader {
  characterName: string | null;
  createdAt: string | null;
  generationSettings: ChatGenerationSettingsRecord;
  lorebookIds: string[];
  scenarioName: string | null;
  title: string | null;
  userName: string | null;
  worldNotes: ChatWorldNotesRecord;
}

export interface ParsedChatTranscript {
  header: ParsedChatTranscriptHeader | null;
  messages: AppendChatMessageInput[];
  skippedLines: number;
}

function trimmedOrNull(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseTranscriptHeaderOrNull(line: string, source: string): ParsedChatTranscriptHeader | null {
  try {
    const storedHeader = parseStoredHeader(line, source);
    if (!storedHeader) return null;
    return {
      characterName: trimmedOrNull(storedHeader.character_name ?? ''),
      createdAt: trimmedOrNull(storedHeader.chat_metadata?.createdAt ?? ''),
      generationSettings: parseStoredGenerationSettings(storedHeader.generation_settings, source),
      lorebookIds: [...(storedHeader.lorebook_ids ?? [])],
      scenarioName: trimmedOrNull(storedHeader.scenario_name ?? ''),
      title: trimmedOrNull(storedHeader.chat_metadata?.title ?? ''),
      userName: trimmedOrNull(storedHeader.user_name ?? ''),
      worldNotes: parseStoredWorldNotes(storedHeader.world_notes, { onMalformed: ignoreMalformedWorldNotes }),
    };
  } catch {
    return null;
  }
}

export function parseChatTranscriptLeniently(
  rawContent: string,
  source: string,
  fallbackCreatedAt: string,
): ParsedChatTranscript {
  const lines = rawContent
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const header = lines.length > 0 ? parseTranscriptHeaderOrNull(lines[0] ?? '', source) : null;
  const messageLines = header ? lines.slice(1) : lines;
  let skippedLines = 0;

  const messages: AppendChatMessageInput[] = [];
  for (const [index, line] of messageLines.entries()) {
    let storedLine: StoredChatLine | null = null;
    try {
      storedLine = parseStoredChatLine(line, source, (header ? 2 : 1) + index);
    } catch {
      storedLine = null;
    }

    if (!storedLine) {
      skippedLines += 1;
      continue;
    }

    messages.push({
      content: storedLine.mes ?? '',
      createdAt: storedLine.send_date || fallbackCreatedAt,
      role: getMessageRole(storedLine),
    });
  }

  return { header, messages, skippedLines };
}

interface MalformedHeaderListeners {
  readonly onDamagedWorldNotesChronicle: (damagedRanges: number) => void;
  readonly onDamagedWorldNotesHistory: (skippedSnapshots: number) => void;
  readonly onMalformedPromptOrigin: () => void;
  readonly onMalformedWorldNotes: () => void;
}

async function readChatFile(
  filePath: string,
  chatId: string,
  onSkippedAttachment: SkippedAttachmentListener,
  {
    onDamagedWorldNotesChronicle,
    onDamagedWorldNotesHistory,
    onMalformedPromptOrigin,
    onMalformedWorldNotes,
  }: MalformedHeaderListeners,
): Promise<ChatSessionRecord | null> {
  let rawContent: string;
  let stats: Awaited<ReturnType<typeof fs.stat>>;

  try {
    [rawContent, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
  } catch (error) {
    const candidate = error as NodeJS.ErrnoException;
    if (candidate.code === 'ENOENT') {
      return null;
    }

    throw error;
  }

  const lines = rawContent
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    throw new Error(`Empty chat file: ${filePath}`);
  }

  const header = parseStoredHeader(lines[0] ?? '', filePath, onMalformedPromptOrigin);
  const messageLines = lines.slice(header ? 1 : 0);
  const fallbackCreatedAt = stats.birthtimeMs > 0 ? stats.birthtime.toISOString() : stats.mtime.toISOString();
  const messages = messageLines.flatMap((line, index) => {
    const storedLine = parseStoredChatLine(line, filePath, (header ? 2 : 1) + index);
    if (!storedLine) {
      return [];
    }

    return [
      {
        attachments: getStoredAttachments(storedLine, onSkippedAttachment),
        id: `${chatId}:${index + 1}`,
        reasoning: getStoredReasoning(storedLine),
        role: getMessageRole(storedLine),
        stoppedAtTokenLimit: getStoredStoppedAtTokenLimit(storedLine),
        content: storedLine.mes ?? '',
        createdAt: storedLine.send_date || fallbackCreatedAt,
      } satisfies ChatMessageRecord,
    ];
  });
  const updatedAt =
    getLatestIsoDate(messages.at(-1)?.createdAt, header?.chat_metadata?.updatedAt) ?? stats.mtime.toISOString();
  const createdAt = getString(header?.chat_metadata?.createdAt).trim() || fallbackCreatedAt;
  const title = getString(header?.chat_metadata?.title).trim() || getFallbackTitle(chatId, messages);
  const lorebookIds = Array.isArray(header?.lorebook_ids) ? [...header.lorebook_ids] : [];
  const summary: ChatSummaryRecord = {
    id: chatId,
    title,
    createdAt,
    updatedAt,
    messageCount: messages.length,
    lastMessagePreview: deriveLastMessagePreview(messages.at(-1)?.content),
    characterId: getString(header?.character_id).trim() || null,
    characterName: getString(header?.character_name).trim() || null,
    scenarioId: getString(header?.scenario_id).trim() || null,
    scenarioName: getString(header?.scenario_name).trim() || null,
    lorebookIds,
  };

  return {
    chat: summary,
    userName: getString(header?.user_name).trim() || null,
    characterId: summary.characterId,
    characterName: summary.characterName,
    scenarioId: summary.scenarioId,
    scenarioName: summary.scenarioName,
    lorebookIds,
    generationSettings: header?.generation_settings
      ? parseStoredGenerationSettings(header.generation_settings, filePath)
      : createDefaultChatGenerationSettings(),
    messages,
    worldNotes: header
      ? parseStoredWorldNotes(
          header.world_notes,
          {
            onDamagedChronicle: onDamagedWorldNotesChronicle,
            onDamagedHistory: onDamagedWorldNotesHistory,
            onMalformed: onMalformedWorldNotes,
          },
          messages,
        )
      : createDefaultChatWorldNotes(),
  };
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
  private readonly warnedPromptOrigins = new Set<string>();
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
      const updatedAt = messages[messages.length - 1]!.createdAt;
      const nextLines = [
        JSON.stringify(updateHeaderRecord(existingHeader, currentSession, updatedAt)),
        ...existingMessageLines,
        ...messages.map((message) => JSON.stringify(createStoredChatLine(message))),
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
      const targetIndex = input.expectedMessageIndex - 1;
      const targetLine = parseStoredChatLine(existingMessageLines[targetIndex] ?? '', filePath, targetIndex + 2);

      if (!targetLine) {
        throw new ChatTranscriptChangedError(chatId);
      }

      const { extra: _previousExtra, ...targetLineWithoutExtra } = targetLine;
      const extra = withStoppedAtTokenLimit(targetLine.extra, input.stoppedAtTokenLimit);
      const updatedLine = {
        ...targetLineWithoutExtra,
        ...(extra !== undefined ? { extra } : {}),
        mes: joinContinuationContent(lastMessage.content, input.continuation),
      };
      existingMessageLines[targetIndex] = JSON.stringify(updatedLine);
      const nextMessages = currentSession.messages.map((message, index) =>
        index === targetIndex ? { ...message, content: updatedLine.mes } : message,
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
      const rawContent = await fs.readFile(sourceFilePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const sourceHeader = lines[0] ? parseStoredHeaderRecord(lines[0], sourceFilePath) : null;
      const sourceMessageLines = sourceHeader ? lines.slice(1) : lines;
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
        generation_settings: serializeGenerationSettings(sourceSession.generationSettings),
        user_name: sourceSession.userName ?? '',
        world_notes: serializeWorldNotes(
          reconcileWorldNotesWithTranscript(
            sourceSession.worldNotes,
            sourceSession.messages.slice(0, input.throughIndex),
          ),
        ),
      };
      const nextLines = [JSON.stringify(newHeader), ...keptMessageLines];
      const attachmentIds = collectStoredAttachmentIds(
        keptMessageLines,
        sourceFilePath,
        sourceHeader ? 2 : 1,
        (fileName) => this.warnSkippedAttachment(input.sourceChatId, fileName),
      );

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
      generation_settings: serializeGenerationSettings(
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
    const lines = [
      JSON.stringify(header),
      ...seedMessages.map((message) => JSON.stringify(createStoredChatLine(message))),
    ];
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

  async readChatSummaryWithSearchText(chatId: string): Promise<ChatSummaryWithSearchText | null> {
    const session = await this.readChat(chatId);
    if (!session) {
      return null;
    }

    return {
      searchText: {
        characterNameLower: session.characterName?.toLowerCase() ?? null,
        messageTextsLower: session.messages.map((message) => message.content.toLowerCase()),
        titleLower: session.chat.title.toLowerCase(),
      },
      summary: session.chat,
    };
  }

  async listGenericChats(options: ListGenericChatsOptions = {}): Promise<ChatSummaryRecord[]> {
    const chatIds = await this.listStoredChatIds();
    const sessions = await Promise.all(chatIds.map(async (chatId) => this.readChat(chatId)));
    const needle = options.searchText?.trim().toLowerCase() ?? '';
    const matchesNeedle = (session: ChatSessionRecord): boolean => {
      if (!needle) return true;
      if (session.chat.title.toLowerCase().includes(needle)) return true;
      if (session.characterName?.toLowerCase().includes(needle)) return true;
      return session.messages.some((message) => message.content.toLowerCase().includes(needle));
    };

    return sessions
      .flatMap((session) => (session && matchesNeedle(session) ? [session.chat] : []))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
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
      const currentSession = await this.readChat(chatId);

      if (!currentSession) {
        return null;
      }

      const filePath = this.chatFilePath(chatId);
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;

      let storedNotesUnreadable = false;
      parseStoredWorldNotes(existingHeader?.world_notes, {
        onMalformed: () => {
          storedNotesUnreadable = true;
        },
      });

      if (storedNotesUnreadable) {
        throw new ChatWorldNotesUnreadableError(chatId);
      }

      const nextNotes = transform(currentSession.worldNotes, currentSession.messages);

      if (nextNotes === currentSession.worldNotes) {
        return currentSession;
      }
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;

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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
      const targetIndex = messageIndex - 1;

      if (!existingMessageLines[targetIndex]) {
        return null;
      }

      const targetLine = parseStoredChatLine(existingMessageLines[targetIndex] ?? '', filePath, targetIndex + 2);
      if (!targetLine) {
        return null;
      }

      const { extra: _previousExtra, ...targetLineWithoutExtra } = targetLine;
      const extra = withStoppedAtTokenLimit(targetLine.extra, false);
      const updatedLine = {
        ...targetLineWithoutExtra,
        ...(extra !== undefined ? { extra } : {}),
        mes: content,
      };
      existingMessageLines[targetIndex] = JSON.stringify(updatedLine);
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
      const firstLineNumber = existingHeader ? 2 : 1;
      const messageLineIndexes = existingMessageLines.flatMap((line, index) =>
        parseStoredChatLine(line, filePath, firstLineNumber + index) ? [index] : [],
      );
      const replacedLineIndexes = new Set(messageLineIndexes.slice(messageLineIndexes.length - replaced.length));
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
        ...existingMessageLines.filter((_, index) => !replacedLineIndexes.has(index)),
        JSON.stringify(createStoredChatLine(replacement)),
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
      const rawContent = await fs.readFile(filePath, 'utf8');
      const lines = rawContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const existingHeader = lines[0] ? parseStoredHeaderRecord(lines[0], filePath) : null;
      const existingMessageLines = existingHeader ? lines.slice(1) : lines;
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

  private readChat(chatId: string): Promise<ChatSessionRecord | null> {
    return readChatFile(this.chatFilePath(chatId), chatId, (fileName) => this.warnSkippedAttachment(chatId, fileName), {
      onDamagedWorldNotesChronicle: (damagedRanges) => this.warnDamagedWorldNotesChronicle(chatId, damagedRanges),
      onDamagedWorldNotesHistory: (skippedSnapshots) => this.warnDamagedWorldNotesHistory(chatId, skippedSnapshots),
      onMalformedPromptOrigin: () => this.warnMalformedPromptOrigin(chatId),
      onMalformedWorldNotes: () => this.warnMalformedWorldNotes(chatId),
    });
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

  private warnMalformedPromptOrigin(chatId: string): void {
    if (this.warnedPromptOrigins.has(chatId)) return;

    this.warnedPromptOrigins.add(chatId);
    this.logger.warn(
      { chatId },
      'Chat read: dropped a stored system prompt origin that does not match its schema; the prompt text is kept',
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
