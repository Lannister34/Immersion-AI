import type { ChatMessageRole, ChatSessionDto } from '@immersion/contracts/chats';
import type { TokenCountMethod } from '@immersion/contracts/generation';
import type { ResponseLanguage, SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';
import {
  assembleBasePrompt,
  type BasePromptAssemblyResult,
  buildPromptInputSnapshot,
  type ContextBudgetEstimate,
  type ContextBudgetSettings,
  type ContextBudgetStatus,
  type PromptCharacterSnapshot,
  type PromptPartKind,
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
  promptSource: BasePromptAssemblyResult['source'];
  renderer: BasePromptAssemblyResult['diagnostics'];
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
  character?: PromptCharacterSnapshot | null;
  characterScenarioContent?: string | null;
  lorebookSections?: string[];
  samplerPreset: SamplerPresetSummary;
  serverContextSize?: number | null;
  session: ChatSessionDto;
  settings: SettingsOverviewResponse;
  trailingUserInstruction?: string | null;
}

const DEFAULT_SYSTEM_PROMPT_TEMPLATE =
  'You are a helpful local assistant. Answer the user directly and keep the conversation coherent.';
const CHARACTER_SYSTEM_PROMPT_TEMPLATE = [
  'You are {{character.name}}, a character in an immersive role-play with {{user.name}}.',
  '{{character.description}}',
  '{{character.personality}}',
  '{{scenario.content}}',
  '{{user.persona}}',
  '{{#if character.exampleDialogue}}Example dialogue:\n{{character.exampleDialogue}}{{/if}}',
  'Stay fully in character as {{character.name}}. Reply in first person, in the same language as the user, and never refer to yourself as an AI or assistant.',
].join('\n\n');
const EMPTY_SYSTEM_PROMPT_TEMPLATE = '';

function isContextualChat(session: ChatSessionDto) {
  return session.characterName !== null || session.chat.characterName !== null;
}

function getLanguageInstruction(responseLanguage: ResponseLanguage) {
  if (responseLanguage === 'ru') {
    return 'Answer in Russian unless the user explicitly asks for another language.';
  }

  if (responseLanguage === 'en') {
    return 'Answer in English unless the user explicitly asks for another language.';
  }

  return null;
}

export function promptMessageTokenText(message: ChatReplyPromptMessage): string {
  return `${message.role}\n${message.content}`;
}

function resolveDefaultSystemPromptTemplate(
  shouldUseContextualPromptSettings: boolean,
  character: PromptCharacterSnapshot | null,
): string {
  if (!shouldUseContextualPromptSettings) {
    return EMPTY_SYSTEM_PROMPT_TEMPLATE;
  }

  return character !== null ? CHARACTER_SYSTEM_PROMPT_TEMPLATE : DEFAULT_SYSTEM_PROMPT_TEMPLATE;
}

interface ChatReplyPromptPart {
  kind: PromptPartKind;
  message: ChatReplyPromptMessage;
  messageId: string | null;
}

interface UntrimmedChatReplyPrompt {
  basePrompt: BasePromptAssemblyResult;
  parts: ChatReplyPromptPart[];
  systemMessageIncluded: boolean;
  systemPromptText: string | null;
  worldNotesSection: string | null;
}

function buildUntrimmedChatReplyPrompt(input: BuildChatReplyPromptInput): UntrimmedChatReplyPrompt {
  const character = input.character ?? null;
  const shouldUseContextualPromptSettings = character !== null || isContextualChat(input.session);
  const defaultSystemPromptTemplate = resolveDefaultSystemPromptTemplate(shouldUseContextualPromptSettings, character);
  const snapshot = buildPromptInputSnapshot({
    ...(character ? { character } : {}),
    ...(input.characterScenarioContent ? { scenario: { content: input.characterScenarioContent } } : {}),
    chatSystemPrompt: input.session.generationSettings.systemPrompt,
    settings: {
      defaultSystemPromptTemplate,
      systemPromptTemplate: shouldUseContextualPromptSettings
        ? input.settings.profile.systemPromptTemplate.trim() || null
        : null,
    },
    user: {
      name: input.session.userName,
      persona: shouldUseContextualPromptSettings ? input.settings.profile.userPersona : null,
    },
  });
  const basePrompt = assembleBasePrompt(snapshot);
  const languageInstruction = shouldUseContextualPromptSettings
    ? getLanguageInstruction(input.settings.profile.responseLanguage)
    : null;
  const lorebookContext = (input.lorebookSections ?? [])
    .map((section) => section.trim())
    .filter((section) => section.length > 0)
    .join('\n\n');
  const isManualSystemPrompt = basePrompt.source.kind === 'chat-override';
  const systemSections = (
    isManualSystemPrompt
      ? [basePrompt.prompt]
      : [
          lorebookContext.length > 0 ? `World context:\n${lorebookContext}` : null,
          basePrompt.prompt,
          languageInstruction,
          input.session.generationSettings.additionalInstructions,
        ]
  ).filter((section): section is string => section !== null && section.trim().length > 0);
  const parts: ChatReplyPromptPart[] = [];
  const systemPromptText = systemSections.length > 0 ? systemSections.join('\n\n') : null;
  const worldNotesSection = buildWorldNotesSection(input.session.worldNotes);
  const systemContent = [systemPromptText, worldNotesSection].filter((part): part is string => part !== null);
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

  return { basePrompt, parts, systemMessageIncluded, systemPromptText, worldNotesSection };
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
      promptSource: untrimmed.basePrompt.source,
      renderer: untrimmed.basePrompt.diagnostics,
      systemMessageIncluded: untrimmed.systemMessageIncluded,
      systemPromptText: untrimmed.systemPromptText,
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
