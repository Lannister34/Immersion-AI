import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubClipboard } from '../../test-support/stub-clipboard';
import { useCopyFeedback } from './use-copy-feedback';

describe('useCopyFeedback', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes the text as it is and confirms the copy', async () => {
    const written: string[] = [];
    stubClipboard(async (text) => {
      written.push(text);
    });
    const { result } = renderHook(() => useCopyFeedback());
    expect(result.current.label).toBeNull();

    await act(() => result.current.copy(' «Курс — норд»\n🧭 '));

    expect(written).toEqual([' «Курс — норд»\n🧭 ']);
    expect(result.current.label).toBe('Скопировано');
  });

  it('says that the copy failed when the browser refuses the write', async () => {
    stubClipboard(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')));
    const { result } = renderHook(() => useCopyFeedback());

    await act(() => result.current.copy('Привет'));

    expect(result.current.label).toBe('Не удалось скопировать');
  });

  it('says that the copy failed when the page has no clipboard, as over plain http from a phone', async () => {
    expect('clipboard' in navigator).toBe(false);
    const { result } = renderHook(() => useCopyFeedback());

    await act(() => result.current.copy('Привет'));

    expect(result.current.label).toBe('Не удалось скопировать');
  });

  it('clears the feedback after two seconds', async () => {
    stubClipboard(() => Promise.resolve());
    const { result } = renderHook(() => useCopyFeedback());
    await act(() => result.current.copy('Привет'));

    act(() => vi.advanceTimersByTime(1_999));
    expect(result.current.label).toBe('Скопировано');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.label).toBeNull();
  });

  it('gives a failure after a copy its own two seconds', async () => {
    let isRefused = false;
    stubClipboard(() => (isRefused ? Promise.reject(new Error('refused')) : Promise.resolve()));
    const { result } = renderHook(() => useCopyFeedback());
    await act(() => result.current.copy('Привет'));
    act(() => vi.advanceTimersByTime(1_500));

    isRefused = true;
    await act(() => result.current.copy('Привет'));
    act(() => vi.advanceTimersByTime(1_500));

    expect(result.current.label).toBe('Не удалось скопировать');
  });

  it('leaves no timer behind when it unmounts', async () => {
    stubClipboard(() => Promise.resolve());
    const { result, unmount } = renderHook(() => useCopyFeedback());
    await act(() => result.current.copy('Привет'));
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
