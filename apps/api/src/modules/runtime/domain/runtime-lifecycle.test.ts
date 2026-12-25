import { describe, expect, it } from 'vitest';

import {
  initialRuntimeLifecycle,
  isSettled,
  type RuntimeLaunch,
  type RuntimeLifecycle,
  type RuntimeLifecycleEvent,
  toRuntimeStatusSnapshot,
  trackedPid,
  transitionRuntimeLifecycle,
} from './runtime-lifecycle.js';

const PID = 900_001;
const LATER_PID = 900_002;
const LAUNCH: RuntimeLaunch = {
  launchConfig: { contextSize: 8192, flashAttention: true, gpuLayers: 99, threads: 6 },
  mmprojPath: 'D:/Модели/Гемма/mmproj.gguf',
  modelName: 'Гемма/Модель.gguf',
  modelPath: 'D:/Модели/Гемма/Модель.gguf',
  port: 6006,
};
const LATER_LAUNCH: RuntimeLaunch = { ...LAUNCH, modelName: 'Квен.gguf', modelPath: 'D:/Модели/Квен.gguf', port: 6007 };

function stateAfter(...events: RuntimeLifecycleEvent[]): RuntimeLifecycle {
  return events.reduce(transitionRuntimeLifecycle, initialRuntimeLifecycle());
}

const STARTED: RuntimeLifecycleEvent[] = [
  { launch: LAUNCH, type: 'launch-requested' },
  { pid: PID, type: 'launched' },
];
const RUNNING: RuntimeLifecycleEvent[] = [...STARTED, { pid: PID, type: 'became-healthy' }];
const STOPPING: RuntimeLifecycleEvent[] = [...RUNNING, { type: 'stop-requested' }];
const TIMED_OUT: RuntimeLifecycleEvent[] = [...STARTED, { pid: PID, timeoutMinutes: 5, type: 'startup-timed-out' }];
const FAILED_STOP: RuntimeLifecycleEvent[] = [...STOPPING, { pid: PID, type: 'stop-failed' }];
const CRASHED: RuntimeLifecycleEvent[] = [...RUNNING, { code: 1, pid: PID, type: 'exited' }];

const IDLE_SNAPSHOT = {
  error: null,
  launchConfig: null,
  model: null,
  modelPath: null,
  pid: null,
  status: 'idle',
};
const LAUNCH_SNAPSHOT = {
  launchConfig: LAUNCH.launchConfig,
  model: LAUNCH.modelName,
  modelPath: LAUNCH.modelPath,
  port: LAUNCH.port,
};

describe('runtime lifecycle', () => {
  it('starts idle on the default port, with nothing to signal', () => {
    expect(toRuntimeStatusSnapshot(initialRuntimeLifecycle())).toEqual({ ...IDLE_SNAPSHOT, port: 5001 });
    expect(trackedPid(initialRuntimeLifecycle())).toBeNull();
  });

  it.each([
    ['starting', STARTED],
    ['running', RUNNING],
    ['stopping', STOPPING],
  ] as const)('reports the launch and its process while %s', (status, events) => {
    expect(toRuntimeStatusSnapshot(stateAfter(...events))).toEqual({
      ...LAUNCH_SNAPSHOT,
      error: null,
      pid: PID,
      status,
    });
  });

  it.each([
    ['idle', [], true],
    ['starting', STARTED, false],
    ['running', RUNNING, true],
    ['stopping', STOPPING, false],
    ['error', CRASHED, true],
  ] as const)('tells whether the %s state is final until the next command', (_status, events, settled) => {
    expect(isSettled(stateAfter(...events))).toBe(settled);
  });

  it('drops the pid once the process has exited', () => {
    expect(trackedPid(stateAfter(...CRASHED))).toBeNull();
    expect(trackedPid(stateAfter(...STOPPING, { code: 0, pid: PID, type: 'exited' }))).toBeNull();
  });

  it('returns to idle on the port of the last launch, with no trace of it, once a stopped process has exited', () => {
    expect(toRuntimeStatusSnapshot(stateAfter(...STOPPING, { code: 0, pid: PID, type: 'exited' }))).toEqual({
      ...IDLE_SNAPSHOT,
      port: LAUNCH.port,
    });
  });

  it.each([
    ['starting', STARTED],
    ['running', RUNNING],
  ] as const)('reports an exit while %s as an error with the exit code', (_status, events) => {
    expect(toRuntimeStatusSnapshot(stateAfter(...events, { code: 1, pid: PID, type: 'exited' }))).toEqual({
      ...LAUNCH_SNAPSHOT,
      error: 'llama-server завершился с кодом 1',
      pid: null,
      status: 'error',
    });
  });

  it('says that the exit code is unknown when a signal or another process ended the server', () => {
    expect(toRuntimeStatusSnapshot(stateAfter(...RUNNING, { code: null, pid: PID, type: 'exited' })).error).toBe(
      'llama-server завершился с кодом неизвестно',
    );
  });

  it('reports a launch the operating system refused as an error without a process', () => {
    const refused = stateAfter(
      { launch: LAUNCH, type: 'launch-requested' },
      { reason: 'EACCES', type: 'launch-failed' },
    );

    expect(toRuntimeStatusSnapshot(refused)).toEqual({
      ...LAUNCH_SNAPSHOT,
      error: 'Не удалось запустить llama-server: EACCES',
      pid: null,
      status: 'error',
    });
  });

  it('keeps the startup-timeout message when the killed process exits', () => {
    const error =
      'Модель не загрузилась за 5 мин и была остановлена. Возможно, не хватает оперативной или видеопамяти.';

    expect(toRuntimeStatusSnapshot(stateAfter(...TIMED_OUT))).toMatchObject({ error, pid: PID, status: 'error' });
    expect(toRuntimeStatusSnapshot(stateAfter(...TIMED_OUT, { code: null, pid: PID, type: 'exited' }))).toEqual({
      ...LAUNCH_SNAPSHOT,
      error,
      pid: null,
      status: 'error',
    });
  });

  it('keeps tracking a process whose stop failed, so the next stop signals it again', () => {
    const failed = stateAfter(...FAILED_STOP);

    expect(toRuntimeStatusSnapshot(failed)).toMatchObject({
      error: `Не удалось остановить llama-server (процесс ${PID})`,
      pid: PID,
      status: 'error',
    });
    expect(transitionRuntimeLifecycle(failed, { type: 'stop-requested' })).toMatchObject({
      pid: PID,
      status: 'stopping',
    });
  });

  it('stops claiming that a timed-out model was stopped when its kill failed', () => {
    expect(toRuntimeStatusSnapshot(stateAfter(...TIMED_OUT, { pid: PID, type: 'stop-failed' })).error).toBe(
      `Не удалось остановить llama-server (процесс ${PID})`,
    );
  });

  it('returns to idle when an error without a live process is stopped', () => {
    expect(toRuntimeStatusSnapshot(stateAfter(...CRASHED, { type: 'stop-requested' }))).toEqual({
      ...IDLE_SNAPSHOT,
      port: LAUNCH.port,
    });
  });

  it('returns to idle when a launch that has no process yet is stopped, whatever that launch reports later', () => {
    const stopped = stateAfter({ launch: LAUNCH, type: 'launch-requested' }, { type: 'stop-requested' });

    expect(stopped).toEqual({ port: LAUNCH.port, status: 'idle' });
    expect(transitionRuntimeLifecycle(stopped, { reason: 'ENOENT', type: 'launch-failed' })).toBe(stopped);
  });

  it('clears the previous error when a new start is requested', () => {
    expect(
      toRuntimeStatusSnapshot(stateAfter(...CRASHED, { launch: LATER_LAUNCH, type: 'launch-requested' })),
    ).toMatchObject({ error: null, model: LATER_LAUNCH.modelName, pid: null, port: 6007, status: 'starting' });
  });

  it('never drops a process it still tracks for a new launch', () => {
    for (const events of [STARTED, RUNNING, STOPPING, TIMED_OUT, FAILED_STOP]) {
      const state = stateAfter(...events);

      expect(transitionRuntimeLifecycle(state, { launch: LATER_LAUNCH, type: 'launch-requested' })).toBe(state);
    }
  });

  it('adopts a process only while idle', () => {
    const adoption: RuntimeLifecycleEvent = { launch: LATER_LAUNCH, pid: LATER_PID, type: 'adopted' };
    const running = stateAfter(...RUNNING);

    expect(stateAfter(adoption)).toEqual({ launch: LATER_LAUNCH, pid: LATER_PID, status: 'starting' });
    expect(transitionRuntimeLifecycle(running, adoption)).toBe(running);
  });

  it.each([
    ['exit', { code: 1, pid: LATER_PID, type: 'exited' }],
    ['health', { pid: LATER_PID, type: 'became-healthy' }],
    ['startup timeout', { pid: LATER_PID, timeoutMinutes: 5, type: 'startup-timed-out' }],
    ['failed stop', { pid: LATER_PID, type: 'stop-failed' }],
  ] as const)('ignores the %s of a process it no longer tracks', (_name, event) => {
    for (const events of [[], STARTED, RUNNING, STOPPING, FAILED_STOP, CRASHED]) {
      const state = stateAfter(...events);

      expect(transitionRuntimeLifecycle(state, event)).toBe(state);
    }
  });

  it('stays stopping when a health answer or a startup timeout of its process arrives late', () => {
    const stopping = stateAfter(...STOPPING);

    expect(transitionRuntimeLifecycle(stopping, { pid: PID, type: 'became-healthy' })).toBe(stopping);
    expect(transitionRuntimeLifecycle(stopping, { pid: PID, timeoutMinutes: 5, type: 'startup-timed-out' })).toBe(
      stopping,
    );
    expect(transitionRuntimeLifecycle(stopping, { type: 'stop-requested' })).toBe(stopping);
  });

  it('renames only the model whose path it is given, in any state that has one', () => {
    const rename: RuntimeLifecycleEvent = {
      modelName: 'Автор/Модель.gguf',
      modelPath: LAUNCH.modelPath,
      type: 'model-renamed',
    };
    const idle = initialRuntimeLifecycle();
    const other = stateAfter({ launch: LATER_LAUNCH, type: 'launch-requested' });

    expect(toRuntimeStatusSnapshot(stateAfter(...CRASHED, rename))).toMatchObject({
      error: 'llama-server завершился с кодом 1',
      model: 'Автор/Модель.gguf',
      status: 'error',
    });
    expect(transitionRuntimeLifecycle(idle, rename)).toBe(idle);
    expect(transitionRuntimeLifecycle(other, rename)).toBe(other);
  });
});
