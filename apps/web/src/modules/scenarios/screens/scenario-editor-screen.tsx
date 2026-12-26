import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { useEditorDraft } from '../../../shared/drafts/use-editor-draft';
import { EditorPage } from '../../../shared/ui/editor-page';
import { StartChatError, useStartChat } from '../../chat-start';
import { ScenarioEntityActions } from '../components/scenario-entity-actions';
import { ScenarioForm } from '../components/scenario-form';
import type { ScenarioFormValues } from '../forms/scenario-form';
import { useDeleteScenario } from '../mutations/use-delete-scenario';
import { scenarioDetailQueryOptions } from '../queries/scenario-detail-query';

export interface ScenarioEditorScreenProps {
  scenarioId: string | null;
}

interface SavedScenarioEditorProps {
  scenarioId: string;
}

function NewScenarioEditor() {
  const draft = useEditorDraft<ScenarioFormValues>({ entityId: null, kind: 'scenario', savedVersion: null });

  return <ScenarioForm draft={draft} saved={null} />;
}

function SavedScenarioEditor({ scenarioId }: SavedScenarioEditorProps) {
  const navigate = useNavigate();
  const detailQuery = useQuery(scenarioDetailQueryOptions(scenarioId));
  const detail = detailQuery.data?.scenario;
  const draft = useEditorDraft<ScenarioFormValues>({
    entityId: scenarioId,
    kind: 'scenario',
    savedVersion: detail?.updatedAt ?? null,
  });
  const remove = useDeleteScenario(scenarioId, {
    onSuccess: async () => {
      draft.close();
      await navigate({ to: '/scenarios' });
    },
  });
  const startChat = useStartChat();

  if (detail) return <ScenarioForm draft={draft} saved={{ detail, remove, startChat }} />;

  const { error } = detailQuery;
  return (
    <EditorPage
      actions={
        <ScenarioEntityActions
          isDirty={false}
          isSaving={false}
          remove={remove}
          scenarioId={scenarioId}
          startChat={startChat}
        />
      }
      crumbs={[
        { label: 'Сценарии', to: '/scenarios' },
        { label: scenarioId, strong: true },
      ]}
      loadError={error ? { error, title: 'Не удалось загрузить сценарий' } : null}
      notice={<StartChatError message={startChat.errorMessage} />}
      subtitle={error ? 'Не удалось загрузить сценарий' : 'Загружаем сценарий…'}
      title={error ? 'Сценарий' : 'Загрузка…'}
    />
  );
}

export function ScenarioEditorScreen({ scenarioId }: ScenarioEditorScreenProps) {
  return scenarioId === null ? <NewScenarioEditor /> : <SavedScenarioEditor scenarioId={scenarioId} />;
}
