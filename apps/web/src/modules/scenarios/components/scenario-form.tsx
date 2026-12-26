import {
  SaveScenarioCommandSchema,
  type ScenarioDetailDto,
  type ScenarioDetailResponse,
} from '@immersion/contracts/scenarios';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { type UseMutationResult, useMutation } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Controller } from 'react-hook-form';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import type { EditorDraft } from '../../../shared/drafts/use-editor-draft';
import { useEditorForm } from '../../../shared/forms/use-editor-form';
import { formatCommaList } from '../../../shared/lib/comma-list';
import { formatRelative } from '../../../shared/lib/format-relative';
import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { templateVariablesExcept } from '../../../shared/lib/template-variables-except';
import { DraftRestoredNotice } from '../../../shared/ui/draft-restored-notice';
import { EditorFormActions } from '../../../shared/ui/editor-form-actions';
import { EditorPage } from '../../../shared/ui/editor-page';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { SparkleIcon } from '../../../shared/ui/icons';
import { TemplateField } from '../../../shared/ui/template-field';
import { TextField } from '../../../shared/ui/text-field';
import { type StartChat, StartChatError } from '../../chat-start';
import { generateScenarioDraft, generateScenarioFirstMessage, useGenerationReadiness } from '../../generation';
import { type ScenarioFormValues, scenarioFormSchema } from '../forms/scenario-form';
import { toScenarioFormValues } from '../forms/scenario-form-values';
import { useSaveScenario } from '../mutations/use-save-scenario';
import { ScenarioEntityActions } from './scenario-entity-actions';

const FORM_ID = 'scenario-editor-form';
const CONCEPT_MAX_LENGTH = maxLengthOf(SaveScenarioCommandSchema.shape.concept) ?? undefined;
const CONTENT_MAX_LENGTH = maxLengthOf(SaveScenarioCommandSchema.shape.content) ?? undefined;
const FIRST_MESSAGE_MAX_LENGTH = maxLengthOf(SaveScenarioCommandSchema.shape.firstMessage) ?? undefined;
const NAME_MAX_LENGTH = maxLengthOf(SaveScenarioCommandSchema.shape.name) ?? undefined;
const SCENE_VARIABLES = templateVariablesExcept('scenario');

export interface SavedScenario {
  detail: ScenarioDetailDto;
  remove: UseMutationResult<void, Error, void>;
  startChat: StartChat;
}

export interface ScenarioFormProps {
  draft: EditorDraft<ScenarioFormValues>;
  saved: SavedScenario | null;
}

export function ScenarioForm({ draft, saved }: ScenarioFormProps) {
  const detail = saved?.detail ?? null;
  const values = useMemo(() => toScenarioFormValues(detail), [detail]);
  const { discard, form, isDirty, rebase, submit } = useEditorForm({ draft, schema: scenarioFormSchema, values });
  const hasConcept = form.watch('concept').trim().length > 0;

  const save = useSaveScenario(detail?.id ?? null, {
    onSaved: ({ scenario }: ScenarioDetailResponse) =>
      rebase({ entityId: scenario.id, savedVersion: scenario.updatedAt, values: toScenarioFormValues(scenario) }),
  });
  const { availability } = useGenerationReadiness();

  const fillField = (field: keyof ScenarioFormValues, value: string) =>
    form.setValue(field, value, { shouldDirty: true, shouldValidate: true });

  const draftGeneration = useMutation({
    mutationFn: () => {
      const concept = form.getValues('concept').trim();
      const name = form.getValues('name').trim();
      return generateScenarioDraft({ concept, ...(name.length > 0 ? { name } : {}) });
    },
    onSuccess: (generated) => {
      fillField('content', generated.content);
      if (generated.firstMessage.trim().length > 0) fillField('firstMessage', generated.firstMessage);
      if (form.getValues('name').trim().length === 0) fillField('name', generated.name);
      fillField('tagsText', formatCommaList(generated.tags));
    },
  });

  const firstMessageGeneration = useMutation({
    mutationFn: () => {
      const concept = form.getValues('concept').trim();
      const name = form.getValues('name').trim();
      const content = form.getValues('content').trim();
      return generateScenarioFirstMessage({
        concept,
        ...(content.length > 0 ? { content } : {}),
        ...(name.length > 0 ? { name } : {}),
      });
    },
    onSuccess: ({ value }) => fillField('firstMessage', value),
  });

  const isBusy = save.isPending || (saved?.remove.isPending ?? false);
  const cannotGenerate = save.isPending || availability.isBlocked || !hasConcept;
  const title = detail?.name ?? 'Новый сценарий';
  const subtitle = detail
    ? `Сохранён ${formatRelative(detail.updatedAt)} · ${detail.id}`
    : 'Создаём новый файл в data/scenarios/';

  return (
    <EditorPage
      actions={
        <EditorFormActions
          disabled={isBusy}
          formId={FORM_ID}
          isDirty={isDirty}
          isNew={saved === null}
          isSaving={save.isPending}
          onCancel={discard}
        >
          {saved ? (
            <ScenarioEntityActions
              isDirty={isDirty}
              isSaving={save.isPending}
              remove={saved.remove}
              scenarioId={saved.detail.id}
              startChat={saved.startChat}
            />
          ) : null}
        </EditorFormActions>
      }
      crumbs={[
        { label: 'Сценарии', to: '/scenarios' },
        { label: title, strong: true },
      ]}
      notice={<StartChatError message={saved?.startChat.errorMessage ?? null} />}
      subtitle={subtitle}
      title={title}
    >
      <form
        className="col gap-12 editor-form"
        id={FORM_ID}
        noValidate
        onSubmit={submit((command) => save.mutate(command))}
      >
        <DraftRestoredNotice busy={isBusy} notice={draft.notice} onDiscard={discard} onDismiss={draft.dismissNotice} />
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <TextField
              error={fieldState.error?.message}
              field={field}
              id="scenario-name"
              label="Название"
              maxLength={NAME_MAX_LENGTH}
              placeholder="Например: Анонимный чат"
              required
            />
          )}
        />
        <Controller
          control={form.control}
          name="concept"
          render={({ field, fieldState }) => (
            <TextField
              action={
                <button
                  className="btn btn--xs"
                  disabled={cannotGenerate || draftGeneration.isPending}
                  onClick={() => draftGeneration.mutate()}
                  title={availability.blockReason ?? 'Сгенерировать сцену, название и теги по концепту'}
                  type="button"
                >
                  <SparkleIcon size={12} /> {draftGeneration.isPending ? 'Генерируем…' : 'Сгенерировать по концепту'}
                </button>
              }
              disabled={draftGeneration.isPending}
              error={fieldState.error?.message}
              field={field}
              hint="Короткая фраза о ситуации — показывается в карточке сценария."
              id="scenario-concept"
              label="Концепт"
              maxLength={CONCEPT_MAX_LENGTH}
            />
          )}
        />
        {draftGeneration.error ? (
          <div className="error-line">
            {getApiErrorMessage(draftGeneration.error, 'Не удалось сгенерировать сценарий. Попробуйте ещё раз.')}
          </div>
        ) : null}
        <Controller
          control={form.control}
          name="content"
          render={({ field, fieldState }) => (
            <TemplateField
              error={fieldState.error?.message}
              field={field}
              hint="Полное описание сцены. В чате без персонажа {{char}} — название сценария, {{description}} — его концепт, а {{personality}} и {{mesExample}} пусты."
              id="scenario-content"
              label="Сцена"
              maxLength={CONTENT_MAX_LENGTH}
              rows={10}
              variables={SCENE_VARIABLES}
            />
          )}
        />
        <Controller
          control={form.control}
          name="firstMessage"
          render={({ field, fieldState }) => (
            <TemplateField
              action={
                <button
                  className="btn btn--xs"
                  disabled={cannotGenerate || firstMessageGeneration.isPending}
                  onClick={() => firstMessageGeneration.mutate()}
                  title={availability.blockReason ?? 'Сгенерировать первую фразу по концепту и сцене'}
                  type="button"
                >
                  <SparkleIcon size={12} />{' '}
                  {firstMessageGeneration.isPending ? 'Генерируем…' : 'Сгенерировать первую фразу'}
                </button>
              }
              disabled={firstMessageGeneration.isPending}
              error={fieldState.error?.message}
              field={field}
              hint="Приветствие сцены — вставляется при создании чата с этим сценарием. В чате без персонажа {{char}}, {{description}}, {{personality}} и {{mesExample}} в нём пусты."
              id="scenario-first-message"
              label="Первая фраза"
              maxLength={FIRST_MESSAGE_MAX_LENGTH}
              rows={5}
              variables={TEMPLATE_VARIABLE_ALIASES}
            />
          )}
        />
        {firstMessageGeneration.error ? (
          <div className="error-line">
            {getApiErrorMessage(
              firstMessageGeneration.error,
              'Не удалось сгенерировать первую фразу. Попробуйте ещё раз.',
            )}
          </div>
        ) : null}
        <Controller
          control={form.control}
          name="tagsText"
          render={({ field, fieldState }) => (
            <TextField
              error={fieldState.error?.message}
              field={field}
              hint="Через запятую: до 50 тегов, каждый до 60 символов."
              id="scenario-tags"
              label="Теги"
              placeholder="онлайн, знакомство, любопытство"
            />
          )}
        />
        {save.error ? (
          <ErrorBanner>
            {getApiErrorMessage(save.error, 'Не удалось сохранить сценарий. Проверьте поля и повторите.')}
          </ErrorBanner>
        ) : null}
      </form>
    </EditorPage>
  );
}
