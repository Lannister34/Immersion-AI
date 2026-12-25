import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { createSerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { RuntimeProcessRecord } from '../application/llama-server-ports.js';
import { createRuntimeProcessRecordFile } from './runtime-process-record-file.js';

const record: RuntimeProcessRecord = {
  executablePath: 'D:/Нейро/Immersion AI/bin/llama-server.exe',
  launchConfig: { contextSize: 8192, flashAttention: true, gpuLayers: 99, threads: 6 },
  mmprojPath: null,
  model: 'Автор/Модель.gguf',
  modelPath: 'D:/Модели/Автор/Модель.gguf',
  pid: 2_147_483_647,
  port: 59_999,
  processStartTime: '2026-12-25T09:00:00.000Z',
};
const recordBeforeIdentity = { model: 'model.gguf', modelPath: 'D:/models/model.gguf', pid: 7, port: 5001 };

describe('runtime process record file', () => {
  const dataRoot = useTemporaryDataRoot();
  let logs: CapturingLogger;

  beforeEach(() => {
    logs = createCapturingLogger();
  });

  function recordPath() {
    return path.join(dataRoot(), '.llm-server.json');
  }

  function createRecordFile(filePath = recordPath()) {
    return createRuntimeProcessRecordFile({ filePath, logger: logs.logger, queue: createSerialQueue() });
  }

  it('gives the record it wrote to the next API process, and nothing once it is removed', async () => {
    const recordFile = createRecordFile();

    await recordFile.write(record);
    expect(createRecordFile().read()).toEqual(record);

    await recordFile.remove();
    expect(recordFile.read()).toBeNull();
    expect(createRecordFile().read()).toBeNull();
    expect(await fs.readdir(dataRoot())).toEqual([]);
  });

  it('leaves no record behind when it is removed while a write is under way', async () => {
    const recordFile = createRecordFile();

    const writing = recordFile.write(record);
    const removing = recordFile.remove();
    expect(recordFile.read()).toBeNull();
    await Promise.all([writing, removing]);

    await expect(fs.stat(recordPath())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps the record written after a removal that is still under way', async () => {
    const recordFile = createRecordFile();
    await recordFile.write({ ...record, pid: 7 });

    await Promise.all([recordFile.remove(), recordFile.write(record)]);

    expect(recordFile.read()).toEqual(record);
  });

  it('reads a legacy record without identity, projector or launch parameters', async () => {
    await fs.writeFile(recordPath(), JSON.stringify(recordBeforeIdentity), 'utf8');

    expect(createRecordFile().read()).toEqual({
      ...recordBeforeIdentity,
      executablePath: null,
      mmprojPath: null,
      processStartTime: null,
    });
    expect(logs.lines).toEqual([]);
  });

  it('keeps fields it does not know and launch parameters it cannot use, whose reader decides about them', async () => {
    const stored = { ...record, addedLater: 'значение', launchConfig: { contextSize: 'восемь тысяч' } };
    await fs.writeFile(recordPath(), JSON.stringify(stored), 'utf8');

    expect(createRecordFile().read()).toEqual(stored);
  });

  it.each([
    ['is not JSON', '{ not json', 'invalid_json'],
    ['is empty, as after a crash of the old in-place write', '', 'invalid_json'],
    ['holds a list', '[]', 'not_an_object'],
    ['names a process group instead of a process', JSON.stringify({ ...record, pid: -1 }), 'schema_mismatch'],
    [
      'has a start time that is not a time',
      JSON.stringify({ ...record, processStartTime: 'вчера' }),
      'schema_mismatch',
    ],
  ])('reads a record that %s as absent and names its path in the warning', async (_case, text, damage) => {
    await fs.writeFile(recordPath(), text, 'utf8');

    expect(createRecordFile().read()).toBeNull();
    expect(logs.lines).toEqual([expect.objectContaining({ damage, level: 'warn', path: recordPath() })]);
  });

  it('refuses to read a record that is there but unreadable as absent', async () => {
    await fs.mkdir(recordPath());

    expect(() => createRecordFile().read()).toThrow('EISDIR');
  });

  it('fails a write that cannot land, so the launch it records can be ended', async () => {
    const recordFile = createRecordFile(path.join(dataRoot(), 'missing-folder', '.llm-server.json'));

    await expect(recordFile.write(record)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('treats a record that is already gone as removed', async () => {
    await createRecordFile().remove();

    expect(logs.lines).toEqual([]);
  });

  it('logs a record it cannot remove, with its path, and no longer reads it', async () => {
    await fs.mkdir(recordPath());
    const recordFile = createRecordFile();

    await recordFile.remove();

    expect(recordFile.read()).toBeNull();
    expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', path: recordPath() })]);
  });
});
