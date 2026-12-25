export class SamplerPresetNotFoundError extends Error {
  constructor(presetId: string) {
    super(`Предустановка не найдена: ${presetId}`);
    this.name = 'SamplerPresetNotFoundError';
  }
}
