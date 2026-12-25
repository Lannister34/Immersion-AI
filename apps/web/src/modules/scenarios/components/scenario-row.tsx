import type { ScenarioSummaryDto } from '@immersion/contracts/scenarios';
import { Link } from '@tanstack/react-router';

import { formatRelative } from '../../../shared/lib/format-relative';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { StartChatError, useStartChat } from '../../chat-start';
import { useDeleteScenario } from '../mutations/use-delete-scenario';

interface ScenarioRowProps {
  scenario: ScenarioSummaryDto;
}

export function ScenarioRow({ scenario }: ScenarioRowProps) {
  const startChat = useStartChat();
  const deleteMutation = useDeleteScenario(scenario.id);

  return (
    <div className="card card-hover scenario-row">
      <Link
        aria-label={`Открыть сценарий: ${scenario.name}`}
        params={{ scenarioId: scenario.id }}
        style={{ position: 'absolute', inset: 0, zIndex: 1, cursor: 'pointer' }}
        to="/scenarios/$scenarioId"
      />
      <div style={{ minWidth: 0, display: 'grid', gap: 6 }}>
        <strong style={{ fontSize: 'var(--fz-md)' }}>{scenario.name}</strong>
        {scenario.preview ? (
          <div
            className="muted"
            style={{
              fontSize: 'var(--fz-sm)',
              lineHeight: 1.5,
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {scenario.preview}
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 'var(--fz-sm)' }}>
            Без описания.
          </div>
        )}
        {scenario.tags.length > 0 ? (
          <div className="row gap-4" style={{ flexWrap: 'wrap' }}>
            {scenario.tags.slice(0, 8).map((tag) => (
              <span className="tag" key={tag}>
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        <StartChatError message={startChat.errorMessage} />
      </div>
      <div className="col scenario-row__side">
        <span className="muted mono" style={{ fontSize: 'var(--fz-xs)' }}>
          {formatRelative(scenario.updatedAt)}
        </span>
        <div className="row gap-4 scenario-row__actions">
          <ConfirmDeleteControl
            actionsAfter={
              <button
                className="btn btn--xs btn--primary"
                disabled={startChat.isPending}
                onClick={() => startChat.start({ scenarioId: scenario.id })}
                title="Начать новый чат по сценарию"
                type="button"
              >
                {startChat.isPending ? '…' : 'Начать чат'}
              </button>
            }
            confirmLabel="Удалить"
            confirmTitle="Удалить сценарий"
            error={deleteMutation.error}
            errorFallback="Не удалось удалить сценарий."
            isPending={deleteMutation.isPending}
            onCancel={deleteMutation.reset}
            onConfirm={() => deleteMutation.mutate()}
            triggerLabel="Удалить сценарий"
            variant="row"
          />
        </div>
      </div>
    </div>
  );
}
