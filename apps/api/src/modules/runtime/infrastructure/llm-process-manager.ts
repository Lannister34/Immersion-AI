import { type ChildProcess, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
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

const PID_FILE_NAME = '.llm-server.json';
const LOG_FILE_NAME = 'llm-server.log';
const LOG_TAIL_BYTES = 256 * 1024;
const STARTUP_TIMEOUT_MINUTES = 5;
const STARTUP_TIMEOUT_MS = STARTUP_TIMEOUT_MINUTES * 60 * 1000;
const STARTUP_TIMEOUT_ERROR = `Модель не загрузилась за ${STARTUP_TIMEOUT_MINUTES} мин и была остановлена. Возможно, не хватает оперативной или видеопамяти.`;

export interface LlmProcessManagerOptions {
  readonly dataRoot: string;
  readonly httpFetch: HttpFetch;
  readonly logger: LogPort;
  readonly projectRoot: string;
}

function readLogFileTail(logFilePath: string): string[] {
  try {
    const { size } = fs.statSync(logFilePath);
    const start = Math.max(0, size - LOG_TAIL_BYTES);
    const handle = fs.openSync(logFilePath, 'r');

    try {
      const buffer = Buffer.alloc(size - start);
      fs.readSync(handle, buffer, 0, buffer.length, start);

      return buffer
        .toString('utf8')
        .split(/\r?\n/u)
        .filter((line) => line.length > 0)
        .slice(-MAX_LOG_LINES);
    } finally {
      fs.closeSync(handle);
    }
  } catch {
    return [];
  }
}

type RuntimeLifecycleStatus = RuntimeStatusSnapshot['status'];

function isSettledStatus(status: RuntimeLifecycleStatus): boolean {
  return status !== 'starting' && status !== 'stopping';
}

interface PidFileData {
  pid: number;
  port: number;
  model: string;
  modelPath: string;
  mmprojPath?: string | null;
  launchConfig?: unknown;
}

interface RuntimeBinaryLocation {
  executablePath: string;
  runtimeRoot: string;
}

function resolveRuntimeRoots(projectRoot: string): string[] {
  const roots = [projectRoot];
  const basename = path.basename(projectRoot);
  const legacySiblingName = basename.endsWith('_engineering') ? basename.replace(/_engineering$/, '') : null;

  if (legacySiblingName) {
    const siblingRoot = path.resolve(projectRoot, '..', legacySiblingName);

    if (siblingRoot !== projectRoot && fs.existsSync(siblingRoot)) {
      roots.push(siblingRoot);
    }
  }

  return roots;
}

function findBinary(projectRoot: string): RuntimeBinaryLocation | null {
  for (const runtimeRoot of resolveRuntimeRoots(projectRoot)) {
    const searchPaths = [
      path.join(runtimeRoot, 'bin', 'llama-server.exe'),
      path.join(runtimeRoot, 'bin', 'llama-server'),
      path.join(runtimeRoot, 'llama-server.exe'),
      path.join(runtimeRoot, 'llama-server'),
    ];

    for (const executablePath of searchPaths) {
      if (fs.existsSync(executablePath)) {
        return {
          executablePath,
          runtimeRoot,
        };
      }
    }
  }

  return null;
}

function readPidFile(pidFilePath: string): PidFileData | null {
  try {
    if (!fs.existsSync(pidFilePath)) {
      return null;
    }

    return JSON.parse(fs.readFileSync(pidFilePath, 'utf8')) as PidFileData;
  } catch {
    return null;
  }
}

function toLaunchConfig(config: RuntimeStartConfig): RuntimeLaunchConfig {
  return {
    contextSize: config.contextSize,
    flashAttention: config.flashAttention,
    gpuLayers: config.gpuLayers,
    threads: config.threads,
  };
}

function removePidFile(pidFilePath: string) {
  try {
    if (fs.existsSync(pidFilePath)) {
      fs.unlinkSync(pidFilePath);
    }
  } catch {
    // TODO: log a PID file that cannot be removed instead of ignoring the error
  }
}

async function isLlamaServerHealthy(httpFetch: HttpFetch, port: number, timeoutMs: number): Promise<boolean> {
  try {
    const response = await httpFetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) {
      return false;
    }

    const payload = (await response.json()) as Record<string, unknown>;
    return payload.status === 'ok';
  } catch {
    return false;
  }
}

function isProcessAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function killByPid(pid: number, logger: LogPort) {
  if (!isProcessAlive(pid)) {
    return;
  }

  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /PID ${pid} /F /T`, {
        stdio: 'ignore',
        windowsHide: true,
      });
      return;
    }

    process.kill(pid, 'SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 3000));

    if (isProcessAlive(pid)) {
      process.kill(pid, 'SIGKILL');
    }
  } catch (error) {
    logger.error({ err: error, pid }, 'llm-process: failed to kill process');
  }
}

const MAX_LOG_LINES = 100;

export class LlmProcessManager implements RuntimeProcess {
  private readonly projectRoot: string;
  private readonly httpFetch: HttpFetch;
  private readonly logger: LogPort;
  private readonly pidFilePath: string;
  private readonly logFilePath: string;
  private malformedLaunchConfigPid: number | null = null;
  private disposed = false;
  private childProcess: ChildProcess | null = null;
  private visionProjectorPath: string | null = null;
  private healthPollTimer: ReturnType<typeof setInterval> | null = null;
  private startTimeout: ReturnType<typeof setTimeout> | null = null;
  private abortedStartError: string | null = null;
  private logStream: fs.WriteStream | null = null;
  private readonly logBuffer: string[] = [];
  private readonly settleWaiters: Array<(state: RuntimeStatusSnapshot) => void> = [];
  private readonly state: RuntimeStatusSnapshot = {
    status: 'idle',
    model: null,
    modelPath: null,
    error: null,
    port: 5001,
    pid: null,
    launchConfig: null,
  };

  constructor({ dataRoot, httpFetch, logger, projectRoot }: LlmProcessManagerOptions) {
    this.projectRoot = projectRoot;
    this.httpFetch = httpFetch;
    this.logger = logger;
    this.pidFilePath = path.join(dataRoot, PID_FILE_NAME);
    this.logFilePath = path.join(dataRoot, 'logs', LOG_FILE_NAME);
  }

  getEngineInfo(): RuntimeEngineInfo {
    const binary = findBinary(this.projectRoot);

    return {
      found: binary !== null,
      executablePath: binary?.executablePath ?? null,
      defaultModelsDir: path.join(binary?.runtimeRoot ?? this.projectRoot, 'models'),
    };
  }

  getState(): RuntimeStatusSnapshot {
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

  getVisionProjectorPath(): string | null {
    if (this.getState().status !== 'running') {
      return null;
    }

    return this.visionProjectorPath ?? readPidFile(this.pidFilePath)?.mmprojPath ?? null;
  }

  getLogs(): string[] {
    return this.logBuffer.length > 0 ? [...this.logBuffer] : readLogFileTail(this.logFilePath);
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

    const binary = findBinary(this.projectRoot);

    if (!binary) {
      throw new RuntimeBinaryMissingError();
    }

    this.logBuffer.length = 0;
    this.visionProjectorPath = config.mmprojPath ?? null;
    this.setStateStatus('starting', {
      model: path.basename(config.modelPath),
      modelPath: config.modelPath,
      error: null,
      port: config.port,
      pid: null,
      launchConfig: toLaunchConfig(config),
    });

    const args = [
      '-m',
      config.modelPath,
      '-ngl',
      String(config.gpuLayers),
      '-c',
      String(config.contextSize),
      '--host',
      '127.0.0.1',
      '--port',
      String(config.port),
    ];

    if (config.mmprojPath) {
      args.push('--mmproj', config.mmprojPath);
    }

    if (config.flashAttention) {
      args.push('-fa', 'on');
    }

    if (config.threads > 0) {
      args.push('--threads', String(config.threads));
    }

    this.openLogFile();

    const spawned = spawn(binary.executablePath, args, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.childProcess = spawned;
    this.state.pid = spawned.pid ?? null;

    if (this.state.pid) {
      this.savePidFile({
        pid: this.state.pid,
        port: config.port,
        model: this.state.model ?? path.basename(config.modelPath),
        modelPath: config.modelPath,
        mmprojPath: config.mmprojPath ?? null,
        launchConfig: toLaunchConfig(config),
      });
    }

    spawned.stdout?.on('data', (data: Buffer) => {
      for (const line of data.toString().split('\n').filter(Boolean)) {
        this.pushLog(line);
      }
    });

    spawned.stderr?.on('data', (data: Buffer) => {
      for (const line of data.toString().split('\n').filter(Boolean)) {
        this.pushLog(`[stderr] ${line}`);
      }
    });

    spawned.on('error', (error) => {
      this.childProcess = null;
      this.setStateStatus('error', {
        error: `Не удалось запустить llama-server: ${error.message}`,
        pid: null,
      });
      removePidFile(this.pidFilePath);
      this.cleanupTimers();
    });

    spawned.on('exit', (code) => {
      this.childProcess = null;
      removePidFile(this.pidFilePath);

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

    spawned.unref();
    this.startHealthPoll(config.port);
  }

  async stop(): Promise<void> {
    this.abortedStartError = null;
    this.setStateStatus('stopping');
    await this.killCurrentProcess();
  }

  async reconnect(): Promise<void> {
    const pidFile = readPidFile(this.pidFilePath);

    if (!pidFile) {
      return;
    }

    if (!isProcessAlive(pidFile.pid)) {
      removePidFile(this.pidFilePath);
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

    if (await isLlamaServerHealthy(this.httpFetch, pidFile.port, 3000)) {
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
    this.closeLogFile();
    this.releaseSettleWaiters();
  }

  private savePidFile(data: PidFileData) {
    try {
      fs.writeFileSync(this.pidFilePath, JSON.stringify(data), 'utf8');
    } catch (error) {
      this.logger.error({ err: error }, 'llm-process: failed to save PID file');
    }
  }

  private readPidFileLaunchConfig(data: PidFileData): RuntimeLaunchConfig | null {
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

    try {
      this.logStream?.write(`${line}\n`);
    } catch (error) {
      this.logger.warn({ err: error }, 'Failed to write llm-server log line');
    }
  }

  private openLogFile() {
    this.closeLogFile();

    try {
      fs.mkdirSync(path.dirname(this.logFilePath), { recursive: true });
      this.logStream = fs.createWriteStream(this.logFilePath, { flags: 'w' });
    } catch (error) {
      this.logger.warn({ err: error }, 'Failed to open llm-server log file');
      this.logStream = null;
    }
  }

  private closeLogFile() {
    this.logStream?.end();
    this.logStream = null;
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
      if (await isLlamaServerHealthy(this.httpFetch, port, 2000)) {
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

  private getDetachedRuntimeState() {
    const pidFile = readPidFile(this.pidFilePath);

    if (!pidFile) {
      return null;
    }

    if (!isProcessAlive(pidFile.pid)) {
      removePidFile(this.pidFilePath);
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
      await killByPid(activePid, this.logger);
    } else {
      const pidFile = readPidFile(this.pidFilePath);

      if (pidFile) {
        await killByPid(pidFile.pid, this.logger);
      }
    }

    this.childProcess = null;
    this.closeLogFile();
    removePidFile(this.pidFilePath);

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
