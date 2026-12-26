import type { SaveScenarioCommand, ScenarioDetailResponse } from '@immersion/contracts/scenarios';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { createScenario, updateScenario } from '../api/save-scenario';
import { scenarioDetailQueryKey } from '../queries/scenario-detail-query';
import { scenarioListQueryKey } from '../queries/scenario-list-query';

export interface UseSaveScenarioOptions {
  onSaved: (response: ScenarioDetailResponse) => void;
}

export function useSaveScenario(
  scenarioId: string | null,
  { onSaved }: UseSaveScenarioOptions,
): UseMutationResult<ScenarioDetailResponse, Error, SaveScenarioCommand> {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (command: SaveScenarioCommand) =>
      scenarioId === null ? createScenario(command) : updateScenario(scenarioId, command),
    onSuccess: async (response) => {
      onSaved(response);
      queryClient.setQueryData(scenarioDetailQueryKey(response.scenario.id), response);
      await queryClient.invalidateQueries({ queryKey: scenarioListQueryKey });
      if (scenarioId === null) {
        await navigate({ params: { scenarioId: response.scenario.id }, to: '/scenarios/$scenarioId' });
      }
    },
  });
}
