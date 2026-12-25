import type { RuntimeLaunchConfig, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';

import { DEFAULT_LLAMA_SERVER_PORT } from './llama-server-address.js';

export interface RuntimeLaunch {
  readonly launchConfig: RuntimeLaunchConfig | null;
  readonly mmprojPath: string | null;
  readonly modelName: string;
  readonly modelPath: string;
  readonly port: number;
}

export type RuntimeLifecycle =
  | { readonly status: 'idle'; readonly port: number }
  | { readonly status: 'starting'; readonly launch: RuntimeLaunch; readonly pid: number | null }
  | { readonly status: 'running' | 'stopping'; readonly launch: RuntimeLaunch; readonly pid: number }
  | {
      readonly status: 'error';
      readonly launch: RuntimeLaunch;
      readonly message: string;
      readonly pid: number | null;
    };

export type RuntimeLifecycleEvent =
  | { readonly type: 'launch-requested'; readonly launch: RuntimeLaunch }
  | { readonly type: 'launched'; readonly pid: number }
  | { readonly type: 'launch-failed'; readonly reason: string }
  | { readonly type: 'adopted'; readonly launch: RuntimeLaunch; readonly pid: number }
  | { readonly type: 'became-healthy'; readonly pid: number }
  | { readonly type: 'startup-timed-out'; readonly pid: number; readonly timeoutMinutes: number }
  | { readonly type: 'stop-requested' }
  | { readonly type: 'stop-failed'; readonly pid: number }
  | { readonly type: 'exited'; readonly code: number | null; readonly pid: number }
  | { readonly type: 'model-renamed'; readonly modelName: string; readonly modelPath: string };

export function initialRuntimeLifecycle(): RuntimeLifecycle {
  return { port: DEFAULT_LLAMA_SERVER_PORT, status: 'idle' };
}

export function trackedPid(state: RuntimeLifecycle): number | null {
  return state.status === 'idle' ? null : state.pid;
}

export function isSettled({ status }: RuntimeLifecycle): boolean {
  return status !== 'starting' && status !== 'stopping';
}

function requestStop(state: RuntimeLifecycle): RuntimeLifecycle {
  if (state.status === 'idle' || state.status === 'stopping') {
    return state;
  }

  return state.pid === null
    ? { port: state.launch.port, status: 'idle' }
    : { launch: state.launch, pid: state.pid, status: 'stopping' };
}

function loseProcess(state: RuntimeLifecycle, exitCode: number | null): RuntimeLifecycle {
  switch (state.status) {
    case 'idle':
      return state;
    case 'stopping':
      return { port: state.launch.port, status: 'idle' };
    case 'error':
      return { ...state, pid: null };
    default:
      return {
        launch: state.launch,
        message: `llama-server завершился с кодом ${exitCode ?? 'неизвестно'}`,
        pid: null,
        status: 'error',
      };
  }
}

export function transitionRuntimeLifecycle(state: RuntimeLifecycle, event: RuntimeLifecycleEvent): RuntimeLifecycle {
  switch (event.type) {
    case 'launch-requested':
      return trackedPid(state) === null ? { launch: event.launch, pid: null, status: 'starting' } : state;

    case 'launched':
      return state.status === 'starting' && state.pid === null ? { ...state, pid: event.pid } : state;

    case 'launch-failed':
      return state.status === 'starting' && state.pid === null
        ? {
            launch: state.launch,
            message: `Не удалось запустить llama-server: ${event.reason}`,
            pid: null,
            status: 'error',
          }
        : state;

    case 'adopted':
      return state.status === 'idle' ? { launch: event.launch, pid: event.pid, status: 'starting' } : state;

    case 'became-healthy':
      return state.status === 'starting' && state.pid === event.pid
        ? { launch: state.launch, pid: event.pid, status: 'running' }
        : state;

    case 'startup-timed-out':
      return state.status === 'starting' && state.pid === event.pid
        ? {
            launch: state.launch,
            message: `Модель не загрузилась за ${event.timeoutMinutes} мин и была остановлена. Возможно, не хватает оперативной или видеопамяти.`,
            pid: event.pid,
            status: 'error',
          }
        : state;

    case 'stop-requested':
      return requestStop(state);

    case 'stop-failed':
      return state.status !== 'idle' && state.pid === event.pid
        ? {
            launch: state.launch,
            message: `Не удалось остановить llama-server (процесс ${event.pid})`,
            pid: event.pid,
            status: 'error',
          }
        : state;

    case 'exited':
      return trackedPid(state) === event.pid ? loseProcess(state, event.code) : state;

    case 'model-renamed':
      return state.status !== 'idle' && state.launch.modelPath === event.modelPath
        ? { ...state, launch: { ...state.launch, modelName: event.modelName } }
        : state;
  }
}

export function toRuntimeStatusSnapshot(state: RuntimeLifecycle): RuntimeStatusSnapshot {
  if (state.status === 'idle') {
    return {
      error: null,
      launchConfig: null,
      model: null,
      modelPath: null,
      pid: null,
      port: state.port,
      status: 'idle',
    };
  }

  return {
    error: state.status === 'error' ? state.message : null,
    launchConfig: state.launch.launchConfig,
    model: state.launch.modelName,
    modelPath: state.launch.modelPath,
    pid: state.pid,
    port: state.launch.port,
    status: state.status,
  };
}
