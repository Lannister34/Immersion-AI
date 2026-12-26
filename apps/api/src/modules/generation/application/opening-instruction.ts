import type { ResponseLanguage } from '@immersion/contracts/settings';
import type { PromptMode, PromptSubject } from '@immersion/domain/prompting';

export interface OpeningInstructionInput {
  readonly responseLanguage: ResponseLanguage;
  readonly subject: PromptSubject;
  readonly userName: string;
}

const OPENING_LANGUAGE_SENTENCES: Readonly<Record<ResponseLanguage, Readonly<Record<PromptMode, string | null>>>> = {
  en: { character: 'Write it in English.', plain: 'Write it in English.', scenario: 'Write it in English.' },
  none: {
    character: 'Write it in the same language as the character and scenario description.',
    plain: null,
    scenario: 'Write it in the same language as the scenario description.',
  },
  ru: { character: 'Write it in Russian.', plain: 'Write it in Russian.', scenario: 'Write it in Russian.' },
};

function openingRequest(subject: PromptSubject, userName: string): string {
  switch (subject.mode) {
    case 'character':
      return `Begin the role-play now. Write ${subject.character.name}'s opening message to ${userName}: set the scene in character and invite a response.`;
    case 'plain':
      return 'Start the conversation: write a short, friendly opening message that invites the user to talk.';
    case 'scenario':
      return `Begin the role-play now. Write the opening message to ${userName} as the narrator: set the scene and invite a response.`;
  }
}

export function buildOpeningInstruction({ responseLanguage, subject, userName }: OpeningInstructionInput): string {
  const languageSentence = OPENING_LANGUAGE_SENTENCES[responseLanguage][subject.mode];

  return [
    openingRequest(subject, userName),
    'Write only the message itself, with no preamble or commentary.',
    ...(languageSentence === null ? [] : [languageSentence]),
  ].join(' ');
}
