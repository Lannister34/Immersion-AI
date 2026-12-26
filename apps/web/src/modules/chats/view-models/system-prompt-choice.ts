import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';

export interface LibrarySystemPrompt {
  readonly kind: 'library';
  readonly origin: ChatSystemPromptOriginDto;
  readonly text: string;
}

export type SystemPromptChoice =
  | { readonly kind: 'constructor' }
  | { readonly kind: 'manual'; readonly text: string }
  | LibrarySystemPrompt;

type StoredSystemPrompt = Pick<ChatGenerationSettingsDto, 'systemPrompt' | 'systemPromptOrigin'>;

export const CONSTRUCTOR_SYSTEM_PROMPT: SystemPromptChoice = { kind: 'constructor' };

export function toSystemPromptChoice({ systemPrompt, systemPromptOrigin }: StoredSystemPrompt): SystemPromptChoice {
  if (systemPromptOrigin !== null) return { kind: 'library', origin: systemPromptOrigin, text: systemPrompt ?? '' };
  return systemPrompt === null ? CONSTRUCTOR_SYSTEM_PROMPT : { kind: 'manual', text: systemPrompt };
}

export function toStoredSystemPrompt(choice: SystemPromptChoice): StoredSystemPrompt {
  return {
    systemPrompt: choice.kind === 'constructor' ? null : choice.text,
    systemPromptOrigin: choice.kind === 'library' ? choice.origin : null,
  };
}

export function systemPromptText(choice: SystemPromptChoice): string {
  return choice.kind === 'constructor' ? '' : choice.text;
}

export function withSystemPromptText(choice: SystemPromptChoice, text: string): SystemPromptChoice {
  return choice.kind === 'library' ? { ...choice, text } : { kind: 'manual', text };
}

function originsEqual(left: ChatSystemPromptOriginDto, right: ChatSystemPromptOriginDto): boolean {
  return (
    left.promptId === right.promptId &&
    left.baselineRevision === right.baselineRevision &&
    left.baselineText === right.baselineText
  );
}

function haveSameSource(left: SystemPromptChoice, right: SystemPromptChoice): boolean {
  if (left.kind === 'library' && right.kind === 'library') return originsEqual(left.origin, right.origin);
  return left.kind === right.kind;
}

export function systemPromptChoicesEqual(left: SystemPromptChoice, right: SystemPromptChoice): boolean {
  return haveSameSource(left, right) && systemPromptText(left) === systemPromptText(right);
}

export function isEmptiedManualPrompt(choice: SystemPromptChoice): boolean {
  return choice.kind === 'manual' && choice.text.trim().length === 0;
}

export function systemPromptInEffect(choice: SystemPromptChoice, saved: SystemPromptChoice): SystemPromptChoice {
  return isEmptiedManualPrompt(choice) ? saved : choice;
}

export function relinkSystemPromptChoice(
  choice: SystemPromptChoice,
  startedFrom: SystemPromptChoice,
  origin: ChatSystemPromptOriginDto,
): SystemPromptChoice {
  if (choice.kind === 'constructor' || isEmptiedManualPrompt(choice) || !haveSameSource(choice, startedFrom)) {
    return choice;
  }
  return { kind: 'library', origin, text: choice.text };
}

export function wouldLoseChatText(choice: SystemPromptChoice): boolean {
  switch (choice.kind) {
    case 'constructor':
      return false;
    case 'manual':
      return !isEmptiedManualPrompt(choice);
    case 'library':
      return choice.text !== choice.origin.baselineText;
  }
}
