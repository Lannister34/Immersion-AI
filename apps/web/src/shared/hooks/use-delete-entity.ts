import { type QueryKey, type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

export interface DeleteEntityOptions {
  deleteEntity: () => Promise<void>;
  detailQueryKey: QueryKey;
  dropDraft: () => void;
  listQueryKeys: readonly QueryKey[];
  onDeleted?: (() => void | Promise<void>) | undefined;
}

export function useDeleteEntity({
  deleteEntity,
  detailQueryKey,
  dropDraft,
  listQueryKeys,
  onDeleted,
}: DeleteEntityOptions): UseMutationResult<void, Error, void> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => deleteEntity(),
    onSuccess: async () => {
      dropDraft();
      queryClient.removeQueries({ queryKey: detailQueryKey });
      await Promise.all(listQueryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      await onDeleted?.();
    },
  });
}
