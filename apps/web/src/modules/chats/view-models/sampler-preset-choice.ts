export type SamplerPresetChoice = { readonly kind: 'inherit' } | { readonly kind: 'pinned'; readonly presetId: string };

export const INHERITED_SAMPLER_PRESET: SamplerPresetChoice = { kind: 'inherit' };

export function toSamplerPresetChoice(presetId: string | null): SamplerPresetChoice {
  return presetId === null ? INHERITED_SAMPLER_PRESET : { kind: 'pinned', presetId };
}

export function pinnedSamplerPresetId(choice: SamplerPresetChoice): string | null {
  return choice.kind === 'pinned' ? choice.presetId : null;
}

export function samplerPresetChoicesEqual(left: SamplerPresetChoice, right: SamplerPresetChoice): boolean {
  return pinnedSamplerPresetId(left) === pinnedSamplerPresetId(right);
}
