import { type Mock, onTestFinished, vi } from 'vitest';

export function stubPointerCapture(): Mock<(pointerId: number) => void> {
  const capture = vi.fn<(pointerId: number) => void>();

  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: capture });
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, 'setPointerCapture');
  });

  return capture;
}
