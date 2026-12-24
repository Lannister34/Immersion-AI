import { CHARACTER_FIELD_MAX_LENGTH } from '@immersion/contracts/fields';
import {
  type CharacterDraftFieldName,
  type GenerateCharacterFieldCommand,
  type GenerateCharacterFieldResponse,
  GenerateCharacterFieldResponseSchema,
} from '@immersion/contracts/generation';

import { completeDraftText, type DraftCompletionSpec, requireDraftText } from './draft-completion.js';
import { type DraftPromptLanguage, normalizeDraftText } from './draft-generation-support.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';

const REGENERATION_MIN_TEMPERATURE = 1.1;
const PREVIOUS_VALUE_EXCERPT_LENGTH = 2_000;

const FIELD_INSTRUCTIONS: Record<CharacterDraftFieldName, Record<DraftPromptLanguage, string>> = {
  description: {
    en: 'Write a concise physical/visual reference: hair, eyes, height, build, notable features, typical clothing, social role/occupation. 1-2 short paragraphs. Do NOT include backstory, history, or narrative prose.',
    ru: 'Напиши краткую визуальную справку: волосы, глаза, рост, телосложение, заметные особенности, типичная одежда, социальная роль/занятие. 1-2 коротких абзаца. НЕ включай предысторию или художественную прозу.',
  },
  exampleDialogue: {
    en: 'Write 2 example dialogue exchanges in this format:\n<START>\\n{{user}}: example message\\n{{char}}: example response\\n<START>\\n{{user}}: another example\\n{{char}}: another response',
    ru: 'Напиши 2 примера диалогов в таком формате:\n<START>\\n{{user}}: пример сообщения\\n{{char}}: пример ответа\\n<START>\\n{{user}}: ещё пример\\n{{char}}: ещё ответ',
  },
  firstMessage: {
    en: "Write the character's opening roleplay message: actions in *asterisks*, optionally speech. Set the scene and invite interaction. Use {{user}} and {{char}} as literal placeholders.",
    ru: 'Напиши вступительное ролевое сообщение от лица персонажа: действия в *звёздочках*, при желании речь. Задай сцену и пригласи к взаимодействию. Используй {{user}} и {{char}} как буквальные плейсхолдеры.',
  },
  name: {
    en: 'Generate a fitting full name for this character.',
    ru: 'Придумай подходящее полное имя для этого персонажа.',
  },
  personality: {
    en: 'Describe key personality traits, speech style, quirks, and habits.',
    ru: 'Опиши ключевые черты характера, манеру речи, привычки и особенности.',
  },
  scenario: {
    en: 'Describe the default roleplay situation: where the scene takes place and what brought {{user}} and {{char}} together. 1-2 short paragraphs, use the literal placeholders {{user}} and {{char}}.',
    ru: 'Опиши ситуацию по умолчанию для ролевой сцены: где происходит действие и что свело {{user}} и {{char}}. 1-2 коротких абзаца, используй буквальные плейсхолдеры {{user}} и {{char}}.',
  },
};

type FieldText = (field: CharacterDraftFieldName) => string;

const FIRST_VERSION_TASKS: Record<DraftPromptLanguage, FieldText> = {
  en: (field) => `Generate the "${field}" field.`,
  ru: (field) => `Сгенерируй поле "${field}".`,
};

const ANOTHER_VERSION_TASKS: Record<DraftPromptLanguage, FieldText> = {
  en: (field) =>
    `Write a NEW, DIFFERENT version of the "${field}" field. Do not repeat the previous version, come up with a fresh take.`,
  ru: (field) =>
    `Напиши НОВЫЙ, ДРУГОЙ вариант поля "${field}". Не повторяй предыдущий вариант, придумай свежий взгляд на персонажа.`,
};

const PREVIOUS_VERSION_HEADINGS: Record<DraftPromptLanguage, FieldText> = {
  en: (field) => `Previous version of "${field}" (do not repeat it):`,
  ru: (field) => `Предыдущий вариант поля "${field}" (не повторяй его):`,
};

function readPreviousValue(command: GenerateCharacterFieldCommand): string {
  return (command.current[command.field] ?? '').trim();
}

function buildTask(command: GenerateCharacterFieldCommand, language: DraftPromptLanguage): string {
  const tasks = readPreviousValue(command) ? ANOTHER_VERSION_TASKS : FIRST_VERSION_TASKS;

  return `${tasks[language](command.field)} ${FIELD_INSTRUCTIONS[command.field][language]}`;
}

function buildPreviousVersionBlock(command: GenerateCharacterFieldCommand, language: DraftPromptLanguage): string {
  const previousValue = readPreviousValue(command).slice(0, PREVIOUS_VALUE_EXCERPT_LENGTH);

  return previousValue ? `\n\n${PREVIOUS_VERSION_HEADINGS[language](command.field)}\n${previousValue}` : '';
}

const CHARACTER_FIELD: DraftCompletionSpec<GenerateCharacterFieldCommand> = {
  maxTokens: 1024,
  prompts: {
    en: {
      systemInstruction:
        'You are a character card writer for a roleplay chat app. Write concise, factual content — avoid literary prose or elaborate descriptions. Return ONLY the requested content as plain text, no JSON, no field names, no extra formatting.',
      userPrompt: (command, context) => `Original concept: ${command.concept || 'not provided'}

Current character card:
- Name: ${command.current.name ?? ''}
- Description: ${command.current.description ?? ''}
- Personality: ${command.current.personality ?? ''}${buildPreviousVersionBlock(command, context.language)}

Task: ${buildTask(command, context.language)}

${context.languageSentence} Keep it consistent with the rest of the character card. Return ONLY the new value for "${command.field}", nothing else.`,
    },
    ru: {
      systemInstruction:
        'Ты составляешь карточки персонажей для ролевого чат-приложения. Пиши кратко и по существу — без литературной прозы и пышных описаний. Возвращай ТОЛЬКО запрошенный контент простым текстом, без JSON, без названий полей, без лишнего форматирования.',
      userPrompt: (command, context) => `Исходная концепция: ${command.concept || 'не указана'}

Текущая карточка персонажа:
- Имя: ${command.current.name ?? ''}
- Описание: ${command.current.description ?? ''}
- Характер: ${command.current.personality ?? ''}${buildPreviousVersionBlock(command, context.language)}

Задача: ${buildTask(command, context.language)}

${context.languageSentence} Сохраняй согласованность с остальной карточкой. Верни ТОЛЬКО новое значение поля "${command.field}", ничего больше.`,
    },
  },
  adjustSampling: (sampling, command) =>
    readPreviousValue(command)
      ? { ...sampling, temperature: Math.max(sampling.temperature, REGENERATION_MIN_TEMPERATURE) }
      : sampling,
};

export async function generateCharacterField(
  command: GenerateCharacterFieldCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateCharacterFieldResponse> {
  const { text } = await completeDraftText(CHARACTER_FIELD, command, dependencies, options);
  const value = requireDraftText(
    normalizeDraftText(text, CHARACTER_FIELD_MAX_LENGTH[command.field]),
    'пустое значение поля персонажа',
  );

  return GenerateCharacterFieldResponseSchema.parse({ value });
}
