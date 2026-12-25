import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import { TAG_LIST_MAX_COUNT, TAG_MAX_LENGTH } from '@immersion/contracts/fields';
import type { ResponseLanguage } from '@immersion/contracts/settings';

import { resolveChatGenerationSettings } from '../../prompting/index.js';
import type { ChatCompletionEndpoint, ChatCompletionSamplingOptions } from './chat-completion-client.js';
import { cutDraftText } from './cut-draft-text.js';
import type { DraftGenerationDependencies } from './generation-ports.js';
import { replacePlayerName } from './replace-player-name.js';

export type DraftPromptLanguage = 'en' | 'ru';

export interface DraftGenerationContext {
  endpoint: ChatCompletionEndpoint;
  language: DraftPromptLanguage;
  languageSentence: string;
  sampling: ChatCompletionSamplingOptions;
  userName: string;
  userPersona: string;
}

const NO_CHAT_GENERATION_SETTINGS: ChatGenerationSettingsDto = {
  additionalInstructions: null,
  samplerPresetId: null,
  sampling: {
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
  },
  systemPrompt: null,
  systemPromptOrigin: null,
};

const DRAFT_PROMPT_LANGUAGES: Record<ResponseLanguage, DraftPromptLanguage> = {
  en: 'en',
  none: 'ru',
  ru: 'ru',
};

const DRAFT_LANGUAGE_SENTENCES: Record<ResponseLanguage, string> = {
  en: 'Write in English.',
  none: 'Пиши на том же языке, что и исходная концепция.',
  ru: 'Пиши на русском.',
};

interface PlayerPromptTexts {
  readonly unknownPlayerGenderHint: string;
  genderHint(userName: string): string;
  personaLine(userPersona: string): string;
  playerBlock(userName: string, personaLine: string): string;
}

const PLAYER_PROMPT_TEXTS: Record<DraftPromptLanguage, PlayerPromptTexts> = {
  en: {
    genderHint: (userName) => `Determine {{user}}'s grammatical gender from the player name "${userName}". `,
    personaLine: (userPersona) => `\n- Persona: ${userPersona}`,
    playerBlock: (userName, personaLine) =>
      `\n\nPlayer info (for determining {{user}}'s grammatical gender — but still write {{user}} in output, not the name):
- Name: ${userName || 'N/A'}${personaLine}`,
    unknownPlayerGenderHint: 'Default to masculine grammatical gender for {{user}}. ',
  },
  ru: {
    genderHint: (userName) => `Определи грамматический род {{user}} по имени игрока "${userName}". `,
    personaLine: (userPersona) => `\n- Персона: ${userPersona}`,
    playerBlock: (userName, personaLine) =>
      `\n\nИнформация об игроке (для определения грамматического рода {{user}} — но пиши {{user}} в тексте, не имя):
- Имя: ${userName || 'Н/Д'}${personaLine}`,
    unknownPlayerGenderHint: 'По умолчанию используй мужской грамматический род для {{user}}. ',
  },
};

export async function resolveDraftGenerationContext(
  dependencies: Pick<DraftGenerationDependencies, 'providers' | 'settings'>,
): Promise<DraftGenerationContext> {
  const endpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const settings = dependencies.settings.getSettingsOverview();
  const resolved = resolveChatGenerationSettings(settings, endpoint.model, NO_CHAT_GENERATION_SETTINGS);

  return {
    endpoint,
    language: DRAFT_PROMPT_LANGUAGES[settings.profile.responseLanguage],
    languageSentence: DRAFT_LANGUAGE_SENTENCES[settings.profile.responseLanguage],
    sampling: {
      minP: resolved.sampling.minP,
      presencePenalty: resolved.sampling.presencePenalty,
      repeatPenalty: resolved.sampling.repeatPenalty,
      repeatPenaltyRange: resolved.sampling.repeatPenaltyRange,
      temperature: resolved.sampling.temperature,
      topK: resolved.sampling.topK,
      topP: resolved.sampling.topP,
    },
    userName: settings.profile.userName,
    userPersona: settings.profile.userPersona,
  };
}

export function buildGenderHint(context: DraftGenerationContext): string {
  const texts = PLAYER_PROMPT_TEXTS[context.language];
  const userName = context.userName.trim();

  return userName ? texts.genderHint(userName) : texts.unknownPlayerGenderHint;
}

export function buildPlayerContextBlock(context: DraftGenerationContext): string {
  const texts = PLAYER_PROMPT_TEXTS[context.language];
  const userName = context.userName.trim();
  const userPersona = context.userPersona.trim();

  if (!userName && !userPersona) {
    return '';
  }

  return texts.playerBlock(userName, userPersona ? texts.personaLine(userPersona) : '');
}

export function normalizeDraftText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }

  return cutDraftText(value.trim(), maxLength);
}

export function normalizeDraftSceneText(value: unknown, userName: string, maxLength: number): string {
  return typeof value === 'string' ? normalizeDraftText(replacePlayerName(value, userName), maxLength) : '';
}

export function normalizeDraftTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const tags: string[] = [];

  for (const item of value) {
    const tag = normalizeDraftText(item, TAG_MAX_LENGTH);

    if (tag.length > 0 && !tags.includes(tag)) {
      tags.push(tag);
    }

    if (tags.length >= TAG_LIST_MAX_COUNT) {
      break;
    }
  }

  return tags;
}
