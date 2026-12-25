import type {
  ApplyRuntimeContextCommand,
  RuntimeOverviewResponse,
  RuntimeStatusSnapshot,
} from '@immersion/contracts/runtime';

import { type GetRuntimeOverviewDependencies, getRuntimeOverview } from './get-runtime-overview.js';
import {
  GenerationInProgressError,
  RuntimeContextApplyFailedError,
  type RuntimeContextApplyFailure,
  RuntimeLaunchUnknownError,
  RuntimeNotRunningError,
  type RuntimeRestartFailure,
} from './runtime-errors.js';
import type { GenerationActivity } from './runtime-ports.js';
import type { RuntimeProcess, RuntimeStartConfig } from './runtime-process.js';

export interface ApplyRuntimeContextDependencies extends GetRuntimeOverviewDependencies {
  readonly generationActivity: GenerationActivity;
  readonly runtimeProcess: Pick<
    RuntimeProcess,
    | 'getEngineInfo'
    | 'getState'
    | 'getVisionProjectorPath'
    | 'isStopAwaited'
    | 'renameModel'
    | 'start'
    | 'waitUntilSettled'
  >;
}

function readRunningLaunch(state: RuntimeStatusSnapshot, mmprojPath: string | null): RuntimeStartConfig {
  if (state.status !== 'running' || state.modelPath === null || state.model === null) {
    throw new RuntimeNotRunningError();
  }

  if (state.launchConfig === null) {
    throw new RuntimeLaunchUnknownError();
  }

  return {
    ...state.launchConfig,
    modelName: state.model,
    modelPath: state.modelPath,
    port: state.port,
    ...(mmprojPath ? { mmprojPath } : {}),
  };
}

function describeError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'неизвестная ошибка';
}

type LaunchOutcome =
  | { kind: 'running' }
  | { kind: 'failed'; failure: RuntimeRestartFailure }
  | { kind: 'other'; status: RuntimeStatusSnapshot['status'] };

function isOwnLaunch(state: RuntimeStatusSnapshot, launch: RuntimeStartConfig): boolean {
  return state.modelPath === launch.modelPath && state.launchConfig?.contextSize === launch.contextSize;
}

async function startAndSettle(
  launch: RuntimeStartConfig,
  runtimeProcess: ApplyRuntimeContextDependencies['runtimeProcess'],
): Promise<LaunchOutcome> {
  const { pid: previousPid } = runtimeProcess.getState();

  try {
    await runtimeProcess.start(launch);
  } catch (error) {
    return { failure: { reason: describeError(error), stage: 'launch' }, kind: 'failed' };
  }

  const settled = await runtimeProcess.waitUntilSettled();

  if (settled.status === 'error') {
    const isPreviousServerAlive = settled.pid !== null && settled.pid === previousPid;

    return {
      failure: { reason: settled.error ?? 'неизвестная ошибка', stage: isPreviousServerAlive ? 'stop' : 'launch' },
      kind: 'failed',
    };
  }

  return settled.status === 'running' && isOwnLaunch(settled, launch)
    ? { kind: 'running' }
    : { kind: 'other', status: settled.status };
}

function toRollbackFailure(outcome: LaunchOutcome): RuntimeRestartFailure | null {
  if (outcome.kind === 'failed') {
    return outcome.failure;
  }

  return outcome.kind === 'other' ? { reason: `сервер перешёл в состояние ${outcome.status}`, stage: 'launch' } : null;
}

async function rollBackTo(
  previous: RuntimeStartConfig,
  runtimeProcess: ApplyRuntimeContextDependencies['runtimeProcess'],
): Promise<RuntimeContextApplyFailure['rollback']> {
  return runtimeProcess.isStopAwaited()
    ? 'left-to-awaited-stop'
    : toRollbackFailure(await startAndSettle(previous, runtimeProcess));
}

export async function applyRuntimeContext(
  command: ApplyRuntimeContextCommand,
  dependencies: ApplyRuntimeContextDependencies,
): Promise<RuntimeOverviewResponse> {
  const { runtimeProcess } = dependencies;
  const running = readRunningLaunch(runtimeProcess.getState(), runtimeProcess.getVisionProjectorPath());

  if (running.contextSize === command.contextSize) {
    return getRuntimeOverview(dependencies);
  }

  if (dependencies.generationActivity.hasActiveGeneration()) {
    throw new GenerationInProgressError();
  }

  const outcome = await startAndSettle({ ...running, contextSize: command.contextSize }, runtimeProcess);

  if (outcome.kind === 'failed') {
    throw new RuntimeContextApplyFailedError({
      previousContextSize: running.contextSize,
      ...outcome.failure,
      requestedContextSize: command.contextSize,
      rollback: await rollBackTo(running, runtimeProcess),
    });
  }

  return getRuntimeOverview(dependencies);
}
