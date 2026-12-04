import type {
  ChatMessageDto,
  ChatSessionDto,
  ChatWorldNotesDto,
  UpdateChatWorldNotesCommand,
} from '@immersion/contracts/chats';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { chatReplyPromptPreviewQueryBaseKey } from '../../generation';
import { setChatWorldNotesEnabled } from '../api/set-chat-world-notes-enabled';
import { updateChatWorldNotes } from '../api/update-chat-world-notes';
import { chatSessionQueryKey } from '../queries/chat-session-query';
import { useWorldNotesUpdates, type WorldNotesUpdates } from '../queries/use-world-notes-updates';
import { isWorldNotesConflict } from '../view-models/world-notes-conflict';

export interface WorldNotesDraft {
  baseRevision: number;
  pinned: string;
  text: string;
}

export interface WorldNotesSaveOptions {
  overwrite?: boolean;
}

export interface WorldNotesEditor {
  discard: () => void;
  draft: WorldNotesDraft | null;
  enabled: boolean;
  error: unknown;
  hasConflict: boolean;
  isSaving: boolean;
  isTogglingEnabled: boolean;
  notes: ChatWorldNotesDto;
  pinned: string;
  save: (options?: WorldNotesSaveOptions) => void;
  setEnabled: (enabled: boolean) => void;
  setPinned: (value: string) => void;
  setText: (value: string) => void;
  text: string;
  updates: WorldNotesUpdates;
}

export function useWorldNotesEditor(
  chatId: string,
  notes: ChatWorldNotesDto,
  messages: readonly ChatMessageDto[],
): WorldNotesEditor {
  const queryClient = useQueryClient();
  const updates = useWorldNotesUpdates(chatId, notes, messages);
  const [draft, setDraft] = useState<WorldNotesDraft | null>(null);

  const adoptNotes = (session: ChatSessionDto) => {
    queryClient.setQueryData(chatSessionQueryKey(chatId), session);
    void queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(chatId) });
    void queryClient.invalidateQueries({ queryKey: chatReplyPromptPreviewQueryBaseKey(chatId) });
  };

  const saveMutation = useMutation({
    mutationFn: (command: UpdateChatWorldNotesCommand) => updateChatWorldNotes(chatId, command),
    onError: async (error) => {
      if (isWorldNotesConflict(error)) {
        await queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(chatId) });
      }
    },
    onSuccess: (session) => {
      adoptNotes(session);
      setDraft(null);
    },
  });

  const enabledMutation = useMutation({
    mutationFn: (enabled: boolean) => setChatWorldNotesEnabled(chatId, enabled),
    onSuccess: adoptNotes,
  });

  const edit = (patch: Partial<Pick<WorldNotesDraft, 'pinned' | 'text'>>) => {
    saveMutation.reset();
    setDraft((current) => ({
      ...(current ?? { baseRevision: notes.revision, pinned: notes.pinned, text: notes.text }),
      ...patch,
    }));
  };

  const revisionMoved = draft !== null && draft.baseRevision !== notes.revision;
  const conflictError = isWorldNotesConflict(saveMutation.error);

  return {
    discard: () => {
      saveMutation.reset();
      setDraft(null);
    },
    draft,
    enabled: notes.enabled,
    error: conflictError ? null : (saveMutation.error ?? enabledMutation.error),
    hasConflict: revisionMoved || conflictError,
    isSaving: saveMutation.isPending,
    isTogglingEnabled: enabledMutation.isPending,
    notes,
    pinned: draft?.pinned ?? notes.pinned,
    save: ({ overwrite = false } = {}) => {
      if (draft === null) return;
      saveMutation.mutate({
        expectedRevision: overwrite ? notes.revision : draft.baseRevision,
        pinned: draft.pinned,
        text: draft.text,
      });
    },
    setEnabled: (enabled) => {
      enabledMutation.reset();
      enabledMutation.mutate(enabled);
    },
    setPinned: (value) => edit({ pinned: value }),
    setText: (value) => edit({ text: value }),
    text: draft?.text ?? notes.text,
    updates,
  };
}
