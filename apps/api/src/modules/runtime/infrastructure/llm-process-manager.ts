import type { ChildProcess } from 'node:child_process';
import path from 'node:path';

import {
  type RuntimeEngineInfo,
  type RuntimeLaunchConfig,
  RuntimeLaunchConfigSchema,
  type RuntimeStatusSnapshot,
} from '@immersion/contracts/runtime';

import type { LogPort } from '../../../platform/logging/log-port.js';
import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import { RuntimeBinaryMissingError } from '../application/runtime-errors.js';
import type { RuntimeProcess, RuntimeStartConfig } from '../application/runtime-process.js';
import { DEFAULT_LLAMA_SERVER_PORT } from '../domain/llama-server-address.js';
import { buildLlamaServerArgs } from '../domain/llama-server-args.js';
import { createLlamaHealthProbe, type LlamaHealthProbe } from './llama-health-probe.js';
import { createLlamaServerBinaryLocator, type LlamaServerBinaryLocator } from './llama-server-binary-locator.js';
import { createNodeLlamaServerLauncher, type LlamaServerLauncher } from './node-llama-server-launcher.js';
import { createNodeProcessControl, type ProcessControl } from './node-process-control.js';
import { createRuntimeLogFile, type RuntimeLogFile } from './runtime-log-file.js';
import {
  createRuntimeProcessRecordFile,
  type RuntimeProcessRecord,
  type RuntimeProcessRecordFile,
} from './runtime-process-record-file.js';

const PID_FILE_NAME = '.llm-server.json';
const LOG_FILE_NAME = 'llm-server.log';
const MAX_LOG_LINES = 100;
const STARTUP_TIMEOUT_MINUTES = 5;
const STARTUP_TIMEOUT_MS = STARTUP_TIMEOUT_MINUTES * 60 * 1000;
const STARTUP_TIMEOUT_ERROR = `Модель не загрузилась за ${STARTUP_TIMEOUT_MINUTES} мин и была остановлена. Возможно, не хватает оперативной или видеопамяти.`;

export interface LlmProcessManagerOptions {
  readonly dataRoot: string;
  readonly httpFetch: HttpFetch;
  readonly logger: LogPort;
  readonly projectRoot: string;
}

type RuntimeLifecycleStatus = RuntimeStatusSnapshot['status'];

interface ListedModel {
  readonly path: string;
  readonly name: string;
}

function isSettledStatus(status: RuntimeLifecycleStatus): boolean {
  return status !== 'starting' && status !== 'stopping';
}

function toLaunchConfig(config: RuntimeStartConfig): RuntimeLaunchConfig {
  return {
    contextSize: config.contextSize,
    flashAttention: config.flashAttention,
    gpuLayers: config.gpuLayers,
    threads: config.threads,
  };
}

export class LlmProcessManager implements RuntimeProcess {
  private readonly projectRoot: string;
  private readonly logger: LogPort;
  private readonly binaryLocator: LlamaServerBinaryLocator;
  private readonly launcher: LlamaServerLauncher;
  private readonly processControl: ProcessControl;
  private readonly healthProbe: LlamaHealthProbe;
  private readonly recordFile: RuntimeProcessRecordFile;
  private readonly logFile: RuntimeLogFile;
  private malformedLaunchConfigPid: number | null = null;
  private disposed = false;
  private childProcess: ChildProcess | null = null;
  private visionProjectorPath: string | null = null;
  private listedModel: ListedModel | null = null;
  private healthPollTimer: ReturnType<typeof setInterval> | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;
  private abortedStartError: string | null = null;
  private readonly logBuffer: string[] = [];
  private readonly settleWaiters: Array<(state: RuntimeStatusSnapshot) => void> = [];
  private readonly state: RuntimeStatusSnapshot = {
    status: 'idle',
    model: null,
    modelPath: null,
    error: null,
    port: DEFAULT_LLAMA_SERVER_PORT,
    pid: null,
    launchConfig: null,
  };

  constructor({ dataRoot, httpFetch, logger, projectRoot }: LlmProcessManagerOptions) {
    this.projectRoot = projectRoot;
    this.logger = logger;
    // TODO: receive the adapters from the composition root (RT-05b)
    this.binaryLocator = createLlamaServerBinaryLocator({ projectRoot });
    this.launcher = createNodeLlamaServerLauncher();
    this.processControl = createNodeProcessControl({ logger });
    this.healthProbe = createLlamaHealthProbe({ httpFetch });
    this.recordFile = createRuntimeProcessRecordFile({ filePath: path.join(dataRoot, PID_FILE_NAME), logger });
    this.logFile = createRuntimeLogFile({ filePath: path.join(dataRoot, 'logs', LOG_FILE_NAME), logger });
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
    const state = this.readState();

    return this.listedModel !== null && this.listedModel.path === state.modelPath
      ? { ...state, model: this.listedModel.name }
      : state;
  }

  renameModel(modelPath: string, modelName: string): void {
    this.listedModel = { path: modelPath, name: modelName };
  }

  getVisionProjectorPath(): string | null {
    if (this.getState().status !== 'running') {
      return null;
    }

    return this.visionProjectorPath ?? this.recordFile.read()?.mmprojPath ?? null;
  }

  getLogs(): string[] {
    return this.logBuffer.length > 0 ? [...this.logBuffer] : this.logFile.readTail(MAX_LOG_LINES);
  }

  async start(config: RuntimeStartConfig): Promise<void> {
    if (
      this.state.status === 'running' ||
      this.state.status === 'starting' ||
      this.state.pid ||
      this.getDetachedRuntimeState()
    ) {
      await this.stop();
    }

    const binary = this.binaryLocator.locate();

    if (!binary) {
      throw new RuntimeBinaryMissingError();
    }

    this.logBuffer.length = 0;
    this.visionProjectorPath = config.mmprojPath ?? null;
    this.listedModel = null;
    this.setStateStatus('starting', {
      model: config.modelName,
      modelPath: config.modelPath,
      error: null,
      port: config.port,
      pid: null,
      launchConfig: toLaunchConfig(config),
    });

    this.logFile.open();

    const spawned = this.launcher.launch(binary.executablePath, buildLlamaServerArgs(config), (stream, line) => {
      this.pushLog(stream === 'stderr' ? `[stderr] ${line}` : line);
    });

    this.childProcess = spawned;
    this.state.pid = spawned.pid ?? null;

    if (this.state.pid) {
      this.recordFile.write({
        pid: this.state.pid,
        port: config.port,
        model: config.modelName,
        modelPath: config.modelPath,
        mmprojPath: config.mmprojPath ?? null,
        launchConfig: toLaunchConfig(config),
      });
    }

    spawned.on('error', (error) => {
      this.childProcess = null;
      this.setStateStatus('error', {
        error: `Не удалось запустить llama-server: ${error.message}`,
        pid: null,
      });
      this.recordFile.remove();
      this.cleanupTimers();
    });

    spawned.on('exit', (code) => {
      this.childProcess = null;
      this.recordFile.remove();

      if (this.abortedStartError !== null) {
        this.setStateStatus('error', { error: this.abortedStartError, pid: null });
      } else if (this.state.status === 'stopping') {
        this.setStateStatus('idle', {
          model: null,
          modelPath: null,
          error: null,
          pid: null,
          launchConfig: null,
        });
      } else if (this.state.status !== 'idle') {
        this.setStateStatus('error', {
          error: `llama-server завершился с кодом ${code ?? 'неизвестно'}`,
          pid: null,
        });
      }

      this.cleanupTimers();
    });

    this.startHealthPoll(config.port);
  }

  async stop(): Promise<void> {
    this.abortedStartError = null;
    this.setStateStatus('stopping');
    await this.killCurrentProcess();
  }

  async reconnect(): Promise<void> {
    const pidFile = this.recordFile.read();

    if (!pidFile) {
      return;
    }

    if (!this.processControl.isAlive(pidFile.pid)) {
      this.recordFile.remove();
      return;
    }

    this.visionProjectorPath = pidFile.mmprojPath ?? null;
    this.setStateStatus('starting', {
      model: pidFile.model,
      modelPath: pidFile.modelPath,
      error: null,
      port: pidFile.port,
      pid: pidFile.pid,
      launchConfig: this.readPidFileLaunchConfig(pidFile),
    });

    if (await this.healthProbe.isHealthy(pidFile.port, 3000)) {
      this.setStateStatus('running', {
        error: null,
      });
      return;
    }

    this.startHealthPoll(pidFile.port);
  }

  waitUntilSettled(): Promise<RuntimeStatusSnapshot> {
    const state = this.getState();

    if (isSettledStatus(state.status) || this.disposed) {
      return Promise.resolve(state);
    }

    return new Promise((resolve) => {
      this.settleWaiters.push(resolve);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupTimers();
    this.logFile.close();
    this.releaseSettleWaiters();
  }

  private readState(): RuntimeStatusSnapshot {
    const detachedState = this.getDetachedRuntimeState();

    if (!detachedState) {
      if (this.childProcess) {
        return { ...this.state };
      }

      if (this.state.status === 'error') {
        return { ...this.state, pid: null };
      }

      return {
        status: 'idle',
        model: null,
        modelPath: null,
        error: null,
        port: this.state.port,
        pid: null,
        launchConfig: null,
      };
    }

    if (this.state.status === 'starting' && this.state.pid === detachedState.pid) {
      return { ...this.state };
    }

    return {
      status: 'running',
      model: detachedState.model,
      modelPath: detachedState.modelPath,
      error: null,
      port: detachedState.port,
      pid: detachedState.pid,
      launchConfig: this.readPidFileLaunchConfig(detachedState),
    };
  }

  private readPidFileLaunchConfig(data: RuntimeProcessRecord): RuntimeLaunchConfig | null {
    if (data.launchConfig === undefined) {
      return null;
    }

    const parsed = RuntimeLaunchConfigSchema.safeParse(data.launchConfig);

    if (parsed.success) {
      return parsed.data;
    }

    if (this.malformedLaunchConfigPid !== data.pid) {
      this.malformedLaunchConfigPid = data.pid;
      this.logger.warn(
        { issues: parsed.error.issues, pid: data.pid },
        'llm-process: PID file holds a malformed launchConfig; reporting it as unknown',
      );
    }

    return null;
  }

  private setStateStatus(status: RuntimeLifecycleStatus, overrides: Partial<RuntimeStatusSnapshot> = {}) {
    Object.assign(this.state, overrides, { status });

    if (isSettledStatus(status)) {
      this.releaseSettleWaiters();
    }
  }

  private releaseSettleWaiters() {
    if (this.settleWaiters.length === 0) {
      return;
    }

    const waiters = this.settleWaiters.splice(0);
    const state = this.getState();

    for (const resolve of waiters) {
      resolve(state);
    }
  }

  private pushLog(line: string) {
    this.logBuffer.push(line);

    if (this.logBuffer.length > MAX_LOG_LINES) {
      this.logBuffer.shift();
    }

    this.logFile.write(line);
  }

  private cleanupTimers() {
    if (this.healthPollTimer) {
      clearInterval(this.healthPollTimer);
      this.healthPollTimer = null;
    }

    if (this.startTimeout) {
      clearTimeout(this.startTimeout);
      this.startTimeout = null;
    }
  }

  private startHealthPoll(port: number) {
    this.cleanupTimers();

    if (this.disposed) {
      return;
    }

    this.healthPollTimer = setInterval(async () => {
      if (await this.healthProbe.isHealthy(port, 2000)) {
        this.setStateStatus('running', {
          error: null,
        });
        this.cleanupTimers();
      }
    }, 500);

    this.startTimeout = setTimeout(() => {
      if (this.state.status === 'starting') {
        this.abortedStartError = STARTUP_TIMEOUT_ERROR;
        void this.killCurrentProcess();
      }
    }, STARTUP_TIMEOUT_MS);
  }

  private getDetachedRuntimeState(): RuntimeProcessRecord | null {
    const pidFile = this.recordFile.read();

    if (!pidFile) {
      return null;
    }

    if (!this.processControl.isAlive(pidFile.pid)) {
      this.recordFile.remove();
      return null;
    }

    return pidFile;
  }

  private async killCurrentProcess() {
    const activePid = this.state.pid;
    this.cleanupTimers();

    if (this.childProcess) {
      const proc = this.childProcess;

      await new Promise<void>((resolve) => {
        const forceKillTimer = setTimeout(() => {
          if (proc.exitCode === null) {
            proc.kill('SIGKILL');
          }
        }, 5000);

        proc.once('exit', () => {
          clearTimeout(forceKillTimer);
          resolve();
        });

        proc.kill('SIGTERM');
      });
    } else if (activePid) {
      await this.processControl.kill(activePid);
    } else {
      const pidFile = this.recordFile.read();

      if (pidFile) {
        await this.processControl.kill(pidFile.pid);
      }
    }

    this.childProcess = null;
    this.logFile.close();
    this.recordFile.remove();

    if (this.abortedStartError !== null) {
      const error = this.abortedStartError;
      this.abortedStartError = null;
      this.setStateStatus('error', { error, pid: null });
      return;
    }

    this.setStateStatus('idle', {
      model: null,
      modelPath: null,
      error: null,
      pid: null,
      launchConfig: null,
    });
  }
}
