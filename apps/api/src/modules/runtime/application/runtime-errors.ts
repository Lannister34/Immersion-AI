export class RuntimeModelNotFoundError extends Error {
  constructor(readonly modelPath: string) {
    super(`Файл модели не найден: ${modelPath}`);
    this.name = 'RuntimeModelNotFoundError';
  }
}

export class RuntimeProjectorNotFoundError extends Error {
  constructor(readonly projectorPath: string) {
    super(`Файл мультимодального проектора (mmproj) не найден: ${projectorPath}`);
    this.name = 'RuntimeProjectorNotFoundError';
  }
}

export class RuntimeBinaryMissingError extends Error {
  constructor() {
    super('llama-server не найден. Проверьте bin/ в основном рабочем дереве.');
    this.name = 'RuntimeBinaryMissingError';
  }
}

export class RuntimeLogNotWrittenError extends Error {
  constructor(filePath: string, options?: ErrorOptions) {
    super(
      `Вывод последней запущенной модели не записан: не удалось открыть файл логов ${filePath}. Проверьте, не занят ли он другой программой, и перезапустите модель.`,
      options,
    );
    this.name = 'RuntimeLogNotWrittenError';
  }
}

export class RuntimeLogUnreadableError extends Error {
  constructor(filePath: string, options?: ErrorOptions) {
    super(`Не удалось прочитать файл логов llama-server: ${filePath}.`, options);
    this.name = 'RuntimeLogUnreadableError';
  }
}

export class RuntimeNotRunningError extends Error {
  constructor() {
    super('Модель не запущена: применять контекст некуда. Запустите модель на странице сервера.');
    this.name = 'RuntimeNotRunningError';
  }
}

export class RuntimeLaunchUnknownError extends Error {
  constructor() {
    super(
      'Параметры запуска работающей модели неизвестны: она запущена до того, как их стали записывать. Перезапустите её на странице сервера, затем примените контекст.',
    );
    this.name = 'RuntimeLaunchUnknownError';
  }
}

export class GenerationInProgressError extends Error {
  constructor() {
    super('Идёт генерация ответа: дождитесь её окончания или остановите её, затем примените контекст.');
    this.name = 'GenerationInProgressError';
  }
}

export interface RuntimeRestartFailure {
  readonly reason: string;
  readonly stage: 'launch' | 'stop';
}

export interface RuntimeContextApplyFailure extends RuntimeRestartFailure {
  readonly previousContextSize: number;
  readonly requestedContextSize: number;
  readonly rollback: RuntimeRestartFailure | 'left-to-awaited-stop' | null;
}

function toSentence(text: string): string {
  return /[.!?…]$/u.test(text) ? text : `${text}.`;
}

function describeNotApplied(failure: RuntimeContextApplyFailure): string {
  return `Контекст ${failure.requestedContextSize} не применён: ${toSentence(failure.reason)}`;
}

function describeFailedStop(failure: RuntimeContextApplyFailure, rollback: RuntimeRestartFailure | null): string {
  const head = describeNotApplied(failure);

  if (rollback === null) {
    return `${head} Модель снова запущена с прежним контекстом ${failure.previousContextSize}.`;
  }

  return rollback.stage === 'stop'
    ? `${head} Попробуйте остановить модель на странице API.`
    : `${head} Запустить модель с прежним контекстом ${failure.previousContextSize} тоже не удалось: ${toSentence(rollback.reason)}`;
}

function describeContextApplyFailure(failure: RuntimeContextApplyFailure): string {
  const { rollback } = failure;

  if (rollback === 'left-to-awaited-stop') {
    return `${describeNotApplied(failure)} Модель останавливается: её попросили остановить, поэтому прежний контекст ${failure.previousContextSize} не возвращён.`;
  }

  if (failure.stage === 'stop') {
    return describeFailedStop(failure, rollback);
  }

  const head = `Модель не запустилась с контекстом ${failure.requestedContextSize}: ${toSentence(failure.reason)}`;

  if (rollback !== null) {
    return `${head} Запустить её с прежним контекстом ${failure.previousContextSize} тоже не удалось: ${toSentence(rollback.reason)}`;
  }

  return `${head} Она снова работает с прежним контекстом ${failure.previousContextSize}.`;
}

export class RuntimeContextApplyFailedError extends Error {
  constructor(readonly failure: RuntimeContextApplyFailure) {
    super(describeContextApplyFailure(failure));
    this.name = 'RuntimeContextApplyFailedError';
  }
}

export class PathPickerUnsupportedError extends Error {
  constructor() {
    super('Native directory picker is not available on this platform.');
    this.name = 'PathPickerUnsupportedError';
  }
}

export class DirectoryPickerFailedError extends Error {
  constructor(detail: string, options?: ErrorOptions) {
    super(`Directory picker failed: ${detail}`, options);
    this.name = 'DirectoryPickerFailedError';
  }
}
