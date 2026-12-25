import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createRuntimeLogTail } from './runtime-log-tail.js';

const TAIL_BYTES = 256 * 1024;

describe('runtime log tail', () => {
  const dataRoot = useTemporaryDataRoot();
  let logPath: string;

  function readTail(maxLines = 100) {
    return createRuntimeLogTail({ filePath: logPath }).readTail(maxLines);
  }

  beforeEach(async () => {
    logPath = path.join(dataRoot(), 'logs', 'llm-server.log');
    await fs.mkdir(path.dirname(logPath));
  });

  it('reads a missing log as empty', async () => {
    await expect(readTail()).resolves.toEqual([]);
  });

  it('reads an empty log as empty', async () => {
    await fs.writeFile(logPath, '');

    await expect(readTail()).resolves.toEqual([]);
  });

  it('reads the last lines asked for', async () => {
    await fs.writeFile(logPath, 'первая\nвторая\nтретья\n', 'utf8');

    await expect(readTail(2)).resolves.toEqual(['вторая', 'третья']);
  });

  it('reads the log while its server holds it open and goes on writing', async () => {
    const writer = await fs.open(logPath, 'a');

    try {
      await writer.appendFile('первая\n', 'utf8');
      await expect(readTail()).resolves.toEqual(['первая']);
      await writer.appendFile('вторая\n', 'utf8');
      await expect(readTail()).resolves.toEqual(['первая', 'вторая']);
    } finally {
      await writer.close();
    }
  });

  it('reads no more than the last 256 KiB, and starts with a whole line when they begin inside a character', async () => {
    const line = `${'ё'.repeat(1023)}\n`;
    const bytes = Buffer.from(`начало\n${line.repeat(200)}`, 'utf8');
    await fs.writeFile(logPath, bytes);
    const linesInTail = Math.floor(TAIL_BYTES / Buffer.byteLength(line, 'utf8'));

    expect((bytes[bytes.length - TAIL_BYTES] ?? 0) & 0b1100_0000).toBe(0b1000_0000);
    await expect(readTail(1_000)).resolves.toEqual(Array.from({ length: linesInTail }, () => line.trimEnd()));
  });

  it('shows the end of a single line longer than the tail', async () => {
    await fs.writeFile(logPath, `${'.'.repeat(TAIL_BYTES)}готово`, 'utf8');

    const lines = await readTail();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\.+готово$/u);
  });

  it('reports a log it cannot read instead of hiding it, with the cause', async () => {
    await fs.mkdir(logPath);

    await expect(readTail()).rejects.toMatchObject({
      cause: expect.objectContaining({ code: 'EISDIR' }),
      message: `Не удалось прочитать файл логов llama-server: ${logPath}.`,
      name: 'RuntimeLogUnreadableError',
    });
  });
});
