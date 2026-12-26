import { assembleBasePrompt, type BasePromptAssemblyResult } from './assemble-base-prompt.js';
import { buildLorebookSections } from './build-lorebook-sections.js';
import { DEFAULT_SYSTEM_PROMPT_TEMPLATES } from './default-system-prompt-templates.js';
import { WORLD_CONTEXT_TITLE } from './lorebook-texts.js';
import { buildPromptInputSnapshot, type PromptCharacterSnapshot } from './prompt-input-snapshot.js';
import { PROFILE_APPLIES_BY_MODE } from './prompt-mode.js';
import type { PromptSubject } from './prompt-subject.js';
import { type PromptResponseLanguage, RESPONSE_LANGUAGE_INSTRUCTIONS } from './response-language-instructions.js';
import type { TriggeredLorebook } from './select-triggered-lorebooks.js';

export interface SystemPromptProfile {
  readonly responseLanguage: PromptResponseLanguage;
  readonly systemPromptTemplate: string;
  readonly userPersona: string;
}

export interface AssembleSystemPromptInput {
  readonly additionalInstructions: string | null;
  readonly chatSystemPrompt: string | null;
  readonly lorebooks: readonly TriggeredLorebook[];
  readonly profile: SystemPromptProfile;
  readonly subject: PromptSubject;
  readonly userName: string;
}

export interface AssembledSystemPrompt {
  readonly diagnostics: BasePromptAssemblyResult['diagnostics'];
  readonly lorebookEntryCount: number;
  readonly source: BasePromptAssemblyResult['source'];
  readonly text: string | null;
}

function characterVariablesOf(subject: PromptSubject): PromptCharacterSnapshot | null {
  switch (subject.mode) {
    case 'character':
      return subject.character;
    case 'plain':
      return null;
    case 'scenario':
      return {
        description: subject.concept,
        mesExample: null,
        name: subject.name,
        personality: null,
        systemPrompt: null,
      };
  }
}

function buildWorldContext(lorebooks: readonly TriggeredLorebook[]): string | null {
  return lorebooks.length > 0 ? `${WORLD_CONTEXT_TITLE}\n${buildLorebookSections(lorebooks).join('\n\n')}` : null;
}

export function assembleSystemPrompt({
  additionalInstructions,
  chatSystemPrompt,
  lorebooks,
  profile,
  subject,
  userName,
}: AssembleSystemPromptInput): AssembledSystemPrompt {
  const profileApplies = PROFILE_APPLIES_BY_MODE[subject.mode];
  const { diagnostics, prompt, source } = assembleBasePrompt(
    buildPromptInputSnapshot({
      character: characterVariablesOf(subject),
      chatSystemPrompt,
      scenario: subject.mode === 'plain' ? null : { content: subject.scene },
      settings: {
        defaultSystemPromptTemplate: DEFAULT_SYSTEM_PROMPT_TEMPLATES[subject.mode],
        systemPromptTemplate: profileApplies ? profile.systemPromptTemplate.trim() || null : null,
      },
      user: { name: userName, persona: profileApplies ? profile.userPersona : null },
    }),
  );
  const isWrittenInChat = source.kind === 'chat-override';
  const sections = isWrittenInChat
    ? [prompt]
    : [
        buildWorldContext(lorebooks),
        prompt,
        profileApplies ? RESPONSE_LANGUAGE_INSTRUCTIONS[profile.responseLanguage] : null,
        additionalInstructions,
      ];
  const filledSections = sections.filter((section): section is string => section !== null && section.trim().length > 0);

  return {
    diagnostics,
    lorebookEntryCount: isWrittenInChat ? 0 : lorebooks.reduce((count, { entries }) => count + entries.length, 0),
    source,
    text: filledSections.length > 0 ? filledSections.join('\n\n') : null,
  };
}
