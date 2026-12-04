import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { ProviderGenerationError } from './generation-errors.js';
import {
  buildWorldNotesInstruction,
  parseWorldNotesModelOutput,
  WORLD_NOTES_NO_CHANGES,
} from './world-notes-model-protocol.js';

const NOTES = '## Персонажи\n- Ингрид — смотритель маяка, повязка на левом глазу. 🌫️';

describe('world notes model protocol', () => {
  it('asks for the complete notes under the cap, or the no-changes answer', () => {
    const instruction = buildWorldNotesInstruction();

    expect(instruction).toContain(String(WORLD_NOTES_TEXT_MAX_LENGTH));
    expect(instruction).toContain(`answer exactly ${WORLD_NOTES_NO_CHANGES}`);
    expect(instruction.startsWith('[OOC:')).toBe(true);
  });

  it('takes the model answer as the new notes, trimmed and outside ASCII', () => {
    expect(parseWorldNotesModelOutput(`\n  ${NOTES}  \n`)).toEqual({ kind: 'notes', text: NOTES });
  });

  it('unwraps notes the model put in a code fence', () => {
    expect(parseWorldNotesModelOutput(`\`\`\`markdown\n${NOTES}\n\`\`\``)).toEqual({ kind: 'notes', text: NOTES });
  });

  it.each([
    'NO_CHANGES',
    ' no_changes. ',
    '"NO_CHANGES"',
    '**NO CHANGES**',
    '```\nNO_CHANGES\n```',
  ])('reads %j as nothing new', (answer) => {
    expect(parseWorldNotesModelOutput(answer)).toEqual({ kind: 'unchanged' });
  });

  it('keeps notes that only mention the no-changes word', () => {
    const text = 'Ингрид сказала: NO_CHANGES в правилах маяка.';

    expect(parseWorldNotesModelOutput(text)).toEqual({ kind: 'notes', text });
  });

  it('accepts notes at the cap and refuses one character more, as a provider error', () => {
    const atCap = 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH);

    expect(parseWorldNotesModelOutput(atCap)).toEqual({ kind: 'notes', text: atCap });
    expect(() => parseWorldNotesModelOutput(`${atCap}Ж`)).toThrow(ProviderGenerationError);
    expect(() => parseWorldNotesModelOutput(`${atCap}Ж`)).toThrow(
      `Заметки получились длиннее ${WORLD_NOTES_TEXT_MAX_LENGTH} символов`,
    );
  });

  it('refuses an empty answer', () => {
    expect(() => parseWorldNotesModelOutput('  \n ')).toThrow('Модель вернула пустые заметки.');
    expect(() => parseWorldNotesModelOutput('```\n```')).toThrow(ProviderGenerationError);
  });
});
