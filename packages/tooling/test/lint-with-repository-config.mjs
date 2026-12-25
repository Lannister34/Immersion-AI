import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolatedGitEnvironment, mustGitIn } from './isolated-git.mjs';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));
const BIOME = path.join(REPOSITORY, 'node_modules/@biomejs/biome/bin/biome');

export function repositoryLintPlugins() {
  return JSON.parse(readFileSync(path.join(REPOSITORY, 'biome.json'), 'utf8')).plugins ?? [];
}

export function lintWithRepositoryConfig(fileName, source) {
  const root = mkdtempSync(path.join(tmpdir(), 'immersion-lint-'));
  try {
    const work = path.join(root, 'work');
    mkdirSync(work);
    mustGitIn(work, isolatedGitEnvironment(root), 'init', '-q', '-b', 'main');
    writeFileSync(path.join(work, '.gitignore'), '');
    copyFileSync(path.join(REPOSITORY, 'biome.json'), path.join(work, 'biome.json'));
    for (const plugin of repositoryLintPlugins()) {
      const target = path.join(work, plugin);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(REPOSITORY, plugin), target);
    }
    const file = path.join(work, fileName);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, source);

    const result = spawnSync(process.execPath, [BIOME, 'lint', '--colors=off', fileName], {
      cwd: work,
      encoding: 'utf8',
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}
