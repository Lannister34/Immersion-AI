export type PromptMode = 'character' | 'plain' | 'scenario';

export const PROFILE_APPLIES_BY_MODE: Readonly<Record<PromptMode, boolean>> = {
  character: true,
  plain: false,
  scenario: true,
};
