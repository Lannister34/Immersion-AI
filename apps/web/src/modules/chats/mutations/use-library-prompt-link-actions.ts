import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import type { LibraryPromptDetailDto, LibraryPromptDetailResponse } from '@immersion/contracts/prompt-library';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  createLibraryPrompt,
  isLibraryPromptConflict,
  libraryPromptDetailQueryKey,
  libraryPromptDetailQueryOptions,
  libraryPromptListQueryKey,
  overwriteLibraryPrompt,
  updateLibraryPrompt,
} from '../../prompt-library';
import {
  type LibrarySystemPrompt,
  type SystemPromptChoice,
  systemPromptText,
} from '../view-models/system-prompt-choice';
import type { AutoSavedGenerationSettings } from './use-auto-saved-generation-settings';

export type LibraryPromptLinkCommand =
  | { readonly kind: 'pick'; readonly promptId: string; readonly startedFrom: SystemPromptChoice }
  | {
      readonly kind: 'save-to-source';
      readonly overwrite: boolean;
      readonly startedFrom: LibrarySystemPrompt;
    }
  | {
      readonly keepWorldNotes: boolean;
      readonly kind: 'save-as-new';
      readonly name: string;
      readonly startedFrom: SystemPromptChoice;
    };

export interface WorldNotesLink {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export interface LibraryPromptLinkActions {
  error: unknown;
  failedCommand: LibraryPromptLinkCommand | null;
  isPending: boolean;
  pickLibraryPrompt: (promptId: string) => void;
  resetError: () => void;
  saveAsNew: (name: string) => void;
  saveToSource: (options: { overwrite: boolean }) => void;
}

function originOf(prompt: LibraryPromptDetailDto): ChatSystemPromptOriginDto {
  return { baselineRevision: prompt.revision, baselineText: prompt.text, promptId: prompt.id };
}

export function useLibraryPromptLinkActions(
  form: AutoSavedGenerationSettings,
  worldNotes: WorldNotesLink,
): LibraryPromptLinkActions {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (command: LibraryPromptLinkCommand): Promise<LibraryPromptDetailResponse> => {
      switch (command.kind) {
        case 'pick':
          return queryClient.fetchQuery({ ...libraryPromptDetailQueryOptions(command.promptId), staleTime: 0 });
        case 'save-to-source': {
          const { origin, text } = command.startedFrom;
          if (command.overwrite) return overwriteLibraryPrompt(origin.promptId, { text });
          return updateLibraryPrompt(origin.promptId, { expectedRevision: origin.baselineRevision, text });
        }
        case 'save-as-new':
          return createLibraryPrompt({
            keepWorldNotes: command.keepWorldNotes,
            name: command.name,
            text: systemPromptText(command.startedFrom),
          });
      }
    },
    onError: async (error, command) => {
      if (command.kind === 'save-to-source' && isLibraryPromptConflict(error)) {
        await queryClient.invalidateQueries({
          queryKey: libraryPromptDetailQueryKey(command.startedFrom.origin.promptId),
        });
      }
    },
    onSuccess: async (response, command) => {
      queryClient.setQueryData(libraryPromptDetailQueryKey(response.prompt.id), response);
      if (command.kind !== 'pick') await queryClient.invalidateQueries({ queryKey: libraryPromptListQueryKey });
    },
  });

  const run = (command: LibraryPromptLinkCommand) =>
    mutation.mutate(command, {
      onSuccess: (response) => {
        const origin = originOf(response.prompt);
        if (command.kind !== 'pick') {
          form.relinkSystemPrompt(origin, command.startedFrom);
          return;
        }
        form.replaceSystemPrompt({ kind: 'library', origin, text: response.prompt.text }, command.startedFrom);
        if (response.prompt.keepWorldNotes && !worldNotes.enabled) worldNotes.setEnabled(true);
      },
    });

  const { prompt } = form.draft;

  return {
    error: mutation.error,
    failedCommand: mutation.isError ? (mutation.variables ?? null) : null,
    isPending: mutation.isPending,
    pickLibraryPrompt: (promptId) => run({ kind: 'pick', promptId, startedFrom: prompt }),
    resetError: mutation.reset,
    saveAsNew: (name) => run({ keepWorldNotes: worldNotes.enabled, kind: 'save-as-new', name, startedFrom: prompt }),
    saveToSource: ({ overwrite }) => {
      if (prompt.kind === 'library') run({ kind: 'save-to-source', overwrite, startedFrom: prompt });
    },
  };
}
