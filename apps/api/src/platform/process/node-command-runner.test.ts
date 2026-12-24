import { describe, expect, it } from 'vitest';

import { CommandNotFoundError } from './command-runner.js';
import { nodeCommandRunner } from './node-command-runner.js';

const GENEROUS_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 2 * GENEROUS_TIMEOUT_MS;

function runNodeScript(script: string, { input = '', timeoutMs = GENEROUS_TIMEOUT_MS } = {}) {
  return nodeCommandRunner(process.execPath, ['-e', script], { input, timeoutMs });
}

describe('nodeCommandRunner', { timeout: TEST_TIMEOUT_MS }, () => {
  it('hands the child its input and closes it, so a child that reads to the end finishes', async () => {
    const input = 'D:\\Модели’\n"вторая строка"';

    await expect(runNodeScript('process.stdin.pipe(process.stdout)', { input })).resolves.toEqual({
      exitCode: 0,
      stderr: '',
      stdout: input,
    });
  });

  it('decodes UTF-8 output whose letter arrives split across two chunks', async () => {
    const script = `
      const bytes = Buffer.from('Ж');
      process.stdout.write(bytes.subarray(0, 1), () => {
        setTimeout(() => process.stdout.write(bytes.subarray(1)), 50);
      });
    `;

    await expect(runNodeScript(script)).resolves.toMatchObject({ stdout: 'Ж' });
  });

  it('reports a non-zero exit as a result with both streams, not as an error', async () => {
    const script = "process.stdout.write('часть'); process.stderr.write('отказ'); process.exitCode = 3;";

    await expect(runNodeScript(script)).resolves.toEqual({ exitCode: 3, stderr: 'отказ', stdout: 'часть' });
  });

  it('reports the exit of a child that never reads its input, though the write to its closed pipe fails', async () => {
    const input = 'x'.repeat(8 * 1024 * 1024);

    await expect(runNodeScript('process.exit(3)', { input })).resolves.toMatchObject({ exitCode: 3 });
  });

  it('raises CommandNotFoundError for an executable that is not installed', async () => {
    const run = nodeCommandRunner('immersion-no-such-command', [], { input: '', timeoutMs: GENEROUS_TIMEOUT_MS });

    await expect(run).rejects.toEqual(new CommandNotFoundError('immersion-no-such-command'));
    await expect(run).rejects.toBeInstanceOf(CommandNotFoundError);
  });

  it('kills a child that outlives its timeout and fails the run', async () => {
    await expect(runNodeScript('setInterval(() => {}, 1000)', { timeoutMs: 200 })).rejects.toMatchObject({
      killed: true,
    });
  });

  it('fails the run of a child that floods its output instead of buffering it without a limit', async () => {
    const script = "process.stdout.write('x'.repeat(2 * 1024 * 1024)); setInterval(() => {}, 1000);";

    await expect(runNodeScript(script)).rejects.toMatchObject({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  });
});
