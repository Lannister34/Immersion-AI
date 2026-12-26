import type { SamplerPresetSummary } from '@immersion/contracts/settings';

import type { InheritedSamplerPreset } from './inherited-sampler-preset';
import { INHERITED_SAMPLER_PRESET, type SamplerPresetChoice } from './sampler-preset-choice';

export interface SamplerPresetOption {
  readonly choice: SamplerPresetChoice;
  readonly label: string;
  readonly value: string;
}

export interface SamplerPresetOptionsInput {
  readonly choice: SamplerPresetChoice;
  readonly inherited: InheritedSamplerPreset | null;
  readonly presets: readonly SamplerPresetSummary[] | undefined;
}

const SOURCE_SUFFIXES: Readonly<Record<InheritedSamplerPreset['source'], string>> = {
  model: ' — от модели',
  settings: ' — из настроек',
};

export function inheritedPresetSuffix({ source }: InheritedSamplerPreset): string {
  return SOURCE_SUFFIXES[source];
}

export function samplerPresetOptionValue(choice: SamplerPresetChoice): string {
  return choice.kind === 'pinned' ? `preset:${choice.presetId}` : 'inherit';
}

function toOption(choice: SamplerPresetChoice, label: string): SamplerPresetOption {
  return { choice, label, value: samplerPresetOptionValue(choice) };
}

export function toSamplerPresetOptions({
  choice,
  inherited,
  presets,
}: SamplerPresetOptionsInput): SamplerPresetOption[] {
  const options = [
    toOption(
      INHERITED_SAMPLER_PRESET,
      inherited ? `${inherited.preset.name}${inheritedPresetSuffix(inherited)}` : 'Наследуемая предустановка',
    ),
  ];
  if (choice.kind === 'pinned' && !presets?.some((preset) => preset.id === choice.presetId)) {
    options.push(toOption(choice, presets ? 'Предустановка не найдена' : 'Закреплена за чатом'));
  }
  for (const preset of presets ?? []) options.push(toOption({ kind: 'pinned', presetId: preset.id }, preset.name));

  return options;
}
