import type { LibraryPromptDetailResponse } from '@immersion/contracts/prompt-library';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { createLibraryPrompt, getLibraryPrompt } from '../api/library-prompt-requests';
import { libraryPromptCopyName } from '../lib/copy-name';
import { libraryPromptDetailQueryKey, libraryPromptListQueryKey } from '../queries/library-prompt-queries';

export function useDuplicateLibraryPrompt(
  promptId: string,
): UseMutationResult<LibraryPromptDetailResponse, Error, void> {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: async () => {
      const { prompt } = await getLibraryPrompt(promptId);
      return createLibraryPrompt({
        keepWorldNotes: prompt.keepWorldNotes,
        name: libraryPromptCopyName(prompt.name),
        text: prompt.text,
      });
    },
    onSuccess: async (response) => {
      queryClient.setQueryData(libraryPromptDetailQueryKey(response.prompt.id), response);
      await queryClient.invalidateQueries({ queryKey: libraryPromptListQueryKey });
      await navigate({ params: { promptId: response.prompt.id }, to: '/prompts/$promptId' });
    },
  });
}
