import { type ReplyTokenLimit, UNLIMITED_REPLY_TOKENS } from '@immersion/contracts/fields';
import type { InheritedSamplerPreset } from '@immersion/contracts/generation';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { Fragment } from 'react';

import { UndoIcon } from '../../../shared/ui/icons';
import { CONTEXT_TRIM_FIELD, DEFAULT_REPLY_TOKEN_LIMIT, describeReplyBudget } from '../../settings';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { findInheritedSamplerPreset } from '../view-models/inherited-sampler-preset';
import { pinnedSamplerPresetId } from '../view-models/sampler-preset-choice';
import {
  inheritedPresetSuffix,
  samplerPresetOptionValue,
  toSamplerPresetOptions,
} from '../view-models/sampler-preset-options';
import {
  countSamplingOverrides,
  describeContextTrimStrategy,
  type InheritedSampling,
  type SamplingFieldViewModel,
  stepSamplingValue,
  toSamplingFieldViewModels,
} from '../view-models/sampling-overrides';
import { MarkDot } from './mark-dot';
import { PendingContextNotice, type PendingContextNoticeProps } from './pending-context-notice';
import { SaveAsPresetForm } from './save-as-preset-form';
import { SaveErrorLine } from './save-error-line';

interface UndoButtonProps {
  inheritedText: string;
  onClick: () => void;
}

function UndoButton({ inheritedText, onClick }: UndoButtonProps) {
  return (
    <button
      className="rp-param__undo"
      onClick={onClick}
      title={inheritedText.length > 0 ? `Вернуть ${inheritedText} из набора` : 'Вернуть значение из набора'}
      type="button"
    >
      <UndoIcon size={13} />
    </button>
  );
}

interface ReplyLimitControlsProps {
  contextLength: number;
  inheritedLimit: ReplyTokenLimit | undefined;
  isDisabled: boolean;
  onChange: (value: string) => void;
  row: SamplingFieldViewModel;
}

function ReplyLimitControls({ contextLength, inheritedLimit, isDisabled, onChange, row }: ReplyLimitControlsProps) {
  const parsed = Number(row.value);
  let limit: ReplyTokenLimit | null = Number.isInteger(parsed) && parsed > 0 ? parsed : null;

  if (row.isUnlimited) {
    limit = UNLIMITED_REPLY_TOKENS;
  }

  const hint = limit === null ? null : describeReplyBudget(contextLength, limit);
  const restoredLimit = inheritedLimit === UNLIMITED_REPLY_TOKENS ? String(DEFAULT_REPLY_TOKEN_LIMIT) : '';

  return (
    <div className="col gap-4 model-tab__reply-limit">
      <label className="row gap-6 model-tab__unlimited">
        <input
          checked={row.isUnlimited}
          disabled={isDisabled}
          onChange={(event) => {
            onChange(event.currentTarget.checked ? UNLIMITED_REPLY_TOKENS : restoredLimit);
          }}
          type="checkbox"
        />
        Без лимита
      </label>
      {hint ? (
        <span className={hint.tone === 'warn' ? 'rp-param__hint rp-param__hint--warn' : 'rp-param__hint'}>
          {hint.text}
        </span>
      ) : null}
    </div>
  );
}

export interface ModelTabProps {
  effectiveSampling: InheritedSampling | undefined;
  form: AutoSavedGenerationSettings;
  ignoredPresetId: string | null;
  inheritedPreset: InheritedSamplerPreset | undefined;
  isContextDraftSaved?: boolean;
  pendingContext?: Omit<PendingContextNoticeProps, 'isDraftSaved'> | null;
  settings: SettingsOverviewResponse | undefined;
}

export function ModelTab({
  effectiveSampling,
  form,
  ignoredPresetId,
  inheritedPreset,
  isContextDraftSaved = true,
  pendingContext = null,
  settings,
}: ModelTabProps) {
  const { preset: presetChoice } = form.draft;
  const presets = settings?.sampler.presets;
  const inherited = findInheritedSamplerPreset(inheritedPreset, presets);
  const presetOptions = toSamplerPresetOptions({ choice: presetChoice, inherited, presets });
  const pinnedPresetId = pinnedSamplerPresetId(presetChoice);
  const pinnedPreset = presets?.find((preset) => preset.id === pinnedPresetId);
  const isPinnedPresetMissing = pinnedPresetId !== null && settings !== undefined && pinnedPreset === undefined;
  const missingPresetReplacement =
    inherited && ignoredPresetId === pinnedPresetId
      ? ` Вместо неё используется «${inherited.preset.name}»${inheritedPresetSuffix(inherited)}.`
      : '';
  const baselinePreset = pinnedPreset ?? inherited?.preset;
  const baseline: InheritedSampling | undefined = baselinePreset ?? effectiveSampling;
  const rows = toSamplingFieldViewModels(form.draft.sampling, form.errors, baseline);
  const contextRow = rows.find((row) => row.field.key === 'maxContextLength');
  const effectiveContextLength = Number(contextRow?.value ?? baseline?.maxContextLength ?? 0) || 0;
  const hasOverrides = countSamplingOverrides(form.draft.sampling) > 0 || pinnedPresetId !== null;

  const trimRaw = form.draft.sampling.contextTrimStrategy;
  const isTrimOverridden = trimRaw.length > 0;
  const trimValue = isTrimOverridden ? trimRaw : (baseline?.contextTrimStrategy ?? '');

  return (
    <div className="col gap-14 rp__content">
      <div className="col gap-6">
        <div className="row gap-6 model-tab__preset-head">
          <label className="muted model-tab__preset-title" htmlFor="chat-sampler-preset">
            Предустановка
          </label>
          {hasOverrides ? <MarkDot title="Есть значения, изменённые в этом чате" /> : null}
          <span className="spacer" />
          {hasOverrides ? (
            <button className="btn btn--xs btn--ghost-bordered" onClick={form.resetModelOverrides} type="button">
              Сбросить изменения
            </button>
          ) : null}
        </div>
        <select
          autoComplete="off"
          className="input"
          disabled={!presets?.length}
          id="chat-sampler-preset"
          onChange={(event) => {
            const { value } = event.currentTarget;
            const chosen = presetOptions.find((option) => option.value === value);
            if (chosen) form.setSamplerPreset(chosen.choice);
          }}
          value={samplerPresetOptionValue(presetChoice)}
        >
          {presetOptions.map(({ label, value }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {isPinnedPresetMissing ? (
          <span className="rp-param__hint rp-param__hint--warn">
            {`Предустановка, выбранная для этого чата, не найдена.${missingPresetReplacement}`}
          </span>
        ) : null}
      </div>

      {pendingContext ? <PendingContextNotice {...pendingContext} isDraftSaved={isContextDraftSaved} /> : null}

      <div className="col">
        {rows.map((row) => {
          const { error, field, inheritedText, isOverridden, isUnlimited, value } = row;
          const isValueKnown = isOverridden || baseline !== undefined;
          const step = (direction: 1 | -1) => {
            if (!isValueKnown) return;
            form.setSampling(field.key, stepSamplingValue(field, value, direction, baseline?.[field.key]));
          };

          return (
            <Fragment key={field.key}>
              <div className="rp-param" data-overridden={isOverridden ? 'true' : 'false'}>
                <label className="rp-param__label" htmlFor={`chat-sampling-${field.key}`}>
                  <span className="rp-param__name">{field.label}</span>
                  <span className="rp-param__hint">{error ?? field.hint}</span>
                </label>
                <div className="rp-param__stepper">
                  <button
                    aria-label={`Уменьшить ${field.label} на ${field.step}`}
                    className="rp-param__step"
                    disabled={!isValueKnown}
                    onClick={() => step(-1)}
                    type="button"
                  >
                    −
                  </button>
                  <input
                    autoComplete="off"
                    className="rp-param__value"
                    id={`chat-sampling-${field.key}`}
                    inputMode="decimal"
                    onChange={(event) => {
                      const { value: next } = event.currentTarget;
                      form.setSampling(field.key, next);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                        event.preventDefault();
                        step(event.key === 'ArrowUp' ? 1 : -1);
                      }
                    }}
                    placeholder={isUnlimited ? 'без лимита' : undefined}
                    type="text"
                    value={value}
                  />
                  <button
                    aria-label={`Увеличить ${field.label} на ${field.step}`}
                    className="rp-param__step"
                    disabled={!isValueKnown}
                    onClick={() => step(1)}
                    type="button"
                  >
                    +
                  </button>
                </div>
                <UndoButton
                  inheritedText={inheritedText}
                  onClick={() => form.setSampling(field.key, '', { immediate: true })}
                />
              </div>
              {field.key === 'maxTokens' ? (
                <ReplyLimitControls
                  contextLength={effectiveContextLength}
                  inheritedLimit={isOverridden ? baselinePreset?.maxTokens : baseline?.maxTokens}
                  isDisabled={!isValueKnown}
                  onChange={(next) => form.setSampling('maxTokens', next, { immediate: true })}
                  row={row}
                />
              ) : null}
            </Fragment>
          );
        })}
        <div className="rp-param rp-param--wide" data-overridden={isTrimOverridden ? 'true' : 'false'}>
          <label className="rp-param__label" htmlFor="chat-sampling-trim">
            <span className="rp-param__name">{CONTEXT_TRIM_FIELD.label}</span>
            <span className="rp-param__hint">{CONTEXT_TRIM_FIELD.hint}</span>
          </label>
          <select
            autoComplete="off"
            className="rp-param__select"
            id="chat-sampling-trim"
            onChange={(event) => {
              const { value } = event.currentTarget;
              form.setSampling('contextTrimStrategy', value, { immediate: true });
            }}
            value={trimValue}
          >
            {trimValue === '' ? <option value="">—</option> : null}
            {CONTEXT_TRIM_FIELD.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <UndoButton
            inheritedText={baseline ? describeContextTrimStrategy(baseline.contextTrimStrategy) : ''}
            onClick={() => form.setSampling('contextTrimStrategy', '', { immediate: true })}
          />
        </div>
      </div>

      <SaveErrorLine saveError={form.saveError} />
      {hasOverrides ? (
        <SaveAsPresetForm
          baselinePresetName={baselinePreset?.name ?? 'Набор'}
          effectiveSampling={effectiveSampling}
          form={form}
        />
      ) : null}
    </div>
  );
}
