import type { CreateLibraryPromptCommand, LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { EditorDraft, SavedEntity } from '../../../shared/drafts/use-editor-draft';
import { type EditorForm, type SavedEntityValues, useEditorForm } from '../../../shared/forms/use-editor-form';
import { type LibraryPromptFormValues, libraryPromptFormSchema } from '../forms/library-prompt-form';
import { showsLibraryPrompt, toLibraryPromptFormValues } from '../forms/library-prompt-form-values';

export interface LibraryPromptDraft extends LibraryPromptFormValues {
  baseRevision: string | null;
}

export interface LibraryPromptFormConfig {
  detail: LibraryPromptDetailDto | null;
  draft: EditorDraft<LibraryPromptDraft>;
}

export interface LibraryPromptFormState
  extends Pick<
    EditorForm<LibraryPromptFormValues, CreateLibraryPromptCommand>,
    'discard' | 'form' | 'isDirty' | 'submit'
  > {
  adopt: (saved: LibraryPromptDetailDto) => void;
  baseRevision: string | null;
  rebase: (saved: LibraryPromptDetailDto) => void;
}

function withoutRevision({ keepWorldNotes, name, text }: LibraryPromptDraft): LibraryPromptFormValues {
  return { keepWorldNotes, name, text };
}

function savedValuesOf(prompt: LibraryPromptDetailDto): SavedEntityValues<LibraryPromptFormValues> {
  return { entityId: prompt.id, savedVersion: prompt.updatedAt, values: toLibraryPromptFormValues(prompt) };
}

export function useLibraryPromptForm({ detail, draft }: LibraryPromptFormConfig): LibraryPromptFormState {
  const { discard: discardDraft, markSaved: markDraftSaved, restored, track: trackDraft } = draft;
  const [baseRevision, setBaseRevision] = useState(restored ? restored.baseRevision : (detail?.revision ?? null));
  const savedRevisionRef = useRef(baseRevision);
  const track = useCallback(
    (current: LibraryPromptFormValues, isPristine: boolean) => trackDraft({ ...current, baseRevision }, isPristine),
    [baseRevision, trackDraft],
  );
  const markSaved = useCallback(
    (saved?: SavedEntity, laterEdits: LibraryPromptFormValues | null = null) =>
      markDraftSaved(saved, laterEdits && { ...laterEdits, baseRevision: savedRevisionRef.current }),
    [markDraftSaved],
  );
  const values = useMemo(() => toLibraryPromptFormValues(detail), [detail]);
  const { adopt, discard, form, isDirty, rebase, submit } = useEditorForm({
    draft: { discard: discardDraft, markSaved, restored: restored && withoutRevision(restored), track },
    schema: libraryPromptFormSchema,
    values,
  });

  if (detail && baseRevision !== detail.revision && !isDirty && showsLibraryPrompt(form.getValues(), detail)) {
    setBaseRevision(detail.revision);
  }

  const standOn = (saved: LibraryPromptDetailDto) => {
    savedRevisionRef.current = saved.revision;
    setBaseRevision(saved.revision);
  };

  return {
    adopt: (saved) => {
      standOn(saved);
      adopt(savedValuesOf(saved));
    },
    baseRevision,
    discard,
    form,
    isDirty,
    rebase: (saved) => {
      standOn(saved);
      rebase(savedValuesOf(saved));
    },
    submit,
  };
}
