import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { SaveIcon } from '../../../shared/ui/icons';
import { useCreateSamplerPreset } from '../../settings';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { type InheritedSampling, parseSamplingDraft } from '../view-models/sampling-overrides';

export interface SaveAsPresetFormProps {
  baselinePresetName: string;
  effectiveSampling: InheritedSampling | undefined;
  form: AutoSavedGenerationSettings;
}

export function SaveAsPresetForm({ baselinePresetName, effectiveSampling, form }: SaveAsPresetFormProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [savedName, setSavedName] = useState<string | null>(null);
  const createPreset = useCreateSamplerPreset({
    onSuccess: (response) => {
      form.adoptSamplerPreset(response.preset.id);
      setSavedName(response.preset.name);
      setIsOpen(false);
    },
  });

  const open = () => {
    setName(`${baselinePresetName} — свой`);
    setSavedName(null);
    setIsOpen(true);
  };

  const submit = () => {
    const trimmedName = name.trim();
    const parsed = parseSamplingDraft(form.draft.sampling);

    if (trimmedName.length === 0 || !effectiveSampling || !parsed.overrides || createPreset.isPending) {
      return;
    }

    createPreset.mutate({
      contextTrimStrategy: parsed.overrides.contextTrimStrategy ?? effectiveSampling.contextTrimStrategy,
      maxContextLength: parsed.overrides.maxContextLength ?? effectiveSampling.maxContextLength,
      maxTokens: parsed.overrides.maxTokens ?? effectiveSampling.maxTokens,
      minP: parsed.overrides.minP ?? effectiveSampling.minP,
      name: trimmedName,
      presencePenalty: parsed.overrides.presencePenalty ?? effectiveSampling.presencePenalty,
      repeatPenalty: parsed.overrides.repeatPenalty ?? effectiveSampling.repeatPenalty,
      repeatPenaltyRange: parsed.overrides.repeatPenaltyRange ?? effectiveSampling.repeatPenaltyRange,
      temperature: parsed.overrides.temperature ?? effectiveSampling.temperature,
      topK: parsed.overrides.topK ?? effectiveSampling.topK,
      topP: parsed.overrides.topP ?? effectiveSampling.topP,
    });
  };

  if (savedName) {
    return <div className="model-tab__preset-saved">Предустановка сохранена — чат снова наследует значения</div>;
  }

  if (!isOpen) {
    return (
      <button
        className="btn btn--xs btn--ghost-bordered model-tab__save-preset"
        disabled={!effectiveSampling}
        onClick={open}
        type="button"
      >
        <SaveIcon size={13} /> Сохранить изменения как предустановку
      </button>
    );
  }

  return (
    <div className="col gap-8 model-tab__preset-form">
      <label className="col gap-4" htmlFor="chat-new-preset-name">
        <span className="muted model-tab__preset-form-label">Название новой предустановки</span>
        <input
          autoComplete="off"
          autoFocus
          className="input"
          id="chat-new-preset-name"
          maxLength={CHAT_TEXT_LIMITS.presetName}
          onChange={(event) => {
            const { value } = event.currentTarget;
            setName(value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
          value={name}
        />
      </label>
      <p className="muted rp__help">
        Сохранит текущие значения как отдельную предустановку в настройках. Изменения чата станут её частью — сам чат
        вернётся к «из предустановки».
      </p>
      {createPreset.error ? (
        <div className="error-line error-line--small">
          {getApiErrorMessage(createPreset.error, 'Не удалось сохранить предустановку.')}
        </div>
      ) : null}
      <div className="row gap-6">
        <button className="btn btn--xs btn--ghost-bordered" onClick={() => setIsOpen(false)} type="button">
          Отменить
        </button>
        <button
          className="btn btn--xs btn--primary"
          disabled={name.trim().length === 0 || createPreset.isPending}
          onClick={submit}
          type="button"
        >
          Сохранить
        </button>
      </div>
    </div>
  );
}
