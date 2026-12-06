import { describe, expect, it } from 'vitest';

import { buildWorldNotesUpdateInstruction } from './world-notes-update-instruction.js';

describe('world notes update instruction', () => {
  it('asks for what the messages do not say, in edit commands, while every message is in view', () => {
    expect(
      buildWorldNotesUpdateInstruction({ droppedMessages: null, notesLength: 1234, protagonist: 'Вера' }),
    ).toMatchInlineSnapshot(`
        "[OOC: Pause the story. You are the note keeper of this roleplay now, not the narrator.
        The narrator always sees the system message and the messages above, so the world notes must hold only what those do not say. Never copy, list or retell anything written there or in the facts pinned by the user: no descriptions of the scene, the room or the weather, no recap of what has just happened.

        The notes have four sections:
        ## Персонажи (up to 2600 characters): one "### <name>" subsection for every named character, Вера (the protagonist) included: appearance, personality, manner of speech, a short backstory, the relation to Вера and to the others. Where the story leaves these open, decide them once, consistent with the text, and keep them afterwards; change them only when the story contradicts them.
        ## Скрытое (up to 1000 characters): what the story has not shown openly: motives, secrets, plans, who knows what.
        ## Нити (up to 800 characters): open plot threads; remove a thread once the story resolves it.
        ## Хроника (up to 1600 characters): the story the narrator can no longer see. The narrator still sees every message, so leave this section alone.
        Text under any other heading, or before the first heading (call it Прочее), is left from an older layout: move what the messages above do not say into the four sections, then REMOVE it.
        The notes are now 1234 of 6000 characters. Write in the language of the story, and keep the section names exactly as given.

        Answer only with edit commands. Each command is a line of its own, followed by its lines:
        ADD <section> / <name>: adds the lines below; a missing subsection is created.
        SET <section> / <name>: replaces all lines of that subsection with the lines below.
        REPLACE <section> / <name>: below it, the old line, then the new line starting with =>.
        REMOVE <section> / <name>: removes the lines below; with no lines below, the whole subsection.
        Leave out " / <name>" for a section without subsections. Example:
        SET Персонажи / <name>
        - <line>
        - <line>
        ADD Нити
        - <line>
        REPLACE Скрытое
        - <old line>
        => - <new line>
        If nothing needs to change, answer exactly NO_CHANGES.]"
      `);
  });

  it('asks to chronicle the messages that dropped out of view and lists them last', () => {
    const instruction = buildWorldNotesUpdateInstruction({
      droppedMessages: 'Вера: Я стучу в дверь.\n\nРассказчик: Дверь открывает Ингрид.',
      notesLength: 0,
      protagonist: 'Вера',
    });

    expect(instruction).toContain(
      "The messages at the end of this request have just dropped out of the narrator's view.",
    );
    expect(instruction).toContain('You must add at least one line.');
    expect(instruction).not.toContain('leave this section alone');
    expect(
      instruction.endsWith(
        "Messages that have dropped out of the narrator's view, oldest first:\nВера: Я стучу в дверь.\n\nРассказчик: Дверь открывает Ингрид.",
      ),
    ).toBe(true);
  });
});
