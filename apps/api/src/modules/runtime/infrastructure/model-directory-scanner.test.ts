import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { linkDirectory } from '../../../test-support/link-directory.js';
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

  it('serves overlapping scans from one directory walk', async () => {
    await writeModel('Квен.gguf');
    const { scanner } = createScanner();
    const opendir = vi.spyOn(fs, 'opendir');

    const [first, second] = await Promise.all([scanner.scan([root]), scanner.scan([root])]);

    expect(first.models.map((model) => model.name)).toEqual(['Квен.gguf']);
    expect(second).toBe(first);
    expect(opendir).toHaveBeenCalledTimes(1);
  });

  it('measures the scan TTL from when the scan finished, so a walk slower than the TTL is still reused', async () => {
    await writeModel('Квен.gguf');
    const { clock, scanner } = createScanner();
    const opendir = vi.spyOn(fs, 'opendir').mockImplementationOnce((...folder) => {
      clock.advance(60_000);
      return fs.opendir(...folder);
    });

    await scanner.scan([root]);
    opendir.mockClear();
    clock.advance(2_900);
    await scanner.scan([root]);
    expect(opendir).not.toHaveBeenCalled();

    clock.advance(100);
    await scanner.scan([root]);
    expect(opendir).toHaveBeenCalledTimes(1);
  });

  it('walks again when invalidated mid-scan, and never serves the outdated walk afterwards', async () => {
    await writeModel('Квен.gguf');
    const { scanner } = createScanner();
    const outdatedWalkReleased = createDeferred();
    vi.spyOn(fs, 'opendir').mockImplementationOnce(async (...folder) => {
      await outdatedWalkReleased.promise;
      return fs.opendir(...folder);
    });

    const outdatedScan = scanner.scan([root]);
    scanner.invalidate();
    const current = await scanner.scan([root]);
    outdatedWalkReleased.resolve();
    const outdated = await outdatedScan;

    expect(outdated).not.toBe(current);
    await expect(scanner.scan([root])).resolves.toBe(current);
  });

  it('scans again after a failed scan', async () => {
    await writeModel('1', '2', '3', '4', '5', '6', '7', 'beyond-limit.gguf');
    await writeModel('Квен.gguf');
    const { capture, scanner } = createScanner();
    vi.spyOn(capture.logger, 'warn').mockImplementationOnce(() => {
      throw new Error('ENOSPC: no space left on device, write');
    });

    await expect(scanner.scan([root])).rejects.toThrow('ENOSPC');

    expect((await scanner.scan([root])).models.map((model) => model.name)).toEqual(['Квен.gguf']);
  });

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
        reachablePaths: [modelPath],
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

  it('lists a model whose extension is in upper or mixed case and pairs it with its projector', async () => {
    const modelPath = await writeModel('Гемма', 'Гемма-12B.Q4_K_M.GGUF');
    const projectorPath = await writeModel('Гемма', 'mmproj-F16.Gguf');
    await writeModel('Гемма', 'Гемма-12B.GGUF.part');

    const scan = await createScanner().scanner.scan([root]);

    expect(scan.models.map((model) => [model.name, model.path, model.visionProjectorPath])).toEqual([
      ['Гемма/Гемма-12B.Q4_K_M.GGUF', modelPath, projectorPath],
    ]);
  });

  it('lists each model once, under its unchanged name, when two configured directories are the same folder', async (context) => {
    await writeModel('Модели', 'Квен-14B.gguf');
    await writeModel('Модели', 'Автор', 'Гемма', 'Гемма-12B.gguf');
    const folder = path.join(root, 'Модели');
    const link = path.join(root, 'Ссылка на модели');
    const alone = await scanNames([folder]);
    await linkDirectory(context, folder, link);

    for (const modelsDirs of [
      [folder, link],
      [link, folder],
    ]) {
      const [first = ''] = modelsDirs;
      const scan = await createScanner().scanner.scan(modelsDirs);

      expect(scan.models.map((model) => model.name)).toEqual(alone);
      expect(scan.models.map((model) => model.path)).toEqual(alone.map((name) => path.join(first, name)));
      expect(scan.models.map((model) => model.sourceDirectory)).toEqual(alone.map(() => first));
      expect(scan.directories).toEqual(modelsDirs.map((directory) => ({ path: directory, exists: true })));
    }
  });

  it('keeps both names of a model in a nested folder that is also configured through a link', async (context) => {
    await writeModel('Модели', 'Автор', 'Гемма', 'Гемма-12B.gguf');
    const modelsRoot = path.join(root, 'Модели');
    const link = path.join(root, 'Ссылка на Гемму');
    await linkDirectory(context, path.join(modelsRoot, 'Автор', 'Гемма'), link);

    for (const modelsDirs of [
      [modelsRoot, link],
      [link, modelsRoot],
    ]) {
      const scan = await createScanner().scanner.scan(modelsDirs);

      expect(scan.models.map((model) => [model.name, model.reachablePaths])).toEqual([
        ['Автор/Гемма/Гемма-12B.gguf', [path.join(modelsRoot, 'Автор', 'Гемма', 'Гемма-12B.gguf')]],
        ['Гемма-12B.gguf', [path.join(link, 'Гемма-12B.gguf')]],
      ]);
    }
  });

  it('reports a link whose target is gone as missing without failing the others', async (context) => {
    await writeModel('Модели', 'Квен-14B.gguf');
    const removed = path.join(root, 'Удалённая папка');
    const link = path.join(root, 'Ссылка в никуда');
    await fs.mkdir(removed);
    await linkDirectory(context, removed, link);
    await fs.rmdir(removed);
    const folder = path.join(root, 'Модели');

    const scan = await createScanner().scanner.scan([link, folder]);

    expect(scan.directories).toEqual([
      { path: link, exists: false },
      { path: folder, exists: true },
    ]);
    expect(scan.models.map((model) => model.name)).toEqual(['Квен-14B.gguf']);
  });

  it('lists a readable folder whose real path cannot be resolved as configured and logs it once per distinct state', async () => {
    const modelPath = await writeModel('Модели', 'Квен-14B.gguf');
    const folder = path.join(root, 'Модели');
    const { capture, clock, scanner } = createScanner();
    const realpath = vi.spyOn(fs, 'realpath');
    const failWith = (code: string) => realpath.mockRejectedValue(Object.assign(new Error(code), { code }));

    failWith('EACCES');
    const scan = await scanner.scan([folder]);
    clock.advance(10_000);
    await scanner.scan([folder]);
    failWith('EIO');
    clock.advance(10_000);
    await scanner.scan([folder]);

    expect(scan.directories).toEqual([{ path: folder, exists: true }]);
    expect(scan.models.map((model) => [model.name, model.path])).toEqual([['Квен-14B.gguf', modelPath]]);
    expect(capture.lines.filter((line) => line.level === 'warn')).toMatchObject([
      { unresolved: [{ directory: folder, code: 'EACCES' }] },
      { unresolved: [{ directory: folder, code: 'EIO' }] },
    ]);
  });

  it('does not warn about duplicate models for a folder it could not open', async () => {
    const folder = path.join(root, 'Закрытая папка');
    const { capture, scanner } = createScanner();
    vi.spyOn(fs, 'opendir').mockRejectedValue(Object.assign(new Error('EACCES'), { code: 'EACCES' }));
    vi.spyOn(fs, 'realpath').mockRejectedValue(Object.assign(new Error('EACCES'), { code: 'EACCES' }));

    const scan = await scanner.scan([folder]);

    expect(scan).toEqual({ directories: [{ path: folder, exists: false }], models: [] });
    expect(capture.lines).toEqual([]);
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

    const { capture, scanner } = createScanner();
    const scan = await scanner.scan([missing, root]);

    expect(scan.directories).toEqual([
      { path: missing, exists: false },
      { path: root, exists: true },
    ]);
    expect(scan.models.map((model) => model.name)).toEqual(['model.gguf']);
    expect(capture.lines).toEqual([]);
  });
});
