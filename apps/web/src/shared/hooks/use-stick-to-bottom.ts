import { type RefCallback, useState } from 'react';

import { isNearBottom } from '../lib/scroll-position';

const END_ROUNDING_PX = 1;

export interface StickToBottom {
  containerRef: RefCallback<HTMLElement>;
  contentRef: RefCallback<HTMLElement>;
}

function createStickToBottom(thresholdPx: number): StickToBottom {
  let attachedContainer: HTMLElement | null = null;
  let isSticking = true;
  let lastScrollTop = 0;

  const scrollToBottom = () => {
    if (!attachedContainer || !isSticking) {
      return;
    }
    attachedContainer.scrollTop = attachedContainer.scrollHeight;
    lastScrollTop = attachedContainer.scrollTop;
  };

  const stickThroughResizes = (element: HTMLElement) => {
    const observer = new ResizeObserver(scrollToBottom);
    observer.observe(element);
    return () => observer.disconnect();
  };

  const attachContainer = (container: HTMLElement) => {
    const handleScroll = () => {
      const movedUp = container.scrollTop < lastScrollTop;
      lastScrollTop = container.scrollTop;
      isSticking = movedUp
        ? isNearBottom(container, END_ROUNDING_PX)
        : isSticking || isNearBottom(container, thresholdPx);
    };
    const handleScrollEnd = () => {
      isSticking ||= isNearBottom(container, thresholdPx);
    };

    attachedContainer = container;
    isSticking = true;
    lastScrollTop = container.scrollTop;
    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('scrollend', handleScrollEnd);
    const stopObserving = stickThroughResizes(container);

    return () => {
      stopObserving();
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('scrollend', handleScrollEnd);
      attachedContainer = null;
    };
  };

  return {
    containerRef: (container) => (container ? attachContainer(container) : undefined),
    contentRef: (content) => (content ? stickThroughResizes(content) : undefined),
  };
}

export function useStickToBottom(thresholdPx: number): StickToBottom {
  const [stickToBottom] = useState(() => createStickToBottom(thresholdPx));
  return stickToBottom;
}
