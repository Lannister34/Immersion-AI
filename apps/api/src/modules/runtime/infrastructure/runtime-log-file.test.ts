import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createRuntimeLogFile } from './runtime-log-file.js';

describe('runtime log file', () => {
  const dataRoot = useTemporaryDataRoot();

  function logPath() {
    return path.join(dataRoot(), 'logs', 'llm-server.log');
  }

  it('reads nothing while no log was written', () => {
    expect(createRuntimeLogFile({ filePath: logPath(), logger: createCapturingLogger().logger }).readTail(100)).toEqual(
      [],
    );
  });

  it('keeps only the last lines asked for, skipping blank ones', async () => {
    await fs.mkdir(path.dirname(logPath()), { recursive: true });
    await fs.writeFile(logPath(), 'one\r\n\ntwo\nthree\n', 'utf8');

    const logFile = createRuntimeLogFile({ filePath: logPath(), logger: createCapturingLogger().logger });

    expect(logFile.readTail(2)).toEqual(['two', 'three']);
  });

  it('creates the logs folder for the first run', async () => {
    const logFile = createRuntimeLogFile({ filePath: logPath(), logger: createCapturingLogger().logger });

    logFile.open();
    logFile.write('loading model');
    logFile.close();

    await expect.poll(() => logFile.readTail(100)).toEqual(['loading model']);
  });

  it("replaces the previous run's log when opened", async () => {
    await fs.mkdir(path.dirname(logPath()), { recursive: true });
    await fs.writeFile(logPath(), 'from the previous run\n', 'utf8');
    const logFile = createRuntimeLogFile({ filePath: logPath(), logger: createCapturingLogger().logger });

    logFile.open();
    logFile.write('loading model');
    logFile.close();

    await expect.poll(() => logFile.readTail(100)).toEqual(['loading model']);
  });
});
