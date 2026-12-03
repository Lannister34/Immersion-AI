import { WORLD_NOTES_PINNED_MAX_LENGTH, WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { ChevronRightIcon } from '../../../shared/ui/icons';
import type { WorldNotesEditor } from '../mutations/use-world-notes-editor';
import { worldNotesStatusText } from '../view-models/world-notes-status';
import { MarkDot } from './mark-dot';

export interface WorldNotesSectionProps {
  editor: WorldNotesEditor;
}

export function WorldNotesSection({ editor }: WorldNotesSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { notes } = editor;
  const hasContent = notes.text.length > 0 || notes.pinned.length > 0;
  const canOpen = notes.enabled || hasContent || editor.draft !== null;
  const busy = editor.isSaving;
  const { updates } = editor;
  const updateState = updates.status?.state ?? 'idle';
  const isUpdating = updateState === 'queued' || updateState === 'running';
  const canRefresh =
    notes.enabled &&
    !isUpdating &&
    (notes.behindTranscript || notes.coveredMessageCount !== null || updateState === 'failed');

  return (
    <div className="col gap-8" style={{ borderTop: '1px solid var(--hairline)', paddingTop: 14 }}>
      <div className="row gap-6" style={{ alignItems: 'center' }}>
        <label className="row gap-8" htmlFor="chat-world-notes-enabled" style={{ alignItems: 'center' }}>
          <input
            aria-describedby="chat-world-notes-hint"
            checked={notes.enabled}
            disabled={editor.isTogglingEnabled}
            id="chat-world-notes-enabled"
            onChange={(event) => editor.setEnabled(event.currentTarget.checked)}
            type="checkbox"
          />
          <span style={{ fontSize: 'var(--fz-sm)', fontWeight: 600 }}>Вести заметки мира</span>
        </label>
        {editor.draft !== null ? <MarkDot title="Есть несохранённые правки" /> : null}
      </div>
      <span className="muted" id="chat-world-notes-hint" style={{ fontSize: 'var(--fz-2xs)', lineHeight: 1.5 }}>
        Модель сама записывает мир, персонажей, места и сюжетные линии и сверяется с ними в каждом ответе. Править их не
        нужно.
      </span>
      <div className="row gap-6" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <span
          role="status"
          style={{
            color: updateState === 'failed' ? 'var(--danger)' : 'var(--muted-dim)',
            fontSize: 'var(--fz-2xs)',
          }}
        >
          {worldNotesStatusText(notes, updates.status)}
        </span>
        {canRefresh ? (
          <button
            className="btn btn--xs btn--ghost-bordered"
            disabled={updates.isRefreshing}
            onClick={updates.refresh}
            type="button"
          >
            Обновить сейчас
          </button>
        ) : null}
      </div>

      {canOpen ? (
        <button
          className="disclosure"
          data-open={isOpen ? 'true' : 'false'}
          onClick={() => setIsOpen((current) => !current)}
          type="button"
        >
          <ChevronRightIcon className="chevron" size={13} />
          <span style={{ fontSize: 'var(--fz-xs)' }}>{isOpen ? 'Скрыть заметки' : 'Показать заметки'}</span>
        </button>
      ) : null}

      {canOpen && isOpen ? (
        <>
          <label htmlFor="chat-world-notes-text" style={{ fontSize: 'var(--fz-xs)', fontWeight: 600 }}>
            Заметки
          </label>
          <textarea
            autoComplete="off"
            className="textarea"
            disabled={busy}
            id="chat-world-notes-text"
            maxLength={WORLD_NOTES_TEXT_MAX_LENGTH}
            onChange={(event) => editor.setText(event.currentTarget.value)}
            placeholder="Здесь появится то, что модель установила о мире."
            rows={10}
            value={editor.text}
          />
          <span className="muted" style={{ fontSize: 'var(--fz-2xs)' }}>
            {editor.text.length} / {WORLD_NOTES_TEXT_MAX_LENGTH} · модель дополняет и переписывает этот текст
          </span>

          <label htmlFor="chat-world-notes-pinned" style={{ fontSize: 'var(--fz-xs)', fontWeight: 600 }}>
            Закреплено вами
          </label>
          <textarea
            autoComplete="off"
            className="textarea"
            disabled={busy}
            id="chat-world-notes-pinned"
            maxLength={WORLD_NOTES_PINNED_MAX_LENGTH}
            onChange={(event) => editor.setPinned(event.currentTarget.value)}
            placeholder="Факты, которые модель не должна менять."
            rows={3}
            value={editor.pinned}
          />
          <span className="muted" style={{ fontSize: 'var(--fz-2xs)' }}>
            {editor.pinned.length} / {WORLD_NOTES_PINNED_MAX_LENGTH} · модель это не меняет
          </span>

          {editor.hasConflict ? (
            <div
              className="alert alert--warn col gap-8"
              role="alert"
              style={{ borderRadius: 8, fontSize: 'var(--fz-2xs)' }}
            >
              <span>Заметки изменились, пока вы их правили.</span>
              <div className="row gap-6">
                <button
                  className="btn btn--xs btn--ghost-bordered"
                  disabled={busy}
                  onClick={() => editor.save({ overwrite: true })}
                  type="button"
                >
                  Сохранить поверх
                </button>
                <button
                  className="btn btn--xs btn--ghost-bordered"
                  disabled={busy}
                  onClick={editor.discard}
                  type="button"
                >
                  Взять новую версию
                </button>
              </div>
            </div>
          ) : null}
          {editor.draft !== null && !editor.hasConflict ? (
            <div className="row gap-6">
              <button
                className="btn btn--xs btn--ghost-bordered"
                disabled={busy}
                onClick={() => editor.save()}
                type="button"
              >
                Сохранить
              </button>
              <button
                className="btn btn--xs btn--ghost-bordered"
                disabled={busy}
                onClick={editor.discard}
                type="button"
              >
                Отменить
              </button>
            </div>
          ) : null}
        </>
      ) : null}
      {editor.error ? (
        <span role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fz-2xs)' }}>
          {getApiErrorMessage(editor.error, 'Не удалось сохранить заметки.')}
        </span>
      ) : null}
      {updates.refreshError ? (
        <span role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fz-2xs)' }}>
          {getApiErrorMessage(updates.refreshError, 'Не удалось запустить обновление заметок.')}
        </span>
      ) : null}
    </div>
  );
}
