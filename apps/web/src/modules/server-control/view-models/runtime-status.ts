import type { RuntimeServerStatus } from '@immersion/contracts/runtime';

export interface RuntimeStatusView {
  activeModelLabel: string;
  dotClass: string;
  label: string;
  pillClass: string;
}

export const RUNTIME_STATUS_VIEW: Record<RuntimeServerStatus, RuntimeStatusView> = {
  idle: {
    activeModelLabel: 'остановлена',
    dotClass: 'dot dot--idle',
    label: 'остановлен',
    pillClass: 'pill',
  },
  starting: {
    activeModelLabel: 'запускается',
    dotClass: 'dot dot--pulse',
    label: 'запускается',
    pillClass: 'pill pill--warn',
  },
  running: {
    activeModelLabel: 'активна',
    dotClass: 'dot dot--running',
    label: 'работает',
    pillClass: 'pill pill--ok',
  },
  stopping: {
    activeModelLabel: 'останавливается',
    dotClass: 'dot dot--pulse',
    label: 'останавливается',
    pillClass: 'pill pill--warn',
  },
  error: {
    activeModelLabel: 'ошибка',
    dotClass: 'dot dot--danger',
    label: 'ошибка',
    pillClass: 'pill pill--danger',
  },
};

export const RUNTIME_LOAD_FAILED_LABEL = 'Не удалось загрузить runtime';
export const RUNTIME_LOADING_LABEL = 'Загрузка runtime';
export const RUNTIME_WITHOUT_MODEL_LABEL = 'Модель не выбрана';
