import { describe, expect, it } from 'vitest';

import { blankTranscriptHeader } from './blank-transcript-header.js';
import { ChatTitleConflictError, ChatWorldNotesUnreadableError } from './chat-errors.js';
import { createDefaultChatGenerationSettings } from './chat-records.js';
import type { ChatTranscript, ChatTranscriptHeader } from './chat-transcript.js';
import { newTranscriptMessage } from './new-transcript-message.js';
import {
  changeTranscriptWorldNotes,
  rebindTranscript,
  renameTranscript,
  setTranscriptGenerationSettings,
  setTranscriptLorebooks,
  storeDerivedHeaderFacts,
  touchChangedTranscript,
  touchTranscript,
} from './transcript-header-edits.js';

const LATER = '2026-01-02T00:00:00.000Z';

function transcript(header: Partial<ChatTranscriptHeader> = {}): ChatTranscript {
  return {
    chatId: 'чат',
    header: { ...blankTranscriptHeader(), title: 'Маяк', updatedAt: '2026-01-01T00:00:00.000Z', ...header },
    messages: [newTranscriptMessage({ content: 'Привет', createdAt: '2026-01-01T00:00:00.000Z', role: 'user' })],
  };
}

describe('transcript header edits', () => {
  it('stamps the last activity of an edited transcript and leaves an unchanged one alone', () => {
    const before = transcript();

    expect(touchTranscript(before, LATER).header.updatedAt).toBe(LATER);
    expect(touchChangedTranscript(before, before, LATER)).toBe(before);
    expect(touchChangedTranscript(before, { ...before }, LATER).header.updatedAt).toBe(LATER);
  });

  it('fills only the facts the header does not store, leaving stored dates as they are', () => {
    const derived = { createdAt: LATER, title: 'Привет', updatedAt: LATER };

    expect(
      storeDerivedHeaderFacts(transcript({ createdAt: '1 января 2026 г.', title: '' }), derived).header,
    ).toMatchObject({ createdAt: '1 января 2026 г.', title: '', updatedAt: '2026-01-01T00:00:00.000Z' });
    expect(
      storeDerivedHeaderFacts(transcript({ createdAt: ' ', title: null, updatedAt: null }), derived).header,
    ).toMatchObject(derived);
  });

  it('renames a chat whose title is still the expected one, the shown fallback title included', () => {
    expect(renameTranscript(transcript(), { expectedCurrentTitle: 'Маяк', title: ' Остров ' }).header.title).toBe(
      'Остров',
    );
    expect(
      renameTranscript(transcript({ title: null }), { expectedCurrentTitle: 'Привет', title: 'Остров' }).header.title,
    ).toBe('Остров');
    expect(() => renameTranscript(transcript(), { expectedCurrentTitle: 'Порт', title: 'Остров' })).toThrow(
      ChatTitleConflictError,
    );
  });

  it('changes only the bindings a patch names and clears the ones it sets to null', () => {
    const bound = transcript({ characterId: 'aria.json', characterName: 'Ария', scenarioId: 'порт.json' });

    expect(rebindTranscript(bound, { characterId: null, characterName: null }).header).toMatchObject({
      characterId: null,
      characterName: null,
      scenarioId: 'порт.json',
    });
    expect(rebindTranscript(bound, {}).header).toEqual(bound.header);
  });

  it('replaces the lorebooks and the generation settings', () => {
    const settings = { ...createDefaultChatGenerationSettings(), systemPrompt: 'Коротко.' };
    const edited = setTranscriptGenerationSettings(setTranscriptLorebooks(transcript(), ['мир.json']), settings);

    expect(edited.header).toMatchObject({ generationSettings: settings, lorebookIds: ['мир.json'] });
  });

  it('answers the same transcript when the notes change keeps the notes', () => {
    const before = transcript();
    const seen: string[] = [];
    const kept = changeTranscriptWorldNotes(before, (current, messages) => {
      seen.push(...messages.map(({ content }) => content));
      return current;
    });

    expect(kept).toBe(before);
    expect(seen).toEqual(['Привет']);
    expect(
      changeTranscriptWorldNotes(before, (current) => ({ ...current, text: 'Заметки' })).header.worldNotes.text,
    ).toBe('Заметки');
  });

  it('refuses to change notes that could not be read', () => {
    expect(() =>
      changeTranscriptWorldNotes(transcript({ worldNotesUnreadable: true }), (current) => ({ ...current, text: 'х' })),
    ).toThrow(ChatWorldNotesUnreadableError);
  });
});
