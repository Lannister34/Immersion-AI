import type { LaunchedLlamaServer, LlamaServerHost, LlamaServerOutputStream } from '../modules/runtime/index.js';

export interface RecordedLaunch {
  readonly executablePath: string;
  readonly args: readonly string[];
  readonly pid: number | null;
}

export interface RecordedHealthCheck {
  readonly port: number;
  readonly timeoutMs: number;
}

interface FakeProcessIdentity {
  readonly executablePath: string;
  readonly startTime: string;
}

interface FakeChild {
  readonly errorListeners: Array<(error: Error) => void>;
  readonly exitListeners: Array<(code: number | null) => void>;
  emitOutput(stream: LlamaServerOutputStream, line: string): void;
  exited: boolean;
}

const FIRST_SYNTHETIC_PID = 900_001;

export const FAKE_PROCESS_START_TIME = '2026-12-25T09:00:00.000Z';

export class FakeLlamaServerHost implements LlamaServerHost {
  readonly launches: RecordedLaunch[] = [];
  readonly healthChecks: RecordedHealthCheck[] = [];
  readonly terminations: number[] = [];
  readonly forcedKills: number[] = [];
  readonly kills: number[] = [];
  readonly identityChecks: number[] = [];
  readonly alive = new Set<number>();
  private readonly identities = new Map<number, FakeProcessIdentity>();
  private readonly children = new Map<number, FakeChild>();
  private readonly healthyPorts = new Set<number>();
  private readonly deafToTermination = new Set<number>();
  private readonly unkillable = new Set<number>();
  private nextLaunchFailure: string | null = null;
  private nextPid = FIRST_SYNTHETIC_PID;

  readonly launcher: LlamaServerHost['launcher'] = {
    launch: (executablePath, args, onOutputLine) => {
      const child: FakeChild = { emitOutput: onOutputLine, errorListeners: [], exitListeners: [], exited: false };
      const failure = this.nextLaunchFailure;
      this.nextLaunchFailure = null;
      const pid = failure === null ? this.track(child, executablePath) : null;
      this.launches.push({ args, executablePath, pid });

      if (failure !== null) {
        queueMicrotask(() => {
          for (const listener of child.errorListeners) {
            listener(new Error(failure));
          }
        });
      }

      return this.handleOf(child, pid);
    },
  };

  readonly processControl: LlamaServerHost['processControl'] = {
    isAlive: (pid) => this.alive.has(pid),
    kill: async (pid) => {
      this.kills.push(pid);

      if (this.unkillable.has(pid)) {
        return;
      }

      if (this.children.get(pid)?.exited === false) {
        this.exit(pid, null);
      }

      this.alive.delete(pid);
    },
  };

  readonly identityProbe: LlamaServerHost['identityProbe'] = {
    read: async (pid) => {
      this.identityChecks.push(pid);
      const identity = this.alive.has(pid) ? this.identities.get(pid) : undefined;

      return identity === undefined
        ? null
        : { image: { kind: 'executable-path', path: identity.executablePath }, startTime: identity.startTime };
    },
  };

  readonly healthProbe: LlamaServerHost['healthProbe'] = {
    isHealthy: async (port, timeoutMs) => {
      this.healthChecks.push({ port, timeoutMs });

      return this.healthyPorts.has(port);
    },
  };

  launchedPid(launch = 0): number {
    const pid = this.launches[launch]?.pid;

    if (typeof pid !== 'number') {
      throw new Error(`No launch number ${launch} of this fake host has a PID.`);
    }

    return pid;
  }

  leaveRunning(pid: number, executablePath: string, startTime = FAKE_PROCESS_START_TIME): void {
    this.alive.add(pid);
    this.identities.set(pid, { executablePath, startTime });
  }

  failNextLaunch(message: string): void {
    this.nextLaunchFailure = message;
  }

  setHealthy(port: number, healthy: boolean): void {
    if (healthy) {
      this.healthyPorts.add(port);
    } else {
      this.healthyPorts.delete(port);
    }
  }

  ignoreTermination(pid: number): void {
    this.runningChild(pid);
    this.deafToTermination.add(pid);
  }

  surviveKills(pid: number): void {
    this.unkillable.add(pid);
  }

  allowKills(pid: number): void {
    this.unkillable.delete(pid);
  }

  emitOutput(pid: number, line: string, stream: LlamaServerOutputStream = 'stdout'): void {
    this.runningChild(pid).emitOutput(stream, line);
  }

  reportSignalError(pid: number, message: string): void {
    for (const listener of this.runningChild(pid).errorListeners) {
      listener(new Error(message));
    }
  }

  exit(pid: number, code: number | null): void {
    const child = this.runningChild(pid);
    child.exited = true;
    this.alive.delete(pid);

    for (const listener of child.exitListeners) {
      listener(code);
    }
  }

  private track(child: FakeChild, executablePath: string): number {
    const pid = this.nextPid;
    this.nextPid += 1;
    this.children.set(pid, child);
    this.leaveRunning(pid, executablePath);

    return pid;
  }

  private runningChild(pid: number): FakeChild {
    const child = this.children.get(pid);

    if (child === undefined || child.exited) {
      throw new Error(`No fake llama-server runs as process ${pid}.`);
    }

    return child;
  }

  private handleOf(child: FakeChild, pid: number | null): LaunchedLlamaServer {
    return {
      pid,
      onError: (listener) => {
        child.errorListeners.push(listener);
      },
      onExit: (listener) => {
        child.exitListeners.push(listener);
      },
      terminate: () => {
        if (pid === null || child.exited) {
          return;
        }

        this.terminations.push(pid);

        if (!this.deafToTermination.has(pid) && !this.unkillable.has(pid)) {
          this.exitSoon(child, pid, 0);
        }
      },
      forceKill: () => {
        if (pid === null || child.exited) {
          return;
        }

        this.forcedKills.push(pid);

        if (!this.unkillable.has(pid)) {
          this.exitSoon(child, pid, null);
        }
      },
    };
  }

  private exitSoon(child: FakeChild, pid: number, code: number | null): void {
    queueMicrotask(() => {
      if (!child.exited) {
        this.exit(pid, code);
      }
    });
  }
}
