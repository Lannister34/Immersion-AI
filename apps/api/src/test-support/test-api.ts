import path from 'node:path';

import { onTestFinished } from 'vitest';

import { buildApiApp } from '../app.js';
import {
  type ApiDependencies,
  type ApiDependencyOverrides,
  createApiDependencies,
} from '../composition/api-dependencies.js';
import { type ApiModules, createApiModules } from '../composition/create-api-modules.js';
import { type ApiEnvironment, parseApiConfig } from '../config/api-config.js';
import { type CapturingLogger, createCapturingLogger } from './capturing-logger.js';
import { claimTemporaryProject } from './claim-temporary-project.js';
import { FakeLlamaServerHost } from './fake-llama-server-host.js';
import { FakeRuntimeProcess } from './fake-runtime-process.js';
import { createHttpStub, type HttpStub } from './http-stub.js';
import { createManualClock, type ManualClock, type ManualClockOptions } from './manual-clock.js';
import { refusingDirectoryPicker } from './refusing-directory-picker.js';
import type { ProjectFixture } from './temporary-project.js';
import { createUserSettingsFixtureFile, type UserSettingsFixtureFile } from './user-settings-fixture.js';

export interface TestApiOptions {
  readonly fixture?: ProjectFixture;
  readonly environment?: ApiEnvironment;
  readonly clock?: ManualClockOptions;
  readonly overrides?: Omit<
    ApiDependencyOverrides,
    'clock' | 'httpFetch' | 'llamaServerHost' | 'logger' | 'runtimeProcess'
  >;
  readonly runtime?: 'fake' | 'real';
}

export interface TestApi {
  readonly app: ReturnType<typeof buildApiApp>;
  readonly dependencies: ApiDependencies;
  readonly modules: ApiModules;
  readonly projectRoot: string;
  readonly dataRoot: string;
  readonly http: HttpStub;
  readonly clock: ManualClock;
  readonly logs: CapturingLogger;
  readonly settings: UserSettingsFixtureFile;
  readonly llamaServer: FakeLlamaServerHost;
  fakeRuntime(): FakeRuntimeProcess;
  listen(): Promise<string>;
}

export async function createTestApi(options: TestApiOptions = {}): Promise<TestApi> {
  if (options.environment?.IMMERSION_DATA_ROOT !== undefined) {
    throw new Error('createTestApi owns IMMERSION_DATA_ROOT: every test gets its own temporary data root.');
  }

  const project = await claimTemporaryProject(options.fixture ?? 'empty');

  const config = parseApiConfig(
    { IMMERSION_LOG_LEVEL: 'silent', ...options.environment, IMMERSION_DATA_ROOT: project.dataRoot },
    project.projectRoot,
  );
  const http = createHttpStub();
  const clock = createManualClock(options.clock);
  const logs = createCapturingLogger();
  const llamaServer = new FakeLlamaServerHost();
  const fakeRuntime =
    options.runtime === 'real'
      ? null
      : new FakeRuntimeProcess({ defaultModelsDir: path.join(project.projectRoot, 'models') });
  const dependencies = createApiDependencies(config, {
    clock,
    directoryPicker: refusingDirectoryPicker,
    httpFetch: http.fetch,
    llamaServerHost: llamaServer,
    logger: logs.logger,
    ...(fakeRuntime === null ? {} : { runtimeProcess: fakeRuntime }),
    ...options.overrides,
  });
  const modules = createApiModules(dependencies);
  const app = buildApiApp(dependencies, modules);
  onTestFinished(() => app.close());
  let listening: Promise<string> | null = null;

  return {
    app,
    dependencies,
    modules,
    projectRoot: project.projectRoot,
    dataRoot: project.dataRoot,
    http,
    clock,
    logs,
    settings: createUserSettingsFixtureFile(project.dataRoot),
    llamaServer,
    fakeRuntime() {
      if (fakeRuntime === null) {
        throw new Error('This test api runs the real llama-server manager; create it without runtime: "real".');
      }

      return fakeRuntime;
    },
    listen() {
      listening ??= app.listen({ host: '127.0.0.1', port: 0 });

      return listening;
    },
  };
}
