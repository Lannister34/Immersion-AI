import type { UseMutationResult } from '@tanstack/react-query';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { useDeleteEntity } from '../../../shared/hooks/use-delete-entity';
import { chatListQueryKey } from '../../chats/data';
import { deleteScenario } from '../api/delete-scenario';
import { scenarioDetailQueryKey } from '../queries/scenario-detail-query';
import { scenarioListQueryKey } from '../queries/scenario-list-query';

export interface UseDeleteScenarioOptions {
  onSuccess?: () => void | Promise<void>;
}

export function useDeleteScenario(
  scenarioId: string,
  options: UseDeleteScenarioOptions = {},
): UseMutationResult<void, Error, void> {
  const editorDraftStore = useEditorDraftStore();

  return useDeleteEntity({
    deleteEntity: () => deleteScenario(scenarioId),
    detailQueryKey: scenarioDetailQueryKey(scenarioId),
    dropDraft: () => editorDraftStore.discard('scenario', scenarioId),
    listQueryKeys: [scenarioListQueryKey, chatListQueryKey],
    onDeleted: options.onSuccess,
  });
}
