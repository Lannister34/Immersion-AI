import path from 'node:path';

import {
  type RuntimeEngineInfo,
  type RuntimeLaunchConfig,
  RuntimeLaunchConfigSchema,
  type RuntimeStatusSnapshot,
} from '@immersion/contracts/runtime';

import type { SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { settlesWithin } from '../../../platform/concurrency/settles-within.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { buildLlamaServerArgs } from '../domain/llama-server-args.js';
import {
  initialRuntimeLifecycle,
  isSettled,
  mayAdoptProcess,
  type RuntimeLaunch,
  type RuntimeLifecycle,
  type RuntimeLifecycleEvent,
  servesLaunch,
  toRuntimeStatusSnapshot,
  toStatusBeforeAwaitedStop,
  trackedPid,
  transitionRuntimeLifecycle,
} from '../domain/runtime-lifecycle.js';
import type {
  LaunchedLlamaServer,
  LlamaServerBinaryLocator,
  LlamaServerHost,
  RuntimeLogFile,
  RuntimeProcessRecord,
  RuntimeProcessRecordStore,
} from './llama-server-ports.js';
import { RuntimeBinaryMissingError } from './runtime-errors.js';
import type { RuntimeProcess, RuntimeStartConfig } from './runtime-process.js';
import {
  type DroppedRecordReason,
  type RecordedProcessVerification,
  verifyRecordedProcess,
} from './verify-recorded-process.js';

const MAX_LOG_LINES = 100;
const STARTUP_TIMEOUT_MINUTES = 5;
const STARTUP_TIMEOUT_MS = STARTUP_TIMEOUT_MINUTES * 60 * 1000;
const STOP_ANSWER_MS = 5_000;
const FORCE_KILL_DELAY_MS = 5_000;
const KILL_CONFIRMATION_MS = 3_000;
const LIVENESS_CHECK_MS = 2_000;
const SIGNALLED_LIVENESS_CHECK_MS = 100;

export interface LlmProcessManagerOptions {
  readonly binaryLocator: LlamaServerBinaryLocator;
  readonly host: LlamaServerHost;
  readonly logFile: RuntimeLogFile;
  readonly logger: LogPort;
  readonly platform: NodeJS.Platform;
  readonly processRecord: RuntimeProcessRecordStore;
  readonly projectRoot: string;
}

type AdoptedExitCause = 'signalled' | 'unprompted';

type AdoptionOutcome = 'adopted' | 'nothing-to-adopt' | 'unverifiable';

function toRequestedLaunch(config: RuntimeStartConfig): RuntimeLaunch {
  return {
    launchConfig: {
      contextSize: config.contextSize,
      flashAttention: config.flashAttention,
      gpuLayers: config.gpuLayers,
      threads: config.threads,
    },
    mmprojPath: config.mmprojPath ?? null,
    modelName: config.modelName,
    modelPath: config.modelPath,
    port: config.port,
  };
}

function toProcessRecord(pid: number, launch: RuntimeLaunch, executablePath: string): RuntimeProcessRecord {
  return {
    executablePath,
    pid,
    port: launch.port,
    model: launch.modelName,
    modelPath: launch.modelPath,
    mmprojPath: launch.mmprojPath,
    launchConfig: launch.launchConfig,
    processStartTime: null,
  };
}

function describeCause(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class LlmProcessManager implements RuntimeProcess {
  private readonly projectRoot: string;
  private readonly logger: LogPort;
  private readonly binaryLocator: LlamaServerBinaryLocator;
  private readonly host: LlamaServerHost;
  private readonly processRecord: RuntimeProcessRecordStore;
  private readonly logFile: RuntimeLogFile;
  private readonly platform: NodeJS.Platform;
  private readonly disposal = new AbortController();
  private lifecycle: RuntimeLifecycle = initialRuntimeLifecycle();
  private childProcess: LaunchedLlamaServer | null = null;
  private adoptedRecord: RuntimeProcessRecord | null = null;
  private adoption: Promise<AdoptionOutcome> | null = null;
  private ending: Promise<void> | null = null;
  private stopsAwaitingTurn = 0;
  private healthPollTimer: ReturnType<typeof setInterval> | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;
  private livenessTimer: ReturnType<typeof setInterval> | null = null;
  private readonly logBuffer: string[] = [];
  private readonly endWaiters: Array<() => void> = [];
  private readonly settleWaiters: Array<(state: RuntimeStatusSnapshot) => void> = [];

  constructor({
    binaryLocator,
    host,
    logFile,
    logger,
    platform,
    processRecord,
    projectRoot,
  }: LlmProcessManagerOptions) {
    this.projectRoot = projectRoot;
    this.logger = logger;
    this.binaryLocator = binaryLocator;
    this.host = host;
    this.processRecord = processRecord;
    this.logFile = logFile;
    this.platform = platform;
  }

  getEngineInfo(): RuntimeEngineInfo {
    const binary = this.binaryLocator.locate();

    return {
      found: binary !== null,
      executablePath: binary?.executablePath ?? null,
      defaultModelsDir: path.join(binary?.runtimeRoot ?? this.projectRoot, 'models'),
    };
  }

  getState(): RuntimeStatusSnapshot {
    const snapshot = toRuntimeStatusSnapshot(this.lifecycle);

    return this.stopsAwaitingTurn > 0 ? toStatusBeforeAwaitedStop(snapshot) : snapshot;
  }

  renameModel(modelPath: string, modelName: string): void {
    this.dispatch({ modelName, modelPath, type: 'model-renamed' });
  }

  getVisionProjectorPath(): string | null {
    return this.lifecycle.status === 'running' ? this.lifecycle.launch.mmprojPath : null;
  }

  getLogs(): string[] {
    return this.logBuffer.length > 0 ? [...this.logBuffer] : this.logFile.readTail(MAX_LOG_LINES);
  }

  async start(config: RuntimeStartConfig): Promise<void> {
    if (this.disposal.signal.aborted) {
      return;
    }

    const launch = toRequestedLaunch(config);
    const adoption = this.lifecycle.status === 'error' ? 'nothing-to-adopt' : await this.adoptRecordedProcess();

    if (adoption === 'unverifiable') {
      return;
    }

    if (this.alreadyServes(launch)) {
      this.renameModel(launch.modelPath, launch.modelName);

      if (adoption === 'adopted') {
        await this.followAdoptedStartup();
      }

      return;
    }

    const stopOutcome = await this.requestStop({ isJustVerified: adoption === 'adopted' });

    if (stopOutcome === 'unverifiable' || trackedPid(this.lifecycle) !== null || this.disposal.signal.aborted) {
      return;
    }

    const binary = this.binaryLocator.locate();

    if (!binary) {
      throw new RuntimeBinaryMissingError();
    }

    await this.launch(binary.executablePath, config, launch);
  }

  async stop(turns: SerialQueue): Promise<void> {
    if (this.disposal.signal.aborted) {
      return;
    }

    this.stopsAwaitingTurn += 1;
    const stopping = turns.run(() => this.takeStopTurn());

    if (await settlesWithin(stopping, { signal: this.disposal.signal, timeoutMs: STOP_ANSWER_MS })) {
      await stopping;
      return;
    }

    stopping.catch((error: unknown) => {
      this.logger.error({ err: error }, 'llm-process: a stop failed after it had been answered');
    });
  }

  async reconnect(): Promise<void> {
    await this.adoptRecordedProcess();
    await this.followAdoptedStartup();
  }

  waitUntilSettled(): Promise<RuntimeStatusSnapshot> {
    if (isSettled(this.lifecycle) || this.disposal.signal.aborted) {
      return Promise.resolve(toRuntimeStatusSnapshot(this.lifecycle));
    }

    return new Promise((resolve) => {
      this.settleWaiters.push(resolve);
    });
  }

  dispose(): void {
    this.disposal.abort();
    this.stopWatchingStartup();
    this.stopWatchingLiveness();
    this.logFile.close();
    this.releaseSettleWaiters();
  }

  private async takeStopTurn(): Promise<void> {
    this.stopsAwaitingTurn -= 1;

    if (!this.disposal.signal.aborted) {
      await this.requestStop();
    }
  }

  private alreadyServes(launch: RuntimeLaunch): boolean {
    if (this.adoptedRecord !== null) {
      this.noticeAdoptedExit(this.adoptedRecord.pid, 'unprompted');
    }

    return servesLaunch(this.lifecycle, launch);
  }

  private async followAdoptedStartup(): Promise<void> {
    if (this.adoptedRecord === null || this.lifecycle.status !== 'starting') {
      return;
    }

    const { pid, port } = this.adoptedRecord;

    if (await this.host.healthProbe.isHealthy(port, 3000)) {
      this.dispatch({ pid, type: 'became-healthy' });
      return;
    }

    if (this.lifecycle.status === 'starting' && this.lifecycle.pid === pid) {
      this.watchStartup(pid, port);
    }
  }

  private dispatch(event: RuntimeLifecycleEvent): void {
    const previous = this.lifecycle;
    const current = transitionRuntimeLifecycle(previous, event);

    if (current === previous) {
      return;
    }

    this.lifecycle = current;

    if (current.status !== 'starting') {
      this.stopWatchingStartup();
    }

    if (trackedPid(previous) !== null && trackedPid(current) === null) {
      this.forgetEndedProcess(previous.status);
    }

    if (current.status === 'idle') {
      this.logFile.close();
    }

    if (current.status === 'error' && (previous.status !== 'error' || previous.message !== current.message)) {
      this.logger.warn(
        { error: current.message, model: current.launch.modelName, pid: trackedPid(previous) },
        'llm-process: llama-server failed',
      );
    }

    if (isSettled(current)) {
      this.releaseSettleWaiters();
    }
  }

  private forgetEndedProcess(lastStatus: RuntimeLifecycle['status']): void {
    this.childProcess = null;
    this.adoptedRecord = null;
    this.ending = null;
    this.stopWatchingLiveness();
    void this.processRecord.remove();

    if (lastStatus === 'error') {
      this.logFile.close();
    }

    for (const resolve of this.endWaiters.splice(0)) {
      resolve();
    }
  }

  private releaseSettleWaiters(): void {
    for (const resolve of this.settleWaiters.splice(0)) {
      resolve(toRuntimeStatusSnapshot(this.lifecycle));
    }
  }

  private async launch(executablePath: string, config: RuntimeStartConfig, launch: RuntimeLaunch): Promise<void> {
    this.logBuffer.length = 0;
    this.dispatch({ launch, type: 'launch-requested' });
    this.logFile.open();

    let launched: LaunchedLlamaServer;

    try {
      launched = this.host.launcher.launch(executablePath, buildLlamaServerArgs(config), (stream, line) => {
        this.pushLog(stream === 'stderr' ? `[stderr] ${line}` : line);
      });
    } catch (error) {
      this.dispatch({ reason: describeCause(error), type: 'launch-failed' });
      return;
    }

    const { pid } = launched;
    launched.onError((error) => this.handleChildError(launched, error));

    if (pid === null) {
      return;
    }

    this.childProcess = launched;
    launched.onExit((code) => this.dispatch({ code, pid, type: 'exited' }));
    this.dispatch({ pid, type: 'launched' });
    this.watchStartup(pid, config.port);
    await this.recordLaunch(toProcessRecord(pid, launch, executablePath));
  }

  private async recordLaunch(record: RuntimeProcessRecord): Promise<void> {
    const { pid } = record;

    try {
      await this.processRecord.write(record);
    } catch (error) {
      this.logger.error({ err: error, pid }, 'llm-process: failed to save the PID file; stopping the new llama-server');
      this.dispatch({ pid, reason: describeCause(error), type: 'record-failed' });
      void this.endTrackedProcess();
      return;
    }

    void this.recordStartTime(record);
  }

  private async recordStartTime(record: RuntimeProcessRecord): Promise<void> {
    const { pid } = record;
    const { signal } = this.disposal;

    try {
      const identity = await this.host.identityProbe.read(pid, { signal });

      if (signal.aborted || this.childProcess?.pid !== pid) {
        return;
      }

      if (identity === null) {
        throw new Error('The operating system does not describe the process.');
      }

      await this.processRecord.write({ ...record, processStartTime: identity.startTime });
    } catch (error) {
      if (!signal.aborted) {
        this.logger.warn(
          { err: error, pid },
          'llm-process: the start time of llama-server is not recorded; its executable alone will identify it',
        );
      }
    }
  }

  private handleChildError(launched: LaunchedLlamaServer, error: Error): void {
    if (launched.pid !== null) {
      this.logger.warn({ err: error, pid: launched.pid }, 'llm-process: a signal did not reach llama-server');
      return;
    }

    this.dispatch({ reason: error.message, type: 'launch-failed' });
  }

  private adoptRecordedProcess(): Promise<AdoptionOutcome> {
    if (this.adoption !== null) {
      return this.adoption;
    }

    const record = mayAdoptProcess(this.lifecycle) ? this.processRecord.read() : null;

    if (record === null) {
      return Promise.resolve('nothing-to-adopt');
    }

    if (!this.host.processControl.isAlive(record.pid)) {
      this.logDroppedRecord(record.pid, 'no-such-process');
      void this.processRecord.remove();
      return Promise.resolve('nothing-to-adopt');
    }

    this.dispatch({ launch: this.toRecordedLaunch(record), pid: record.pid, type: 'recorded-process-found' });
    this.adoption = this.adoptOnceVerified(record);

    return this.adoption;
  }

  private async adoptOnceVerified(record: RuntimeProcessRecord): Promise<AdoptionOutcome> {
    const { pid } = record;
    const verification = await this.verify(record);
    this.adoption = null;

    if (this.disposal.signal.aborted) {
      return 'unverifiable';
    }

    switch (verification.kind) {
      case 'verified':
        this.adoptedRecord = verification.record;
        this.dispatch({ pid, type: 'recorded-process-verified' });
        this.watchLiveness(pid, 'unprompted');
        void this.completeRecord(record, verification.record);
        return 'adopted';

      case 'another-process':
        void this.processRecord.remove();
        this.dispatch({ pid, type: 'recorded-process-rejected' });
        return 'nothing-to-adopt';

      case 'unverifiable':
        this.dispatch({ pid, type: 'recorded-process-unverifiable' });
        return 'unverifiable';
    }
  }

  private async verify(record: RuntimeProcessRecord): Promise<RecordedProcessVerification> {
    const { pid } = record;
    const { signal } = this.disposal;
    const verification = await verifyRecordedProcess(record, {
      binaryLocator: this.binaryLocator,
      identityProbe: this.host.identityProbe,
      platform: this.platform,
      signal,
    });

    if (verification.kind === 'another-process') {
      this.logDroppedRecord(pid, verification.reason);
    } else if (verification.kind === 'unverifiable' && !signal.aborted) {
      this.logger.warn(
        { err: verification.cause, pid },
        'llm-process: could not check the recorded process; it is not signalled and its record stays',
      );
    }

    return verification;
  }

  private logDroppedRecord(pid: number, reason: DroppedRecordReason): void {
    this.logger.warn({ pid, reason }, 'llm-process: dropped the record of a llama-server without signalling its PID');
  }

  private async completeRecord(stored: RuntimeProcessRecord, verified: RuntimeProcessRecord): Promise<void> {
    if (stored.executablePath !== null && stored.processStartTime !== null) {
      return;
    }

    try {
      await this.processRecord.write(verified);
    } catch (error) {
      this.logger.warn({ err: error, pid: stored.pid }, 'llm-process: failed to add the identity to the PID file');
    }
  }

  private toRecordedLaunch(record: RuntimeProcessRecord): RuntimeLaunch {
    return {
      launchConfig: this.readRecordedLaunchConfig(record),
      mmprojPath: record.mmprojPath,
      modelName: record.model,
      modelPath: record.modelPath,
      port: record.port,
    };
  }

  private readRecordedLaunchConfig({ launchConfig, pid }: RuntimeProcessRecord): RuntimeLaunchConfig | null {
    if (launchConfig === undefined) {
      return null;
    }

    const parsed = RuntimeLaunchConfigSchema.safeParse(launchConfig);

    if (parsed.success) {
      return parsed.data;
    }

    this.logger.warn(
      { issues: parsed.error.issues, pid },
      'llm-process: PID file holds a malformed launchConfig; reporting it as unknown',
    );

    return null;
  }

  private async requestStop({ isJustVerified } = { isJustVerified: false }): Promise<AdoptionOutcome> {
    const adopting = this.adoptRecordedProcess();
    this.dispatch({ type: 'stop-requested' });
    const adoption = await adopting;

    if (adoption !== 'unverifiable') {
      await this.endTrackedProcess({ isJustVerified: isJustVerified || adoption === 'adopted' });
    }

    return adoption;
  }

  private endTrackedProcess({ isJustVerified } = { isJustVerified: false }): Promise<void> {
    const pid = trackedPid(this.lifecycle);

    if (pid === null) {
      return Promise.resolve();
    }

    if (this.childProcess !== null) {
      this.ending ??= this.endChild(this.childProcess, pid);
    } else if (this.adoptedRecord !== null) {
      this.ending ??= this.endAdoptedProcess(this.adoptedRecord, isJustVerified);
    }

    return this.ending ?? Promise.resolve();
  }

  private async endChild(child: LaunchedLlamaServer, pid: number): Promise<void> {
    const { signal } = this.disposal;
    const ended = this.waitForEnd();

    await this.sendSignal(pid, () => child.terminate());

    if ((await settlesWithin(ended, { signal, timeoutMs: FORCE_KILL_DELAY_MS })) || signal.aborted) {
      return;
    }

    await this.sendSignal(pid, () => child.forceKill());

    if ((await settlesWithin(ended, { signal, timeoutMs: KILL_CONFIRMATION_MS })) || signal.aborted) {
      return;
    }

    this.reportFailedStop(pid);
  }

  private async endAdoptedProcess(record: RuntimeProcessRecord, isJustVerified: boolean): Promise<void> {
    const { pid } = record;
    const { signal } = this.disposal;
    const ended = this.waitForEnd();
    const verification = isJustVerified ? 'verified' : (await this.verify(record)).kind;

    if (signal.aborted || trackedPid(this.lifecycle) !== pid) {
      return;
    }

    if (verification === 'another-process') {
      this.dispatch({ pid, type: 'lost' });
      return;
    }

    if (verification === 'unverifiable') {
      this.reportFailedStop(pid);
      return;
    }

    this.watchLiveness(pid, 'signalled');
    await this.sendSignal(pid, () => this.host.processControl.kill(pid));
    this.noticeAdoptedExit(pid, 'signalled');

    if ((await settlesWithin(ended, { signal, timeoutMs: KILL_CONFIRMATION_MS })) || signal.aborted) {
      return;
    }

    this.watchLiveness(pid, 'unprompted');
    this.reportFailedStop(pid);
  }

  private waitForEnd(): Promise<void> {
    return new Promise((resolve) => {
      this.endWaiters.push(resolve);
    });
  }

  private reportFailedStop(pid: number): void {
    this.ending = null;
    this.dispatch({ pid, type: 'stop-failed' });
  }

  private async sendSignal(pid: number, send: () => Promise<void> | void): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.warn({ err: error, pid }, 'llm-process: a signal did not reach llama-server');
    }
  }

  private noticeAdoptedExit(pid: number, cause: AdoptedExitCause): void {
    if (!this.host.processControl.isAlive(pid)) {
      this.dispatch(cause === 'signalled' ? { code: null, pid, type: 'exited' } : { pid, type: 'lost' });
    }
  }

  private watchLiveness(pid: number, cause: AdoptedExitCause): void {
    this.stopWatchingLiveness();

    if (this.disposal.signal.aborted || trackedPid(this.lifecycle) !== pid) {
      return;
    }

    this.livenessTimer = setInterval(
      () => this.noticeAdoptedExit(pid, cause),
      cause === 'signalled' ? SIGNALLED_LIVENESS_CHECK_MS : LIVENESS_CHECK_MS,
    );
  }

  private stopWatchingLiveness(): void {
    if (this.livenessTimer) {
      clearInterval(this.livenessTimer);
      this.livenessTimer = null;
    }
  }

  private watchStartup(pid: number, port: number): void {
    this.stopWatchingStartup();

    if (this.disposal.signal.aborted) {
      return;
    }

    this.healthPollTimer = setInterval(async () => {
      if (await this.host.healthProbe.isHealthy(port, 2000)) {
        this.dispatch({ pid, type: 'became-healthy' });
      }
    }, 500);

    this.startTimeout = setTimeout(() => {
      this.dispatch({ pid, timeoutMinutes: STARTUP_TIMEOUT_MINUTES, type: 'startup-timed-out' });
      void this.endTrackedProcess();
    }, STARTUP_TIMEOUT_MS);
  }

  private stopWatchingStartup(): void {
    if (this.healthPollTimer) {
      clearInterval(this.healthPollTimer);
      this.healthPollTimer = null;
    }

    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
  }

  private pushLog(line: string): void {
    this.logBuffer.push(line);

    if (this.logBuffer.length > MAX_LOG_LINES) {
      this.logBuffer.shift();
    }

    this.logFile.write(line);
  }
}
