import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';

export interface PointerResizeOptions {
  onEnd: () => void;
  onMove: (clientX: number) => void;
}

export type PointerResizeStart = (event: ReactPointerEvent<HTMLElement>) => void;

export function usePointerResize({ onEnd, onMove }: PointerResizeOptions): PointerResizeStart {
  const endDragRef = useRef<(() => void) | null>(null);

  useEffect(() => () => endDragRef.current?.(), []);

  return (event) => {
    event.preventDefault();
    endDragRef.current?.();

    const handle = event.currentTarget;
    const { pointerId } = event;
    const onPointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId === pointerId) {
        onMove(moveEvent.clientX);
      }
    };
    const onPointerEnd = (endEvent: PointerEvent) => {
      if (endEvent.pointerId === pointerId) {
        endDrag();
      }
    };
    const endDrag = () => {
      handle.removeEventListener('pointermove', onPointerMove);
      handle.removeEventListener('pointerup', onPointerEnd);
      handle.removeEventListener('pointercancel', onPointerEnd);
      endDragRef.current = null;
      onEnd();
    };

    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerEnd);
    handle.addEventListener('pointercancel', onPointerEnd);
    endDragRef.current = endDrag;
    handle.setPointerCapture(pointerId);
  };
}
