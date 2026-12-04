import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { ModelDirectoryScanner } from './model-directory-scanner.js';

describe('ModelDirectoryScanner', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-model-scan-'));
  });

  afterEach(async () => {
    await fs.rm(root, { force: true, recursive: true });
  });

  async function writeModel(...segments: string[]): Promise<string> {
    const filePath = path.join(root, ...segments);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, 'gguf');

    return filePath;
  }

  function createScanner() {
    const capture = createCapturingLogger();
    const clock = createManualClock();

    return { capture, clock, scanner: new ModelDirectoryScanner({ clock, logger: capture.logger }) };
  }

  async function scanNames(modelsDirs: readonly string[]): Promise<string[]> {
    const scan = await createScanner().scanner.scan(modelsDirs);

    return scan.models.map((model) => model.name);
  }

  it('finds every model below one root laid out as author/model folders', async () => {
    await writeModel('TheDrummer', 'Cydonia-24B', 'Cydonia-24B-v4.Q4_K_M.gguf');
    await writeModel('bartowski', 'TheDrummer_Artemis', 'quants', 'Artemis-Q6_K.gguf');
    await writeModel('flat.gguf');
    await writeModel('author', 'single.gguf');

    await expect(scanNames([root])).resolves.toEqual([
      'author/single.gguf',
      'bartowski/TheDrummer_Artemis/quants/Artemis-Q6_K.gguf',
      'flat.gguf',
      'TheDrummer/Cydonia-24B/Cydonia-24B-v4.Q4_K_M.gguf',
    ]);
  });

  it('reports the absolute path, size and configured folder of a nested model', async () => {
    const modelPath = await writeModel('Автор Моделей', 'Квен 14B', 'Квен-14B.Q4_K_M.gguf');

    const scan = await createScanner().scanner.scan([root]);

    expect(scan.directories).toEqual([{ path: root, exists: true }]);
    expect(scan.models).toEqual([
      {
        name: 'Автор Моделей/Квен 14B/Квен-14B.Q4_K_M.gguf',
        path: modelPath,
        size: 4,
        sourceDirectory: root,
        visionProjectorPath: null,
      },
    ]);
  });

  it('reads six folder levels below a configured folder and no deeper', async () => {
    const levels = ['1', '2', '3', '4', '5', '6'];
    await writeModel(...levels, 'at-limit.gguf');
    await writeModel(...levels, '7', 'beyond-limit.gguf');

    await expect(scanNames([root])).resolves.toEqual(['1/2/3/4/5/6/at-limit.gguf']);
  });

  it('logs a skipped deeper folder once while the scan result stays the same', async () => {
    await writeModel('1', '2', '3', '4', '5', '6', '7', 'beyond-limit.gguf');
    const { capture, clock, scanner } = createScanner();

    await scanner.scan([root]);
    clock.advance(10_000);
    await scanner.scan([root]);

    const warnings = capture.lines.filter((line) => line.level === 'warn');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ truncated: [{ directory: root, truncations: ['folder-depth'] }] });
  });

  it('pairs a vision projector only with models in its own nested folder', async () => {
    const modelPath = await writeModel('google', 'gemma-3', 'gemma-3-12b-Q4_K_M.gguf');
    const projectorPath = await writeModel('google', 'gemma-3', 'mmproj-F16.gguf');
    await writeModel('google', 'other', 'other-7b-Q4_K_M.gguf');

    const scan = await createScanner().scanner.scan([root]);

    expect(scan.models.map((model) => [model.path, model.visionProjectorPath])).toEqual([
      [modelPath, projectorPath],
      [path.join(root, 'google', 'other', 'other-7b-Q4_K_M.gguf'), null],
    ]);
  });

  it('keeps the names models had in a single-level scan, so name-keyed preset bindings still resolve', async () => {
    await writeModel('sandbox.gguf');
    await writeModel('nested', 'secondary.gguf');

    await expect(scanNames([root])).resolves.toEqual(['nested/secondary.gguf', 'sandbox.gguf']);
  });

  it('keeps a model in an explicitly configured nested folder under its short name when the root is added too', async () => {
    const modelFolder = path.join(root, 'TheDrummer', 'Cydonia-24B');
    await writeModel('TheDrummer', 'Cydonia-24B', 'cydonia.gguf');

    await expect(scanNames([root, modelFolder])).resolves.toEqual(['cydonia.gguf']);
  });

  it('lists a model reachable from two configured folders once, under the first one that reached it before', async () => {
    const qwenFolder = path.join(root, 'qwen');
    await writeModel('qwen', 'qwen.gguf');

    await expect(scanNames([root, qwenFolder])).resolves.toEqual(['qwen/qwen.gguf']);
    await expect(scanNames([qwenFolder, root])).resolves.toEqual(['qwen.gguf']);
  });

  it('does not follow a junction, so a link back to the root cannot loop', async () => {
    await writeModel('author', 'model.gguf');
    await fs.symlink(root, path.join(root, 'author', 'loop'), 'junction');

    await expect(scanNames([root])).resolves.toEqual(['author/model.gguf']);
  });

  it('keeps a dot-folder directly inside a configured folder, as the single-level scan listed it, and skips deeper ones', async () => {
    await writeModel('.staging', 'model.gguf');
    await writeModel('author', '.cache', 'partial.gguf');
    await writeModel('author', 'visible.gguf');

    await expect(scanNames([root])).resolves.toEqual(['.staging/model.gguf', 'author/visible.gguf']);
  });

  it('reports a missing configured folder without failing the others', async () => {
    await writeModel('model.gguf');
    const missing = path.join(root, 'нет такой папки');

    const scan = await createScanner().scanner.scan([missing, root]);

    expect(scan.directories).toEqual([
      { path: missing, exists: false },
      { path: root, exists: true },
    ]);
    expect(scan.models.map((model) => model.name)).toEqual(['model.gguf']);
  });
});
