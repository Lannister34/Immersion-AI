import { describe, expect, it } from 'vitest';

import { newEditorEntry, toEditorEntry, toEntryCommand } from './editor-entry';

const STORED = { content: 'Маяк погас.', enabled: false, id: '7', keys: ['маяк', '/шторм{1,2}/'], priority: 150 };

describe('editor entry', () => {
  it('goes back to the server as it came, a key with a comma included', () => {
    expect(toEntryCommand(toEditorEntry(STORED))).toEqual(STORED);
  });

  it('takes the keys from the field once the user edits it', () => {
    expect(toEntryCommand({ ...toEditorEntry(STORED), keysText: ' маяк, , мыс ' }).keys).toEqual(['маяк', 'мыс']);
    expect(toEntryCommand({ ...toEditorEntry(STORED), keysText: '' }).keys).toEqual([]);
  });

  it('is sent without an id when it is new, whatever wrote its text', () => {
    expect(toEntryCommand(newEditorEntry())).toMatchObject({ content: '', enabled: true, id: null, keys: [] });
    expect(toEntryCommand(newEditorEntry('Грот.', ['грот', 'пещера, вход']))).toMatchObject({
      content: 'Грот.',
      id: null,
      keys: ['грот', 'пещера', 'вход'],
      priority: 0,
    });
  });
});
