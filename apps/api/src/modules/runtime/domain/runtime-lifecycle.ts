import { isDeepStrictEqual } from 'node:util';

import type { RuntimeLaunchConfig, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';

import { DEFAULT_LLAMA_SERVER_PORT } from './llama-server-address.js';

const MEMORY_HINT = 'Возможно, не хватает оперативной или видеопамяти.';

export interface RuntimeLaunch {
  readonly launchConfig: RuntimeLaunchConfig | null;
  readonly mmprojPath: string | null;
  readonly modelName: string;
  readonly modelPath: string;
  readonly port: number;
}

export type RuntimeLifecycle =
  | { readonly status: 'idle'; readonly port: number }
  | {
      readonly status: 'verifying';
      readonly launch: RuntimeLaunch;
      readonly recordedPid: number;
      readonly stopRequested: boolean;
    }
  | { readonly status: 'starting'; readonly launch: RuntimeLaunch; readonly pid: number | null }
  | { readonly status: 'running' | 'stopping'; readonly launch: RuntimeLaunch; readonly pid: number }
  | {
      readonly status: 'error';
      readonly launch: RuntimeLaunch;
      readonly message: string;
      readonly pid: number | null;
      readonly timeoutMinutes?: number;
    };

export type RuntimeLifecycleEvent =
  | { readonly type: 'launch-requested'; readonly launch: RuntimeLaunch }
  | { readonly type: 'launched'; readonly pid: number }
  | { readonly type: 'launch-failed'; readonly reason: string }
  | { readonly type: 'record-failed'; readonly pid: number; readonly reason: string }
  | { readonly type: 'recorded-process-found'; readonly launch: RuntimeLaunch; readonly pid: number }
  | { readonly type: 'recorded-process-verified'; readonly pid: number }
  | { readonly type: 'recorded-process-rejected'; readonly pid: number }
  | { readonly type: 'recorded-process-unverifiable'; readonly pid: number }
  | { readonly type: 'became-healthy'; readonly pid: number }
  | { readonly type: 'startup-timed-out'; readonly pid: number; readonly timeoutMinutes: number }
  | { readonly type: 'stop-requested' }
  | { readonly type: 'stop-failed'; readonly pid: number }
  | { readonly type: 'exited'; readonly code: number | null; readonly pid: number }
  | { readonly type: 'lost'; readonly pid: number }
  | { readonly type: 'model-renamed'; readonly modelName: string; readonly modelPath: string };

export function initialRuntimeLifecycle(): RuntimeLifecycle {
  return { port: DEFAULT_LLAMA_SERVER_PORT, status: 'idle' };
}

export function trackedPid(state: RuntimeLifecycle): number | null {
  return state.status === 'idle' || state.status === 'verifying' ? null : state.pid;
}

export function isSettled({ status }: RuntimeLifecycle): boolean {
  return status === 'idle' || status === 'running' || status === 'error';
}

export function servesLaunch(state: RuntimeLifecycle, launch: RuntimeLaunch): boolean {
  return (
    (state.status === 'starting' || state.status === 'running') &&
    state.pid !== null &&
    state.launch.launchConfig !== null &&
    isDeepStrictEqual({ ...state.launch, modelName: launch.modelName }, launch)
  );
}

export function mayAdoptProcess(state: RuntimeLifecycle): boolean {
  return state.status === 'idle' || (state.status === 'error' && state.pid === null);
}

function isVerifying(
  state: RuntimeLifecycle,
  pid: number,
): state is Extract<RuntimeLifecycle, { readonly status: 'verifying' }> {
  return state.status === 'verifying' && state.recordedPid === pid;
}

function requestStop(state: RuntimeLifecycle): RuntimeLifecycle {
  if (state.status === 'idle' || state.status === 'stopping') {
    return state;
  }

  if (state.status === 'verifying') {
    return state.stopRequested ? state : { ...state, stopRequested: true };
  }

  return state.pid === null
    ? { port: state.launch.port, status: 'idle' }
    : { launch: state.launch, pid: state.pid, status: 'stopping' };
}

function loseProcess(state: RuntimeLifecycle, exitCode: number | null): RuntimeLifecycle {
  switch (state.status) {
    case 'idle':
    case 'verifying':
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

function noticeLoss(state: RuntimeLifecycle, pid: number): RuntimeLifecycle {
  if (state.status !== 'error' || state.timeoutMinutes === undefined) {
    return loseProcess(state, null);
  }

  return {
    launch: state.launch,
    message: `Модель не загрузилась за ${state.timeoutMinutes} мин: её процесс (${pid}) уже завершился сам. ${MEMORY_HINT}`,
    pid: null,
    status: 'error',
  };
}

export function transitionRuntimeLifecycle(state: RuntimeLifecycle, event: RuntimeLifecycleEvent): RuntimeLifecycle {
  switch (event.type) {
    case 'launch-requested':
      return trackedPid(state) === null && state.status !== 'verifying'
        ? { launch: event.launch, pid: null, status: 'starting' }
        : state;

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

    case 'record-failed':
      return (state.status === 'starting' || state.status === 'running') && state.pid === event.pid
        ? {
            launch: state.launch,
            message: `Запущенный llama-server остановлен: не удалось сохранить запись о его процессе (${event.reason})`,
            pid: event.pid,
            status: 'error',
          }
        : state;

    case 'recorded-process-found':
      return mayAdoptProcess(state)
        ? { launch: event.launch, recordedPid: event.pid, status: 'verifying', stopRequested: false }
        : state;

    case 'recorded-process-verified':
      return isVerifying(state, event.pid)
        ? { launch: state.launch, pid: event.pid, status: state.stopRequested ? 'stopping' : 'starting' }
        : state;

    case 'recorded-process-rejected':
      return isVerifying(state, event.pid) ? { port: state.launch.port, status: 'idle' } : state;

    case 'recorded-process-unverifiable':
      return isVerifying(state, event.pid)
        ? {
            launch: state.launch,
            message: `Не удалось проверить, что процесс ${event.pid} — это llama-server, запущенный раньше. Его модель может занимать память; запуск и остановка повторят проверку. Если она снова не удастся, найдите процесс ${event.pid} в диспетчере задач и, если это llama-server, завершите его вручную.`,
            pid: null,
            status: 'error',
          }
        : state;

    case 'became-healthy':
      return state.status === 'starting' && state.pid === event.pid
        ? { launch: state.launch, pid: event.pid, status: 'running' }
        : state;

    case 'startup-timed-out':
      return state.status === 'starting' && state.pid === event.pid
        ? {
            launch: state.launch,
            message: `Модель не загрузилась за ${event.timeoutMinutes} мин и была остановлена. ${MEMORY_HINT}`,
            pid: event.pid,
            status: 'error',
            timeoutMinutes: event.timeoutMinutes,
          }
        : state;

    case 'stop-requested':
      return requestStop(state);

    case 'stop-failed':
      return state.status !== 'idle' && trackedPid(state) === event.pid
        ? {
            launch: state.launch,
            message: `Не удалось остановить llama-server (процесс ${event.pid})`,
            pid: event.pid,
            status: 'error',
          }
        : state;

    case 'exited':
      return trackedPid(state) === event.pid ? loseProcess(state, event.code) : state;

    case 'lost':
      return trackedPid(state) === event.pid ? noticeLoss(state, event.pid) : state;

    case 'model-renamed':
      return state.status !== 'idle' && state.launch.modelPath === event.modelPath
        ? { ...state, launch: { ...state.launch, modelName: event.modelName } }
        : state;
  }
}

function reportedStatus(state: RuntimeLifecycle): RuntimeStatusSnapshot['status'] {
  if (state.status !== 'verifying') {
    return state.status;
  }

  return state.stopRequested ? 'stopping' : 'starting';
}

export function toStatusBeforeAwaitedStop(snapshot: RuntimeStatusSnapshot): RuntimeStatusSnapshot {
  return snapshot.status === 'error' ? snapshot : { ...snapshot, status: 'stopping' };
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
    pid: trackedPid(state),
    port: state.launch.port,
    status: reportedStatus(state),
  };
}
