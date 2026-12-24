import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { stubPointerCapture } from '../../test-support/stub-pointer-capture';
import { type PointerResizeOptions, usePointerResize } from './use-pointer-resize';

const POINTER = 7;
const SECOND_FINGER = 8;

interface HandleProps extends PointerResizeOptions {}

function Handle(options: HandleProps) {
  return <span data-testid="handle" onPointerDown={usePointerResize(options)} />;
}

function renderHandle() {
  const capture = stubPointerCapture();
  const onEnd = vi.fn<() => void>();
  const onMove = vi.fn<(clientX: number) => void>();
  const { unmount } = render(<Handle onEnd={onEnd} onMove={onMove} />);
  return { capture, handle: screen.getByTestId('handle'), onEnd, onMove, unmount };
}

describe('usePointerResize', () => {
  it('captures the pointer, reports every move and ends once on release', () => {
    const { capture, handle, onEnd, onMove } = renderHandle();

    fireEvent.pointerMove(handle, { clientX: 1, pointerId: POINTER });
    expect(onMove).not.toHaveBeenCalled();

    fireEvent.pointerDown(handle, { clientX: 600, pointerId: POINTER });
    expect(capture).toHaveBeenCalledExactlyOnceWith(POINTER);
    fireEvent.pointerMove(handle, { clientX: 590, pointerId: POINTER });
    fireEvent.pointerMove(handle, { clientX: 580, pointerId: POINTER });
    expect(onEnd).not.toHaveBeenCalled();

    fireEvent.pointerUp(handle, { clientX: 580, pointerId: POINTER });
    fireEvent.pointerMove(handle, { clientX: 300, pointerId: POINTER });

    expect(onMove.mock.calls).toEqual([[590], [580]]);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('reports no end for a press that never moved', () => {
    const { handle, onEnd, unmount } = renderHandle();

    fireEvent.pointerDown(handle, { pointerId: POINTER });
    fireEvent.pointerUp(handle, { pointerId: POINTER });
    fireEvent.pointerDown(handle, { pointerId: POINTER });
    fireEvent.pointerCancel(handle, { pointerId: POINTER });
    fireEvent.pointerDown(handle, { pointerId: POINTER });
    unmount();

    expect(onEnd).not.toHaveBeenCalled();
  });

  it('ends the drag when the browser cancels the pointer', () => {
    const { handle, onEnd, onMove } = renderHandle();
    fireEvent.pointerDown(handle, { pointerId: POINTER });
    fireEvent.pointerMove(handle, { clientX: 580, pointerId: POINTER });

    fireEvent.pointerCancel(handle, { pointerId: POINTER });
    fireEvent.pointerMove(handle, { clientX: 300, pointerId: POINTER });

    expect(onEnd).toHaveBeenCalledOnce();
    expect(onMove.mock.calls).toEqual([[580]]);
  });

  it('ends the drag when it unmounts, and only then if one is under way', () => {
    const dragged = renderHandle();
    fireEvent.pointerDown(dragged.handle, { pointerId: POINTER });
    fireEvent.pointerMove(dragged.handle, { clientX: 580, pointerId: POINTER });

    dragged.unmount();
    fireEvent.pointerMove(dragged.handle, { clientX: 300, pointerId: POINTER });
    fireEvent.pointerUp(dragged.handle, { pointerId: POINTER });

    expect(dragged.onEnd).toHaveBeenCalledOnce();
    expect(dragged.onMove.mock.calls).toEqual([[580]]);

    const idle = renderHandle();
    idle.unmount();
    expect(idle.onEnd).not.toHaveBeenCalled();
  });

  it('follows only the pointer that started the drag', () => {
    const { handle, onEnd, onMove } = renderHandle();
    fireEvent.pointerDown(handle, { pointerId: POINTER });

    fireEvent.pointerMove(handle, { clientX: 100, pointerId: SECOND_FINGER });
    fireEvent.pointerUp(handle, { pointerId: SECOND_FINGER });
    fireEvent.pointerMove(handle, { clientX: 580, pointerId: POINTER });

    expect(onMove.mock.calls).toEqual([[580]]);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('ends a drag whose release never arrived before it starts the next one', () => {
    const { handle, onEnd, onMove } = renderHandle();
    fireEvent.pointerDown(handle, { pointerId: POINTER });
    fireEvent.pointerMove(handle, { clientX: 590, pointerId: POINTER });

    fireEvent.pointerDown(handle, { pointerId: SECOND_FINGER });
    expect(onEnd).toHaveBeenCalledOnce();
    fireEvent.pointerMove(handle, { clientX: 100, pointerId: POINTER });
    fireEvent.pointerMove(handle, { clientX: 580, pointerId: SECOND_FINGER });

    expect(onMove.mock.calls).toEqual([[590], [580]]);
  });
});
