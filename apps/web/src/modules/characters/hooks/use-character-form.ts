import type { CharacterDetailDto, SaveCharacterCommand } from '@immersion/contracts/characters';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { EditorDraft, EditorDraftNotice, SavedEntity } from '../../../shared/drafts/use-editor-draft';
import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { type EditorForm, useEditorForm } from '../../../shared/forms/use-editor-form';
import { type CharacterFormValues, characterFormSchema } from '../forms/character-form';
import { toCharacterFormValues } from '../forms/character-form-values';
import type { SaveCharacterRequest } from '../mutations/use-save-character';
import type { HeldAvatar } from '../view-models/held-avatar';
import { useHeldAvatar } from './use-held-avatar';

export interface CharacterEditorDraft {
  avatar: File | null;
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
  rebase: (character: CharacterDetailDto) => void;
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
  const [createdId, setCreatedId] = useState<string | null>(null);
  const cardId = detail?.id ?? createdId;
  const heldAvatar = useHeldAvatar(cardId);
  const [avatar, setAvatar] = useState(restored?.avatar ?? null);
  const [concept, setConcept] = useState(restored?.concept ?? '');
  const values = useMemo(() => toCharacterFormValues(detail), [detail]);
  const submittedConceptRef = useRef(concept);
  const remainderRef = useRef<CharacterEditorDraft>({ avatar, concept, fields: values });
  const holdsMore = holdsMoreThanFields({ avatar, concept });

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
    if (!holdsMore) discardDraft();
  }, [discardDraft, holdsMore]);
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

  const avatarToUpload = avatar ? { failure: null, file: avatar } : heldAvatar;

  const holdAvatar = (file: File | null) => {
    if (cardId === null) {
      setAvatar(file);
    } else if (file === null) {
      editorDraftStore.discard('character-avatar', cardId);
    } else {
      editorDraftStore.write('character-avatar', cardId, { failure: null, file }, null);
    }
  };

  const rebase = (character: CharacterDetailDto) => {
    const conceptUsedUp = detail === null && concept === submittedConceptRef.current;
    const remainder: CharacterEditorDraft = {
      avatar: null,
      concept: conceptUsedUp ? '' : concept,
      fields: toCharacterFormValues(character),
    };
    remainderRef.current = remainder;
    setCreatedId(character.id);
    setAvatar(null);
    setConcept(remainder.concept);
    rebaseFields({ entityId: character.id, savedVersion: character.updatedAt, values: remainder.fields });
  };

  return {
    avatar: detail?.avatarUrl ? null : avatarToUpload,
    concept,
    discardAll: () => {
      setAvatar(null);
      setConcept('');
      resetFields();
      discardDraft();
    },
    form,
    holdAvatar,
    isDirty,
    notice: draft.notice,
    rebase,
    resetFields,
    setConcept,
    submit: (send) =>
      submit((command) => {
        submittedConceptRef.current = concept;
        send({ avatar, command });
      }),
  };
}
