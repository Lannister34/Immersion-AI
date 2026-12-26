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
  type TriggeredLorebook,
} from '@immersion/domain/prompting';

import { type CountablePrompt, countPromptTokens, type PromptTokenCounts } from './count-prompt-tokens.js';
import { fitLorebooksToBudget } from './fit-lorebooks-to-budget.js';
import { estimateImageTokens } from './image-token-estimate.js';
import { heuristicTokenCounter, type TokenCounter, type TokenCountOptions } from './token-counter.js';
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
  droppedLorebookEntryCount: number;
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
  samplerPreset: SamplerPresetSummary;
  serverContextSize?: number | null;
  session: ChatSessionDto;
  settings: SettingsOverviewResponse;
  subject: PromptSubject;
  trailingUserInstruction?: string | null;
  triggeredLorebooks?: readonly TriggeredLorebook[];
}

export function promptMessageTokenText(message: ChatReplyPromptMessage): string {
  return `${message.role}\n${message.content}`;
}

interface ChatReplyPromptPart {
  kind: PromptPartKind;
  message: ChatReplyPromptMessage;
  messageId: string | null;
}

interface ChatReplySystemMessage {
  content: string;
  systemPrompt: AssembledSystemPrompt;
  worldNotesSection: string | null;
}

interface UntrimmedChatReplyPrompt extends Omit<ChatReplySystemMessage, 'content'> {
  parts: ChatReplyPromptPart[];
  systemMessageIncluded: boolean;
}

function toSystemPromptMessage(content: string): ChatReplyPromptMessage {
  return { role: 'system', content };
}

function buildSystemMessage(
  input: BuildChatReplyPromptInput,
  lorebooks: readonly TriggeredLorebook[],
): ChatReplySystemMessage {
  const systemPrompt = assembleSystemPrompt({
    additionalInstructions: input.session.generationSettings.additionalInstructions,
    chatSystemPrompt: input.session.generationSettings.systemPrompt,
    lorebooks,
    profile: input.settings.profile,
    subject: input.subject,
    userName: input.session.userName,
  });
  const worldNotesSection = buildWorldNotesSection(input.session.worldNotes);
  const sections = [systemPrompt.text, worldNotesSection].filter((part): part is string => part !== null);

  return { content: sections.join('\n\n'), systemPrompt, worldNotesSection };
}

function buildUntrimmedChatReplyPrompt(
  input: BuildChatReplyPromptInput,
  lorebooks: readonly TriggeredLorebook[],
): UntrimmedChatReplyPrompt {
  const { content, systemPrompt, worldNotesSection } = buildSystemMessage(input, lorebooks);
  const parts: ChatReplyPromptPart[] = [];
  const systemMessageIncluded = content.length > 0;

  if (systemMessageIncluded) {
    parts.push({
      kind: 'system',
      message: toSystemPromptMessage(content),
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

interface CountedChatReplyPrompt {
  counts: PromptTokenCounts;
  untrimmed: UntrimmedChatReplyPrompt;
}

function toBudgetedBundle(
  { counts: { method, partTokens, worldNotesTokens }, untrimmed }: CountedChatReplyPrompt,
  budgetSettings: ContextBudgetSettings,
  droppedLorebookEntryCount = 0,
): ChatReplyPromptBundle {
  const plan = planContextBudget(
    untrimmed.parts.map(({ kind }, index) => ({ kind, tokens: partTokens[index] ?? 1 })),
    budgetSettings,
    droppedLorebookEntryCount,
  );
  const keptIndexes = new Set(plan.keptIndexes);
  const keptParts = untrimmed.parts.filter((_, index) => keptIndexes.has(index));
  const trimmedParts = untrimmed.parts.filter((_, index) => !keptIndexes.has(index));

  return {
    diagnostics: {
      budgetStatus: plan.status,
      droppedLorebookEntryCount,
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

export async function buildChatReplyPromptBundleWithTokenCounter(
  input: BuildChatReplyPromptInput,
  tokenCounter: TokenCounter,
  options: TokenCountOptions = {},
): Promise<ChatReplyPromptBundle> {
  const budgetSettings = budgetSettingsOf(input);
  const countWith = async (
    lorebooks: readonly TriggeredLorebook[],
    counter: TokenCounter,
  ): Promise<CountedChatReplyPrompt> => {
    const untrimmed = buildUntrimmedChatReplyPrompt(input, lorebooks);

    return {
      counts: await countPromptTokens(toCountablePrompt(untrimmed), budgetSettings, counter, options),
      untrimmed,
    };
  };

  const lorebooks = input.triggeredLorebooks ?? [];
  const complete = await countWith(lorebooks, tokenCounter);
  const completeBundle = toBudgetedBundle(complete, budgetSettings);
  const { budgetStatus, tokenEstimate } = completeBundle.diagnostics;
  const { lorebookEntryCount } = complete.untrimmed.systemPrompt;

  if (budgetStatus !== 'system-exceeds-budget' || lorebookEntryCount === 0) {
    return completeBundle;
  }

  const isExact = complete.counts.method === 'exact';
  const counter = isExact ? tokenCounter : heuristicTokenCounter;
  const fit = await fitLorebooksToBudget(
    {
      lorebooks,
      systemBudget: tokenEstimate.promptBudget - tokenEstimate.transcriptAfterTrim,
      systemTextOf: (kept) => promptMessageTokenText(toSystemPromptMessage(buildSystemMessage(input, kept).content)),
    },
    counter,
    options,
  );
  const fitted = await countWith(fit.lorebooks, counter);

  if (isExact && !(fit.isExact && fitted.counts.method === 'exact')) {
    return buildChatReplyPromptBundleWithTokenCounter(input, heuristicTokenCounter, options);
  }

  return toBudgetedBundle(
    fitted,
    budgetSettings,
    lorebookEntryCount - fitted.untrimmed.systemPrompt.lorebookEntryCount,
  );
}
