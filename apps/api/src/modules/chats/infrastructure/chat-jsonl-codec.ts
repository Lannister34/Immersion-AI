import { isPlainFileName } from '@immersion/contracts/file-names';
import { blankTranscriptHeader } from '../domain/blank-transcript-header.js';
import type { ChatMessageAttachmentRecord } from '../domain/chat-attachment-record.js';
import { MalformedChatFileError, type MalformedChatFileReason } from '../domain/chat-errors.js';
import type { ChatMessageRoleRecord } from '../domain/chat-records.js';
import type {
  ChatTranscript,
  ChatTranscriptHeader,
  ChatTranscriptMessage,
  StoredFields,
} from '../domain/chat-transcript.js';
import { trimmedOrNull } from '../domain/trimmed-or-null.js';
import {
  decodeStoredChatGenerationSettings,
  encodeStoredChatGenerationSettings,
} from './stored-chat-generation-settings.js';
import {
  StoredChatAttachmentSchema,
  StoredChatHeaderSchema,
  StoredChatLineExtraSchema,
  StoredChatLineSchema,
  StoredChatMetadataSchema,
  StoredChatRecordSchema,
} from './stored-chat-line-schema.js';
import { parseStoredWorldNotes, serializeWorldNotes } from './stored-world-notes.js';

export interface ChatTranscriptDamage {
  readonly damagedWorldNotesChronicleRanges: number;
  readonly damagedWorldNotesHistorySnapshots: number;
  readonly degradedGenerationSettingKeys: readonly string[];
  readonly malformedWorldNotes: boolean;
  readonly skippedAttachmentFiles: readonly string[];
}

export interface StoredTranscriptSource {
  readonly header: ChatTranscriptHeader | null;
  readonly messageLines: ReadonlyMap<ChatTranscriptMessage, string>;
}

export interface ParsedChatTranscript {
  readonly damage: ChatTranscriptDamage;
  readonly source: StoredTranscriptSource;
  readonly transcript: ChatTranscript;
}

export interface LenientlyParsedChatTranscript extends ParsedChatTranscript {
  readonly skippedLines: number;
}

export type ChatFileCheck = { readonly ok: true } | { readonly ok: false; readonly reason: MalformedChatFileReason };

type HeaderTextKey = 'characterId' | 'characterName' | 'scenarioId' | 'scenarioName' | 'title' | 'userName';

interface StoredLine {
  readonly lineNumber: number;
  readonly text: string;
}

type StoredLineRead =
  | { readonly lineNumber: number; readonly record: StoredFields; readonly text: string }
  | { readonly lineNumber: number; readonly reason: 'invalid-json' | 'not-an-object' };

interface DamageCollector {
  damagedWorldNotesChronicleRanges: number;
  damagedWorldNotesHistorySnapshots: number;
  readonly degradedGenerationSettingKeys: string[];
  malformedWorldNotes: boolean;
  readonly skippedAttachmentFiles: string[];
}

type ParseMode = 'lenient' | 'strict';

const NOTHING_STORED: StoredTranscriptSource = { header: null, messageLines: new Map() };

function storedLinesOf(text: string): StoredLine[] {
  return text.split(/\r?\n/u).flatMap((line, index) => {
    const trimmed = line.trim();
    return trimmed.length > 0 ? [{ lineNumber: index + 1, text: trimmed }] : [];
  });
}

function readStoredLine({ lineNumber, text }: StoredLine): StoredLineRead {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return { lineNumber, reason: 'invalid-json' };
  }

  const parsed = StoredChatRecordSchema.safeParse(value);
  return parsed.success ? { lineNumber, record: parsed.data, text } : { lineNumber, reason: 'not-an-object' };
}

function isStoredHeaderRecord(record: StoredFields): boolean {
  return 'chat_metadata' in record || 'user_name' in record || 'character_name' in record;
}

function storedFieldsOf(value: unknown): StoredFields {
  const parsed = StoredChatRecordSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function attachmentsOf(values: readonly unknown[], damage: DamageCollector): ChatMessageAttachmentRecord[] {
  return values.flatMap((value) => {
    const attachment = StoredChatAttachmentSchema.safeParse(value);

    if (!attachment.success) {
      return [];
    }

    if (!isPlainFileName(attachment.data.file)) {
      damage.skippedAttachmentFiles.push(attachment.data.file);
      return [];
    }

    return [{ id: attachment.data.file, mimeType: attachment.data.mime }];
  });
}

function roleOfSpeaker(isUser: boolean): ChatMessageRoleRecord {
  return isUser ? 'user' : 'assistant';
}

function refusalOf(read: StoredLineRead): MalformedChatFileReason | null {
  if ('reason' in read) {
    return read.reason;
  }

  return 'chat_metadata' in read.record ? 'header-outside-first-line' : null;
}

function toTranscriptMessage(record: StoredFields, damage: DamageCollector): ChatTranscriptMessage {
  const line = StoredChatLineSchema.parse(record);
  const storedExtraFields = storedFieldsOf(record.extra);
  const extra = StoredChatLineExtraSchema.safeParse(record.extra);
  const isSystem = extra.success && extra.data.type === 'system';

  return {
    attachments: extra.success ? attachmentsOf(extra.data.attachments, damage) : [],
    content: line.mes,
    createdAt: line.send_date === '' ? null : line.send_date,
    reasoning: extra.success ? extra.data.reasoning : null,
    role: isSystem ? 'system' : roleOfSpeaker(line.is_user),
    stoppedAtTokenLimit: extra.success && extra.data.stopped_at_token_limit,
    storedExtraFields,
    storedFields: record,
  };
}

function toTranscriptHeader(
  record: StoredFields,
  messages: readonly ChatTranscriptMessage[] | null,
  damage: DamageCollector,
): ChatTranscriptHeader {
  let worldNotesUnreadable = false;
  const header = StoredChatHeaderSchema.parse(record);
  const storedMetadataFields = storedFieldsOf(record.chat_metadata);
  const metadata = StoredChatMetadataSchema.parse(storedMetadataFields);
  const generationSettings = decodeStoredChatGenerationSettings(record.generation_settings);
  damage.degradedGenerationSettingKeys.push(...generationSettings.degradedKeys);

  return {
    characterId: trimmedOrNull(header.character_id),
    characterName: trimmedOrNull(header.character_name),
    createdAt: metadata.createdAt,
    generationSettings: generationSettings.settings,
    lorebookIds: header.lorebook_ids.filter(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    ),
    scenarioId: trimmedOrNull(header.scenario_id),
    scenarioName: trimmedOrNull(header.scenario_name),
    storedFields: record,
    storedMetadataFields,
    title: metadata.title?.trim() ?? null,
    updatedAt: metadata.updatedAt,
    userName: trimmedOrNull(header.user_name),
    worldNotes: parseStoredWorldNotes(
      record.world_notes,
      {
        onDamagedChronicle: (damagedRanges) => {
          damage.damagedWorldNotesChronicleRanges += damagedRanges;
        },
        onDamagedHistory: (skippedSnapshots) => {
          damage.damagedWorldNotesHistorySnapshots += skippedSnapshots;
        },
        onMalformed: () => {
          worldNotesUnreadable = true;
          damage.malformedWorldNotes = true;
        },
      },
      messages,
    ),
    worldNotesUnreadable,
  };
}

function parseTranscript(chatId: string, text: string, mode: ParseMode): LenientlyParsedChatTranscript {
  const reads = storedLinesOf(text).map(readStoredLine);

  if (mode === 'strict' && reads.length === 0) {
    throw new MalformedChatFileError(chatId, 'empty-file', null);
  }

  const damage: DamageCollector = {
    damagedWorldNotesChronicleRanges: 0,
    damagedWorldNotesHistorySnapshots: 0,
    degradedGenerationSettingKeys: [],
    malformedWorldNotes: false,
    skippedAttachmentFiles: [],
  };
  const [first] = reads;
  const headerRecord = first && 'record' in first && isStoredHeaderRecord(first.record) ? first.record : null;
  const messages: ChatTranscriptMessage[] = [];
  const messageLines = new Map<ChatTranscriptMessage, string>();
  let skippedLines = 0;

  for (const read of headerRecord ? reads.slice(1) : reads) {
    const reason = refusalOf(read);

    if (reason !== null) {
      if (mode === 'strict') {
        throw new MalformedChatFileError(chatId, reason, read.lineNumber);
      }
      skippedLines += 1;
    } else if ('record' in read) {
      const message = toTranscriptMessage(read.record, damage);
      messages.push(message);
      messageLines.set(message, read.text);
    }
  }

  const header = headerRecord
    ? toTranscriptHeader(headerRecord, mode === 'strict' ? messages : null, damage)
    : blankTranscriptHeader();

  return { damage, skippedLines, source: { header, messageLines }, transcript: { chatId, header, messages } };
}

export function parseChatTranscript(chatId: string, text: string): ParsedChatTranscript {
  const { damage, source, transcript } = parseTranscript(chatId, text, 'strict');
  return { damage, source, transcript };
}

export function parseChatTranscriptLeniently(chatId: string, text: string): LenientlyParsedChatTranscript {
  return parseTranscript(chatId, text, 'lenient');
}

export function checkChatFileText(text: string): ChatFileCheck {
  try {
    parseChatTranscript('checked-chat-file', text);
    return { ok: true };
  } catch (error) {
    if (error instanceof MalformedChatFileError) {
      return { ok: false, reason: error.reason };
    }
    throw error;
  }
}

function newStoredMessage(message: ChatTranscriptMessage): StoredFields {
  if (message.role === 'system') {
    return { extra: { type: 'system' }, is_user: false, mes: message.content, send_date: message.createdAt };
  }

  const attachments = message.attachments.map(({ id, mimeType }) => ({ file: id, mime: mimeType }));
  const extra = {
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(message.reasoning ? { reasoning: message.reasoning } : {}),
    ...(message.stoppedAtTokenLimit ? { stopped_at_token_limit: true } : {}),
  };

  return {
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
    is_user: message.role === 'user',
    mes: message.content,
    send_date: message.createdAt,
  };
}

function editedStoredExtra(storedExtra: unknown, message: ChatTranscriptMessage): unknown {
  if (storedExtra !== undefined && !StoredChatRecordSchema.safeParse(storedExtra).success) {
    return storedExtra;
  }

  const { stopped_at_token_limit: _previous, ...rest } = message.storedExtraFields;
  const extra = message.stoppedAtTokenLimit ? { ...rest, stopped_at_token_limit: true } : rest;

  return Object.keys(extra).length > 0 ? extra : undefined;
}

function editedStoredMessage(message: ChatTranscriptMessage, storedFields: StoredFields): StoredFields {
  const { extra: storedExtra, ...stored } = storedFields;
  const extra = editedStoredExtra(storedExtra, message);

  return { ...stored, ...(extra !== undefined ? { extra } : {}), mes: message.content };
}

function toStoredMessage(message: ChatTranscriptMessage): StoredFields {
  return message.storedFields === null ? newStoredMessage(message) : editedStoredMessage(message, message.storedFields);
}

function toStoredHeader(header: ChatTranscriptHeader, sourceHeader: ChatTranscriptHeader | null): StoredFields {
  const { storedFields, storedMetadataFields } = header;
  const storedText = (key: HeaderTextKey, stored: unknown): string =>
    typeof stored === 'string' && header[key] === sourceHeader?.[key] ? stored : (header[key] ?? '');
  const keepsStoredLorebooks =
    Array.isArray(storedFields.lorebook_ids) && header.lorebookIds === sourceHeader?.lorebookIds;

  return {
    ...storedFields,
    chat_metadata: {
      ...storedMetadataFields,
      createdAt: header.createdAt,
      title: storedText('title', storedMetadataFields.title),
      updatedAt: header.updatedAt,
    },
    character_id: storedText('characterId', storedFields.character_id),
    character_name: storedText('characterName', storedFields.character_name),
    scenario_id: storedText('scenarioId', storedFields.scenario_id),
    scenario_name: storedText('scenarioName', storedFields.scenario_name),
    lorebook_ids: keepsStoredLorebooks ? storedFields.lorebook_ids : header.lorebookIds,
    generation_settings: encodeStoredChatGenerationSettings(
      header.generationSettings,
      storedFields.generation_settings,
    ),
    user_name: storedText('userName', storedFields.user_name),
    ...(header.worldNotes === sourceHeader?.worldNotes ? {} : { world_notes: serializeWorldNotes(header.worldNotes) }),
  };
}

export function serializeChatTranscript(
  { header, messages }: ChatTranscript,
  source: StoredTranscriptSource = NOTHING_STORED,
): string {
  const lines = [
    JSON.stringify(toStoredHeader(header, source.header)),
    ...messages.map((message) => source.messageLines.get(message) ?? JSON.stringify(toStoredMessage(message))),
  ];

  return `${lines.join('\n')}\n`;
}
