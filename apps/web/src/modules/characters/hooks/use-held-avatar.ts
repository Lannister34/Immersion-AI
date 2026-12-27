import { useSyncExternalStore } from 'react';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import type { HeldAvatar } from '../view-models/held-avatar';

export function useHeldAvatar(characterId: string | null): HeldAvatar | null {
  const { read, subscribe } = useEditorDraftStore();

  return useSyncExternalStore(subscribe, () =>
    characterId === null ? null : (read<HeldAvatar>('character-avatar', characterId)?.values ?? null),
  );
}
