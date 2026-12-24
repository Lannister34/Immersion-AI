import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { type ResizeObserverStub, stubResizeObserver } from '../../test-support/stub-resize-observer';
import { useStickToBottom } from './use-stick-to-bottom';

const THRESHOLD_PX = 80;

interface ScrollerProps {
  isShown: boolean;
}

function Scroller({ isShown }: ScrollerProps) {
  const { containerRef, contentRef } = useStickToBottom(THRESHOLD_PX);
  return isShown ? (
    <div aria-label="Лента" ref={containerRef} role="log">
      <p ref={contentRef}>Реплики</p>
    </div>
  ) : null;
}

class ScrollerLayout {
  readonly container = screen.getByRole('log', { name: 'Лента' });
  readonly content = screen.getByText('Реплики');
  private readonly observers: ResizeObserverStub;
  private containerHeight = 300;
  private contentHeight = 1000;
  private position = 0;

  constructor(observers: ResizeObserverStub) {
    this.observers = observers;
    Object.defineProperties(this.container, {
      clientHeight: { get: () => this.containerHeight },
      scrollHeight: { get: () => Math.max(this.contentHeight, this.containerHeight) },
      scrollTop: { get: () => this.position, set: (top: number) => this.moveTo(top) },
    });
  }

  get distanceToBottom(): number {
    return this.container.scrollHeight - this.position - this.containerHeight;
  }

  growContentBeforeLayout(height: number): void {
    this.contentHeight += height;
  }

  layOutContent(): void {
    this.observers.resize(this.content);
  }

  growContent(height: number): void {
    this.growContentBeforeLayout(height);
    this.layOutContent();
  }

  growContainer(height: number): void {
    this.containerHeight += height;
    this.moveTo(this.position);
    this.observers.resize(this.container);
  }

  wheel(distance: number): void {
    this.moveTo(this.position + distance);
    this.deliverScroll();
  }

  deliverScroll(): void {
    fireEvent.scroll(this.container);
  }

  endScroll(): void {
    fireEvent(this.container, new Event('scrollend'));
  }

  private moveTo(top: number): void {
    this.position = Math.max(0, Math.min(top, this.container.scrollHeight - this.containerHeight));
  }
}

function renderScroller() {
  const observers = stubResizeObserver();
  const view = render(<Scroller isShown />);
  const layout = new ScrollerLayout(observers);
  layout.layOutContent();
  return { layout, observers, show: (isShown: boolean) => view.rerender(<Scroller isShown={isShown} />) };
}

describe('useStickToBottom', () => {
  it('opens at the end of the content', () => {
    const { layout } = renderScroller();

    expect(layout.container.scrollTop).toBe(700);
    expect(layout.distanceToBottom).toBe(0);
  });

  it('follows growing content while at the bottom', () => {
    const { layout } = renderScroller();

    layout.growContent(20);
    layout.deliverScroll();
    layout.growContent(500);

    expect(layout.distanceToBottom).toBe(0);
  });

  it('leaves the position alone after the user scrolled up', () => {
    const { layout } = renderScroller();

    layout.wheel(-200);
    layout.endScroll();
    layout.growContent(500);

    expect(layout.container.scrollTop).toBe(500);
  });

  it('follows again once the user scrolls back to within the threshold', () => {
    const { layout } = renderScroller();
    layout.wheel(-400);
    layout.growContent(100);

    layout.wheel(400);
    expect(layout.distanceToBottom).toBe(100);
    layout.growContent(10);
    expect(layout.distanceToBottom).toBe(110);

    layout.wheel(50);
    layout.growContent(10);
    expect(layout.distanceToBottom).toBe(0);
  });

  it('does not pull back a slow scroll up that has not left the threshold yet, and follows if it ends there', () => {
    const { layout } = renderScroller();

    layout.wheel(-15);
    layout.growContent(20);
    layout.wheel(-15);
    expect(layout.container.scrollTop).toBe(670);

    layout.endScroll();
    layout.growContent(20);
    expect(layout.distanceToBottom).toBe(0);
  });

  it('keeps following when more content than the threshold arrives before the event of its own scroll', () => {
    const { layout } = renderScroller();

    layout.growContent(20);
    layout.growContentBeforeLayout(400);
    layout.deliverScroll();
    layout.endScroll();
    layout.layOutContent();

    expect(layout.distanceToBottom).toBe(0);
  });

  it('keeps following when a taller container moves the position up just before new content arrives', () => {
    const { layout } = renderScroller();

    layout.growContainer(120);
    layout.growContentBeforeLayout(200);
    layout.deliverScroll();
    layout.layOutContent();

    expect(layout.distanceToBottom).toBe(0);
  });

  it('keeps the end in view when the container gets shorter', () => {
    const { layout } = renderScroller();

    layout.growContainer(-100);

    expect(layout.distanceToBottom).toBe(0);
  });

  it('starts from the end again when a container the user had scrolled up is closed and reopened', () => {
    const { layout, observers, show } = renderScroller();
    layout.wheel(-200);

    show(false);
    show(true);
    const reopened = new ScrollerLayout(observers);
    reopened.layOutContent();

    expect(reopened.distanceToBottom).toBe(0);
  });

  it('stops watching once the container is gone', () => {
    const { layout, observers, show } = renderScroller();
    expect([observers.isWatched(layout.container), observers.isWatched(layout.content)]).toEqual([true, true]);

    show(false);

    expect([observers.isWatched(layout.container), observers.isWatched(layout.content)]).toEqual([false, false]);
  });
});
