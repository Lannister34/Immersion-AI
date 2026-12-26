import type { CharacterDetailDto, SaveCharacterCommand } from '@immersion/contracts/characters';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { EditorDraft, EditorDraftNotice, SavedEntity } from '../../../shared/drafts/use-editor-draft';
import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { commandsDiffer } from '../../../shared/forms/commands-differ';
import { type EditorForm, useEditorForm } from '../../../shared/forms/use-editor-form';
import type { SavedCharacterOutcome } from '../api/create-character-with-avatar';
import { type CharacterFormValues, characterFormSchema } from '../forms/character-form';
import { toCharacterFormValues } from '../forms/character-form-values';
import type { SaveCharacterRequest } from '../mutations/use-save-character';
import type { HeldAvatar } from '../view-models/held-avatar';

export interface CharacterEditorDraft {
  avatar: HeldAvatar | null;
  concept: string;
  fields: CharacterFormValues;
}

export interface CharacterFormConfig {
  detail: CharacterDetailDto | null;
  draft: EditorDraft<CharacterEditorDraft>;
}

export interface CharacterFormState
  extends Pick<EditorForm<CharacterFormValues, SaveCharacterCommand>, 'form' | 'isDirty'> {
  avatar: HeldAvatar | null;
  concept: string;
  discardAll: () => void;
  holdAvatar: (file: File | null) => void;
  notice: EditorDraftNotice | null;
  rebase: (outcome: SavedCharacterOutcome) => void;
  resetFields: () => void;
  setConcept: (concept: string) => void;
  submit: (
    send: (request: SaveCharacterRequest) => void,
  ) => ReturnType<EditorForm<CharacterFormValues, SaveCharacterCommand>['submit']>;
}

function holdsMoreThanFields({ avatar, concept }: Omit<CharacterEditorDraft, 'fields'>): boolean {
  return avatar !== null || concept.trim().length > 0;
}

export function useCharacterForm({ detail, draft }: CharacterFormConfig): CharacterFormState {
  const { discard: discardDraft, markSaved: markDraftSaved, restored, track: trackDraft } = draft;
  const editorDraftStore = useEditorDraftStore();
  const [avatar, setAvatar] = useState(restored?.avatar ?? null);
  const [concept, setConcept] = useState(restored?.concept ?? '');
  const values = useMemo(() => toCharacterFormValues(detail), [detail]);
  const submittedConceptRef = useRef(concept);
  const remainderRef = useRef<CharacterEditorDraft>({ avatar, concept, fields: values });
  const holdsMore = holdsMoreThanFields({ avatar, concept });
  const holdsInputBesideFields = holdsMoreThanFields({ avatar: detail === null ? avatar : null, concept });
  const [hasRestoredInput] = useState(
    () => restored !== null && (holdsInputBesideFields || commandsDiffer(characterFormSchema, restored.fields, values)),
  );

  const track = useCallback(
    (fields: CharacterFormValues, isPristine: boolean) =>
      trackDraft({ avatar, concept, fields }, isPristine && !holdsMore),
    [avatar, concept, holdsMore, trackDraft],
  );
  const markSaved = useCallback(
    (saved?: SavedEntity, laterFields: CharacterFormValues | null = null) => {
      const remainder = { ...remainderRef.current, ...(laterFields && { fields: laterFields }) };
      markDraftSaved(saved, laterFields || holdsMoreThanFields(remainder) ? remainder : null);
    },
    [markDraftSaved],
  );
  const discardFieldsDraft = useCallback(() => {
    if (!holdsInputBesideFields) discardDraft();
  }, [discardDraft, holdsInputBesideFields]);
  const {
    discard: resetFields,
    form,
    isDirty,
    rebase: rebaseFields,
    submit,
  } = useEditorForm({
    draft: { discard: discardFieldsDraft, markSaved, restored: restored?.fields ?? null, track },
    schema: characterFormSchema,
    values,
  });

  if (avatar !== null && detail?.avatarUrl) setAvatar(null);

  const rebase = ({ character, failedAvatar }: SavedCharacterOutcome) => {
    const conceptUsedUp = detail === null && concept === submittedConceptRef.current;
    const remainder: CharacterEditorDraft = {
      avatar: detail === null ? failedAvatar : avatar,
      concept: conceptUsedUp ? '' : concept,
      fields: toCharacterFormValues(character),
    };
    remainderRef.current = remainder;
    setAvatar(remainder.avatar);
    setConcept(remainder.concept);
    rebaseFields({ entityId: character.id, savedVersion: character.updatedAt, values: remainder.fields });

    if (failedAvatar !== null && editorDraftStore.read('character', character.id) === null) {
      editorDraftStore.write('character', character.id, remainder, character.updatedAt);
    }
  };

  return {
    avatar,
    concept,
    discardAll: () => {
      if (detail === null) setAvatar(null);
      setConcept('');
      resetFields();
      discardDraft();
    },
    form,
    holdAvatar: (file) => setAvatar(file && { failure: null, file }),
    isDirty,
    notice: hasRestoredInput ? draft.notice : null,
    rebase,
    resetFields,
    setConcept,
    submit: (send) =>
      submit((command) => {
        submittedConceptRef.current = concept;
        send({ avatar: avatar?.file ?? null, command });
      }),
  };
}
