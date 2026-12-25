import type { SamplerPresetSummary, SettingsSamplerOverview } from '@immersion/contracts/settings';

export function chosenSamplerPreset(
  { activePresetId, presets }: SettingsSamplerOverview,
  chosenPresetId: string | null,
): SamplerPresetSummary | null {
  return (
    presets.find((preset) => preset.id === chosenPresetId) ??
    presets.find((preset) => preset.id === activePresetId) ??
    presets[0] ??
    null
  );
}
