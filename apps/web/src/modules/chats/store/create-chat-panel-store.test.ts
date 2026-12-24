import { describe, expect, it, vi } from 'vitest';

import { createMemoryStorage } from '../../../test-support/create-memory-storage';
import { createChatPanelStore } from './create-chat-panel-store';

const WIDTH_KEY = 'immersion.chat-panel-width';
const DEFAULT_WIDTH = 360;

function bootedWidth(stored: string): number {
  const storage = createMemoryStorage({ [WIDTH_KEY]: stored });
  return createChatPanelStore({ startsOpen: true, storage }).getState().width;
}

describe('chat panel store', () => {
  it('boots with the width an earlier version saved', () => {
    expect(bootedWidth('480')).toBe(480);
  });

  it('changes the width while dragging and writes it only on commit', () => {
    const storage = createMemoryStorage();
    const write = vi.spyOn(storage, 'setItem');
    const store = createChatPanelStore({ startsOpen: true, storage });

    store.getState().setWidth(400);
    store.getState().setWidth(440.4);
    expect(store.getState().width).toBe(440);
    expect(write).not.toHaveBeenCalled();

    store.getState().commitWidth();
    expect(write.mock.calls).toEqual([[WIDTH_KEY, '440']]);
    expect(createChatPanelStore({ startsOpen: true, storage }).getState().width).toBe(440);
  });

  it.each([
    '',
    '  ',
    'широкая',
    'null',
    'NaN',
    'Infinity',
    '{"width":480}',
  ])('falls back to the default width when the stored value is not a number: %j', (stored) => {
    expect(bootedWidth(stored)).toBe(DEFAULT_WIDTH);
  });

  it('clamps the stored and the dragged width to the panel bounds', () => {
    expect(bootedWidth('-40')).toBe(320);
    expect(bootedWidth('9000')).toBe(520);

    const store = createChatPanelStore({ startsOpen: true, storage: null });
    store.getState().setWidth(10);
    expect(store.getState().width).toBe(320);
    store.getState().setWidth(9000);
    expect(store.getState().width).toBe(520);
  });

  it('boots with the default width and keeps resizing in memory when there is no storage', () => {
    const store = createChatPanelStore({ startsOpen: true, storage: null });
    expect(store.getState().width).toBe(DEFAULT_WIDTH);

    store.getState().setWidth(440);
    store.getState().commitWidth();

    expect(store.getState().width).toBe(440);
  });

  it('opens on the asked tab and keeps it when closed', () => {
    const store = createChatPanelStore({ startsOpen: false, storage: null });
    expect(store.getState()).toMatchObject({ isOpen: false, tab: 'model' });

    store.getState().open('context');
    expect(store.getState()).toMatchObject({ isOpen: true, tab: 'context' });

    store.getState().close();
    expect(store.getState()).toMatchObject({ isOpen: false, tab: 'context' });
  });
});
