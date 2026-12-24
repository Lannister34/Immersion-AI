import { describe, expect, it, vi } from 'vitest';

import { stubResizeObserver } from './stub-resize-observer';

describe('stubResizeObserver', () => {
  it('reports a resize only to the observers of that element', () => {
    const observers = stubResizeObserver();
    const [resized, other] = [document.createElement('div'), document.createElement('div')];
    const onResized = vi.fn<ResizeObserverCallback>();
    const onOther = vi.fn<ResizeObserverCallback>();
    new ResizeObserver(onResized).observe(resized);
    new ResizeObserver(onOther).observe(other);

    observers.resize(resized);

    expect(onResized).toHaveBeenCalledTimes(1);
    expect(onOther).not.toHaveBeenCalled();
  });

  it('ends the watch of one element on unobserve and of every element on disconnect', () => {
    const observers = stubResizeObserver();
    const elements = [document.createElement('div'), document.createElement('div'), document.createElement('div')];
    const [first] = elements;
    const onResize = vi.fn<ResizeObserverCallback>();
    const observer = new ResizeObserver(onResize);
    for (const element of elements) observer.observe(element);
    expect(elements.map(observers.isWatched)).toEqual([true, true, true]);

    if (first) observer.unobserve(first);
    expect(elements.map(observers.isWatched)).toEqual([false, true, true]);

    observer.disconnect();
    expect(elements.map(observers.isWatched)).toEqual([false, false, false]);
    for (const element of elements) observers.resize(element);
    expect(onResize).not.toHaveBeenCalled();
  });

  it('leaves jsdom without a ResizeObserver again once the test that stubbed it has finished', () => {
    expect('ResizeObserver' in globalThis).toBe(false);
  });
});
