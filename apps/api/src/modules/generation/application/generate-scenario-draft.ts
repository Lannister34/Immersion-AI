import { SCENARIO_FIELD_MAX_LENGTH } from '@immersion/contracts/fields';
import {
  type GenerateScenarioDraftCommand,
  type GenerateScenarioDraftResponse,
  GenerateScenarioDraftResponseSchema,
} from '@immersion/contracts/generation';

import { completeJsonDraft, type JsonDraftCompletionSpec, requireDraftText } from './draft-completion.js';
import {
  buildGenderHint,
  buildPlayerContextBlock,
  type DraftGenerationContext,
  type DraftPromptLanguage,
  normalizeDraftSceneText,
  normalizeDraftTags,
  normalizeDraftText,
} from './draft-generation-support.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';
import { numberedRules } from './prompt-rules.js';

const PRESET_NAME_LINES: Record<DraftPromptLanguage, (name: string) => string> = {
  en: (name) => `\nThe scenario title is already set: "${name}". Return it in the "name" field unchanged.`,
  ru: (name) => `\nНазвание сценария уже задано: "${name}". Верни его в поле "name" без изменений.`,
};

function buildPresetNameLine(name: string | undefined, language: DraftPromptLanguage): string {
  return name ? PRESET_NAME_LINES[language](name) : '';
}

const SCENARIO_RULES: Record<DraftPromptLanguage, (context: DraftGenerationContext) => readonly string[]> = {
  en: (context) => [
    'Write {{user}} and {{char}} as literal template placeholders — they will be substituted at runtime',
    'CRITICAL: if the concept already assigns roles to {{user}} and {{char}}, preserve them exactly. Do NOT swap who arrives/visits/defers and who receives/hosts/is in charge. If the concept has {{char}} arriving and {{user}} receiving, write it that way even if the reverse feels more conventional',
    'NEVER replace {{user}} or {{char}} with actual names, pronouns, or "user/character"',
    'Do NOT describe who {{char}} is — appearance, personality, backstory (that is already in the character card). Only describe what {{char}} is DOING in the scene',
    `${buildGenderHint(context)}Use appropriate grammatical endings for {{user}}`,
    `${context.languageSentence} Be creative and specific.`,
  ],
  ru: (context) => [
    'Пиши {{user}} и {{char}} как буквальные шаблонные плейсхолдеры — они будут заменены при выполнении',
    'КРИТИЧНО: если в концепции роли {{user}} и {{char}} уже распределены — сохрани их в точности. НЕ меняй местами, кто из них приходит/посетитель/подчинённый, а кто принимает/хозяин/старший. Если по концепции приходит {{char}}, а принимает {{user}} — так и пиши, даже если привычнее было бы наоборот',
    'НИКОГДА не заменяй {{user}} или {{char}} настоящими именами, местоимениями вроде "вы/ты" или словами "пользователь/персонаж"',
    'НЕ описывай, кто такой {{char}} — внешность, характер, предысторию (это уже есть в карточке персонажа). Описывай только что {{char}} ДЕЛАЕТ в сцене',
    `${buildGenderHint(context)}Используй соответствующие русские грамматические окончания для {{user}} (например: "{{user}} подошёл" для мужского, "{{user}} подошла" для женского)`,
    `${context.languageSentence} Будь креативен и конкретен.`,
  ],
};

const SCENARIO_DRAFT: JsonDraftCompletionSpec<GenerateScenarioDraftCommand> = {
  expectedOutput: 'черновика сценария',
  maxTokens: 2048,
  prompts: {
    en: {
      systemInstruction: `You are a creative writing assistant specializing in roleplay scenarios.
MANDATORY: In ALL output text, use the literal placeholders {{user}} and {{char}} to refer to the player and the character respectively. NEVER substitute real names — write exactly {{user}} and {{char}} as template variables.
IMPORTANT: The scenario describes a SITUATION, not the characters. Do NOT repeat character descriptions, traits, appearance, or backstory — that information is already in the character card. Focus on: where the scene takes place, what is happening, what circumstances brought {{user}} and {{char}} together, and what tension or hook drives the interaction.
Return ONLY valid JSON, no other text.`,
      userPrompt: (
        command,
        context,
      ) => `Create a detailed roleplay scenario based on this concept: ${command.concept}${buildPlayerContextBlock(context)}${buildPresetNameLine(command.name, context.language)}

Return a JSON object with these fields:
{
  "name": "Short, evocative scenario title",
  "content": "Detailed scenario text describing the SITUATION (3-5 paragraphs): location, circumstances, what is happening, why {{user}} and {{char}} are here, what tension or conflict exists. Do NOT describe who {{char}} is — only what {{char}} is doing. Use {{user}} and {{char}} literally.",
  "firstMessage": "Opening message for this scene from {{char}}'s perspective: actions in *asterisks*, optionally speech. Set the scene and invite interaction. Use {{user}} and {{char}} as literal placeholders.",
  "tags": ["tag1", "tag2", "tag3"]
}

RULES:
${numberedRules(SCENARIO_RULES.en(context))}`,
    },
    ru: {
      systemInstruction: `Ты — помощник для создания ролевых сценариев.
ОБЯЗАТЕЛЬНО: Во ВСЁМ тексте используй буквальные плейсхолдеры {{user}} и {{char}} для обозначения игрока и персонажа. НИКОГДА не подставляй настоящие имена — пиши именно {{user}} и {{char}} как шаблонные переменные.
ВАЖНО: Сценарий описывает СИТУАЦИЮ, а не персонажей. НЕ повторяй описания персонажей, черты, внешность или предысторию — эта информация уже есть в карточке персонажа. Сосредоточься на: месте действия, что происходит, какие обстоятельства свели {{user}} и {{char}}, какой конфликт или зацепка движет взаимодействием.
Возвращай ТОЛЬКО валидный JSON, без другого текста.`,
      userPrompt: (
        command,
        context,
      ) => `Создай детальный ролевой сценарий на основе концепции: ${command.concept}${buildPlayerContextBlock(context)}${buildPresetNameLine(command.name, context.language)}

Верни JSON-объект с такими полями:
{
  "name": "Короткое, ёмкое название сценария",
  "content": "Подробный текст сценария, описывающий СИТУАЦИЮ (3-5 абзацев): место действия, обстоятельства, что происходит, почему {{user}} и {{char}} здесь, какой конфликт или напряжение существует. НЕ описывай кто такой {{char}} — только что {{char}} ДЕЛАЕТ в сцене. Пример записи плейсхолдеров (иллюстрирует ТОЛЬКО формат {{user}}/{{char}}, а НЕ распределение ролей — роли всегда бери из концепции): '{{user}} заходит в старую таверну на окраине города. За стойкой {{char}} протирает бокалы, бросая настороженные взгляды на дверь...' — используй {{user}} и {{char}} буквально.",
  "firstMessage": "Вступительное сообщение сцены от лица {{char}}: действия в *звёздочках*, при желании речь. Задай сцену и пригласи {{user}} к взаимодействию. Используй {{user}} и {{char}} как буквальные плейсхолдеры.",
  "tags": ["тег1", "тег2", "тег3"]
}

ПРАВИЛА:
${numberedRules(SCENARIO_RULES.ru(context))}`,
    },
  },
};

export async function generateScenarioDraft(
  command: GenerateScenarioDraftCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateScenarioDraftResponse> {
  const { context, record } = await completeJsonDraft(SCENARIO_DRAFT, command, dependencies, options);
  const name = requireDraftText(
    command.name ?? normalizeDraftText(record.name, SCENARIO_FIELD_MAX_LENGTH.name),
    'черновик сценария без названия',
  );
  const content = requireDraftText(
    normalizeDraftSceneText(record.content, context.userName, SCENARIO_FIELD_MAX_LENGTH.content),
    'черновик сценария без текста',
  );
  const firstMessage = normalizeDraftSceneText(
    record.firstMessage ?? record.first_mes,
    context.userName,
    SCENARIO_FIELD_MAX_LENGTH.firstMessage,
  );

  return GenerateScenarioDraftResponseSchema.parse({
    content,
    firstMessage,
    name,
    tags: normalizeDraftTags(record.tags),
  });
}
