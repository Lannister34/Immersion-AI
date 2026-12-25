import path from 'node:path';

import {
  type RuntimeEngineInfo,
  type RuntimeLaunchConfig,
  RuntimeLaunchConfigSchema,
  type RuntimeStatusSnapshot,
} from '@immersion/contracts/runtime';

import { settlesWithin } from '../../../platform/concurrency/settles-within.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { buildLlamaServerArgs } from '../domain/llama-server-args.js';
import {
  initialRuntimeLifecycle,
  isSettled,
  type RuntimeLaunch,
  type RuntimeLifecycle,
  type RuntimeLifecycleEvent,
  toRuntimeStatusSnapshot,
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

const MAX_LOG_LINES = 100;
const STARTUP_TIMEOUT_MINUTES = 5;
const STARTUP_TIMEOUT_MS = STARTUP_TIMEOUT_MINUTES * 60 * 1000;
const STOP_ANSWER_MS = 5_000;
const FORCE_KILL_DELAY_MS = 5_000;
const KILL_CONFIRMATION_MS = 3_000;
const LIVENESS_CHECK_MS = 2_000;
const KILLED_LIVENESS_CHECK_MS = 100;

export interface LlmProcessManagerOptions {
  readonly binaryLocator: LlamaServerBinaryLocator;
  readonly host: LlamaServerHost;
  readonly logFile: RuntimeLogFile;
  readonly logger: LogPort;
  readonly processRecord: RuntimeProcessRecordStore;
  readonly projectRoot: string;
}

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

function toProcessRecord(pid: number, launch: RuntimeLaunch): RuntimeProcessRecord {
  return {
    pid,
    port: launch.port,
    model: launch.modelName,
    modelPath: launch.modelPath,
    mmprojPath: launch.mmprojPath,
    launchConfig: launch.launchConfig,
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
  private readonly disposal = new AbortController();
  private lifecycle: RuntimeLifecycle = initialRuntimeLifecycle();
  private childProcess: LaunchedLlamaServer | null = null;
  private ending: Promise<void> | null = null;
  private healthPollTimer: ReturnType<typeof setInterval> | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;
  private livenessTimer: ReturnType<typeof setInterval> | null = null;
  private readonly logBuffer: string[] = [];
  private readonly endWaiters: Array<() => void> = [];
  private readonly settleWaiters: Array<(state: RuntimeStatusSnapshot) => void> = [];

  constructor({ binaryLocator, host, logFile, logger, processRecord, projectRoot }: LlmProcessManagerOptions) {
    this.projectRoot = projectRoot;
    this.logger = logger;
    this.binaryLocator = binaryLocator;
    this.host = host;
    this.processRecord = processRecord;
    this.logFile = logFile;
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
    return toRuntimeStatusSnapshot(this.lifecycle);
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

    await this.requestStop();

    if (trackedPid(this.lifecycle) !== null) {
      return;
    }

    const binary = this.binaryLocator.locate();

    if (!binary) {
      throw new RuntimeBinaryMissingError();
    }

    this.launch(binary.executablePath, config);
  }

  async stop(): Promise<void> {
    if (this.disposal.signal.aborted) {
      return;
    }

    await settlesWithin(this.requestStop(), { signal: this.disposal.signal, timeoutMs: STOP_ANSWER_MS });
  }

  async reconnect(): Promise<void> {
    const pid = this.adoptRecordedProcess();

    if (pid === null) {
      return;
    }

    const { port } = this.getState();

    if (await this.host.healthProbe.isHealthy(port, 3000)) {
      this.dispatch({ pid, type: 'became-healthy' });
      return;
    }

    if (this.lifecycle.status === 'starting' && this.lifecycle.pid === pid) {
      this.watchStartup(pid, port);
    }
  }

  waitUntilSettled(): Promise<RuntimeStatusSnapshot> {
    if (isSettled(this.lifecycle) || this.disposal.signal.aborted) {
      return Promise.resolve(this.getState());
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
    this.ending = null;
    this.stopWatchingLiveness();
    this.processRecord.remove();

    if (lastStatus === 'error') {
      this.logFile.close();
    }

    for (const resolve of this.endWaiters.splice(0)) {
      resolve();
    }
  }

  private releaseSettleWaiters(): void {
    for (const resolve of this.settleWaiters.splice(0)) {
      resolve(this.getState());
    }
  }

  private launch(executablePath: string, config: RuntimeStartConfig): void {
    const launch = toRequestedLaunch(config);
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
    this.childProcess = launched;
    launched.onError((error) => this.handleChildError(launched, error));

    if (pid === null) {
      return;
    }

    launched.onExit((code) => this.dispatch({ code, pid, type: 'exited' }));
    this.dispatch({ pid, type: 'launched' });
    this.processRecord.write(toProcessRecord(pid, launch));
    this.watchStartup(pid, config.port);
  }

  private handleChildError(launched: LaunchedLlamaServer, error: Error): void {
    if (launched.pid !== null) {
      this.logger.warn({ err: error, pid: launched.pid }, 'llm-process: a signal did not reach llama-server');
      return;
    }

    this.dispatch({ reason: error.message, type: 'launch-failed' });
  }

  private adoptRecordedProcess(): number | null {
    if (this.lifecycle.status !== 'idle') {
      return null;
    }

    const record = this.processRecord.read();

    if (record === null) {
      return null;
    }

    const { pid } = record;

    if (!this.host.processControl.isAlive(pid)) {
      this.processRecord.remove();
      return null;
    }

    this.dispatch({ launch: this.toRecordedLaunch(record), pid, type: 'adopted' });
    this.watchLiveness(pid, LIVENESS_CHECK_MS);

    return pid;
  }

  private toRecordedLaunch(record: RuntimeProcessRecord): RuntimeLaunch {
    return {
      launchConfig: this.readRecordedLaunchConfig(record),
      mmprojPath: record.mmprojPath ?? null,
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

  private requestStop(): Promise<void> {
    this.adoptRecordedProcess();
    this.dispatch({ type: 'stop-requested' });

    return this.endTrackedProcess();
  }

  private endTrackedProcess(): Promise<void> {
    const pid = trackedPid(this.lifecycle);

    if (pid === null) {
      return Promise.resolve();
    }

    this.ending ??= this.endProcess(pid, this.childProcess?.pid === pid ? this.childProcess : null);

    return this.ending;
  }

  private async endProcess(pid: number, child: LaunchedLlamaServer | null): Promise<void> {
    const ended = new Promise<void>((resolve) => {
      this.endWaiters.push(resolve);
    });
    const { signal } = this.disposal;

    if (child) {
      await this.sendSignal(pid, () => child.terminate());

      if ((await settlesWithin(ended, { signal, timeoutMs: FORCE_KILL_DELAY_MS })) || signal.aborted) {
        return;
      }

      await this.sendSignal(pid, () => child.forceKill());
    } else {
      await this.sendSignal(pid, () => this.host.processControl.kill(pid));
      this.noticeAdoptedExit(pid);
      this.watchLiveness(pid, KILLED_LIVENESS_CHECK_MS);
    }

    if ((await settlesWithin(ended, { signal, timeoutMs: KILL_CONFIRMATION_MS })) || signal.aborted) {
      return;
    }

    if (!child) {
      this.watchLiveness(pid, LIVENESS_CHECK_MS);
    }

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

  private noticeAdoptedExit(pid: number): void {
    if (!this.host.processControl.isAlive(pid)) {
      this.dispatch({ code: null, pid, type: 'exited' });
    }
  }

  private watchLiveness(pid: number, intervalMs: number): void {
    this.stopWatchingLiveness();

    if (this.disposal.signal.aborted || trackedPid(this.lifecycle) !== pid) {
      return;
    }

    this.livenessTimer = setInterval(() => this.noticeAdoptedExit(pid), intervalMs);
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
