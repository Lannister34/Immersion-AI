import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { RuntimeProcessRecord } from '../application/llama-server-ports.js';
import { createRuntimeProcessRecordFile } from './runtime-process-record-file.js';

const record: RuntimeProcessRecord = {
  pid: 2_147_483_647,
  port: 59_999,
  model: 'model.gguf',
  modelPath: 'D:/models/model.gguf',
  mmprojPath: null,
  launchConfig: { contextSize: 8192, flashAttention: true, gpuLayers: 99, threads: 6 },
};

describe('runtime process record file', () => {
  const dataRoot = useTemporaryDataRoot();
  let logs: CapturingLogger;

  beforeEach(() => {
    logs = createCapturingLogger();
  });

  function recordPath() {
    return path.join(dataRoot(), '.llm-server.json');
  }

  function createRecordFile() {
    return createRuntimeProcessRecordFile({ filePath: recordPath(), logger: logs.logger });
  }

  it('reads back the record it wrote, and nothing once it is removed', () => {
    const recordFile = createRecordFile();

    recordFile.write(record);
    expect(recordFile.read()).toEqual(record);

    recordFile.remove();
    expect(recordFile.read()).toBeNull();
  });

  it('reads a record that is not JSON as absent', async () => {
    await fs.writeFile(recordPath(), '{ not json', 'utf8');

    expect(createRecordFile().read()).toBeNull();
  });

  it('logs a record it cannot write instead of throwing', () => {
    const recordFile = createRuntimeProcessRecordFile({
      filePath: path.join(dataRoot(), 'missing-folder', '.llm-server.json'),
      logger: logs.logger,
    });

    recordFile.write(record);

    expect(logs.lines).toEqual([
      expect.objectContaining({ level: 'error', msg: 'llm-process: failed to save PID file' }),
    ]);
  });
});
