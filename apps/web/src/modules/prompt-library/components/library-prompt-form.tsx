import {
  LIBRARY_PROMPT_NAME_MAX_LENGTH,
  LIBRARY_PROMPT_TEXT_MAX_LENGTH,
  type LibraryPromptDetailDto,
  type LibraryPromptDetailResponse,
} from '@immersion/contracts/prompt-library';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Topbar } from '../../../app/layout/topbar';
import { useEditorDraft } from '../../../shared/drafts/use-editor-draft';
import { formatRelative } from '../../../shared/lib/format-relative';
import { DraftRestoredNotice } from '../../../shared/ui/draft-restored-notice';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { Field } from '../../../shared/ui/field';
import { ChatIcon, CopyIcon, DownloadIcon, TrashIcon } from '../../../shared/ui/icons';
import { TemplateTextarea } from '../../../shared/ui/template-textarea';
import { createLibraryPrompt, overwriteLibraryPrompt, updateLibraryPrompt } from '../api/library-prompt-requests';
import { isLibraryPromptConflict, libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import { libraryPromptFileName, serializeLibraryPromptFile } from '../lib/library-prompt-file';
import type { LibraryPromptChatStarter } from '../library-prompt-chat-starter';
import {
  libraryPromptDetailQueryKey,
  libraryPromptDetailQueryOptions,
  libraryPromptListQueryKey,
} from '../queries/library-prompt-queries';

export interface LibraryPromptEntityActions {
  chatStarter: LibraryPromptChatStarter;
  duplicate: UseMutationResult<LibraryPromptDetailResponse, Error, void>;
  remove: UseMutationResult<void, Error, void>;
}

export interface SavedLibraryPrompt {
  actions: LibraryPromptEntityActions;
  detail: LibraryPromptDetailDto;
}

export interface LibraryPromptFormProps {
  saved: SavedLibraryPrompt | null;
}

interface LibraryPromptFormState {
  baseRevision: string | null;
  keepWorldNotes: boolean;
  name: string;
  text: string;
}

const EMPTY_FORM: LibraryPromptFormState = { baseRevision: null, keepWorldNotes: false, name: '', text: '' };

function formStateOf(prompt: LibraryPromptDetailDto): LibraryPromptFormState {
  return { baseRevision: prompt.revision, keepWorldNotes: prompt.keepWorldNotes, name: prompt.name, text: prompt.text };
}

function sameContent(left: LibraryPromptFormState, right: LibraryPromptFormState): boolean {
  return (
    left.name.trim() === right.name.trim() && left.text === right.text && left.keepWorldNotes === right.keepWorldNotes
  );
}

export function LibraryPromptForm({ saved }: LibraryPromptFormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detail = saved?.detail ?? null;
  const isReadOnly = detail?.builtIn ?? false;

  const initialState = useMemo<LibraryPromptFormState>(() => (detail ? formStateOf(detail) : EMPTY_FORM), [detail]);
  const editorDraft = useEditorDraft<LibraryPromptFormState>({
    entityId: detail?.id ?? null,
    kind: 'library-prompt',
    savedVersion: detail?.updatedAt ?? null,
  });
  const [form, setForm] = useState<LibraryPromptFormState>(() =>
    editorDraft.restored ? { ...initialState, ...editorDraft.restored } : initialState,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const appliedInitialStateRef = useRef(initialState);

  useEffect(() => {
    const previous = appliedInitialStateRef.current;
    appliedInitialStateRef.current = initialState;
    setForm((current) =>
      sameContent(current, previous) || sameContent(current, initialState) ? initialState : current,
    );
  }, [initialState]);

  const isDirty = !isReadOnly && !sameContent(form, initialState);
  const { track: trackDraft } = editorDraft;

  useEffect(() => {
    if (!isReadOnly) trackDraft(form, !isDirty);
  }, [form, isDirty, isReadOnly, trackDraft]);

  const saveMutation = useMutation({
    mutationFn: async ({ overwrite }: { overwrite: boolean }) => {
      const command = { keepWorldNotes: form.keepWorldNotes, name: form.name.trim(), text: form.text };
      if (detail === null) return createLibraryPrompt(command);
      if (overwrite) return overwriteLibraryPrompt(detail.id, command);
      if (form.baseRevision === null) throw new Error('Промпт ещё не загружен.');
      return updateLibraryPrompt(detail.id, { ...command, expectedRevision: form.baseRevision });
    },
    onSuccess: async (response) => {
      editorDraft.markSaved();
      setForm((current) => ({ ...current, baseRevision: response.prompt.revision }));
      queryClient.setQueryData(libraryPromptDetailQueryKey(response.prompt.id), response);
      await queryClient.invalidateQueries({ queryKey: libraryPromptListQueryKey });
      if (detail === null) {
        await navigate({ params: { promptId: response.prompt.id }, to: '/prompts/$promptId' });
      }
    },
  });

  const reloadMutation = useMutation({
    mutationFn: (promptId: string) =>
      queryClient.fetchQuery({ ...libraryPromptDetailQueryOptions(promptId), staleTime: 0 }),
    onSuccess: (response) => {
      saveMutation.reset();
      setForm(formStateOf(response.prompt));
      editorDraft.discard();
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isDirty || form.name.trim().length === 0 || form.text.trim().length === 0) return;
    reloadMutation.reset();
    saveMutation.mutate({ overwrite: false });
  };

  const removeError = saved?.actions.remove.error ?? null;
  const duplicateError = saved?.actions.duplicate.error ?? null;
  const chatStarter = saved?.actions.chatStarter ?? null;
  const startChatError = detail && chatStarter?.failedPromptId === detail.id ? chatStarter.error : null;
  const busy = saveMutation.isPending || reloadMutation.isPending || (saved?.actions.remove.isPending ?? false);
  const hasConflict = isLibraryPromptConflict(saveMutation.error);

  let entityActions: ReactNode = null;
  if (saved && confirmDelete) {
    entityActions = (
      <>
        <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
          удалить промпт?
        </span>
        <button className="btn btn--danger" disabled={busy} onClick={() => saved.actions.remove.mutate()} type="button">
          Да, удалить
        </button>
        <button
          className="btn btn--icon"
          disabled={busy}
          onClick={() => setConfirmDelete(false)}
          title="Не удалять"
          type="button"
        >
          ✕
        </button>
      </>
    );
  } else if (saved) {
    const { actions } = saved;
    entityActions = (
      <>
        <button
          className="btn btn--primary"
          disabled={busy || actions.chatStarter.pendingPromptId !== null || isDirty}
          onClick={() => actions.chatStarter.start(saved.detail.id)}
          title={isDirty ? 'Сначала сохраните изменения' : 'Начать новый чат с этим промптом'}
          type="button"
        >
          <ChatIcon size={14} />{' '}
          <span className="btn__label">
            {actions.chatStarter.pendingPromptId === saved.detail.id ? '…' : 'Начать чат'}
          </span>
        </button>
        <button
          className="btn"
          disabled={busy || actions.duplicate.isPending}
          onClick={() => actions.duplicate.mutate()}
          title="Сделать редактируемую копию"
          type="button"
        >
          <CopyIcon size={14} /> <span className="btn__label">Копия</span>
        </button>
        <a
          className="btn"
          download={libraryPromptFileName(saved.detail.name)}
          href={`data:application/json;charset=utf-8,${encodeURIComponent(serializeLibraryPromptFile(saved.detail))}`}
          title="Скачать промпт файлом .json"
        >
          <DownloadIcon size={14} /> <span className="btn__label">Экспорт</span>
        </a>
        {isReadOnly ? null : (
          <button
            className="btn"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
            title="Удалить промпт"
            type="button"
          >
            <TrashIcon size={14} /> <span className="btn__label">Удалить</span>
          </button>
        )}
      </>
    );
  }

  let subtitle = 'Новый файл в data/prompts/';
  if (isReadOnly) subtitle = 'Встроен в приложение: только чтение. Сделайте копию, чтобы изменить.';
  else if (detail?.updatedAt) subtitle = `Сохранён ${formatRelative(detail.updatedAt)} · ${detail.id}`;

  const title = detail?.name ?? 'Новый промпт';
  let saveLabel = detail ? 'Сохранить' : 'Создать';
  if (saveMutation.isPending) saveLabel = 'Сохраняем…';

  return (
    <main className="main">
      <Topbar
        actions={
          <>
            {isReadOnly ? null : (
              <button className="btn" disabled={busy || !isDirty} onClick={() => setForm(initialState)} type="button">
                Отменить
              </button>
            )}
            {entityActions}
            {isReadOnly ? null : (
              <button
                className="btn btn--primary"
                disabled={busy || !isDirty || form.name.trim().length === 0 || form.text.trim().length === 0}
                form="library-prompt-editor-form"
                type="submit"
              >
                {saveLabel}
              </button>
            )}
          </>
        }
        crumbs={[
          { label: 'Промпты', to: '/prompts' },
          { label: title, strong: true },
        ]}
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div style={{ minWidth: 0 }}>
              <h1 className="page__title" style={{ overflowWrap: 'anywhere' }}>
                {title}
              </h1>
              <div className="page__sub" style={{ overflowWrap: 'anywhere' }}>
                {subtitle}
              </div>
            </div>
          </div>
        </div>
        <div className="page__body">
          <form
            className="col gap-12"
            id="library-prompt-editor-form"
            onSubmit={handleSubmit}
            style={{ maxWidth: 960, margin: '0 auto', width: '100%' }}
          >
            <DraftRestoredNotice
              busy={busy}
              notice={editorDraft.notice}
              onDiscard={() => {
                setForm(initialState);
                editorDraft.discard();
              }}
              onDismiss={editorDraft.dismissNotice}
            />
            <Field id="library-prompt-name" label="Название" required>
              <input
                autoComplete="off"
                className="input"
                disabled={busy}
                id="library-prompt-name"
                maxLength={LIBRARY_PROMPT_NAME_MAX_LENGTH}
                onChange={(event) => {
                  const { value } = event.currentTarget;
                  setForm((current) => ({ ...current, name: value }));
                }}
                placeholder="Например: Ведущий детектива"
                readOnly={isReadOnly}
                value={form.name}
              />
            </Field>
            <Field
              hint="Уходит в модель как есть, вместо собранного промпта: без персонажа, сценария и лорбуков. Подставляются {{user}} и {{char}}."
              id="library-prompt-text"
              label="Текст промпта"
              required
            >
              {isReadOnly ? (
                <textarea
                  autoComplete="off"
                  className="textarea"
                  id="library-prompt-text"
                  readOnly
                  rows={18}
                  style={{ lineHeight: 1.6 }}
                  value={form.text}
                />
              ) : (
                <TemplateTextarea
                  disabled={busy}
                  id="library-prompt-text"
                  maxLength={LIBRARY_PROMPT_TEXT_MAX_LENGTH}
                  onChange={(text) => setForm((current) => ({ ...current, text }))}
                  rows={18}
                  value={form.text}
                />
              )}
            </Field>
            <div className="col gap-4">
              <label className="row gap-8" htmlFor="library-prompt-keep-world-notes" style={{ alignItems: 'center' }}>
                <input
                  aria-describedby="library-prompt-keep-world-notes-hint"
                  checked={form.keepWorldNotes}
                  disabled={busy || isReadOnly}
                  id="library-prompt-keep-world-notes"
                  onChange={(event) => {
                    const { checked } = event.currentTarget;
                    setForm((current) => ({ ...current, keepWorldNotes: checked }));
                  }}
                  type="checkbox"
                />
                <span style={{ fontSize: 'var(--fz-sm)', fontWeight: 600 }}>Вести заметки мира</span>
              </label>
              <span
                className="muted"
                id="library-prompt-keep-world-notes-hint"
                style={{ fontSize: 'var(--fz-2xs)', lineHeight: 1.5 }}
              >
                В чате с этим промптом модель сама записывает мир, персонажей, места и сюжетные линии и сверяется с ними
                в каждом ответе.
              </span>
            </div>
            {hasConflict && detail ? (
              <ErrorBanner>
                <div className="col gap-8">
                  <span>
                    Промпт в библиотеке изменился, пока он был открыт здесь (например, его сохранили из чата).
                    Перезаписать библиотечную версию этим текстом?
                  </span>
                  <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
                    <button
                      className="btn btn--xs btn--danger"
                      disabled={busy}
                      onClick={() => saveMutation.mutate({ overwrite: true })}
                      type="button"
                    >
                      Перезаписать
                    </button>
                    <button
                      className="btn btn--xs"
                      disabled={busy}
                      onClick={() => reloadMutation.mutate(detail.id)}
                      type="button"
                    >
                      Взять версию из библиотеки
                    </button>
                  </div>
                </div>
              </ErrorBanner>
            ) : null}
            {saveMutation.error && !hasConflict ? (
              <ErrorBanner>{libraryPromptErrorMessage(saveMutation.error, 'Не удалось сохранить промпт.')}</ErrorBanner>
            ) : null}
            {removeError ? (
              <ErrorBanner>{libraryPromptErrorMessage(removeError, 'Не удалось удалить промпт.')}</ErrorBanner>
            ) : null}
            {reloadMutation.error ? (
              <ErrorBanner>
                {libraryPromptErrorMessage(reloadMutation.error, 'Не удалось взять версию из библиотеки.')}
              </ErrorBanner>
            ) : null}
            {startChatError ? (
              <ErrorBanner>{libraryPromptErrorMessage(startChatError, 'Не удалось начать чат.')}</ErrorBanner>
            ) : null}
            {duplicateError ? (
              <ErrorBanner>{libraryPromptErrorMessage(duplicateError, 'Не удалось сделать копию.')}</ErrorBanner>
            ) : null}
          </form>
        </div>
      </div>
    </main>
  );
}
