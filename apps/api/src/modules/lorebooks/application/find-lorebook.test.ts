import { describe, expect, it, vi } from 'vitest';

import { findLorebook } from './find-lorebook.js';
import { LorebookUnreadableError } from './lorebook-errors.js';
import type { LorebookRecord, LorebookStore } from './lorebook-store.js';

const RECORD: LorebookRecord = {
  createdAt: null,
  entries: [{ content: 'Город у моря.', enabled: true, id: '0', keys: ['Порт'], priority: 0 }],
  id: 'Мир.json',
  name: 'Мир',
  tags: [],
  updatedAt: '2026-11-01T10:00:00.000Z',
};

function storeReading(read: LorebookStore['read']) {
  return { read: vi.fn<LorebookStore['read']>(read) };
}

describe('findLorebook', () => {
  it('resolves a stored lorebook by its id', async () => {
    const lorebookStore = storeReading(() => Promise.resolve(RECORD));

    await expect(findLorebook('Мир.json', { lorebookStore })).resolves.toEqual(RECORD);
    expect(lorebookStore.read).toHaveBeenCalledWith('Мир.json');
  });

  it('finds nothing under a missing or a damaged lorebook, so a chat bound to it still gets a prompt', async () => {
    const missing = storeReading(() => Promise.resolve(null));
    const damaged = storeReading((id) => Promise.reject(new LorebookUnreadableError(id)));

    await expect(findLorebook('Мир.json', { lorebookStore: missing })).resolves.toBeNull();
    await expect(findLorebook('Мир.json', { lorebookStore: damaged })).resolves.toBeNull();
  });

  it('passes on a disk failure instead of hiding it as a missing lorebook', async () => {
    const failure = Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    const lorebookStore = storeReading(() => Promise.reject(failure));

    await expect(findLorebook('Мир.json', { lorebookStore })).rejects.toBe(failure);
  });
});
