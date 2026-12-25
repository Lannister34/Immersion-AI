import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { Topbar } from '../../../shared/ui/topbar';
import { LibraryPromptForm } from '../components/library-prompt-form';
import { libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import { useDeleteLibraryPrompt } from '../mutations/use-delete-library-prompt';
import { useDuplicateLibraryPrompt } from '../mutations/use-duplicate-library-prompt';
import { libraryPromptDetailQueryOptions } from '../queries/library-prompt-queries';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';

export interface LibraryPromptEditorScreenProps {
  chatStarter: LibraryPromptChatStarter;
  promptId: string;
}

interface PromptLoadStateProps {
  error: unknown;
  promptId: string;
}

function PromptLoadState({ error, promptId }: PromptLoadStateProps) {
  const failed = error !== null;

  return (
    <main className="main">
      <Topbar
        crumbs={[
          { label: 'Промпты', to: '/prompts' },
          { label: promptId, strong: true },
        ]}
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div style={{ minWidth: 0 }}>
              <h1 className="page__title" style={{ overflowWrap: 'anywhere' }}>
                {failed ? 'Промпт' : 'Загрузка…'}
              </h1>
              <div className="page__sub">{failed ? 'Не удалось загрузить промпт' : 'Загружаем промпт…'}</div>
            </div>
          </div>
        </div>
        <div className="page__body">
          {failed ? (
            <div className="empty">
              <h2>Не удалось загрузить промпт</h2>
              <p>{libraryPromptErrorMessage(error, 'Проверьте API и повторите попытку.')}</p>
            </div>
          ) : null}
        </div>
      </div>
    </main>
  );
}

export function LibraryPromptEditorScreen({ chatStarter, promptId }: LibraryPromptEditorScreenProps) {
  const navigate = useNavigate();
  const detailQuery = useQuery(libraryPromptDetailQueryOptions(promptId));
  const remove = useDeleteLibraryPrompt(promptId, {
    onSuccess: async () => {
      await navigate({ to: '/prompts' });
    },
  });
  const duplicate = useDuplicateLibraryPrompt(promptId);
  const detail = detailQuery.data?.prompt;

  if (!detail) return <PromptLoadState error={detailQuery.error} promptId={promptId} />;
  return <LibraryPromptForm saved={{ actions: { chatStarter, duplicate, remove }, detail }} />;
}
