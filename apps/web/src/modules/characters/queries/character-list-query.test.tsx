import { useQuery } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { characterListQueryKey, characterListQueryOptions } from './character-list-query';

describe('characterListQueryOptions', () => {
  it('aborts the list request when the last view that needs it unmounts', async () => {
    const signals: AbortSignal[] = [];
    stubFetch().mockImplementation((_input, init) => {
      const signal = init?.signal;
      if (signal) signals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });

    const { queryClient, unmount } = await renderHookWithProviders(() => useQuery(characterListQueryOptions()));
    await waitFor(() => expect(signals).toHaveLength(1));
    unmount();

    await waitFor(() => expect(signals[0]?.aborted).toBe(true));
    expect(queryClient.getQueryState(characterListQueryKey)?.fetchStatus).toBe('idle');
  });
});
