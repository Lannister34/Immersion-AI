import { describe, expect, it } from 'vitest';

import {
  DirectoryPickerFailedError,
  PathPickerUnsupportedError,
  RuntimeBinaryMissingError,
  RuntimeLogNotWrittenError,
  RuntimeLogUnreadableError,
  RuntimeModelNotFoundError,
  RuntimeProjectorNotFoundError,
} from '../../application/runtime-errors.js';
import { runtimeProblems } from './runtime-problems.js';

describe('runtimeProblems', () => {
  it('answers a missing model with 400 runtime_model_not_found naming the path, which the web and the ComfyUI node show', () => {
    const modelPath = 'D:/Модели/Удалённая-модель-Q4_K_M.gguf';

    expect(runtimeProblems.map(new RuntimeModelNotFoundError(modelPath))).toEqual({
      statusCode: 400,
      body: { code: 'runtime_model_not_found', message: `Файл модели не найден: ${modelPath}` },
    });
  });

  it('answers a missing multimodal projector with 400 runtime_projector_not_found naming the path', () => {
    const projectorPath = 'D:/Модели/mmproj-F16.gguf';

    expect(runtimeProblems.map(new RuntimeProjectorNotFoundError(projectorPath))).toEqual({
      statusCode: 400,
      body: {
        code: 'runtime_projector_not_found',
        message: `Файл мультимодального проектора (mmproj) не найден: ${projectorPath}`,
      },
    });
  });

  it('answers a missing llama-server binary with 409 runtime_unavailable', () => {
    expect(runtimeProblems.map(new RuntimeBinaryMissingError())).toEqual({
      statusCode: 409,
      body: {
        code: 'runtime_unavailable',
        message: 'llama-server не найден. Проверьте bin/ в основном рабочем дереве.',
      },
    });
  });

  it('answers a log that cannot be read with 500 runtime_log_unreadable naming the file, which the logs card shows', () => {
    const unreadable = new RuntimeLogUnreadableError('D:/Данные/logs/llm-server.log', { cause: new Error('EBUSY') });

    expect(runtimeProblems.map(unreadable)).toEqual({
      statusCode: 500,
      body: {
        code: 'runtime_log_unreadable',
        message: 'Не удалось прочитать файл логов llama-server: D:/Данные/logs/llm-server.log.',
      },
    });
  });

  it('answers for a model that runs without a log with 409 runtime_log_not_written, naming the file and what to do', () => {
    const notWritten = new RuntimeLogNotWrittenError('D:/Данные/logs/llm-server.log', { cause: new Error('EBUSY') });

    expect(runtimeProblems.map(notWritten)).toEqual({
      statusCode: 409,
      body: {
        code: 'runtime_log_not_written',
        message:
          'Вывод последней запущенной модели не записан: не удалось открыть файл логов D:/Данные/logs/llm-server.log. Проверьте, не занят ли он другой программой, и перезапустите модель.',
      },
    });
  });

  it('answers an unsupported directory picker with 501 directory_picker_unsupported', () => {
    expect(runtimeProblems.map(new PathPickerUnsupportedError())).toEqual({
      statusCode: 501,
      body: {
        code: 'directory_picker_unsupported',
        message: 'Системный диалог выбора каталога недоступен на этой платформе — введите путь вручную.',
      },
    });
  });

  it('answers a failed directory picker with 502 directory_picker_failed, keeping what the dialog tool printed to itself', () => {
    const failure = new DirectoryPickerFailedError('zenity exited with code 255: /home/me/Модели', {
      cause: new Error('Command failed: zenity --filename=/home/me/Модели/'),
    });

    expect(runtimeProblems.map(failure)).toEqual({
      statusCode: 502,
      body: {
        code: 'directory_picker_failed',
        message: 'Не удалось открыть системный диалог выбора каталога. Введите путь вручную.',
      },
    });
  });

  it('leaves an error whose message only looks like a runtime one to the unexpected-error path', () => {
    expect(runtimeProblems.map(new Error('llama-server не найден.'))).toBeNull();
    expect(runtimeProblems.map(new Error('Файл модели не найден: D:/model.gguf'))).toBeNull();
  });
});
