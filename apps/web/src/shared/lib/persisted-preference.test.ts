import { describe, expect, it, vi } from 'vitest';

import { createMemoryStorage } from '../../test-support/create-memory-storage';
import { browserStorage, readPreference, writePreference } from './persisted-preference';

const KEY = 'immersion.chat-panel-width';

function refuse(name: string): () => never {
  return () => {
    throw new DOMException('refused', name);
  };
}

function stubWindowStorage(readStorage: () => Storage | null) {
  vi.stubGlobal('window', {
    get localStorage() {
      return readStorage();
    },
  });
}

describe('persisted preference', () => {
  it('reads back a written value', () => {
    const storage = createMemoryStorage();
    stubWindowStorage(() => storage);

    expect(readPreference(KEY)).toBeNull();
    expect(writePreference(KEY, '480')).toBe(true);

    expect(readPreference(KEY)).toBe('480');
  });

  it('has no storage when the browser throws on the accessor, as with site data blocked', () => {
    stubWindowStorage(refuse('SecurityError'));

    expect(browserStorage()).toBeNull();
    expect(readPreference(KEY)).toBeNull();
    expect(writePreference(KEY, '480')).toBe(false);
  });

  it('has no storage when the accessor answers null, as in a web view with storage switched off', () => {
    stubWindowStorage(() => null);

    expect(readPreference(KEY)).toBeNull();
    expect(writePreference(KEY, '480')).toBe(false);
  });

  it('reads nothing when the storage refuses the read', () => {
    expect(readPreference(KEY, { ...createMemoryStorage(), getItem: refuse('SecurityError') })).toBeNull();
  });

  it('reports a write over the quota without throwing', () => {
    expect(writePreference(KEY, '480', { ...createMemoryStorage(), setItem: refuse('QuotaExceededError') })).toBe(
      false,
    );
  });
});
