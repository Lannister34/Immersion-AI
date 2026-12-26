import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isolatedGitEnvironment, mustGitIn } from './isolated-git.mjs';

const TOOLING_SOURCES = fileURLToPath(new URL('../src', import.meta.url));
const TOOLING_MODULES = fileURLToPath(new URL('../node_modules', import.meta.url));
const temporaryRoots = [];
const temporaryLinks = [];

export function createGateRepository({ prefix, cli }) {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  temporaryRoots.push(root);
  const work = path.join(root, 'work');
  mkdirSync(work);
  const env = isolatedGitEnvironment(root);
  mustGitIn(work, env, 'init', '-q', '-b', 'main');

  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), content);
  };
  const track = (file, content) => {
    write(file, content);
    mustGitIn(work, env, 'add', '--', file);
  };
  const remove = (file) => rmSync(path.join(work, file));
  const installCli = () => {
    const sources = path.join(work, 'packages/tooling/src');
    const modules = path.join(work, 'packages/tooling/node_modules');
    cpSync(TOOLING_SOURCES, sources, { recursive: true });
    symlinkSync(TOOLING_MODULES, modules, 'junction');
    temporaryLinks.push(modules);
    return () => spawnSync(process.execPath, [path.join(sources, cli)], { cwd: root, encoding: 'utf8', env });
  };

  return { installCli, remove, root, track, work, write };
}

afterEach(() => {
  for (const link of temporaryLinks.splice(0)) {
    unlinkSync(link);
  }
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});
