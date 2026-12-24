export class ModelBindingNotFoundError extends Error {
  constructor(modelName: string) {
    super(`Привязка предустановки к модели не найдена: ${modelName}`);
    this.name = 'ModelBindingNotFoundError';
  }
}
