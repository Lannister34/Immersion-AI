import type { ScenarioSummaryDto } from '@immersion/contracts/scenarios';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import { formatRelative } from '../../../shared/lib/format-relative';
import { TrashIcon, XIcon } from '../../../shared/ui/icons';
import { StartChatError, useStartChat } from '../../chat-start';
import { useDeleteScenario } from '../mutations/use-delete-scenario';

interface ScenarioRowActionsProps {
  confirmDelete: boolean;
  isDeleting: boolean;
  isStartingChat: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onStartChat: () => void;
}

function ScenarioRowActions({
  confirmDelete,
  isDeleting,
  isStartingChat,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
  onStartChat,
}: ScenarioRowActionsProps) {
  return confirmDelete ? (
    <>
      <button
        className="btn btn--xs btn--danger"
        disabled={isDeleting}
        onClick={onConfirmDelete}
        title="Удалить сценарий"
        type="button"
      >
        {isDeleting ? '…' : 'Удалить'}
      </button>
      <button
        className="btn btn--icon btn--xs"
        disabled={isDeleting}
        onClick={onCancelDelete}
        title="Не удалять"
        type="button"
      >
        <XIcon size={11} />
      </button>
    </>
  ) : (
    <>
      <button className="btn btn--icon btn--xs" onClick={onAskDelete} title="Удалить сценарий" type="button">
        <TrashIcon size={11} />
      </button>
      <button
        className="btn btn--xs btn--primary"
        disabled={isStartingChat}
        onClick={onStartChat}
        title="Начать новый чат по сценарию"
        type="button"
      >
        {isStartingChat ? '…' : 'Начать чат'}
      </button>
    </>
  );
}

interface ScenarioRowProps {
  scenario: ScenarioSummaryDto;
}

export function ScenarioRow({ scenario }: ScenarioRowProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const startChat = useStartChat();
  const deleteMutation = useDeleteScenario(scenario.id, {
    onSuccess: () => {
      setConfirmDelete(false);
    },
  });

  const handleStartChat = () => {
    startChat.start({ scenarioId: scenario.id });
  };

  const handleAskDelete = () => {
    setConfirmDelete(true);
  };

  const handleConfirmDelete = () => {
    deleteMutation.mutate();
  };

  const handleCancelDelete = () => {
    setConfirmDelete(false);
  };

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
        <div className="row gap-4" style={{ position: 'relative', zIndex: 2 }}>
          <ScenarioRowActions
            confirmDelete={confirmDelete}
            isDeleting={deleteMutation.isPending}
            isStartingChat={startChat.isPending}
            onAskDelete={handleAskDelete}
            onCancelDelete={handleCancelDelete}
            onConfirmDelete={handleConfirmDelete}
            onStartChat={handleStartChat}
          />
        </div>
      </div>
    </div>
  );
}
