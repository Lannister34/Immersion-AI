import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { FieldValues } from 'react-hook-form';

import type { EditorDraft, SavedEntity } from '../drafts/use-editor-draft';
import { type EntityForm, type EntityFormConfig, useEntityForm } from './use-entity-form';

export type EditorFormDraft<TValues> = Pick<EditorDraft<TValues>, 'discard' | 'markSaved' | 'restored' | 'track'>;

export interface EditorFormConfig<TValues extends FieldValues, TCommand> extends EntityFormConfig<TValues, TCommand> {
  draft: EditorFormDraft<TValues>;
}

export interface SavedEntityValues<TValues> extends SavedEntity {
  values: TValues;
}

export interface EditorForm<TValues extends FieldValues, TCommand>
  extends Pick<EntityForm<TValues, TCommand>, 'discard' | 'form' | 'isDirty' | 'submit'> {
  adopt: (saved: SavedEntityValues<TValues>) => void;
  rebase: (saved: SavedEntityValues<TValues>) => void;
}

export function useEditorForm<TValues extends FieldValues, TCommand>({
  draft,
  schema,
  values,
}: EditorFormConfig<TValues, TCommand>): EditorForm<TValues, TCommand> {
  const entityForm = useEntityForm({ schema, values });
  const { adopt: adoptValues, discard: discardEdits, form, rebase: rebaseValues, restore, submit } = entityForm;
  const { discard: discardDraft, markSaved, track } = draft;
  const [restored] = useState(() => draft.restored);
  const [isRestoring, setIsRestoring] = useState(restored !== null);
  const isDirty = isRestoring || entityForm.isDirty;
  const current = form.watch();

  useLayoutEffect(() => {
    if (restored === null) return;
    restore(restored);
    setIsRestoring(false);
  }, [restore, restored]);

  useEffect(() => {
    if (!isRestoring) track(current, !isDirty);
  }, [current, isDirty, isRestoring, track]);

  const adopt = useCallback(
    ({ values: savedValues, ...entity }: SavedEntityValues<TValues>) => {
      markSaved(entity);
      adoptValues(savedValues);
    },
    [adoptValues, markSaved],
  );
  const rebase = useCallback(
    ({ values: savedValues, ...entity }: SavedEntityValues<TValues>) => {
      markSaved(entity, rebaseValues(savedValues));
    },
    [markSaved, rebaseValues],
  );
  const discard = useCallback(() => {
    discardEdits();
    discardDraft();
  }, [discardDraft, discardEdits]);

  return { adopt, discard, form, isDirty, rebase, submit };
}
