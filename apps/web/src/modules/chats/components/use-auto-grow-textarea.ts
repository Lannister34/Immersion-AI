import { type RefObject, useEffect, useLayoutEffect } from 'react';

function fitToContent(textarea: HTMLTextAreaElement): void {
  textarea.style.height = '0';
  textarea.style.height = `${textarea.scrollHeight}px`;
}

export function useAutoGrowTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string, enabled: boolean): void {
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) {
      return;
    }
    if (!enabled || value.length === 0) {
      textarea.style.removeProperty('height');
      return;
    }
    fitToContent(textarea);
  }, [enabled, ref, value]);

  useEffect(() => {
    const textarea = ref.current;
    if (!textarea || !enabled || typeof ResizeObserver === 'undefined') {
      return;
    }
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) {
        return;
      }
      width = textarea.clientWidth;
      if (textarea.value.length > 0) {
        fitToContent(textarea);
      }
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [enabled, ref]);
}
