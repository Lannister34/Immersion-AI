import { useCallback, useRef, useState } from 'react';

import { structurallyEqual } from '../lib/structurally-equal';
import type { EditorDraftKind } from './editor-draft-store';
import { useEditorDraftStore } from './use-editor-draft-store';

export interface EditorDraftOptions {
  entityId: string | null;
  kind: EditorDraftKind;
  savedVersion: string | null;
}

export interface EditorDraftNotice {
  conflict: boolean;
}

export interface SavedEntity {
  entityId: string;
  savedVersion: string | null;
}

export interface EditorDraft<T> {
  close: () => void;
  discard: () => void;
  dismissNotice: () => void;
  markSaved: (saved?: SavedEntity, laterEdits?: T | null) => void;
  notice: EditorDraftNotice | null;
  restored: T | null;
  track: (values: T, isPristine: boolean) => void;
}

interface Save extends SavedEntity {
  replacedVersion: string | null;
}

type NoticeState = 'closed' | 'dismissed' | 'open';

export function useEditorDraft<T>({ entityId, kind, savedVersion }: EditorDraftOptions): EditorDraft<T> {
  const store = useEditorDraftStore();
  const [snapshot] = useState(() => store.read<T>(kind, entityId));
  const [noticeState, setNoticeState] = useState<NoticeState>(snapshot === null ? 'closed' : 'open');
  const closedRef = useRef(false);
  const ownDraftRef = useRef<T | null>(snapshot?.values ?? null);
  const [lastSave, setLastSave] = useState<Save | null>(null);
  const lastSaveRef = useRef<Save | null>(null);
  const draftId = lastSave?.entityId ?? entityId;
  const draftVersion = lastSave?.replacedVersion === savedVersion ? lastSave.savedVersion : savedVersion;

  const discard = useCallback(() => {
    store.discard(kind, draftId);
    ownDraftRef.current = null;
    setNoticeState('closed');
  }, [draftId, kind, store]);

  const track = useCallback(
    (values: T, isPristine: boolean) => {
      if (closedRef.current || lastSaveRef.current !== lastSave) return;
      if (isPristine) {
        discard();
        return;
      }
      store.write(kind, draftId, values, draftVersion);
      ownDraftRef.current = values;
    },
    [discard, draftId, draftVersion, kind, lastSave, store],
  );

  const close = useCallback(() => {
    closedRef.current = true;
    discard();
  }, [discard]);

  const markSaved = useCallback(
    (saved?: SavedEntity, laterEdits: T | null = null) => {
      if (saved) {
        const save: Save = { ...saved, replacedVersion: savedVersion };
        lastSaveRef.current = save;
        setLastSave(save);
      } else if (entityId === null) {
        closedRef.current = true;
      }

      const stored = store.read<T>(kind, draftId)?.values ?? null;
      const isReplacedByLaterVisit = !structurallyEqual(stored, ownDraftRef.current);
      if (isReplacedByLaterVisit) return;

      discard();
      if (saved && laterEdits !== null) {
        store.write(kind, saved.entityId, laterEdits, saved.savedVersion);
        ownDraftRef.current = laterEdits;
      }
    },
    [discard, draftId, entityId, kind, savedVersion, store],
  );

  const dismissNotice = useCallback(() => {
    setNoticeState((current) => (current === 'open' ? 'dismissed' : current));
  }, []);

  const conflict =
    snapshot !== null &&
    snapshot.baseVersion !== null &&
    savedVersion !== null &&
    snapshot.baseVersion !== savedVersion;
  const showNotice = noticeState === 'open' || (noticeState === 'dismissed' && conflict);

  return {
    close,
    discard,
    dismissNotice,
    markSaved,
    notice: showNotice ? { conflict } : null,
    restored: snapshot?.values ?? null,
    track,
  };
}
