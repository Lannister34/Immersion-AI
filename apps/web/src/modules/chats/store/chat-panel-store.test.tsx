import { describe, expect, it, vi } from 'vitest';

import { NARROW_VIEWPORT_QUERY } from '../../../shared/lib/media-queries';
import { blockBrowserStorage } from '../../../test-support/block-browser-storage';
import { mediaQueryStub } from '../../../test-support/media-query-stub';

async function bootPanelStoreOn(viewport: 'phone' | 'desktop') {
  mediaQueryStub.matchOnly(viewport === 'phone' ? [NARROW_VIEWPORT_QUERY] : []);
  vi.resetModules();
  const { useChatPanelStore } = await import('./chat-panel-store');
  return useChatPanelStore;
}

describe('the chat panel store of the app', () => {
  it('docks the chat panel open on a desktop viewport', async () => {
    const store = await bootPanelStoreOn('desktop');

    expect(store.getState().isOpen).toBe(true);
  });

  it('starts the chat panel closed on a phone, where it is a sheet that would cover the chat', async () => {
    const store = await bootPanelStoreOn('phone');

    expect(store.getState().isOpen).toBe(false);
  });

  it('boots and resizes when the browser blocks site data', async () => {
    blockBrowserStorage();

    const store = await bootPanelStoreOn('desktop');
    expect(store.getState().width).toBe(360);

    store.getState().setWidth(440);
    store.getState().commitWidth();
    expect(store.getState().width).toBe(440);
  });
});
