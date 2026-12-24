import { CHARACTER_FIELD_MAX_LENGTH } from '@immersion/contracts/fields';
import {
  type CharacterDraftFieldName,
  CharacterDraftFieldNameSchema,
  type CharacterDraftFields,
  type GenerateCharacterDraftCommand,
  type GenerateCharacterDraftResponse,
  GenerateCharacterDraftResponseSchema,
} from '@immersion/contracts/generation';

import { completeJsonDraft, type JsonDraftCompletionSpec, requireDraftText } from './draft-completion.js';
import { type DraftPromptLanguage, normalizeDraftTags, normalizeDraftText } from './draft-generation-support.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';

const CHARACTER_FIELD_LABELS: Record<CharacterDraftFieldName, Record<DraftPromptLanguage, string>> = {
  description: { en: 'Description', ru: 'Описание' },
  exampleDialogue: { en: 'Example dialogue', ru: 'Пример диалога' },
  firstMessage: { en: 'First message', ru: 'Первое сообщение' },
  name: { en: 'Name', ru: 'Имя' },
  personality: { en: 'Personality', ru: 'Характер' },
  scenario: { en: 'Scenario', ru: 'Сценарий' },
};

const PROVIDED_FIELDS_HEADINGS: Record<DraftPromptLanguage, string> = {
  en: 'Already filled fields (keep the draft consistent with them, do not contradict them):',
  ru: 'Уже заполненные поля (сохрани их смысл и согласованность, не противоречь им):',
};

function readProvidedFields(fields: CharacterDraftFields = {}): Array<[CharacterDraftFieldName, string]> {
  return CharacterDraftFieldNameSchema.options.flatMap((field): Array<[CharacterDraftFieldName, string]> => {
    const value = fields[field];

    return value !== undefined && value.trim().length > 0 ? [[field, value]] : [];
  });
}

function buildProvidedFieldsBlock(fields: CharacterDraftFields | undefined, language: DraftPromptLanguage): string {
  const lines = readProvidedFields(fields).map(
    ([field, value]) => `- ${CHARACTER_FIELD_LABELS[field][language]}: ${value.trim()}`,
  );

  return lines.length > 0 ? `\n\n${PROVIDED_FIELDS_HEADINGS[language]}\n${lines.join('\n')}\n` : '';
}

const CHARACTER_DRAFT: JsonDraftCompletionSpec<GenerateCharacterDraftCommand> = {
  expectedOutput: 'черновика персонажа',
  maxTokens: 2048,
  prompts: {
    en: {
      systemInstruction:
        'You are a character card writer for a roleplay chat app. Return ONLY valid JSON, no other text.',
      userPrompt: (
        command,
        context,
      ) => `Character concept: ${command.concept}${buildProvidedFieldsBlock(command.fields, context.language)}

Return a JSON object with these exact fields:
{
  "name": "Character's full name",
  "description": "Physical appearance + role/status. Keep it concise and factual, like a reference card — NOT a literary text. Include: hair, eyes, height, build, notable physical features, typical clothing/style, social role or occupation (e.g. schoolgirl, waitress, detective). 1-2 short paragraphs max.",
  "personality": "Key personality traits, speech patterns, quirks, habits. Write as a compact list or 1-2 short paragraphs.",
  "scenario": "Default roleplay situation: where the scene takes place and what brought {{user}} and {{char}} together. 1-2 short paragraphs, use the literal placeholders {{user}} and {{char}}.",
  "firstMessage": "Opening message from the character's perspective: actions in *asterisks*, optionally speech. Set the scene and invite interaction. Use {{user}} and {{char}} as literal placeholders.",
  "exampleDialogue": "<START>\\n{{user}}: example message\\n{{char}}: example response\\n<START>\\n{{user}}: another example\\n{{char}}: another response",
  "tags": ["tag1", "tag2", "tag3"]
}

IMPORTANT: "description" is NOT a backstory or biography. It is a physical/visual reference card. Do NOT include history, motivations, or narrative prose.
${context.languageSentence} Be specific but brief.`,
    },
    ru: {
      systemInstruction:
        'Ты составляешь карточки персонажей для ролевого чат-приложения. Возвращай ТОЛЬКО валидный JSON, без другого текста.',
      userPrompt: (
        command,
        context,
      ) => `Концепция персонажа: ${command.concept}${buildProvidedFieldsBlock(command.fields, context.language)}

Верни JSON-объект с такими полями:
{
  "name": "Полное имя персонажа",
  "description": "Внешность + статус/роль. Кратко и по существу, как справочная карточка — НЕ литературный текст. Укажи: волосы, глаза, рост, телосложение, заметные физические особенности, типичная одежда/стиль, социальная роль или занятие (например: школьница, официантка, детектив). Максимум 1-2 коротких абзаца.",
  "personality": "Ключевые черты характера, манера речи, привычки, особенности. Компактный список или 1-2 коротких абзаца.",
  "scenario": "Ситуация по умолчанию для ролевой сцены: где происходит действие и что свело {{user}} и {{char}}. 1-2 коротких абзаца, используй буквальные плейсхолдеры {{user}} и {{char}}.",
  "firstMessage": "Вступительное сообщение от лица персонажа: действия в *звёздочках*, при желании речь. Задай сцену и пригласи к взаимодействию. Используй {{user}} и {{char}} как буквальные плейсхолдеры.",
  "exampleDialogue": "<START>\\n{{user}}: пример сообщения\\n{{char}}: пример ответа\\n<START>\\n{{user}}: ещё пример\\n{{char}}: ещё ответ",
  "tags": ["тег1", "тег2", "тег3"]
}

ВАЖНО: "description" — это НЕ биография и НЕ предыстория. Это визуальная справочная карточка. НЕ включай историю, мотивации или художественную прозу.
${context.languageSentence} Конкретно и кратко.`,
    },
  },
};

function normalizeCharacterDraft(
  record: Record<string, unknown>,
  fields: CharacterDraftFields | undefined,
): GenerateCharacterDraftResponse {
  const draft = {
    description: normalizeDraftText(record.description, CHARACTER_FIELD_MAX_LENGTH.description),
    exampleDialogue: normalizeDraftText(
      record.exampleDialogue ?? record.mes_example,
      CHARACTER_FIELD_MAX_LENGTH.exampleDialogue,
    ),
    firstMessage: normalizeDraftText(record.firstMessage ?? record.first_mes, CHARACTER_FIELD_MAX_LENGTH.firstMessage),
    name: normalizeDraftText(record.name, CHARACTER_FIELD_MAX_LENGTH.name),
    personality: normalizeDraftText(record.personality, CHARACTER_FIELD_MAX_LENGTH.personality),
    scenario: normalizeDraftText(record.scenario, CHARACTER_FIELD_MAX_LENGTH.scenario),
    tags: normalizeDraftTags(record.tags),
  };

  for (const [field, value] of readProvidedFields(fields)) {
    draft[field] = value;
  }

  return GenerateCharacterDraftResponseSchema.parse({
    ...draft,
    name: requireDraftText(draft.name, 'черновик персонажа без имени'),
  });
}

export async function generateCharacterDraft(
  command: GenerateCharacterDraftCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateCharacterDraftResponse> {
  const { record } = await completeJsonDraft(CHARACTER_DRAFT, command, dependencies, options);

  return normalizeCharacterDraft(record, command.fields);
}
