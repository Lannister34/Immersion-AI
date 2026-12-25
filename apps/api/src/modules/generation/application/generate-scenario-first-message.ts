import { SCENARIO_FIELD_MAX_LENGTH } from '@immersion/contracts/fields';
import {
  type GenerateScenarioFirstMessageCommand,
  type GenerateScenarioFirstMessageResponse,
  GenerateScenarioFirstMessageResponseSchema,
} from '@immersion/contracts/generation';

import { completeDraftText, type DraftCompletionSpec, requireDraftText } from './draft-completion.js';
import {
  buildGenderHint,
  buildPlayerContextBlock,
  type DraftPromptLanguage,
  normalizeDraftSceneText,
} from './draft-generation-support.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';

interface SceneLabels {
  readonly concept: string;
  readonly content: string;
  readonly name: string;
}

function buildSceneBlock(command: GenerateScenarioFirstMessageCommand, labels: SceneLabels): string {
  const nameLine = command.name ? `\n${labels.name}: ${command.name}` : '';
  const contentBlock = command.content ? `\n\n${labels.content}:\n${command.content}` : '';

  return `${labels.concept}: ${command.concept}${nameLine}${contentBlock}`;
}

const SCENE_LABELS: Record<DraftPromptLanguage, SceneLabels> = {
  en: { concept: 'Scenario concept', content: 'Scene text', name: 'Scenario title' },
  ru: { concept: 'Концепция сценария', content: 'Текст сцены', name: 'Название сценария' },
};

const SCENARIO_FIRST_MESSAGE: DraftCompletionSpec<GenerateScenarioFirstMessageCommand> = {
  maxTokens: 512,
  prompts: {
    en: {
      systemInstruction: `You are a creative writing assistant for roleplay. Generate an opening message from {{char}}'s perspective to start a roleplay scene.
MANDATORY: Use the literal placeholders {{user}} and {{char}} — NEVER substitute real names.
Return ONLY the message text, no JSON, no field names, no extra formatting.`,
      userPrompt: (command, context) => `${buildSceneBlock(command, SCENE_LABELS.en)}${buildPlayerContextBlock(context)}

Write an opening roleplay message from {{char}}'s perspective for this scene. Include {{char}}'s actions (in *asterisks*) and optionally speech. Set the scene and invite interaction.
Take the {{user}} and {{char}} roles strictly from the concept and scene text — do not swap them. If the concept has {{char}} coming to {{user}}, the opening is spoken by the arriving {{char}}, not the reverse.

${buildGenderHint(context)}Use appropriate grammatical forms. ${context.languageSentence}
Use {{user}} and {{char}} as literal placeholders — they will be substituted at runtime.`,
    },
    ru: {
      systemInstruction: `Ты — помощник для ролевых игр. Сгенерируй вступительное сообщение от лица {{char}} для начала ролевой сцены.
ОБЯЗАТЕЛЬНО: Используй буквальные плейсхолдеры {{user}} и {{char}} — НИКОГДА не подставляй настоящие имена.
Возвращай ТОЛЬКО текст сообщения, без JSON, без названий полей, без лишнего форматирования.`,
      userPrompt: (command, context) => `${buildSceneBlock(command, SCENE_LABELS.ru)}${buildPlayerContextBlock(context)}

Напиши вступительное ролевое сообщение от лица {{char}} для этой сцены. Включи действия {{char}} (в *звёздочках*) и при желании речь. Задай сцену и пригласи к взаимодействию.
Роли {{user}} и {{char}} бери строго из концепции и текста сцены — не меняй их местами. Если по концепции {{char}} приходит к {{user}}, то и первым говорит пришедший {{char}}, а не наоборот.

${buildGenderHint(context)}Используй соответствующие русские грамматические окончания. ${context.languageSentence}
Используй {{user}} и {{char}} как буквальные плейсхолдеры — они будут заменены при выполнении.`,
    },
  },
};

export async function generateScenarioFirstMessage(
  command: GenerateScenarioFirstMessageCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateScenarioFirstMessageResponse> {
  const { context, text } = await completeDraftText(SCENARIO_FIRST_MESSAGE, command, dependencies, options);
  const value = requireDraftText(
    normalizeDraftSceneText(text, context.userName, SCENARIO_FIELD_MAX_LENGTH.firstMessage),
    'пустое первое сообщение сценария',
  );

  return GenerateScenarioFirstMessageResponseSchema.parse({ value });
}
