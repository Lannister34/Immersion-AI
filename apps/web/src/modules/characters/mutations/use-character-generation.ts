import type { SaveCharacterCommand } from '@immersion/contracts/characters';
import type {
  CharacterDraftFieldName,
  GenerateCharacterDraftResponse,
  GenerateCharacterFieldResponse,
} from '@immersion/contracts/generation';
import { type UseMutationResult, useMutation } from '@tanstack/react-query';
import type { UseFormReturn } from 'react-hook-form';

import { formatCommaList } from '../../../shared/lib/comma-list';
import { generateCharacterDraft, generateCharacterField } from '../../generation';
import type { CharacterFormValues } from '../forms/character-form';
import { toCharacterDraftFields } from '../view-models/character-draft-fields';

export interface CharacterGenerationConfig {
  concept: string;
  form: UseFormReturn<CharacterFormValues, unknown, SaveCharacterCommand>;
}

export interface CharacterGeneration {
  draft: UseMutationResult<GenerateCharacterDraftResponse, Error, void>;
  field: UseMutationResult<GenerateCharacterFieldResponse, Error, CharacterDraftFieldName>;
  isBusy: boolean;
}

export function useCharacterGeneration({ concept, form }: CharacterGenerationConfig): CharacterGeneration {
  const trimmedConcept = concept.trim();
  const fillField = (field: keyof CharacterFormValues, value: string) =>
    form.setValue(field, value, { shouldDirty: true, shouldValidate: true });

  const draft = useMutation({
    mutationFn: () => {
      const name = form.getValues('name').trim();
      return generateCharacterDraft({ concept: trimmedConcept, ...(name.length > 0 ? { fields: { name } } : {}) });
    },
    onSuccess: (generated) => {
      fillField('description', generated.description);
      fillField('exampleDialogue', generated.exampleDialogue);
      fillField('firstMessage', generated.firstMessage);
      if (generated.name.trim().length > 0) fillField('name', generated.name);
      fillField('personality', generated.personality);
      fillField('scenario', generated.scenario);
      fillField('tagsText', formatCommaList(generated.tags));
    },
  });

  const field = useMutation({
    mutationFn: (name: CharacterDraftFieldName) =>
      generateCharacterField({
        ...(trimmedConcept.length > 0 ? { concept: trimmedConcept } : {}),
        current: toCharacterDraftFields(form.getValues()),
        field: name,
      }),
    onSuccess: ({ value }, name) => fillField(name, value),
  });

  return { draft, field, isBusy: draft.isPending || field.isPending };
}
