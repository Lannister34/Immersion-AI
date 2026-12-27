import { describe, expect, it } from 'vitest';

import { toCharacterDraftFields } from './character-draft-fields';

describe('character draft fields', () => {
  it('hands generation the typed text without the tags and the system prompt', () => {
    const typed = {
      description: '  Угрюмый моряк.\n',
      exampleDialogue: '<START>\n{{char}}: Хм.',
      firstMessage: 'Эй, на палубе!{{/if}}',
      name: ' Боцман ',
      personality: 'Молчалив 🐋',
      scenario: '',
    };

    expect(toCharacterDraftFields({ ...typed, systemPrompt: 'Пиши скупо.', tagsText: 'море, нуар' })).toEqual(typed);
  });
});
