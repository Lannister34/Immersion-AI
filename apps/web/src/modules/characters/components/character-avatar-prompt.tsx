import type { CharacterDraftFields } from '@immersion/contracts/generation';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { CopyIcon, SparkleIcon } from '../../../shared/ui/icons';
import { generateCharacterAvatarPrompt, useGenerationReadiness } from '../../generation';

export interface CharacterAvatarPromptProps {
  readCard: () => CharacterDraftFields;
}

type CopyState = 'copied' | 'failed' | 'idle';

const COPY_LABELS: Record<CopyState, string> = {
  copied: 'Скопировано',
  failed: 'Не удалось скопировать',
  idle: 'Скопировать',
};

export function CharacterAvatarPrompt({ readCard }: CharacterAvatarPromptProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const { availability } = useGenerationReadiness();
  const generation = useMutation({
    mutationFn: () => generateCharacterAvatarPrompt(readCard()),
    onSuccess: () => setCopyState('idle'),
  });

  const copyPrompt = async (prompt: string) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <div className="col gap-8 editor-columns__avatar-prompt">
      <button
        className="btn btn--xs"
        disabled={generation.isPending || availability.isBlocked}
        onClick={() => generation.mutate()}
        title={availability.blockReason ?? 'Сгенерировать промпт для Stable Diffusion по текущей карточке'}
        type="button"
      >
        <SparkleIcon size={12} /> {generation.isPending ? 'Генерируем…' : 'Промпт для аватара'}
      </button>
      {generation.data ? (
        <>
          <textarea
            autoComplete="off"
            aria-label="Промпт для аватара"
            className="textarea editor-columns__prompt-text"
            readOnly
            rows={5}
            value={generation.data.prompt}
          />
          <button className="btn btn--xs" onClick={() => void copyPrompt(generation.data.prompt)} type="button">
            <CopyIcon size={12} /> {COPY_LABELS[copyState]}
          </button>
        </>
      ) : null}
      {generation.error ? (
        <div className="error-line error-line--small">
          {getApiErrorMessage(generation.error, 'Не удалось сгенерировать промпт для аватара.')}
        </div>
      ) : null}
    </div>
  );
}
