import type { LorebookSummaryDto } from '@immersion/contracts/lorebooks';
import { Link } from '@tanstack/react-router';

import { formatRelative } from '../../../shared/lib/format-relative';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { BookIcon } from '../../../shared/ui/icons';
import { useDeleteLorebook } from '../mutations/use-delete-lorebook';

interface LorebookRowProps {
  lorebook: LorebookSummaryDto;
}

export function LorebookRow({ lorebook }: LorebookRowProps) {
  const deleteMutation = useDeleteLorebook(lorebook.id);

  return (
    <div className="lorebook-row">
      <Link
        aria-label={`Открыть лорбук: ${lorebook.name}`}
        params={{ lorebookId: lorebook.id }}
        style={{ position: 'absolute', inset: 0, zIndex: 1, cursor: 'pointer' }}
        to="/lorebooks/$lorebookId"
      />
      <div className="row gap-8 lorebook-row__name">
        <BookIcon size={13} stroke="var(--muted)" />
        <strong className="truncate" style={{ fontSize: 'var(--fz-md)' }}>
          {lorebook.name}
        </strong>
      </div>
      <span className="mono tnum lorebook-row__count">{lorebook.entryCount}</span>
      <div className="row gap-4 lorebook-row__tags">
        {lorebook.tags.slice(0, 4).map((tag) => (
          <span className="tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
      <span className="muted mono lorebook-row__time">{formatRelative(lorebook.updatedAt)}</span>
      <div className="row gap-4 lorebook-row__actions">
        <ConfirmDeleteControl
          confirmLabel="Удалить"
          confirmTitle="Удалить лорбук"
          error={deleteMutation.error}
          errorFallback="Не удалось удалить лорбук."
          isPending={deleteMutation.isPending}
          onCancel={deleteMutation.reset}
          onConfirm={() => deleteMutation.mutate()}
          triggerLabel="Удалить лорбук"
          variant="row"
        />
      </div>
    </div>
  );
}
