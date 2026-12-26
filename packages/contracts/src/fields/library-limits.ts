export const CHARACTER_FIELD_MAX_LENGTH = {
  description: 20_000,
  exampleDialogue: 20_000,
  firstMessage: 20_000,
  name: 200,
  personality: 5_000,
  scenario: 5_000,
  systemPrompt: 20_000,
} as const;

export const SCENARIO_FIELD_MAX_LENGTH = {
  concept: 2_000,
  content: 20_000,
  firstMessage: 20_000,
  name: 200,
} as const;

export const LOREBOOK_NAME_MAX_LENGTH = 200;
export const LOREBOOK_ENTRY_MAX_COUNT = 500;
export const LOREBOOK_ENTRY_ID_MAX_LENGTH = 64;
export const LOREBOOK_ENTRY_CONTENT_MAX_LENGTH = 20_000;
export const LOREBOOK_ENTRY_KEY_MAX_LENGTH = 200;
export const LOREBOOK_ENTRY_KEY_MAX_COUNT = 100;
export const LOREBOOK_ENTRY_PRIORITY_MIN = -1_000_000_000;
export const LOREBOOK_ENTRY_PRIORITY_MAX = 1_000_000_000;
