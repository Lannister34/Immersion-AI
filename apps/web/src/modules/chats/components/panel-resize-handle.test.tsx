import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { stubPointerCapture } from '../../../test-support/stub-pointer-capture';
import { useChatPanelStore } from '../store/chat-panel-store';
import { PanelResizeHandle } from './panel-resize-handle';

const WIDTH_KEY = 'immersion.chat-panel-width';

function dragHandleTo(...panelWidths: number[]) {
  const handle = screen.getByTitle('Потянуть, чтобы изменить ширину');
  fireEvent.pointerDown(handle, { pointerId: 1 });
  for (const width of panelWidths) {
    fireEvent.pointerMove(handle, { clientX: window.innerWidth - width, pointerId: 1 });
  }
  return handle;
}

describe('PanelResizeHandle', () => {
  afterEach(() => {
    window.localStorage.clear();
    useChatPanelStore.setState(useChatPanelStore.getInitialState());
  });

  it('resizes the panel along the drag and saves the width once, when the drag ends', () => {
    stubPointerCapture();
    const write = vi.spyOn(Storage.prototype, 'setItem');
    render(<PanelResizeHandle />);

    const handle = dragHandleTo(400, 440);
    expect(useChatPanelStore.getState().width).toBe(440);
    expect(write).not.toHaveBeenCalled();

    fireEvent.pointerUp(handle, { pointerId: 1 });

    expect(write.mock.calls).toEqual([[WIDTH_KEY, '440']]);
  });

  it('leaves the saved width alone when the handle is only clicked', () => {
    stubPointerCapture();
    render(<PanelResizeHandle />);
    window.localStorage.setItem(WIDTH_KEY, '500');

    fireEvent.pointerUp(dragHandleTo(), { pointerId: 1 });

    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('500');
  });

  it('saves the reached width when the panel closes in the middle of a drag', () => {
    stubPointerCapture();
    const { unmount } = render(<PanelResizeHandle />);
    dragHandleTo(470);

    unmount();

    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('470');
  });

  it('keeps the reached width on screen when the storage is full', () => {
    stubPointerCapture();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    render(<PanelResizeHandle />);

    const handle = dragHandleTo(440);
    fireEvent.pointerUp(handle, { pointerId: 1 });

    expect(useChatPanelStore.getState().width).toBe(440);
    expect(window.localStorage.getItem(WIDTH_KEY)).toBeNull();
  });
});
