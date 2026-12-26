import type { ChatMessageRole, ChatSessionDto } from '@immersion/contracts/chats';
import type { TokenCountMethod } from '@immersion/contracts/generation';
import type { SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';
import {
  type AssembledSystemPrompt,
  assembleSystemPrompt,
  type ContextBudgetEstimate,
  type ContextBudgetSettings,
  type ContextBudgetStatus,
  type PromptPartKind,
  type PromptSubject,
  planContextBudget,
} from '@immersion/domain/prompting';

import {
  type CountablePrompt,
  countPromptTokens,
  estimatePromptTokens,
  type PromptTokenCounts,
} from './count-prompt-tokens.js';
import { estimateImageTokens } from './image-token-estimate.js';
import type { TokenCounter, TokenCountOptions } from './token-counter.js';
import { buildWorldNotesSection } from './world-notes-section.js';

export type ChatReplyPromptRole = ChatMessageRole;

export interface ChatReplyPromptMessage {
  attachmentIds?: string[];
  content: string;
  role: ChatReplyPromptRole;
}

export interface ChatReplyPromptTokenEstimate extends ContextBudgetEstimate {
  worldNotes: number;
}

export interface ChatReplyPromptDiagnostics {
  budgetStatus: ContextBudgetStatus;
  imageTokens: number;
  promptSource: AssembledSystemPrompt['source'];
  renderer: AssembledSystemPrompt['diagnostics'];
  systemMessageIncluded: boolean;
  systemPromptText: string | null;
  tokenCountMethod: TokenCountMethod;
  tokenEstimate: ChatReplyPromptTokenEstimate;
  trimmedMessageCount: number;
  trimmedMessageIds: string[];
}

export interface ChatReplyPromptBundle {
  diagnostics: ChatReplyPromptDiagnostics;
  messages: ChatReplyPromptMessage[];
}

export interface BuildChatReplyPromptInput {
  lorebookSections?: string[];
  samplerPreset: SamplerPresetSummary;
  serverContextSize?: number | null;
  session: ChatSessionDto;
  settings: SettingsOverviewResponse;
  subject?: PromptSubject;
  trailingUserInstruction?: string | null;
}

export function promptMessageTokenText(message: ChatReplyPromptMessage): string {
  return `${message.role}\n${message.content}`;
}

interface ChatReplyPromptPart {
  kind: PromptPartKind;
  message: ChatReplyPromptMessage;
  messageId: string | null;
}

interface UntrimmedChatReplyPrompt {
  parts: ChatReplyPromptPart[];
  systemMessageIncluded: boolean;
  systemPrompt: AssembledSystemPrompt;
  worldNotesSection: string | null;
}

function buildUntrimmedChatReplyPrompt(input: BuildChatReplyPromptInput): UntrimmedChatReplyPrompt {
  const systemPrompt = assembleSystemPrompt({
    additionalInstructions: input.session.generationSettings.additionalInstructions,
    chatSystemPrompt: input.session.generationSettings.systemPrompt,
    lorebookSections: input.lorebookSections ?? [],
    profile: input.settings.profile,
    subject: input.subject ?? { mode: 'plain' },
    userName: input.session.userName,
  });
  const parts: ChatReplyPromptPart[] = [];
  const worldNotesSection = buildWorldNotesSection(input.session.worldNotes);
  const systemContent = [systemPrompt.text, worldNotesSection].filter((part): part is string => part !== null);
  const systemMessageIncluded = systemContent.length > 0;

  if (systemMessageIncluded) {
    parts.push({
      kind: 'system',
      message: { role: 'system', content: systemContent.join('\n\n') },
      messageId: null,
    });
  }

  for (const message of input.session.messages) {
    const attachmentIds = message.attachments.map(({ id }) => id);

    if (message.content.trim().length === 0 && attachmentIds.length === 0) {
      continue;
    }

    parts.push({
      kind: 'transcript',
      message: {
        role: message.role,
        content: message.content,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      },
      messageId: message.id,
    });
  }

  const trailingUserInstruction = input.trailingUserInstruction?.trim();

  if (trailingUserInstruction) {
    parts.push({
      kind: 'instruction',
      message: { role: 'user', content: trailingUserInstruction },
      messageId: null,
    });
  }

  return { parts, systemMessageIncluded, systemPrompt, worldNotesSection };
}

function partImageTokens({ message }: ChatReplyPromptPart): number {
  return estimateImageTokens(message.attachmentIds?.length ?? 0);
}

function sumImageTokens(parts: readonly ChatReplyPromptPart[]): number {
  return parts.reduce((total, part) => total + partImageTokens(part), 0);
}

function toCountablePrompt({ parts, worldNotesSection }: UntrimmedChatReplyPrompt): CountablePrompt {
  return {
    parts: parts.map((part) => ({
      imageTokens: partImageTokens(part),
      kind: part.kind,
      text: promptMessageTokenText(part.message),
    })),
    worldNotesSection,
  };
}

function budgetSettingsOf({ samplerPreset, serverContextSize }: BuildChatReplyPromptInput): ContextBudgetSettings {
  return {
    contextTrimStrategy: samplerPreset.contextTrimStrategy,
    maxContextLength: samplerPreset.maxContextLength,
    maxTokens: samplerPreset.maxTokens,
    serverContextSize: serverContextSize ?? null,
  };
}

function toBudgetedBundle(
  untrimmed: UntrimmedChatReplyPrompt,
  budgetSettings: ContextBudgetSettings,
  { method, partTokens, worldNotesTokens }: PromptTokenCounts,
): ChatReplyPromptBundle {
  const plan = planContextBudget(
    untrimmed.parts.map(({ kind }, index) => ({ kind, tokens: partTokens[index] ?? 1 })),
    budgetSettings,
  );
  const keptIndexes = new Set(plan.keptIndexes);
  const keptParts = untrimmed.parts.filter((_, index) => keptIndexes.has(index));
  const trimmedParts = untrimmed.parts.filter((_, index) => !keptIndexes.has(index));

  return {
    diagnostics: {
      budgetStatus: plan.status,
      imageTokens: sumImageTokens(keptParts),
      promptSource: untrimmed.systemPrompt.source,
      renderer: untrimmed.systemPrompt.diagnostics,
      systemMessageIncluded: untrimmed.systemMessageIncluded,
      systemPromptText: untrimmed.systemPrompt.text,
      tokenCountMethod: sumImageTokens(untrimmed.parts) > 0 ? 'approximate' : method,
      tokenEstimate: { ...plan.estimate, worldNotes: worldNotesTokens },
      trimmedMessageCount: trimmedParts.length,
      trimmedMessageIds: trimmedParts.flatMap(({ messageId }) => messageId ?? []),
    },
    messages: keptParts.map((part) => part.message),
  };
}

export function buildChatReplyPromptBundle(input: BuildChatReplyPromptInput): ChatReplyPromptBundle {
  const untrimmed = buildUntrimmedChatReplyPrompt(input);

  return toBudgetedBundle(untrimmed, budgetSettingsOf(input), estimatePromptTokens(toCountablePrompt(untrimmed)));
}

export async function buildChatReplyPromptBundleWithTokenCounter(
  input: BuildChatReplyPromptInput,
  tokenCounter: TokenCounter,
  options: TokenCountOptions = {},
): Promise<ChatReplyPromptBundle> {
  const untrimmed = buildUntrimmedChatReplyPrompt(input);
  const budgetSettings = budgetSettingsOf(input);
  const counts = await countPromptTokens(toCountablePrompt(untrimmed), budgetSettings, tokenCounter, options);

  return toBudgetedBundle(untrimmed, budgetSettings, counts);
}

export function buildChatReplyPrompt(input: BuildChatReplyPromptInput): ChatReplyPromptMessage[] {
  return buildChatReplyPromptBundle(input).messages;
}
