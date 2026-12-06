import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { ContextBudgetStatus } from '@immersion/contracts/generation';
import type {
  ContextTrimStrategy,
  ResponseLanguage,
  SamplerPresetSummary,
  SettingsOverviewResponse,
} from '@immersion/contracts/settings';
import { computePromptBudget, type PromptBudget, type PromptCharacterSnapshot } from '@immersion/domain/prompting';

import { assembleBasePrompt, type BasePromptAssemblyResult } from './assemble-base-prompt.js';
import { buildPromptInputSnapshot, type PromptTranscriptRole } from './prompt-input-snapshot.js';
import { countTokensHeuristic, type TokenCounter, type TokenCountMethod } from './token-counter.js';
import { buildWorldNotesSection } from './world-notes-section.js';

export type ChatReplyPromptRole = 'assistant' | 'system' | 'user';

export interface ChatReplyPromptMessage {
  content: string;
  images?: string[];
  role: ChatReplyPromptRole;
}

export interface ChatReplyPromptTokenEstimate {
  finalTotal: number;
  promptBudget: number;
  replyReservation: number;
  system: number;
  transcriptAfterTrim: number;
  transcriptBeforeTrim: number;
  worldNotes: number;
}

export interface ChatReplyPromptDiagnostics {
  budgetStatus: ContextBudgetStatus;
  promptSource: BasePromptAssemblyResult['source'];
  renderer: BasePromptAssemblyResult['diagnostics'];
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
  messageImages?: ReadonlyMap<string, string[]>;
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

function toPromptTranscriptRole(role: ChatSessionDto['messages'][number]['role']): PromptTranscriptRole {
  return role;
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

interface CountedPromptMessage {
  message: ChatReplyPromptMessage;
  tokens: number;
}

function sumTokens(messages: CountedPromptMessage[]) {
  return messages.reduce((total, counted) => total + counted.tokens, 0);
}

function toMessages(counted: CountedPromptMessage[]) {
  return counted.map((entry) => entry.message);
}

function trimFromStart(messages: CountedPromptMessage[], tokenBudget: number, pinnedTailCount: number) {
  const keptMessages: CountedPromptMessage[] = [];
  let remainingTokens = tokenBudget;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const counted = messages[index]!;

    if (keptMessages.length >= pinnedTailCount && counted.tokens > remainingTokens) {
      break;
    }

    keptMessages.push(counted);
    remainingTokens -= counted.tokens;
  }

  return keptMessages.reverse();
}

function trimFromMiddle(messages: CountedPromptMessage[], tokenBudget: number, pinnedTailCount: number) {
  if (messages.length <= pinnedTailCount) {
    return messages;
  }

  const keptIndexes = new Set<number>();
  const firstPinnedIndex = messages.length - pinnedTailCount;
  let remainingTokens = tokenBudget;

  for (let index = firstPinnedIndex; index < messages.length; index += 1) {
    keptIndexes.add(index);
    remainingTokens -= messages[index]!.tokens;
  }

  let leftIndex = 0;
  let rightIndex = firstPinnedIndex - 1;
  let takeLeft = true;

  while (leftIndex <= rightIndex) {
    const candidateIndex = takeLeft ? leftIndex : rightIndex;
    const candidate = messages[candidateIndex]!;

    if (candidate.tokens > remainingTokens) {
      break;
    }

    keptIndexes.add(candidateIndex);
    remainingTokens -= candidate.tokens;

    if (takeLeft) {
      leftIndex += 1;
    } else {
      rightIndex -= 1;
    }

    takeLeft = !takeLeft;
  }

  return messages.filter((_, index) => keptIndexes.has(index));
}

type BudgetedTokenEstimate = Omit<ChatReplyPromptTokenEstimate, 'worldNotes'>;

interface BudgetedTranscript {
  budgetStatus: ContextBudgetStatus;
  messages: ChatReplyPromptMessage[];
  tokenEstimate: BudgetedTokenEstimate;
  trimmedMessageCount: number;
}

function keepAll(
  countedMessages: CountedPromptMessage[],
  budgetStatus: ContextBudgetStatus,
  promptBudget: number,
  replyReservation: number,
): BudgetedTranscript {
  const systemTokens = sumTokens(countedMessages.filter((counted) => counted.message.role === 'system'));
  const transcriptTokens = sumTokens(countedMessages.filter((counted) => counted.message.role !== 'system'));

  return {
    budgetStatus,
    messages: toMessages(countedMessages),
    tokenEstimate: {
      finalTotal: systemTokens + transcriptTokens,
      promptBudget,
      replyReservation,
      system: systemTokens,
      transcriptAfterTrim: transcriptTokens,
      transcriptBeforeTrim: transcriptTokens,
    },
    trimmedMessageCount: 0,
  };
}

function keepFixedParts(
  countedMessages: CountedPromptMessage[],
  budgetStatus: ContextBudgetStatus,
  promptBudget: number,
  replyReservation: number,
  pinnedTailCount: number,
): BudgetedTranscript {
  const systemMessages = countedMessages.filter((counted) => counted.message.role === 'system');
  const transcriptMessages = countedMessages.filter((counted) => counted.message.role !== 'system');
  const pinnedTail = transcriptMessages.slice(-pinnedTailCount);
  const systemTokens = sumTokens(systemMessages);
  const pinnedTokens = sumTokens(pinnedTail);

  return {
    budgetStatus,
    messages: toMessages([...systemMessages, ...pinnedTail]),
    tokenEstimate: {
      finalTotal: systemTokens + pinnedTokens,
      promptBudget,
      replyReservation,
      system: systemTokens,
      transcriptAfterTrim: pinnedTokens,
      transcriptBeforeTrim: sumTokens(transcriptMessages),
    },
    trimmedMessageCount: transcriptMessages.length - pinnedTail.length,
  };
}

function trimTranscriptToContextBudget(
  countedMessages: CountedPromptMessage[],
  budget: PromptBudget,
  trimStrategy: ContextTrimStrategy,
  pinnedTailCount: number,
): BudgetedTranscript {
  if (budget.kind === 'unbounded') {
    return keepAll(countedMessages, 'unlimited', 0, 0);
  }

  if (budget.kind === 'reply-exceeds-context') {
    return keepFixedParts(countedMessages, 'reply-exceeds-context', 0, budget.maxTokens, pinnedTailCount);
  }

  const { promptBudget, replyReservation } = budget;
  const systemMessages = countedMessages.filter((counted) => counted.message.role === 'system');
  const transcriptMessages = countedMessages.filter((counted) => counted.message.role !== 'system');
  const systemTokens = sumTokens(systemMessages);
  const transcriptBeforeTrimTokens = sumTokens(transcriptMessages);
  const fixedTokens = systemTokens + sumTokens(transcriptMessages.slice(-pinnedTailCount));

  if (fixedTokens > promptBudget) {
    return keepFixedParts(countedMessages, 'system-exceeds-budget', promptBudget, replyReservation, pinnedTailCount);
  }

  if (systemTokens + transcriptBeforeTrimTokens <= promptBudget) {
    return keepAll(countedMessages, 'fits', promptBudget, replyReservation);
  }

  const transcriptBudget = Math.max(1, promptBudget - systemTokens);
  const trimmedTranscript =
    trimStrategy === 'trim_start'
      ? trimFromStart(transcriptMessages, transcriptBudget, pinnedTailCount)
      : trimFromMiddle(transcriptMessages, transcriptBudget, pinnedTailCount);
  const transcriptAfterTrimTokens = sumTokens(trimmedTranscript);
  const trimmedMessageCount = transcriptMessages.length - trimmedTranscript.length;

  return {
    budgetStatus: trimmedMessageCount > 0 ? 'trimmed' : 'fits',
    messages: toMessages([...systemMessages, ...trimmedTranscript]),
    tokenEstimate: {
      finalTotal: systemTokens + transcriptAfterTrimTokens,
      promptBudget,
      replyReservation,
      system: systemTokens,
      transcriptAfterTrim: transcriptAfterTrimTokens,
      transcriptBeforeTrim: transcriptBeforeTrimTokens,
    },
    trimmedMessageCount,
  };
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

interface UntrimmedChatReplyPrompt {
  basePrompt: BasePromptAssemblyResult;
  messageIds: ReadonlyMap<ChatReplyPromptMessage, string>;
  messages: ChatReplyPromptMessage[];
  systemPromptText: string | null;
  worldNotesSection: string | null;
}

function buildUntrimmedChatReplyPrompt(input: BuildChatReplyPromptInput): UntrimmedChatReplyPrompt {
  const activePreset = input.samplerPreset;
  const character = input.character ?? null;
  const shouldUseContextualPromptSettings = character !== null || isContextualChat(input.session);
  const defaultSystemPromptTemplate = resolveDefaultSystemPromptTemplate(shouldUseContextualPromptSettings, character);
  const snapshot = buildPromptInputSnapshot({
    ...(character ? { character } : {}),
    ...(input.characterScenarioContent ? { scenario: { content: input.characterScenarioContent, name: null } } : {}),
    chat: {
      customSystemPrompt: input.session.generationSettings.systemPrompt,
      id: input.session.chat.id,
      title: input.session.chat.title,
      transcript: input.session.messages.map((message) => ({
        content: message.content,
        id: message.id,
        role: toPromptTranscriptRole(message.role),
      })),
    },
    generation: {
      maxContextTokens: activePreset.maxContextLength,
      replyMaxTokens: activePreset.maxTokens,
      trimStrategy: activePreset.contextTrimStrategy,
    },
    settings: {
      defaultSystemPromptTemplate,
      responseLanguage: shouldUseContextualPromptSettings ? input.settings.profile.responseLanguage : 'none',
      systemPromptTemplate: shouldUseContextualPromptSettings
        ? input.settings.profile.systemPromptTemplate.trim() || null
        : null,
      thinkingEnabled: input.settings.profile.thinkingEnabled,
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
  const messages: ChatReplyPromptMessage[] = [];
  const messageIds = new Map<ChatReplyPromptMessage, string>();
  const systemPromptText = systemSections.length > 0 ? systemSections.join('\n\n') : null;
  const worldNotesSection = buildWorldNotesSection(input.session.worldNotes);
  const systemContent = [systemPromptText, worldNotesSection].filter((part): part is string => part !== null);

  if (systemContent.length > 0) {
    messages.push({
      role: 'system',
      content: systemContent.join('\n\n'),
    });
  }

  for (const message of input.session.messages) {
    const images = input.messageImages?.get(message.id) ?? [];

    if (message.content.trim().length === 0 && images.length === 0) {
      continue;
    }

    const promptMessage: ChatReplyPromptMessage = {
      role: message.role,
      content: message.content,
      ...(images.length > 0 ? { images } : {}),
    };
    messages.push(promptMessage);
    messageIds.set(promptMessage, message.id);
  }

  const trailingUserInstruction = input.trailingUserInstruction?.trim();

  if (trailingUserInstruction) {
    messages.push({
      role: 'user',
      content: trailingUserInstruction,
    });
  }

  return { basePrompt, messageIds, messages, systemPromptText, worldNotesSection };
}

function untrimmedTokenTexts(untrimmed: UntrimmedChatReplyPrompt): string[] {
  const texts = untrimmed.messages.map(promptMessageTokenText);

  return untrimmed.worldNotesSection === null ? texts : [...texts, untrimmed.worldNotesSection];
}

function toBudgetedBundle(
  input: BuildChatReplyPromptInput,
  untrimmed: UntrimmedChatReplyPrompt,
  counts: number[],
  tokenCountMethod: TokenCountMethod,
): ChatReplyPromptBundle {
  const fallbackCounts = countTokensHeuristic(untrimmedTokenTexts(untrimmed)).counts;
  const countedMessages = untrimmed.messages.map((message, index) => ({
    message,
    tokens: counts[index] ?? fallbackCounts[index] ?? 1,
  }));
  const pinnedTailCount = input.trailingUserInstruction?.trim() ? 2 : 1;
  const budget = computePromptBudget({
    maxContextLength: input.samplerPreset.maxContextLength,
    maxTokens: input.samplerPreset.maxTokens,
    serverContextSize: input.serverContextSize ?? null,
  });
  const budgetedPrompt = trimTranscriptToContextBudget(
    countedMessages,
    budget,
    input.samplerPreset.contextTrimStrategy,
    pinnedTailCount,
  );
  const keptMessages = new Set(budgetedPrompt.messages);
  const trimmedMessageIds = untrimmed.messages.flatMap((message) => {
    const id = untrimmed.messageIds.get(message);
    return id !== undefined && !keptMessages.has(message) ? [id] : [];
  });
  const worldNotesIndex = untrimmed.messages.length;
  const worldNotesTokens =
    untrimmed.worldNotesSection === null ? 0 : (counts[worldNotesIndex] ?? fallbackCounts[worldNotesIndex] ?? 1);

  return {
    diagnostics: {
      budgetStatus: budgetedPrompt.budgetStatus,
      promptSource: untrimmed.basePrompt.source,
      renderer: untrimmed.basePrompt.diagnostics,
      systemPromptText: untrimmed.systemPromptText,
      tokenCountMethod,
      tokenEstimate: { ...budgetedPrompt.tokenEstimate, worldNotes: worldNotesTokens },
      trimmedMessageCount: budgetedPrompt.trimmedMessageCount,
      trimmedMessageIds,
    },
    messages: budgetedPrompt.messages,
  };
}

export function buildChatReplyPromptBundle(input: BuildChatReplyPromptInput): ChatReplyPromptBundle {
  const untrimmed = buildUntrimmedChatReplyPrompt(input);
  const { counts, method } = countTokensHeuristic(untrimmedTokenTexts(untrimmed));

  return toBudgetedBundle(input, untrimmed, counts, method);
}

export async function buildChatReplyPromptBundleWithTokenCounter(
  input: BuildChatReplyPromptInput,
  tokenCounter: TokenCounter,
): Promise<ChatReplyPromptBundle> {
  const untrimmed = buildUntrimmedChatReplyPrompt(input);
  const { counts, method } = await tokenCounter.countTokens(untrimmedTokenTexts(untrimmed));

  return toBudgetedBundle(input, untrimmed, counts, method);
}

export function buildChatReplyPrompt(input: BuildChatReplyPromptInput): ChatReplyPromptMessage[] {
  return buildChatReplyPromptBundle(input).messages;
}
