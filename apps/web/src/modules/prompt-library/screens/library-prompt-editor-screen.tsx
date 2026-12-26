import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { useEditorDraft } from '../../../shared/drafts/use-editor-draft';
import { EditorPage } from '../../../shared/ui/editor-page';
import { LibraryPromptForm } from '../components/library-prompt-form';
import type { LibraryPromptDraft } from '../hooks/use-library-prompt-form';
import { libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import { useDeleteLibraryPrompt } from '../mutations/use-delete-library-prompt';
import { useDuplicateLibraryPrompt } from '../mutations/use-duplicate-library-prompt';
import { libraryPromptDetailQueryOptions } from '../queries/library-prompt-queries';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';

export interface LibraryPromptEditorScreenProps {
  chatStarter: LibraryPromptChatStarter;
  promptId: string;
}

export function LibraryPromptEditorScreen({ chatStarter, promptId }: LibraryPromptEditorScreenProps) {
  const navigate = useNavigate();
  const detailQuery = useQuery(libraryPromptDetailQueryOptions(promptId));
  const detail = detailQuery.data?.prompt;
  const draft = useEditorDraft<LibraryPromptDraft>({
    entityId: promptId,
    kind: 'library-prompt',
    savedVersion: detail?.updatedAt ?? null,
  });
  const remove = useDeleteLibraryPrompt(promptId, {
    onSuccess: async () => {
      draft.close();
      await navigate({ to: '/prompts' });
    },
  });
  const duplicate = useDuplicateLibraryPrompt(promptId);

  if (detail)
    return <LibraryPromptForm draft={draft} saved={{ actions: { chatStarter, duplicate, remove }, detail }} />;

  const { error } = detailQuery;
  return (
    <EditorPage
      crumbs={[
        { label: 'Промпты', to: '/prompts' },
        { label: promptId, strong: true },
      ]}
      loadError={
        error ? { describeError: libraryPromptErrorMessage, error, title: 'Не удалось загрузить промпт' } : null
      }
      subtitle={error ? 'Не удалось загрузить промпт' : 'Загружаем промпт…'}
      title={error ? 'Промпт' : 'Загрузка…'}
    />
  );
}
