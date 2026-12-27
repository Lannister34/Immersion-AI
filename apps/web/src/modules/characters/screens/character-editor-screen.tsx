import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { useEditorDraft } from '../../../shared/drafts/use-editor-draft';
import { EditorPage } from '../../../shared/ui/editor-page';
import { StartChatError, useStartChat } from '../../chat-start';
import { CharacterEntityActions } from '../components/character-entity-actions';
import { CharacterForm } from '../components/character-form';
import type { CharacterEditorDraft } from '../hooks/use-character-form';
import { useDeleteCharacter } from '../mutations/use-delete-character';
import { characterDetailQueryOptions } from '../queries/character-detail-query';

export interface CharacterEditorScreenProps {
  characterId: string | null;
}

interface SavedCharacterEditorProps {
  characterId: string;
}

function NewCharacterEditor() {
  const draft = useEditorDraft<CharacterEditorDraft>({ entityId: null, kind: 'character', savedVersion: null });

  return <CharacterForm draft={draft} saved={null} />;
}

function SavedCharacterEditor({ characterId }: SavedCharacterEditorProps) {
  const navigate = useNavigate();
  const detailQuery = useQuery(characterDetailQueryOptions(characterId));
  const detail = detailQuery.data?.character;
  const draft = useEditorDraft<CharacterEditorDraft>({
    entityId: characterId,
    kind: 'character',
    savedVersion: detail?.updatedAt ?? null,
  });
  const remove = useDeleteCharacter(characterId, {
    onSuccess: async () => {
      draft.close();
      await navigate({ to: '/characters' });
    },
  });
  const startChat = useStartChat();

  if (detail) return <CharacterForm draft={draft} saved={{ detail, remove, startChat }} />;

  const { error } = detailQuery;
  return (
    <EditorPage
      actions={
        <CharacterEntityActions
          characterId={characterId}
          isDirty={false}
          isSaving={false}
          remove={remove}
          startChat={startChat}
        />
      }
      crumbs={[
        { label: 'Персонажи', to: '/characters' },
        { label: characterId, strong: true },
      ]}
      loadError={error ? { error, title: 'Не удалось загрузить карточку' } : null}
      notice={<StartChatError message={startChat.errorMessage} />}
      subtitle={error ? 'Не удалось загрузить карточку' : 'Загружаем карточку…'}
      title={error ? 'Персонаж' : 'Загрузка…'}
    />
  );
}

export function CharacterEditorScreen({ characterId }: CharacterEditorScreenProps) {
  return characterId === null ? <NewCharacterEditor /> : <SavedCharacterEditor characterId={characterId} />;
}
