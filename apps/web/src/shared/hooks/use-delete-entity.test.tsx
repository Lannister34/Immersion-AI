import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../test-support/create-deferred';
import { renderHookWithProviders } from '../../test-support/render-with-providers';
import { type DeleteEntityOptions, useDeleteEntity } from './use-delete-entity';

const DETAIL_KEY = ['maps', 'гавань.json'];
const DERIVED_KEY = [...DETAIL_KEY, 'preview'];
const OTHER_DETAIL_KEY = ['maps', 'маяк.json'];
const LIST_KEY = ['map-list'];
const RELATED_LIST_KEY = ['atlas-list'];
const ALL_KEYS = [DETAIL_KEY, DERIVED_KEY, OTHER_DETAIL_KEY, LIST_KEY, RELATED_LIST_KEY];

async function renderDelete(overrides: Partial<DeleteEntityOptions> = {}) {
  const steps: string[] = [];
  const view = await renderHookWithProviders(() =>
    useDeleteEntity({
      deleteEntity: () => Promise.resolve(),
      detailQueryKey: DETAIL_KEY,
      dropDraft: () => steps.push('draft dropped'),
      listQueryKeys: [LIST_KEY, RELATED_LIST_KEY],
      onDeleted: () => {
        steps.push('caller told');
      },
      ...overrides,
    }),
  );
  for (const queryKey of ALL_KEYS) {
    view.queryClient.setQueryData(queryKey, 'cached');
  }
  const cachedKeys = () => ALL_KEYS.filter((queryKey) => view.queryClient.getQueryData(queryKey) !== undefined);
  const staleKeys = () => ALL_KEYS.filter((queryKey) => view.queryClient.getQueryState(queryKey)?.isInvalidated);
  return { ...view, cachedKeys, staleKeys, steps };
}

describe('useDeleteEntity', () => {
  it('a successful delete removes the detail query and invalidates the lists', async () => {
    const { cachedKeys, result, staleKeys, steps } = await renderDelete();

    await act(() => result.current.mutateAsync());

    expect(cachedKeys()).toEqual([OTHER_DETAIL_KEY, LIST_KEY, RELATED_LIST_KEY]);
    expect(staleKeys()).toEqual([LIST_KEY, RELATED_LIST_KEY]);
    expect(steps).toEqual(['draft dropped', 'caller told']);
  });

  it('a failed delete leaves the caches untouched', async () => {
    const refusal = new Error('refused');
    const { cachedKeys, result, staleKeys, steps } = await renderDelete({
      deleteEntity: () => Promise.reject(refusal),
    });

    act(() => result.current.mutate());

    await waitFor(() => expect(result.current.error).toBe(refusal));
    expect(cachedKeys()).toEqual(ALL_KEYS);
    expect(staleKeys()).toEqual([]);
    expect(steps).toEqual([]);
  });

  it('stays pending, with the draft already dropped, until the lists are read again', async () => {
    const answers = [Promise.resolve('first read')];
    const secondRead = createDeferred<string>();
    answers.push(secondRead.promise);
    const steps: string[] = [];
    const { result } = await renderHookWithProviders(() => ({
      deletion: useDeleteEntity({
        deleteEntity: () => Promise.resolve(),
        detailQueryKey: DETAIL_KEY,
        dropDraft: () => steps.push('draft dropped'),
        listQueryKeys: [LIST_KEY],
        onDeleted: () => {
          steps.push('caller told');
        },
      }),
      list: useQuery({ queryFn: () => answers.shift() ?? Promise.reject(new Error('no answer')), queryKey: LIST_KEY }),
    }));
    await waitFor(() => expect(result.current.list.data).toBe('first read'));

    act(() => result.current.deletion.mutate());
    await waitFor(() => expect(result.current.list.isFetching).toBe(true));

    expect(steps).toEqual(['draft dropped']);
    expect(result.current.deletion.isPending).toBe(true);

    secondRead.resolve('second read');
    await waitFor(() => expect(result.current.deletion.isPending).toBe(false));
    expect(result.current.list.data).toBe('second read');
    expect(steps).toEqual(['draft dropped', 'caller told']);
  });
});
