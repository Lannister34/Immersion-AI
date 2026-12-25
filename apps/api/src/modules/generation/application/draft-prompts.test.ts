import { CharacterDraftFieldNameSchema } from '@immersion/contracts/generation';
import { type ResponseLanguage, ResponseLanguageSchema, type SettingsProfile } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { createDraftGenerationPorts } from '../../../test-support/draft-generation-ports.js';
import { REPLY_EVERY_DRAFT_ACCEPTS } from '../../../test-support/reply-every-draft-accepts.js';
import type { ChatCompletionRequest } from './chat-completion-client.js';
import { generateCharacterAvatarPrompt } from './generate-character-avatar-prompt.js';
import { generateCharacterDraft } from './generate-character-draft.js';
import { generateCharacterField } from './generate-character-field.js';
import { generateLorebookDraft } from './generate-lorebook-draft.js';
import { generateScenarioDraft } from './generate-scenario-draft.js';
import { generateScenarioFirstMessage } from './generate-scenario-first-message.js';
import type { DraftGenerationDependencies } from './generation-ports.js';

type DraftUseCase = (dependencies: DraftGenerationDependencies) => Promise<unknown>;
type Player = Pick<SettingsProfile, 'userName' | 'userPersona'>;

interface PromptCase {
  readonly generate: DraftUseCase;
  readonly name: string;
  readonly player?: Player;
}

interface DraftPromptCases {
  readonly cases: readonly PromptCase[];
  readonly draft: string;
}

const CONCEPT = 'Гончар лепит амфоры для {{user}} за "$&" монет';
const NAMED_PLAYER: Player = { userName: ' Алексей ', userPersona: ' Моряк.\nЛюбит тишину. ' };
const PRESET_TEMPERATURE = 0.65;

const FILLED_CARD = {
  description: ' Высокая, седые волосы. ',
  exampleDialogue: '<START>\n{{user}}: привет',
  firstMessage: 'Старое вступление.',
  name: 'Ария',
  personality: 'Тихая.',
  scenario: 'Мастерская у моря.',
};

const CHARACTER_DRAFT: DraftPromptCases = {
  draft: 'character-draft',
  cases: [
    { name: 'concept only', generate: (ports) => generateCharacterDraft({ concept: CONCEPT }, ports) },
    {
      name: 'filled fields',
      generate: (ports) =>
        generateCharacterDraft({ concept: CONCEPT, fields: { ...FILLED_CARD, personality: '  ' } }, ports),
    },
  ],
};

const CHARACTER_FIELD: DraftPromptCases = {
  draft: 'character-field',
  cases: CharacterDraftFieldNameSchema.options.flatMap((field): PromptCase[] => [
    {
      name: `new ${field}`,
      generate: (ports) => generateCharacterField({ current: {}, field }, ports),
    },
    {
      name: `another ${field}`,
      generate: (ports) => generateCharacterField({ concept: CONCEPT, current: FILLED_CARD, field }, ports),
    },
  ]),
};

const AVATAR_PROMPT: DraftPromptCases = {
  draft: 'character-avatar-prompt',
  cases: [
    { name: 'empty card', generate: (ports) => generateCharacterAvatarPrompt({ card: {} }, ports) },
    { name: 'filled card', generate: (ports) => generateCharacterAvatarPrompt({ card: FILLED_CARD }, ports) },
  ],
};

const SCENARIO_DRAFT: DraftPromptCases = {
  draft: 'scenario-draft',
  cases: [
    { name: 'unknown player', generate: (ports) => generateScenarioDraft({ concept: CONCEPT }, ports) },
    {
      name: 'named player with a persona, preset title',
      player: NAMED_PLAYER,
      generate: (ports) => generateScenarioDraft({ concept: CONCEPT, name: 'Обжиг' }, ports),
    },
    {
      name: 'named player',
      player: { userName: 'Алексей', userPersona: ' ' },
      generate: (ports) => generateScenarioDraft({ concept: CONCEPT }, ports),
    },
    {
      name: 'persona without a name',
      player: { userName: ' ', userPersona: 'Моряк.' },
      generate: (ports) => generateScenarioDraft({ concept: CONCEPT }, ports),
    },
  ],
};

const SCENARIO_FIRST_MESSAGE: DraftPromptCases = {
  draft: 'scenario-first-message',
  cases: [
    { name: 'unknown player', generate: (ports) => generateScenarioFirstMessage({ concept: CONCEPT }, ports) },
    {
      name: 'named player with a persona, titled scene',
      player: NAMED_PLAYER,
      generate: (ports) =>
        generateScenarioFirstMessage({ concept: CONCEPT, content: 'Печь остывает.', name: 'Обжиг' }, ports),
    },
  ],
};

const LOREBOOK_DRAFT: DraftPromptCases = {
  draft: 'lorebook-draft',
  cases: [
    {
      name: 'eight entries',
      generate: (ports) => generateLorebookDraft({ concept: CONCEPT, entryCount: 8 }, ports),
    },
  ],
};

const DRAFTS = [
  CHARACTER_DRAFT,
  CHARACTER_FIELD,
  AVATAR_PROMPT,
  SCENARIO_DRAFT,
  SCENARIO_FIRST_MESSAGE,
  LOREBOOK_DRAFT,
];

async function requestOf(promptCase: PromptCase, responseLanguage: ResponseLanguage): Promise<ChatCompletionRequest> {
  const { client, dependencies } = createDraftGenerationPorts({
    preset: { temperature: PRESET_TEMPERATURE },
    profile: { userName: '', userPersona: '', ...promptCase.player, responseLanguage },
  });
  client.reply({ content: REPLY_EVERY_DRAFT_ACCEPTS });

  await promptCase.generate(dependencies);

  const [request, ...others] = client.requests;

  if (request === undefined || others.length > 0) {
    throw new Error(`Expected one completion request, got ${client.requests.length}.`);
  }

  return request;
}

function textOf(message: ChatCompletionRequest['messages'][number]): string {
  return message.parts.map((part) => (part.type === 'text' ? part.text : `[${part.type}]`)).join('\n');
}

function transcribe(title: string, request: ChatCompletionRequest): string {
  const settings = {
    maxTokens: request.maxTokens,
    requireCompleteReply: request.requireCompleteReply ?? false,
    serverExtensions: request.serverExtensions,
    temperature: request.sampling.temperature,
  };
  const messages = request.messages.map((message) => `--- ${message.role}\n${textOf(message)}\n`);

  return [`=== ${title}\n${JSON.stringify(settings)}\n`, ...messages].join('');
}

function promptText(request: ChatCompletionRequest): string {
  return request.messages.map(textOf).join('\n');
}

function structureOf(prompt: string): object {
  return {
    jsonFields: Array.from(prompt.matchAll(/^\s*"(\w+)":/gmu), (match) => match[1]),
    lineCount: prompt.split('\n').length,
    ruleNumbers: Array.from(prompt.matchAll(/^(\d+)\. /gmu), (match) => Number(match[1])),
  };
}

describe('draft prompts', () => {
  it.each(DRAFTS)('sends the pinned $draft prompts in every response language', async ({ cases, draft }) => {
    const transcripts: string[] = [];

    for (const language of ResponseLanguageSchema.options) {
      for (const promptCase of cases) {
        transcripts.push(transcribe(`${language}: ${promptCase.name}`, await requestOf(promptCase, language)));
      }
    }

    await expect(transcripts.join('\n')).toMatchFileSnapshot(`../../../../testdata/draft-prompts/${draft}.txt`);
  });

  it.each(DRAFTS)('gives the model the same $draft rules and JSON fields in Russian and in English', async ({
    cases,
  }) => {
    for (const promptCase of cases) {
      const russian = structureOf(promptText(await requestOf(promptCase, 'ru')));
      const english = structureOf(promptText(await requestOf(promptCase, 'en')));

      expect(russian, promptCase.name).toEqual(english);
    }
  });

  it('numbers all six scenario rules in both languages', async () => {
    for (const promptCase of SCENARIO_DRAFT.cases) {
      for (const language of ['ru', 'en'] as const) {
        expect(structureOf(promptText(await requestOf(promptCase, language)))).toMatchObject({
          ruleNumbers: [1, 2, 3, 4, 5, 6],
        });
      }
    }
  });
});
