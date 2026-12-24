import { onTestFinished, vi } from 'vitest';

export interface ResizeObserverStub {
  isWatched: (element: Element) => boolean;
  resize: (element: Element) => void;
}

export function stubResizeObserver(): ResizeObserverStub {
  const active = new Set<FakeResizeObserver>();

  class FakeResizeObserver implements ResizeObserver {
    readonly targets = new Set<Element>();
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element): void {
      this.targets.add(target);
      active.add(this);
    }

    unobserve(target: Element): void {
      this.targets.delete(target);
    }

    disconnect(): void {
      this.targets.clear();
      active.delete(this);
    }

    notify(): void {
      this.callback([], this);
    }
  }

  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  const observersOf = (element: Element) => [...active].filter((observer) => observer.targets.has(element));

  return {
    isWatched: (element) => observersOf(element).length > 0,
    resize: (element) => {
      for (const observer of observersOf(element)) {
        observer.notify();
      }
    },
  };
}
