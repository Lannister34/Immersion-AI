import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Clock } from '../platform/clock/clock.js';
import { createCapturingLogger } from '../test-support/capturing-logger.js';
import { createManualClock } from '../test-support/manual-clock.js';
import { useTemporaryDataRoot } from '../test-support/use-temporary-data-root.js';
import { runStartupMaintenance, STALE_TEMP_FILE_AGE_MS } from './startup-maintenance.js';

const NOW = new Date('2026-03-01T12:00:00.000Z');
const UUID = '00000000-0000-4000-8000-000000000000';

function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

describe('runStartupMaintenance', () => {
  const dataRoot = useTemporaryDataRoot();

  async function seed(relativePath: string, modifiedAt: Date): Promise<string> {
    const filePath = path.join(dataRoot(), relativePath);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, '{"partial":');
    await fs.utimes(filePath, modifiedAt, modifiedAt);

    return filePath;
  }

  async function exists(filePath: string): Promise<boolean> {
    return fs.access(filePath).then(
      () => true,
      () => false,
    );
  }

  function run(clock: Clock = createManualClock({ start: NOW, stepMs: 0 })) {
    const capture = createCapturingLogger();

    return { capture, done: runStartupMaintenance({ dataRoot: dataRoot(), clock, logger: capture.logger }) };
  }

  it('removes the temporary files that interrupted or failed writes left an hour ago', async () => {
    const topLevel = await seed(`.user-settings.json.1234.${UUID}.tmp`, ago(60 * 60_000));
    const attachment = await seed(
      path.join('chats', '_no_character_', 'x.files', `.image.png.1234.${UUID}.tmp`),
      ago(60 * 60_000),
    );

    await run().done;

    expect(await exists(topLevel)).toBe(false);
    expect(await exists(attachment)).toBe(false);
  });

  it('keeps a temporary file exactly ten minutes old and removes one a second older', async () => {
    const atLimit = await seed(`.at-limit.json.1234.${UUID}.tmp`, ago(STALE_TEMP_FILE_AGE_MS));
    const pastLimit = await seed(`.past-limit.json.1234.${UUID}.tmp`, ago(STALE_TEMP_FILE_AGE_MS + 1_000));

    await run().done;

    expect(STALE_TEMP_FILE_AGE_MS).toBe(10 * 60_000);
    expect(await exists(atLimit)).toBe(true);
    expect(await exists(pastLimit)).toBe(false);
  });

  it('keeps a temporary file younger than ten minutes, which may belong to a write in progress', async () => {
    const young = await seed(`.chat.jsonl.1234.${UUID}.tmp`, ago(60_000));

    await run().done;

    expect(await exists(young)).toBe(true);
  });

  it('keeps old files that only look temporary', async () => {
    const lookalikes = await Promise.all(
      ['.gitkeep', 'notes.tmp', `.chat.jsonl.pid.${UUID}.tmp`].map((name) => seed(name, ago(60 * 60_000))),
    );

    await run().done;

    await expect(Promise.all(lookalikes.map(exists))).resolves.toEqual([true, true, true]);
  });

  it('logs how many files it reclaimed', async () => {
    await seed(`.a.json.1234.${UUID}.tmp`, ago(60 * 60_000));
    await seed(path.join('worlds', `.b.json.1234.${UUID}.tmp`), ago(60 * 60_000));
    const { capture, done } = run();

    await done;

    expect(capture.lines).toContainEqual(
      expect.objectContaining({
        failed: 0,
        level: 'info',
        msg: 'Swept the data root for temporary files left by interrupted writes',
        removed: 2,
      }),
    );
  });

  it('logs nothing when there was nothing to reclaim', async () => {
    const { capture, done } = run();

    await done;

    expect(capture.lines).toEqual([]);
  });

  it('finds nothing left on a second boot after the first one swept', async () => {
    await seed(`.a.json.1234.${UUID}.tmp`, ago(60 * 60_000));
    await run().done;

    const { capture, done } = run();
    await done;

    expect(capture.lines).toEqual([]);
  });

  it('leaves no stale file when two boots sweep at once, though the slower one may report a file being deleted', async () => {
    const stale = await Promise.all(
      ['a', 'b', 'c'].map((base) => seed(`.${base}.json.1234.${UUID}.tmp`, ago(60 * 60_000))),
    );
    const first = run();
    const second = run();

    await Promise.all([first.done, second.done]);

    const lines = [...first.capture.lines, ...second.capture.lines];
    const removedPaths = lines.filter((line) => line.msg === 'Removed a stale temporary file').map((line) => line.path);
    const warnedPaths = lines.filter((line) => line.level === 'warn').map((line) => line.path);
    await expect(Promise.all(stale.map(exists))).resolves.toEqual([false, false, false]);
    expect(new Set(removedPaths)).toEqual(new Set(stale));
    expect(stale).toEqual(expect.arrayContaining(warnedPaths));
  });

  it('finishes without error when the data root does not exist yet', async () => {
    await fs.rm(dataRoot(), { recursive: true });
    const { capture, done } = run();

    await expect(done).resolves.toBeUndefined();
    expect(capture.lines).toEqual([]);
  });

  it('logs an unexpected failure and resolves, so the boot goes on', async () => {
    const brokenClock: Clock = {
      now: () => {
        throw new Error('clock unavailable');
      },
    };
    const { capture, done } = run(brokenClock);

    await expect(done).resolves.toBeUndefined();
    expect(capture.lines).toContainEqual(
      expect.objectContaining({ level: 'warn', msg: 'Startup maintenance failed; the API starts anyway' }),
    );
  });
});
