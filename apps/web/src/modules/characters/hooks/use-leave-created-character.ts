import { useNavigate } from '@tanstack/react-router';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';

export function useLeaveCreatedCharacter(): (createdId: string) => Promise<void> {
  const editorDraftStore = useEditorDraftStore();
  const navigate = useNavigate();

  return async (createdId) => {
    const hasUnsavedWork =
      editorDraftStore.read('character', createdId) !== null ||
      editorDraftStore.read('character-avatar', createdId) !== null;
    if (hasUnsavedWork) {
      await navigate({ params: { characterId: createdId }, to: '/characters/$characterId' });
    } else {
      await navigate({ to: '/characters' });
    }
  };
}
