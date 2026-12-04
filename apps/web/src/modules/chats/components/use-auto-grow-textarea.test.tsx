import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useAutoGrowTextarea } from './use-auto-grow-textarea';

interface GrowingFieldProps {
  enabled: boolean;
  value: string;
}

const LINE_HEIGHT_PX = 23;
const WIDE_FIELD_PX = 240;
const NARROW_FIELD_PX = 120;

let fieldWidth = WIDE_FIELD_PX;

function GrowingField({ enabled, value }: GrowingFieldProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useAutoGrowTextarea(ref, value, enabled);
  return (
    <textarea
      aria-label="Сообщение"
      autoComplete="off"
      readOnly
      ref={(element) => {
        if (element && !Object.hasOwn(element, 'scrollHeight')) {
          Object.defineProperty(element, 'scrollHeight', {
            get: () => element.value.split('\n').length * LINE_HEIGHT_PX * (WIDE_FIELD_PX / fieldWidth),
          });
          Object.defineProperty(element, 'clientWidth', { get: () => fieldWidth });
        }
        ref.current = element;
      }}
      value={value}
    />
  );
}

function heightOf(container: HTMLElement): string {
  return container.querySelector('textarea')?.style.height ?? 'missing';
}

class ManualResizeObserver {
  static instances: ManualResizeObserver[] = [];
  readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ManualResizeObserver.instances.push(this);
  }

  observe(): void {}

  disconnect(): void {
    ManualResizeObserver.instances = ManualResizeObserver.instances.filter((instance) => instance !== this);
  }

  static resizeAll(): void {
    for (const instance of ManualResizeObserver.instances) {
      instance.callback([], instance as unknown as ResizeObserver);
    }
  }
}

afterEach(() => {
  fieldWidth = WIDE_FIELD_PX;
  ManualResizeObserver.instances = [];
  vi.unstubAllGlobals();
});

describe('useAutoGrowTextarea', () => {
  it('sizes the field to its content, also for a draft restored on mount', () => {
    const { container, rerender } = render(<GrowingField enabled value={'первая\nвторая\nтретья'} />);
    expect(heightOf(container)).toBe(`${3 * LINE_HEIGHT_PX}px`);

    rerender(<GrowingField enabled value="одна строка" />);
    expect(heightOf(container)).toBe(`${LINE_HEIGHT_PX}px`);
  });

  it('leaves an empty field to the stylesheet height', () => {
    const { container, rerender } = render(<GrowingField enabled value={'a\nb'} />);

    rerender(<GrowingField enabled value="" />);

    expect(heightOf(container)).toBe('');
  });

  it('does not touch the field where growing is off, and clears its height when growing turns off', () => {
    const { container, rerender } = render(<GrowingField enabled={false} value={'a\nb\nc'} />);
    expect(heightOf(container)).toBe('');

    rerender(<GrowingField enabled value={'a\nb\nc'} />);
    expect(heightOf(container)).toBe(`${3 * LINE_HEIGHT_PX}px`);

    rerender(<GrowingField enabled={false} value={'a\nb\nc'} />);
    expect(heightOf(container)).toBe('');
  });

  it('measures again when the field gets narrower without a keystroke, as when a reply ends and Continue appears', () => {
    vi.stubGlobal('ResizeObserver', ManualResizeObserver);
    const { container } = render(<GrowingField enabled value={'a\nb'} />);
    expect(heightOf(container)).toBe(`${2 * LINE_HEIGHT_PX}px`);

    fieldWidth = NARROW_FIELD_PX;
    ManualResizeObserver.resizeAll();

    expect(heightOf(container)).toBe(`${4 * LINE_HEIGHT_PX}px`);
  });

  it('stops watching the width once growing is off', () => {
    vi.stubGlobal('ResizeObserver', ManualResizeObserver);
    const { rerender } = render(<GrowingField enabled value="a" />);
    expect(ManualResizeObserver.instances).toHaveLength(1);

    rerender(<GrowingField enabled={false} value="a" />);

    expect(ManualResizeObserver.instances).toHaveLength(0);
  });
});
