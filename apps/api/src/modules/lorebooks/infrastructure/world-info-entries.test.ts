import { describe, expect, it } from 'vitest';

import type { LorebookEntryEdit, LorebookEntryRecord } from '../application/lorebook-store.js';
import { mergeWorldInfoEntries, readWorldInfoEntries, unreadableEntryPlaces } from './world-info-entries.js';

const LIGHTHOUSE = {
  constant: true,
  content: 'Маяк погас.',
  depth: 7,
  disable: false,
  extensions: { погода: ['туман', null] },
  key: ['маяк', ' смотритель '],
  keysecondary: ['шторм'],
  order: 150,
  position: 4,
  selective: true,
  uid: 0,
};
const HARBOUR = {
  content: 'Порт живёт рыбой.',
  disable: true,
  key: ['порт'],
  keysecondary: [],
  order: 100,
  position: 0,
  uid: 1,
};
const OWN_ENTRY = { content: 'Рынок шумит.', enabled: true, keys: ['рынок'], priority: 5 };

function edited(entries: unknown, id: string, patch: Partial<Omit<LorebookEntryRecord, 'id'>>): LorebookEntryRecord[] {
  return readWorldInfoEntries(entries).map((record) => (record.id === id ? { ...record, ...patch } : record));
}

function withoutIds(records: readonly LorebookEntryRecord[]): LorebookEntryEdit[] {
  return records.map(({ content, enabled, keys, priority }) => ({ content, enabled, keys, priority }));
}

function newEntry(patch: Partial<LorebookEntryEdit> = {}): LorebookEntryEdit {
  return { content: 'Новая запись.', enabled: true, id: null, keys: ['грот'], priority: 3, ...patch };
}

function storedText(entries: unknown): string {
  return JSON.stringify(entries);
}

describe('reading world info entries', () => {
  it('a SillyTavern entry reads with its keys, its disable flag, its order and its uid', () => {
    expect(readWorldInfoEntries({ 0: LIGHTHOUSE, 1: HARBOUR })).toEqual([
      { content: 'Маяк погас.', enabled: true, id: '0', keys: ['маяк', 'смотритель'], priority: 150 },
      { content: 'Порт живёт рыбой.', enabled: false, id: '1', keys: ['порт'], priority: 100 },
    ]);
  });

  it.each([
    [{ disable: true }, false],
    [{ disable: 1 }, false],
    [{ disable: 'true' }, false],
    [{ disable: true, enabled: true }, false],
    [{ disable: false, enabled: false }, false],
    [{ enabled: 'false' }, false],
    [{ disable: false }, true],
    [{ disable: null }, true],
    [{ enabled: true }, true],
    [{}, true],
  ])('an entry holding %j reads as enabled: %j', (flags, enabled) => {
    expect(readWorldInfoEntries([flags])).toEqual([expect.objectContaining({ enabled })]);
  });

  it.each([
    [{ order: 150 }, 150],
    [{ order: 9999 }, 9999],
    [{ order: -3 }, -3],
    [{ order: '40' }, 40],
    [{ order: 99.5 }, 99],
    [{ order: 100, priority: 5 }, 5],
    [{ order: 100, priority: null }, 100],
    [{ order: 'сначала' }, 0],
    [{ order: '' }, 0],
    [{}, 0],
    [{ order: 5_000_000_000 }, 1_000_000_000],
    [{ order: -5_000_000_000 }, -1_000_000_000],
  ])('an entry holding %j reads as priority %j', (stored, priority) => {
    expect(readWorldInfoEntries([stored])).toEqual([expect.objectContaining({ priority })]);
  });

  it.each([
    [{ key: ['порт', ' ', 7, null, ' гавань '] }, ['порт', 'гавань']],
    [{ key: 'порт' }, ['порт']],
    [{ keys: 'порт' }, ['порт']],
    [{ key: ['порт'], keys: ['гавань'] }, ['гавань']],
    [{ key: ['порт'], keys: [] }, ['порт']],
    [{ key: { 0: 'порт' } }, []],
    [{}, []],
  ])('an entry holding %j reads with the keys %j', (stored, keys) => {
    expect(readWorldInfoEntries([stored])).toEqual([expect.objectContaining({ keys })]);
  });

  it.each([
    ['entries without a uid take their positions', [{}, {}, {}], ['0', '1', '2']],
    ['a taken position gives way to the next free number', [{}, { uid: 0 }, { uid: 9 }], ['10', '0', '9']],
    ['the first holder of a repeated uid keeps it', [{ uid: 7 }, { uid: '7' }, { uid: 7 }], ['7', '1', '2']],
    ['a text uid is an id', [{ uid: 'маяк' }, { uid: '05' }, { uid: 5 }], ['маяк', '05', '5']],
    [
      'a uid that cannot be an id is replaced',
      [{ uid: '' }, { uid: null }, { uid: { toString: 1 } }, { uid: 'я'.repeat(65) }],
      ['0', '1', '2', '3'],
    ],
    [
      'numbers past the largest whole number are taken from the start',
      { а: {}, б: {}, в: { uid: 2 ** 53 - 2 }, г: { uid: 0 } },
      ['9007199254740991', '1', '9007199254740990', '0'],
    ],
    ['an entry without a uid takes its key in the file', { 4: {}, 8: { uid: 1 }, порт: {} }, ['4', '1', '5']],
  ])('%s', (_rule, entries, ids) => {
    const read = readWorldInfoEntries(entries).map(({ id }) => id);

    expect(read).toEqual(ids);
    expect(readWorldInfoEntries(entries).map(({ id }) => id)).toEqual(read);
  });

  it('values that are not objects are left out and named by their place', () => {
    expect(readWorldInfoEntries({ 0: null, 1: HARBOUR, 2: ['порт'], x: 'текст' })).toHaveLength(1);
    expect(unreadableEntryPlaces({ 0: null, 1: HARBOUR, 2: ['порт'], x: 'текст' })).toEqual(['0', '2', 'x']);
    expect(unreadableEntryPlaces([null, HARBOUR])).toEqual(['0']);
    expect(unreadableEntryPlaces('Город у моря.')).toEqual(['0']);
    expect(unreadableEntryPlaces(undefined)).toEqual([]);
  });
});

describe('saving world info entries', () => {
  it.each([
    ['a SillyTavern world', { 0: LIGHTHOUSE, 1: HARBOUR }],
    ['a list of SillyTavern entries', [LIGHTHOUSE, HARBOUR]],
    ['a lorebook of this app with uids', [{ ...OWN_ENTRY, uid: 0 }]],
    ['both dialects in one file', [LIGHTHOUSE, { ...OWN_ENTRY, uid: 1 }]],
    ['both dialects in one entry', { 0: { ...LIGHTHOUSE, enabled: true, keys: ['мыс'], priority: 5 } }],
    ['an order outside the range', { 0: { ...LIGHTHOUSE, order: 5_000_000_000 } }],
    ['a fractional and a text order', { 0: { ...LIGHTHOUSE, order: 99.5 }, 1: { ...HARBOUR, order: '40' } }],
    ['a loose disable flag and a text key', { 0: { ...LIGHTHOUSE, disable: 1, key: 'маяк' } }],
    ['fields of a wrong type', { 0: { ...LIGHTHOUSE, content: 7, key: null, order: 'сначала' } }],
    ['repeated keys', { 0: { ...LIGHTHOUSE, key: ['маяк', '', 'маяк', 7] } }],
    ['a text uid', { порт: { ...HARBOUR, uid: 'порт' } }],
    ['a key that is not the uid', { 5: { ...HARBOUR, uid: 1 } }],
    ['values that are not entries', { 0: null, 1: HARBOUR, 2: ['порт'], x: 'текст' }],
    ['a place and a field named like the prototype', JSON.parse('{"__proto__":{"uid":3,"__proto__":{"key":"порт"}}}')],
    ['a list with values that are not entries', ['текст', HARBOUR, null]],
  ])('%s saved unchanged is written back equal', (_case, entries) => {
    expect(storedText(mergeWorldInfoEntries(entries, readWorldInfoEntries(entries)))).toBe(storedText(entries));
  });

  it('a changed text leaves every other field of the entry and the other entries alone', () => {
    const entries = { 0: { ...LIGHTHOUSE, order: 5_000_000_000 }, 1: HARBOUR };

    expect(mergeWorldInfoEntries(entries, edited(entries, '0', { content: 'Маяк горит.' }))).toEqual({
      0: { ...entries[0], content: 'Маяк горит.' },
      1: HARBOUR,
    });
  });

  it('a change in a SillyTavern entry is written as disable, key and order', () => {
    const entries = { 0: LIGHTHOUSE };

    expect(
      mergeWorldInfoEntries(entries, edited(entries, '0', { enabled: false, keys: ['мыс'], priority: 700 })),
    ).toEqual({ 0: { ...LIGHTHOUSE, disable: true, key: ['мыс'], order: 700 } });
  });

  it('a change in an entry of this app is written as enabled, keys and priority', () => {
    const entries = [{ ...OWN_ENTRY, uid: 0 }];

    expect(
      mergeWorldInfoEntries(entries, edited(entries, '0', { enabled: false, keys: ['мыс'], priority: 7 })),
    ).toEqual([{ ...OWN_ENTRY, enabled: false, keys: ['мыс'], priority: 7, uid: 0 }]);
  });

  it('an entry holding both names of a field gets both, so neither goes stale', () => {
    const entries = [{ ...LIGHTHOUSE, ...OWN_ENTRY, disable: true }];
    const saved = mergeWorldInfoEntries(entries, edited(entries, '0', { enabled: true, keys: [], priority: 9 }));

    expect(saved).toEqual([
      { ...LIGHTHOUSE, ...OWN_ENTRY, disable: false, enabled: true, key: [], keys: [], order: 9, priority: 9 },
    ]);
    expect(readWorldInfoEntries(saved)).toEqual([expect.objectContaining({ enabled: true, keys: [], priority: 9 })]);
  });

  it('an entry that lacks the changed field gets it in its own dialect', () => {
    const entries = [
      { key: ['порт'], uid: 0 },
      { keys: ['рынок'], uid: 1 },
    ];
    const edits = readWorldInfoEntries(entries).map((record) => ({ ...record, enabled: false }));

    expect(mergeWorldInfoEntries(entries, edits)).toEqual([
      { disable: true, key: ['порт'], uid: 0 },
      { enabled: false, keys: ['рынок'], uid: 1 },
    ]);
  });

  it('a removed entry goes, and the values that are not entries stay in their places', () => {
    const [, ...rest] = readWorldInfoEntries({ 0: LIGHTHOUSE, 1: null, 2: { ...HARBOUR, uid: 2 } });

    expect(mergeWorldInfoEntries({ 0: LIGHTHOUSE, 1: null, 2: { ...HARBOUR, uid: 2 } }, rest)).toEqual({
      1: null,
      2: { ...HARBOUR, uid: 2 },
    });
    expect(mergeWorldInfoEntries([LIGHTHOUSE, 'текст'], [])).toEqual(['текст']);
  });

  it('a new entry in a SillyTavern world gets a free number and the fields SillyTavern expects', () => {
    const entries = { 0: LIGHTHOUSE, 7: 'занято' };

    expect(mergeWorldInfoEntries(entries, [...readWorldInfoEntries(entries), newEntry({ enabled: false })])).toEqual({
      ...entries,
      8: {
        comment: '',
        constant: false,
        content: 'Новая запись.',
        disable: true,
        key: ['грот'],
        keysecondary: [],
        order: 3,
        position: 0,
        selective: true,
        uid: 8,
      },
    });
  });

  it('a new entry in a lorebook of this app keeps the format of this app', () => {
    expect(mergeWorldInfoEntries(undefined, [newEntry(), newEntry({ content: '', id: undefined })])).toEqual([
      { content: 'Новая запись.', enabled: true, keys: ['грот'], priority: 3, uid: 0 },
      { content: '', enabled: true, keys: ['грот'], priority: 3, uid: 1 },
    ]);
  });

  it('a new entry never inherits the fields of an entry removed in the same save', () => {
    const entries = { 0: LIGHTHOUSE };
    const lookalike = newEntry({ content: LIGHTHOUSE.content, keys: ['маяк', 'смотритель'] });

    expect(mergeWorldInfoEntries(entries, [lookalike])).toEqual({
      1: expect.objectContaining({ constant: false, keysecondary: [], position: 0, uid: 1 }),
    });
  });

  it('text where the entries belong is kept beside the first real entry', () => {
    expect(mergeWorldInfoEntries('Город у моря.', [newEntry()])).toEqual([
      'Город у моря.',
      expect.objectContaining({ content: 'Новая запись.' }),
    ]);
  });

  it('the ids of entries without a usable uid survive the first save and a removal after it', () => {
    const entries = [
      OWN_ENTRY,
      { ...OWN_ENTRY, content: 'второй', uid: 4 },
      { ...OWN_ENTRY, content: 'третий', uid: 4 },
    ];
    const read = readWorldInfoEntries(entries);

    const saved = mergeWorldInfoEntries(entries, read);
    const savedAgain = mergeWorldInfoEntries(saved, read.slice(1));

    expect(readWorldInfoEntries(saved)).toEqual(read);
    expect(readWorldInfoEntries(savedAgain)).toEqual(read.slice(1));
  });

  it('an unknown id and a second use of one id become new entries', () => {
    const entries = { 0: LIGHTHOUSE };
    const [lighthouse] = readWorldInfoEntries(entries);
    const saved = mergeWorldInfoEntries(entries, [
      { ...newEntry(), ...lighthouse },
      newEntry({ content: 'Двойник.', id: '0' }),
      newEntry({ content: 'Удалена в другой вкладке.', id: '42' }),
    ]);

    expect(saved).toEqual({
      0: LIGHTHOUSE,
      1: expect.objectContaining({ content: 'Двойник.', uid: 1 }),
      2: expect.objectContaining({ content: 'Удалена в другой вкладке.', uid: 2 }),
    });
  });
});

describe('saving entries from a client that does not know ids', () => {
  const entries = { 0: LIGHTHOUSE, 1: HARBOUR };
  const asShownBeforeIds = (): LorebookEntryEdit[] =>
    withoutIds(readWorldInfoEntries(entries)).map((edit) => ({ ...edit, enabled: true, priority: 0 }));

  it('an unchanged save keeps every field, the disabled entry and the order', () => {
    expect(mergeWorldInfoEntries(entries, asShownBeforeIds())).toEqual(entries);
  });

  it('an entry whose text or keys changed is still the same entry', () => {
    const [lighthouse, harbour] = asShownBeforeIds();

    expect(
      mergeWorldInfoEntries(entries, [
        { ...newEntry(), ...harbour, id: undefined, keys: ['гавань'] },
        { ...newEntry(), ...lighthouse, content: 'Маяк горит.', id: undefined },
      ]),
    ).toEqual({ 0: { ...LIGHTHOUSE, content: 'Маяк горит.' }, 1: { ...HARBOUR, key: ['гавань'] } });
  });

  it('an entry switched off and given a priority is saved so', () => {
    const [lighthouse] = asShownBeforeIds();

    expect(
      mergeWorldInfoEntries({ 0: LIGHTHOUSE }, [
        { ...newEntry(), ...lighthouse, enabled: false, id: undefined, priority: 9 },
      ]),
    ).toEqual({ 0: { ...LIGHTHOUSE, disable: true, order: 9 } });
  });

  it('an entry of this app can be switched back on', () => {
    const stored = [{ ...OWN_ENTRY, enabled: false, uid: 0 }];

    expect(mergeWorldInfoEntries(stored, [OWN_ENTRY])).toEqual([{ ...OWN_ENTRY, uid: 0 }]);
  });

  it('an entry with neither the text nor the keys of a stored one is new, and two alike do not share one', () => {
    const [lighthouse] = asShownBeforeIds();

    const saved = mergeWorldInfoEntries({ 0: LIGHTHOUSE }, [
      { ...newEntry(), ...lighthouse, id: undefined },
      { ...newEntry(), ...lighthouse, id: undefined },
      newEntry({ id: undefined }),
    ]);

    expect(saved).toEqual({
      0: LIGHTHOUSE,
      1: expect.objectContaining({ constant: false, content: LIGHTHOUSE.content }),
      2: expect.objectContaining({ content: 'Новая запись.' }),
    });
  });
});
