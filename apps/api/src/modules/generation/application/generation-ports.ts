import type { ChatSessionDto, ChatSummaryDto } from '@immersion/contracts/chats';
import type { VisionSupport } from '@immersion/contracts/generation';
import type { ProviderApiKind, ProviderSettingsSnapshot, ProviderType } from '@immersion/contracts/providers';
import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

import type {
  RecordModelWorldNotesInput,
  RecordModelWorldNotesOutcome,
  TranscriptPrecondition,
} from '../../chats/index.js';
import type {
  ChatPromptContext,
  ChatReplyGenerationPlan,
  GenerationSettingsSource,
  ResolveChatReplyGenerationPlanInput,
  ResolvedChatGenerationSettings,
} from '../../prompting/index.js';
import type { ActiveProviderStatus } from '../../providers/index.js';
import type { ChatCompletionClient, ChatCompletionEndpoint } from './chat-completion-client.js';

export interface ProviderEndpointResolver {
  resolveGenerationProviderEndpoint(): Promise<ChatCompletionEndpoint>;
}

export interface ProviderStatusSource {
  getActiveProviderStatus(): Promise<ActiveProviderStatus>;
}

export interface ProviderSettingsReader {
  getProviderSettings(): Promise<ProviderSettingsSnapshot>;
}

export type { GenerationSettingsSource };

export interface ChatMessageAppend {
  content: string;
  createdAt: string;
  reasoning?: string | null;
  role: 'assistant' | 'user';
  stoppedAtTokenLimit?: boolean;
}

export interface UserMessageAppend {
  attachmentIds: readonly string[];
  content: string;
  createdAt: string;
}

export interface AssistantMessageContinuation {
  continuation: string;
  expectedContentPrefix: string;
  expectedMessageIndex: number;
  stoppedAtTokenLimit: boolean;
  updatedAt: string;
}

export interface ChatMessagesAppendOptions {
  expected?: TranscriptPrecondition;
}

export interface AssistantReply {
  content: string;
  createdAt: string;
  reasoning: string | null;
  stoppedAtTokenLimit: boolean;
}

export interface AssistantRepliesReplacement {
  answeredContent: string;
  expected: TranscriptPrecondition;
  replacedContents: readonly string[];
  reply: AssistantReply;
}

export interface ChatSessionPrefixRequest {
  expected: TranscriptPrecondition;
  keptMessageCount: number;
}

export interface ChatTitleUpdate {
  chatId: string;
  expectedCurrentTitle?: string;
  title: string;
}

export interface ChatSessionPort {
  appendAssistantMessageContinuation(chatId: string, input: AssistantMessageContinuation): Promise<ChatSessionDto>;
  appendChatMessages(
    chatId: string,
    messages: ChatMessageAppend[],
    options?: ChatMessagesAppendOptions,
  ): Promise<ChatSessionDto>;
  appendUserMessage(chatId: string, input: UserMessageAppend): Promise<ChatSessionDto>;
  getChatSession(chatId: string): Promise<ChatSessionDto | null>;
  getChatSessionPrefix(chatId: string, request: ChatSessionPrefixRequest): Promise<ChatSessionDto>;
  readChatAttachmentDataUrl(chatId: string, attachmentId: string): Promise<string | null>;
  recordModelWorldNotes(input: RecordModelWorldNotesInput): Promise<RecordModelWorldNotesOutcome>;
  replaceTrailingAssistantMessages(chatId: string, replacement: AssistantRepliesReplacement): Promise<ChatSessionDto>;
  updateChatTitle(input: ChatTitleUpdate): Promise<ChatSummaryDto>;
}

export interface PromptPlanPort {
  loadChatPromptContext(session: ChatSessionDto): Promise<ChatPromptContext>;
  resolveChatGenerationSettings(
    settings: SettingsOverviewResponse,
    modelName: string | null,
    chatGenerationSettings: ChatSessionDto['generationSettings'],
  ): ResolvedChatGenerationSettings;
  resolveChatReplyGenerationPlan(input: ResolveChatReplyGenerationPlanInput): Promise<ChatReplyGenerationPlan>;
}

export interface RunningRuntimeTarget {
  baseUrl: string;
  model: string | null;
  visionProjectorPath: string | null;
}

export interface RuntimeEndpointSource {
  getRunningRuntimeEndpoint(): Promise<RunningRuntimeTarget | null>;
  getRuntimeOverview(): Promise<RuntimeOverviewResponse>;
}

export interface VisionSupportQuery {
  apiKey: string | null;
  apiKind: ProviderApiKind;
  baseUrl: string;
  model: string | null;
  provider: ProviderType;
}

export interface VisionSupportProbe {
  getVisionSupport(query: VisionSupportQuery): Promise<VisionSupport>;
}

export interface DraftGenerationDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly providers: ProviderEndpointResolver;
  readonly settings: GenerationSettingsSource;
}

export interface GenerationOptions {
  readonly signal?: AbortSignal;
}
