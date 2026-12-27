import { type CharacterDetailDto, SaveCharacterCommandSchema } from '@immersion/contracts/characters';
import type { CharacterDraftFieldName } from '@immersion/contracts/generation';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import type { UseMutationResult } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import type { EditorDraft } from '../../../shared/drafts/use-editor-draft';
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
import { useGenerationReadiness } from '../../generation';
import { type CharacterEditorDraft, useCharacterForm } from '../hooks/use-character-form';
import { useLeaveCreatedCharacter } from '../hooks/use-leave-created-character';
import { useCharacterGeneration } from '../mutations/use-character-generation';
import { useSaveCharacter } from '../mutations/use-save-character';
import { toCharacterDraftFields } from '../view-models/character-draft-fields';
import { CharacterAvatarUploader } from './avatar-uploader';
import { CharacterAvatarPrompt } from './character-avatar-prompt';
import { CharacterConceptPanel } from './character-concept-panel';
import { CharacterEntityActions } from './character-entity-actions';
import { TextareaField } from './textarea-field';

const FORM_ID = 'character-editor-form';
const DESCRIPTION_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.description) ?? undefined;
const EXAMPLE_DIALOGUE_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.exampleDialogue) ?? undefined;
const FIRST_MESSAGE_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.firstMessage) ?? undefined;
const NAME_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.name) ?? undefined;
const PERSONALITY_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.personality) ?? undefined;
const SCENARIO_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.scenario) ?? undefined;
const SYSTEM_PROMPT_MAX_LENGTH = maxLengthOf(SaveCharacterCommandSchema.shape.systemPrompt) ?? undefined;
const EXAMPLE_DIALOGUE_VARIABLES = templateVariablesExcept('mesExample');
const SCENARIO_VARIABLES = templateVariablesExcept('scenario');

export interface SavedCharacter {
  detail: CharacterDetailDto;
  remove: UseMutationResult<void, Error, void>;
  startChat: StartChat;
}

export interface CharacterFormProps {
  draft: EditorDraft<CharacterEditorDraft>;
  saved: SavedCharacter | null;
}

export function CharacterForm({ draft, saved }: CharacterFormProps) {
  const detail = saved?.detail ?? null;
  const editor = useCharacterForm({ detail, draft });
  const { avatar, concept, form, isDirty } = editor;
  const save = useSaveCharacter(detail?.id ?? null, { onSaved: editor.rebase });
  const leaveCreated = useLeaveCreatedCharacter();
  const { availability } = useGenerationReadiness();
  const generation = useCharacterGeneration({ concept, form });

  const isLeaving = saved === null && save.isSuccess;
  const isBusy = save.isPending || isLeaving || (saved?.remove.isPending ?? false);
  const cannotGenerate = save.isPending || generation.isBusy || availability.isBlocked;
  const title = detail?.name ?? 'Новый персонаж';
  const subtitle = detail
    ? `Сохранён ${formatRelative(detail.updatedAt)} · ${detail.id}`
    : 'Создаём JSON-карточку в data/characters/';

  const generateButton = (field: CharacterDraftFieldName, hint: string) => (
    <button
      className="btn btn--xs"
      disabled={cannotGenerate}
      onClick={() => generation.field.mutate(field)}
      title={availability.blockReason ?? hint}
      type="button"
    >
      <SparkleIcon size={12} />
      {generation.field.isPending && generation.field.variables === field ? ' Генерируем…' : null}
    </button>
  );

  const generationErrorOf = (field: CharacterDraftFieldName) =>
    generation.field.isError && generation.field.variables === field ? (
      <div className="error-line">
        {getApiErrorMessage(generation.field.error, 'Не удалось сгенерировать поле. Попробуйте ещё раз.')}
      </div>
    ) : null;

  return (
    <EditorPage
      actions={
        <EditorFormActions
          disabled={isBusy}
          formId={FORM_ID}
          isDirty={isDirty}
          isNew={saved === null}
          isSaving={save.isPending}
          onCancel={editor.resetFields}
        >
          {saved ? (
            <CharacterEntityActions
              characterId={saved.detail.id}
              isDirty={isDirty}
              isSaving={save.isPending}
              remove={saved.remove}
              startChat={saved.startChat}
            />
          ) : null}
        </EditorFormActions>
      }
      crumbs={[
        { label: 'Персонажи', to: '/characters' },
        { label: title, strong: true },
      ]}
      notice={<StartChatError message={saved?.startChat.errorMessage ?? null} />}
      subtitle={subtitle}
      title={title}
    >
      <div className="editor-columns">
        <form
          className="col gap-12"
          id={FORM_ID}
          noValidate
          onSubmit={editor.submit((request) =>
            save.mutate(request, saved ? {} : { onSuccess: ({ character }) => leaveCreated(character.id) }),
          )}
        >
          <DraftRestoredNotice
            busy={isBusy}
            notice={editor.notice}
            onDiscard={editor.discardAll}
            onDismiss={draft.dismissNotice}
          />
          {saved && avatar?.failure ? (
            <ErrorBanner>
              Карточка создана, но аватар не загрузился — загрузите его ещё раз или выберите другой файл.
            </ErrorBanner>
          ) : null}
          <CharacterConceptPanel
            blockReason={availability.blockReason}
            concept={concept}
            disabled={cannotGenerate}
            generation={generation.draft}
            onConceptChange={editor.setConcept}
          />
          <Controller
            control={form.control}
            name="name"
            render={({ field, fieldState }) => (
              <TextField
                error={fieldState.error?.message}
                field={field}
                id="character-name"
                label="Имя"
                maxLength={NAME_MAX_LENGTH}
                placeholder="Например: Эля"
                required
              />
            )}
          />
          <Controller
            control={form.control}
            name="description"
            render={({ field, fieldState }) => (
              <TextareaField
                action={generateButton('description', 'Сгенерировать описание по текущей карточке')}
                error={fieldState.error?.message}
                field={field}
                hint="Кто это, чем занимается, ключевые черты."
                id="character-description"
                label="Описание"
                maxLength={DESCRIPTION_MAX_LENGTH}
                rows={6}
              />
            )}
          />
          {generationErrorOf('description')}
          <Controller
            control={form.control}
            name="personality"
            render={({ field, fieldState }) => (
              <TextareaField
                action={generateButton('personality', 'Сгенерировать личность по текущей карточке')}
                error={fieldState.error?.message}
                field={field}
                hint="Темперамент, манера речи, реакции."
                id="character-personality"
                label="Личность"
                maxLength={PERSONALITY_MAX_LENGTH}
                rows={4}
              />
            )}
          />
          {generationErrorOf('personality')}
          <Controller
            control={form.control}
            name="exampleDialogue"
            render={({ field, fieldState }) => (
              <TemplateField
                action={generateButton('exampleDialogue', 'Сгенерировать примеры диалогов по текущей карточке')}
                error={fieldState.error?.message}
                field={field}
                hint="Примеры реплик в формате SillyTavern — помогают модели держать стиль."
                id="character-mes-example"
                label="Примеры диалогов"
                maxLength={EXAMPLE_DIALOGUE_MAX_LENGTH}
                rows={5}
                variables={EXAMPLE_DIALOGUE_VARIABLES}
              />
            )}
          />
          {generationErrorOf('exampleDialogue')}
          <Controller
            control={form.control}
            name="tagsText"
            render={({ field, fieldState }) => (
              <TextField
                error={fieldState.error?.message}
                field={field}
                hint="Через запятую."
                id="character-tags"
                label="Теги"
                placeholder="ru, slice-of-life, ремесло"
              />
            )}
          />
          <div className="divider" />
          <div>
            <h3 className="heading">Базовый сценарий</h3>
            <div className="note heading__note">
              Сцена и приветствие по умолчанию. Если при создании чата выбран отдельный сценарий, он имеет приоритет, а
              приветствие карточки не вставляется.
            </div>
          </div>
          <Controller
            control={form.control}
            name="scenario"
            render={({ field, fieldState }) => (
              <TemplateField
                action={generateButton('scenario', 'Сгенерировать сцену по текущей карточке')}
                error={fieldState.error?.message}
                field={field}
                hint="Стартовая сцена, в которой персонаж находится по умолчанию."
                id="character-scenario"
                label="Сцена"
                maxLength={SCENARIO_MAX_LENGTH}
                rows={3}
                variables={SCENARIO_VARIABLES}
              />
            )}
          />
          {generationErrorOf('scenario')}
          <Controller
            control={form.control}
            name="firstMessage"
            render={({ field, fieldState }) => (
              <TemplateField
                action={generateButton('firstMessage', 'Сгенерировать первую фразу по текущей карточке')}
                error={fieldState.error?.message}
                field={field}
                hint="Вставляется как приветствие при создании чата без выбранного сценария."
                id="character-first-mes"
                label="Первая фраза"
                maxLength={FIRST_MESSAGE_MAX_LENGTH}
                rows={4}
                variables={TEMPLATE_VARIABLE_ALIASES}
              />
            )}
          />
          {generationErrorOf('firstMessage')}
          <div className="divider" />
          <div>
            <h3 className="heading">Продвинутое</h3>
            <div className="note heading__note">
              Стилевые мета-инструкции карточки — действуют во всех чатах с персонажем. Для разового переопределения
              используйте настройки конкретного чата.
            </div>
          </div>
          <Controller
            control={form.control}
            name="systemPrompt"
            render={({ field, fieldState }) => (
              <TemplateField
                error={fieldState.error?.message}
                field={field}
                hint="Перекрывает глобальный шаблон system prompt. Приезжает с импортированными карточками SillyTavern."
                id="character-system-prompt"
                label="System Prompt (опционально)"
                maxLength={SYSTEM_PROMPT_MAX_LENGTH}
                rows={4}
                variables={TEMPLATE_VARIABLE_ALIASES}
              />
            )}
          />
          {save.error ? (
            <ErrorBanner>{getApiErrorMessage(save.error, 'Не удалось сохранить персонажа.')}</ErrorBanner>
          ) : null}
        </form>
        <aside className="col gap-12">
          <div className="card editor-columns__panel">
            <div className="note editor-columns__panel-title">Аватар</div>
            <CharacterAvatarUploader
              characterId={detail?.id ?? null}
              detail={detail}
              held={avatar}
              locked={saved === null && isBusy}
              onHeldFileChange={editor.holdAvatar}
            />
            <CharacterAvatarPrompt readCard={() => toCharacterDraftFields(form.getValues())} />
          </div>
        </aside>
      </div>
    </EditorPage>
  );
}
