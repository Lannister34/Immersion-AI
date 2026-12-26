import type { InheritedSamplerPreset } from '@immersion/contracts/generation';
import type { SamplerPresetSummary } from '@immersion/contracts/settings';

export interface ListedInheritedPreset {
  readonly preset: SamplerPresetSummary;
  readonly source: InheritedSamplerPreset['source'];
}

export function findInheritedSamplerPreset(
  reported: InheritedSamplerPreset | undefined,
  presets: readonly SamplerPresetSummary[] | undefined,
): ListedInheritedPreset | null {
  const preset = presets?.find(({ id }) => id === reported?.id);
  return reported && preset ? { preset, source: reported.source } : null;
}
