import { describe, expect, it, vi } from 'vitest';

import { LorebookNotFoundError } from './lorebook-errors.js';
import type { LorebookFields, LorebookStore } from './lorebook-store.js';
import { updateLorebook } from './save-lorebook.js';

const FIELDS: LorebookFields = {
  entries: [{ content: 'Город у моря.', enabled: true, keys: ['Порт'], priority: 0 }],
  name: 'Мир',
  tags: [],
};

describe('save lorebook', () => {
  it('rejects an update of a missing lorebook', async () => {
    const lorebookStore = { replace: vi.fn<LorebookStore['replace']>(() => Promise.resolve(null)) };

    await expect(updateLorebook('Нет такого.json', FIELDS, { lorebookStore })).rejects.toBeInstanceOf(
      LorebookNotFoundError,
    );
  });
});
