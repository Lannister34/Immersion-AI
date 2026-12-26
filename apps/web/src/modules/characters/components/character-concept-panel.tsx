import { GenerateCharacterDraftCommandSchema } from '@immersion/contracts/generation';
import type { UseMutationResult } from '@tanstack/react-query';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { Field } from '../../../shared/ui/field';
import { SparkleIcon } from '../../../shared/ui/icons';

const CONCEPT_ID = 'character-draft-concept';
const CONCEPT_MAX_LENGTH = maxLengthOf(GenerateCharacterDraftCommandSchema.shape.concept) ?? undefined;

export interface CharacterConceptPanelProps {
  blockReason: string | undefined;
  concept: string;
  disabled: boolean;
  generation: Pick<UseMutationResult<unknown, Error, void>, 'error' | 'isPending' | 'mutate'>;
  onConceptChange: (concept: string) => void;
}

export function CharacterConceptPanel({
  blockReason,
  concept,
  disabled,
  generation,
  onConceptChange,
}: CharacterConceptPanelProps) {
  return (
    <div className="card col gap-8 editor-columns__panel">
      <Field
        hint={blockReason ?? 'Коротко опишите идею — модель заполнит карточку черновиком, сохранение остаётся за вами.'}
        id={CONCEPT_ID}
        label="Концепт для генерации"
      >
        <div className="row gap-8 editor-columns__concept">
          <input
            autoComplete="off"
            className="input editor-columns__concept-input"
            disabled={generation.isPending}
            id={CONCEPT_ID}
            maxLength={CONCEPT_MAX_LENGTH}
            onChange={(event) => onConceptChange(event.currentTarget.value)}
            placeholder="Например: скромная керамистка из приморского городка"
            value={concept}
          />
          <button
            className="btn editor-columns__concept-button"
            disabled={disabled || concept.trim().length === 0}
            onClick={() => generation.mutate()}
            title={blockReason ?? 'Сгенерировать карточку персонажа по концепту'}
            type="button"
          >
            <SparkleIcon size={14} /> {generation.isPending ? 'Генерируем…' : 'Сгенерировать по концепту'}
          </button>
        </div>
      </Field>
      {generation.error ? (
        <div className="error-line">
          {getApiErrorMessage(generation.error, 'Не удалось сгенерировать карточку. Попробуйте ещё раз.')}
        </div>
      ) : null}
    </div>
  );
}
