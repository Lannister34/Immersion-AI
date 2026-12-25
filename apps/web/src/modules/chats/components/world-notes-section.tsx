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
    <div className="col gap-8 rp__section">
      <div className="row gap-6">
        <label className="row gap-8" htmlFor="chat-world-notes-enabled">
          <input
            aria-describedby="chat-world-notes-hint"
            checked={notes.enabled}
            disabled={editor.isTogglingEnabled}
            id="chat-world-notes-enabled"
            onChange={(event) => editor.setEnabled(event.currentTarget.checked)}
            type="checkbox"
          />
          <span className="rp__section-title">Вести заметки мира</span>
        </label>
        {editor.draft !== null ? <MarkDot title="Есть несохранённые правки" /> : null}
      </div>
      <span className="muted rp__help" id="chat-world-notes-hint">
        Модель сама записывает мир, персонажей, места и сюжетные линии и сверяется с ними в каждом ответе. Править их не
        нужно.
      </span>
      <div className="row gap-6 rp__actions">
        <span className={updateState === 'failed' ? 'error-line error-line--small' : 'dim rp__note'} role="status">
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
          <span className="disclosure__caption">{isOpen ? 'Скрыть заметки' : 'Показать заметки'}</span>
        </button>
      ) : null}

      {canOpen && isOpen ? (
        <>
          <label className="context-tab__field-title" htmlFor="chat-world-notes-text">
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
          <span className="muted rp__note">
            {editor.text.length} / {WORLD_NOTES_TEXT_MAX_LENGTH} · модель дополняет и переписывает этот текст
          </span>

          <label className="context-tab__field-title" htmlFor="chat-world-notes-pinned">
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
          <span className="muted rp__note">
            {editor.pinned.length} / {WORLD_NOTES_PINNED_MAX_LENGTH} · модель это не меняет
          </span>

          {editor.hasConflict ? (
            <div className="alert alert--warn col gap-8 rp__confirm" role="alert">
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
        <span className="error-line error-line--small" role="alert">
          {getApiErrorMessage(editor.error, 'Не удалось сохранить заметки.')}
        </span>
      ) : null}
      {updates.refreshError ? (
        <span className="error-line error-line--small" role="alert">
          {getApiErrorMessage(updates.refreshError, 'Не удалось запустить обновление заметок.')}
        </span>
      ) : null}
    </div>
  );
}
