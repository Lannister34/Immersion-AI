import type { ReplyTokenLimit } from '@immersion/contracts/common';

export type ChatMessageRoleRecord = 'assistant' | 'system' | 'user';

export type ChatAttachmentMimeTypeRecord = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ChatMessageAttachmentRecord {
  id: string;
  mimeType: ChatAttachmentMimeTypeRecord;
}

export interface ChatMessageRecord {
  attachments: ChatMessageAttachmentRecord[];
  content: string;
  createdAt: string;
  id: string;
  reasoning: string | null;
  role: ChatMessageRoleRecord;
  stoppedAtTokenLimit: boolean;
}

export interface ChatSummaryRecord {
  characterId: string | null;
  characterName: string | null;
  createdAt: string;
  id: string;
  lastMessagePreview: string | null;
  lorebookIds: string[];
  messageCount: number;
  scenarioId: string | null;
  scenarioName: string | null;
  title: string;
  updatedAt: string;
}

export type WorldNotesAuthorRecord = 'model' | 'user';

export interface WorldNotesCoverageRecord {
  lastMessageHash: string;
  messageCount: number;
}

export interface WorldNotesChronicleRecord {
  from: number;
  to: number;
}

export interface WorldNotesSnapshotRecord {
  anchor: WorldNotesCoverageRecord | null;
  chronicle: WorldNotesChronicleRecord | null;
  coverage: WorldNotesCoverageRecord | null;
  text: string;
  updatedAt: string | null;
  updatedBy: WorldNotesAuthorRecord | null;
}

export interface ChatWorldNotesRecord extends WorldNotesSnapshotRecord {
  enabled: boolean;
  history: WorldNotesSnapshotRecord[];
  pinned: string;
  revision: number;
}

export interface ChatSessionRecord {
  characterId: string | null;
  characterName: string | null;
  scenarioId: string | null;
  scenarioName: string | null;
  lorebookIds: string[];
  chat: ChatSummaryRecord;
  generationSettings: ChatGenerationSettingsRecord;
  messages: ChatMessageRecord[];
  userName: string | null;
  worldNotes: ChatWorldNotesRecord;
}

export interface CreateGenericChatInput {
  characterId?: string | null;
  characterName?: string | null;
  scenarioId?: string | null;
  scenarioName?: string | null;
  lorebookIds?: string[];
  createdAt: string;
  generationSettings?: ChatGenerationSettingsRecord;
  id: string;
  seedMessages?: AppendChatMessageInput[];
  title: string;
  userName: string;
  worldNotes?: ChatWorldNotesRecord;
}

export interface AppendChatMessageInput {
  attachments?: ChatMessageAttachmentRecord[];
  content: string;
  createdAt: string;
  reasoning?: string | null;
  role: ChatMessageRoleRecord;
  stoppedAtTokenLimit?: boolean;
}

export type ChatContextTrimStrategyRecord = 'trim_middle' | 'trim_start';

export interface ChatSamplingOverridesRecord {
  contextTrimStrategy: ChatContextTrimStrategyRecord | null;
  maxContextLength: number | null;
  maxTokens: ReplyTokenLimit | null;
  minP: number | null;
  presencePenalty: number | null;
  repeatPenalty: number | null;
  repeatPenaltyRange: number | null;
  temperature: number | null;
  topK: number | null;
  topP: number | null;
}

export interface ChatSystemPromptOriginRecord {
  baselineRevision: string;
  baselineText: string;
  promptId: string;
}

export interface ChatGenerationSettingsRecord {
  additionalInstructions: string | null;
  samplerPresetId: string | null;
  sampling: ChatSamplingOverridesRecord;
  systemPrompt: string | null;
  systemPromptOrigin: ChatSystemPromptOriginRecord | null;
}

export function createDefaultChatSamplingOverrides(): ChatSamplingOverridesRecord {
  return {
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
}

export function createDefaultChatGenerationSettings(): ChatGenerationSettingsRecord {
  return {
    additionalInstructions: null,
    samplerPresetId: null,
    sampling: createDefaultChatSamplingOverrides(),
    systemPrompt: null,
    systemPromptOrigin: null,
  };
}

export function createDefaultChatWorldNotes(): ChatWorldNotesRecord {
  return {
    anchor: null,
    chronicle: { from: 0, to: 0 },
    coverage: null,
    enabled: false,
    history: [],
    pinned: '',
    revision: 0,
    text: '',
    updatedAt: null,
    updatedBy: null,
  };
}
