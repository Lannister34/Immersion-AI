import {
  type CreateLibraryPromptCommand,
  LIBRARY_PROMPT_NAME_MAX_LENGTH,
  LIBRARY_PROMPT_TEXT_MAX_LENGTH,
  type LibraryPromptDetailDto,
  type LibraryPromptDetailResponse,
} from '@immersion/contracts/prompt-library';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FormEvent } from 'react';
import { Controller } from 'react-hook-form';

import type { EditorDraft } from '../../../shared/drafts/use-editor-draft';
import { formatRelative } from '../../../shared/lib/format-relative';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { DraftRestoredNotice } from '../../../shared/ui/draft-restored-notice';
import { EditorFormActions } from '../../../shared/ui/editor-form-actions';
import { EditorPage } from '../../../shared/ui/editor-page';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { Field } from '../../../shared/ui/field';
import { ChatIcon, CopyIcon, DownloadIcon } from '../../../shared/ui/icons';
import { TemplateField } from '../../../shared/ui/template-field';
import { TextField } from '../../../shared/ui/text-field';
import { createLibraryPrompt, overwriteLibraryPrompt, updateLibraryPrompt } from '../api/library-prompt-requests';
import { type LibraryPromptDraft, useLibraryPromptForm } from '../hooks/use-library-prompt-form';
import { isLibraryPromptConflict, libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import { libraryPromptFileName, serializeLibraryPromptFile } from '../lib/library-prompt-file';
import {
  libraryPromptDetailQueryKey,
  libraryPromptDetailQueryOptions,
  libraryPromptListQueryKey,
} from '../queries/library-prompt-queries';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';

const FORM_ID = 'library-prompt-editor-form';
const TEXT_ID = 'library-prompt-text';
const TEXT_LABEL = 'Текст промпта';
const TEXT_HINT =
  'Уходит в модель вместо собранного промпта: лорбуки в него не добавляются, персонаж и сценарий — только через переменные. В чате без персонажа и сценария подставляется только {{user}}.';
const TEXT_ROWS = 18;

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
  draft: EditorDraft<LibraryPromptDraft>;
  saved: SavedLibraryPrompt | null;
}

interface SaveRequest {
  command: CreateLibraryPromptCommand;
  overwrite: boolean;
}

export function LibraryPromptForm({ draft, saved }: LibraryPromptFormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detail = saved?.detail ?? null;
  const isReadOnly = detail?.builtIn ?? false;
  const { adopt, baseRevision, discard, form, isDirty, rebase, submit } = useLibraryPromptForm({ detail, draft });

  const saveMutation = useMutation({
    mutationFn: async ({ command, overwrite }: SaveRequest) => {
      if (detail === null) return createLibraryPrompt(command);
      if (overwrite) return overwriteLibraryPrompt(detail.id, command);
      if (baseRevision === null) throw new Error('Промпт ещё не загружен.');
      return updateLibraryPrompt(detail.id, { ...command, expectedRevision: baseRevision });
    },
    onSuccess: async (response) => {
      rebase(response.prompt);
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
      adopt(response.prompt);
    },
  });

  const onSave = submit((command) => {
    reloadMutation.reset();
    saveMutation.mutate({ command, overwrite: false });
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (isReadOnly) event.preventDefault();
    else void onSave(event);
  };
  const onOverwrite = submit((command) => saveMutation.mutate({ command, overwrite: true }));

  const duplicateError = saved?.actions.duplicate.error ?? null;
  const chatStarter = saved?.actions.chatStarter ?? null;
  const startChatError = detail && chatStarter?.failedPromptId === detail.id ? chatStarter.error : null;
  const isLocked = reloadMutation.isPending || (saved?.actions.remove.isPending ?? false);
  const busy = saveMutation.isPending || isLocked;
  const hasConflict = isLibraryPromptConflict(saveMutation.error);

  const savedActions = saved ? (
    <>
      <button
        className="btn btn--primary"
        disabled={busy || saved.actions.chatStarter.pendingPromptId !== null || isDirty}
        onClick={() => saved.actions.chatStarter.start(saved.detail.id)}
        title={isDirty ? 'Сначала сохраните изменения' : 'Начать новый чат с этим промптом'}
        type="button"
      >
        <ChatIcon size={14} />{' '}
        <span className="btn__label">
          {saved.actions.chatStarter.pendingPromptId === saved.detail.id ? '…' : 'Начать чат'}
        </span>
      </button>
      <button
        className="btn"
        disabled={busy || saved.actions.duplicate.isPending}
        onClick={() => saved.actions.duplicate.mutate()}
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
    </>
  ) : null;

  let subtitle = 'Новый файл в data/prompts/';
  if (isReadOnly) subtitle = 'Встроен в приложение: только чтение. Сделайте копию, чтобы изменить.';
  else if (detail?.updatedAt) subtitle = `Сохранён ${formatRelative(detail.updatedAt)} · ${detail.id}`;

  const title = detail?.name ?? 'Новый промпт';

  const actions =
    saved && isReadOnly ? (
      savedActions
    ) : (
      <EditorFormActions
        disabled={busy}
        formId={FORM_ID}
        isDirty={isDirty}
        isNew={saved === null}
        isSaving={saveMutation.isPending}
        onCancel={discard}
      >
        {saved ? (
          <ConfirmDeleteControl
            actionsBefore={savedActions}
            confirmLabel="Да, удалить"
            describeError={libraryPromptErrorMessage}
            disabled={busy}
            error={saved.actions.remove.error}
            errorFallback="Не удалось удалить промпт."
            isPending={saved.actions.remove.isPending}
            onCancel={saved.actions.remove.reset}
            onConfirm={() => saved.actions.remove.mutate()}
            question="удалить промпт?"
            triggerLabel="Удалить"
            triggerTitle="Удалить промпт"
            variant="toolbar"
          />
        ) : null}
      </EditorFormActions>
    );

  return (
    <EditorPage
      actions={actions}
      crumbs={[
        { label: 'Промпты', to: '/prompts' },
        { label: title, strong: true },
      ]}
      subtitle={subtitle}
      title={title}
    >
      <form className="col gap-12 editor-form" id={FORM_ID} noValidate onSubmit={onSubmit}>
        <DraftRestoredNotice busy={busy} notice={draft.notice} onDiscard={discard} onDismiss={draft.dismissNotice} />
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <TextField
              disabled={isLocked}
              error={fieldState.error?.message}
              field={field}
              id="library-prompt-name"
              label="Название"
              maxLength={LIBRARY_PROMPT_NAME_MAX_LENGTH}
              placeholder="Например: Ведущий детектива"
              readOnly={isReadOnly}
              required
            />
          )}
        />
        {detail && isReadOnly ? (
          <Field hint={TEXT_HINT} id={TEXT_ID} label={TEXT_LABEL} required>
            <textarea
              autoComplete="off"
              className="textarea library-prompt-form__fixed-text"
              id={TEXT_ID}
              readOnly
              rows={TEXT_ROWS}
              value={detail.text}
            />
          </Field>
        ) : (
          <Controller
            control={form.control}
            name="text"
            render={({ field, fieldState }) => (
              <TemplateField
                disabled={isLocked}
                error={fieldState.error?.message}
                field={field}
                hint={TEXT_HINT}
                id={TEXT_ID}
                label={TEXT_LABEL}
                maxLength={LIBRARY_PROMPT_TEXT_MAX_LENGTH}
                required
                rows={TEXT_ROWS}
                variables={TEMPLATE_VARIABLE_ALIASES}
              />
            )}
          />
        )}
        <div className="col gap-4">
          <label className="row gap-8" htmlFor="library-prompt-keep-world-notes">
            <input
              {...form.register('keepWorldNotes')}
              aria-describedby="library-prompt-keep-world-notes-hint"
              disabled={isLocked || isReadOnly}
              id="library-prompt-keep-world-notes"
              type="checkbox"
            />
            <span className="library-prompt-form__option">Вести заметки мира</span>
          </label>
          <span className="note note--small library-prompt-form__option-hint" id="library-prompt-keep-world-notes-hint">
            В чате с этим промптом модель сама записывает мир, персонажей, места и сюжетные линии и сверяется с ними в
            каждом ответе.
          </span>
        </div>
        {hasConflict && detail ? (
          <ErrorBanner>
            <div className="col gap-8">
              <span>
                Промпт в библиотеке изменился, пока он был открыт здесь (например, его сохранили из чата). Перезаписать
                библиотечную версию этим текстом?
              </span>
              <div className="row gap-8 row--wrapping">
                <button className="btn btn--xs btn--danger" disabled={busy} onClick={onOverwrite} type="button">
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
    </EditorPage>
  );
}
