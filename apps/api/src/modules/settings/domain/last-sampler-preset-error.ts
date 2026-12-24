export class LastSamplerPresetError extends Error {
  constructor() {
    super('Нельзя удалить последнюю предустановку.');
    this.name = 'LastSamplerPresetError';
  }
}
