import { describe, expect, it } from 'vitest';

import * as libraryLimits from './library-limits.js';

describe('library field limits', () => {
  it('keeps the value of every limit', () => {
    expect({ ...libraryLimits }).toEqual({
      CHARACTER_FIELD_MAX_LENGTH: {
        description: 20_000,
        exampleDialogue: 20_000,
        firstMessage: 20_000,
        name: 200,
        personality: 5_000,
        scenario: 5_000,
        systemPrompt: 20_000,
      },
      LOREBOOK_ENTRY_CONTENT_MAX_LENGTH: 20_000,
      LOREBOOK_ENTRY_ID_MAX_LENGTH: 64,
      LOREBOOK_ENTRY_KEY_MAX_COUNT: 100,
      LOREBOOK_ENTRY_KEY_MAX_LENGTH: 200,
      LOREBOOK_ENTRY_MAX_COUNT: 500,
      LOREBOOK_ENTRY_PRIORITY_MAX: 1_000_000_000,
      LOREBOOK_ENTRY_PRIORITY_MIN: -1_000_000_000,
      LOREBOOK_NAME_MAX_LENGTH: 200,
      SCENARIO_FIELD_MAX_LENGTH: {
        concept: 2_000,
        content: 20_000,
        firstMessage: 20_000,
        name: 200,
      },
    });
  });
});
