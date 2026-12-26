import { describe, expect, it } from 'vitest';

import { adoptSavedEntries } from './adopt-saved-entries';
import { newEditorEntry, toEditorEntry } from './editor-entry';

const LIGHTHOUSE = { content: 'Маяк погас.', enabled: true, id: '0', keys: ['маяк'], priority: 150 };
const GROTTO = { content: 'Грот затоплен.', enabled: true, id: '1', keys: ['грот'], priority: 0 };

describe('adoptSavedEntries', () => {
  it('gives a new entry the id it was saved under and keeps one added while the save ran', () => {
    const submitted = [toEditorEntry(LIGHTHOUSE), newEditorEntry('Грот затоплен.', ['грот'])];
    const addedMeanwhile = newEditorEntry('Рынок шумит.', ['рынок']);

    const adopted = adoptSavedEntries([...submitted, addedMeanwhile], {
      saved: [toEditorEntry(LIGHTHOUSE), toEditorEntry(GROTTO)],
      submitted,
    });

    expect(adopted).toEqual([toEditorEntry(LIGHTHOUSE), toEditorEntry(GROTTO), addedMeanwhile]);
  });

  it('leaves an entry changed after the submit without the saved values', () => {
    const submitted = [newEditorEntry('Грот затоплен.', ['грот'])];
    const changed = { ...newEditorEntry('Грот осушен.', ['грот']) };

    expect(adoptSavedEntries([changed], { saved: [toEditorEntry(GROTTO)], submitted })).toEqual([changed]);
  });

  it('finds each entry when the server answers in another order, and never gives one id twice', () => {
    const submitted = [
      toEditorEntry({ ...GROTTO, id: '9' }),
      newEditorEntry('Грот затоплен.', ['грот']),
      toEditorEntry(LIGHTHOUSE),
    ];
    const saved = [LIGHTHOUSE, GROTTO, { ...GROTTO, id: '2' }].map(toEditorEntry);

    expect(adoptSavedEntries(submitted, { saved, submitted }).map(({ id }) => id)).toEqual(['1', '2', '0']);
  });
});
