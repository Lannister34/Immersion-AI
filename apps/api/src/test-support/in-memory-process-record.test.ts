import { describe, expect, it } from 'vitest';

import type { RuntimeProcessRecord } from '../modules/runtime/index.js';
import { InMemoryProcessRecord } from './in-memory-process-record.js';

const RECORD: RuntimeProcessRecord = {
  executablePath: 'D:/Проект/bin/llama-server',
  mmprojPath: null,
  model: 'Модель.gguf',
  modelPath: 'D:/Модели/Модель.gguf',
  pid: 42,
  port: 59_999,
  processStartTime: null,
};

describe('InMemoryProcessRecord', () => {
  it('holds the last record written or left, until it is removed', async () => {
    const processRecord = new InMemoryProcessRecord();
    expect(processRecord.read()).toBeNull();

    await processRecord.write(RECORD);
    processRecord.leave({ ...RECORD, pid: 43 });
    expect(processRecord.read()).toEqual({ ...RECORD, pid: 43 });

    await processRecord.remove();
    expect(processRecord.read()).toBeNull();
  });

  it('fails only the next write and keeps what it held', async () => {
    const processRecord = new InMemoryProcessRecord();
    processRecord.leave(RECORD);
    processRecord.failNextWrite('ENOSPC');

    await expect(processRecord.write({ ...RECORD, pid: 43 })).rejects.toThrow('ENOSPC');
    expect(processRecord.read()).toEqual(RECORD);
    await processRecord.write({ ...RECORD, pid: 43 });
    expect(processRecord.read()).toEqual({ ...RECORD, pid: 43 });
  });
});
