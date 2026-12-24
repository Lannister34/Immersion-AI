import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { REPOSITORY } from './repository-git.mjs';

const TSX_CLI = path.join(REPOSITORY, 'apps', 'api', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const SHARED_TSCONFIG = path.join('packages', 'tooling', 'tsconfig', 'base.json');
const PACKAGES = ['contracts', 'domain'];
const ARGUMENTS_BEFORE_THE_CONDITION = ['watch', 'src/server.ts'];
const REPORT = /^loaded from: (.+)$/mu;
const LAUNCH_HANG_MS = 60_000;

function readJson(...segments) {
  return JSON.parse(readFileSync(path.join(REPOSITORY, ...segments), 'utf8'));
}

function copyFromRepository(root, file) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  copyFileSync(path.join(REPOSITORY, file), path.join(root, file));
}

function linkFolder(target, link) {
  mkdirSync(path.dirname(link), { recursive: true });
  symlinkSync(target, link, 'junction');
}

function installPackage(root, name) {
  const folder = path.join('packages', name);
  const manifest = readJson(folder, 'package.json');

  copyFromRepository(root, path.join(folder, 'package.json'));
  cpSync(path.join(REPOSITORY, folder, 'src'), path.join(root, folder, 'src'), { recursive: true });

  for (const subpath of Object.keys(manifest.exports)) {
    const built = path.join(root, folder, 'dist', subpath);
    mkdirSync(built, { recursive: true });
    writeFileSync(path.join(built, 'index.js'), "export const loadedFrom = 'dist';\n");
  }
  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    linkFolder(
      path.join(REPOSITORY, folder, 'node_modules', dependency),
      path.join(root, folder, 'node_modules', dependency),
    );
  }
  linkFolder(path.join(root, folder), path.join(root, 'apps', 'api', 'node_modules', manifest.name));

  return Object.keys(manifest.exports).map((subpath) => path.posix.join(manifest.name, subpath));
}

function createWorkspace() {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'immersion-package-resolution-')), 'checkout with space');

  for (const file of [
    SHARED_TSCONFIG,
    path.join('packages', 'tooling', 'tsconfig', 'node-app.json'),
    path.join('apps', 'api', 'tsconfig.json'),
    path.join('apps', 'api', 'package.json'),
  ]) {
    copyFromRepository(root, file);
  }

  const specifiers = PACKAGES.flatMap((name) => installPackage(root, name));

  mkdirSync(path.join(root, 'apps', 'api', 'src'));
  writeFileSync(
    path.join(root, 'apps', 'api', 'src', 'server.ts'),
    [
      `const specifiers: string[] = ${JSON.stringify(specifiers)};`,
      'const origins = specifiers.map(async (specifier) => {',
      '  const loaded = await import(specifier);',
      "  return loaded.loadedFrom ?? 'source';",
      '});',
      "console.log('loaded from: ' + [...new Set(await Promise.all(origins))].join(', '));",
      '',
    ].join('\n'),
  );

  return root;
}

function removePathMapping(root) {
  const config = readJson(SHARED_TSCONFIG);

  delete config.compilerOptions.baseUrl;
  delete config.compilerOptions.paths;
  writeFileSync(path.join(root, SHARED_TSCONFIG), JSON.stringify(config));
}

function packagesLoadedBy(root, { args, env = {} }) {
  const { NODE_OPTIONS: _inherited, ...inherited } = process.env;
  const child = spawn(process.execPath, [TSX_CLI, ...args], {
    cwd: path.join(root, 'apps', 'api'),
    env: { ...inherited, ...env },
    windowsHide: true,
  });

  return new Promise((resolve, reject) => {
    let output = '';
    const hang = setTimeout(() => finish(reject, new Error(`the API entry never reported: ${output}`)), LAUNCH_HANG_MS);
    const finish = (settle, value) => {
      clearTimeout(hang);
      child.removeAllListeners('close');
      child.once('close', () => settle(value));
      child.kill();
    };
    const read = (chunk) => {
      output += chunk;
      const report = REPORT.exec(output);
      if (report !== null) finish(resolve, report[1]);
    };

    child.stdout.setEncoding('utf8').on('data', read);
    child.stderr.setEncoding('utf8').on('data', read);
    child.once('error', (error) => {
      clearTimeout(hang);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(hang);
      reject(new Error(`the API entry exited with ${code}: ${output}`));
    });
  });
}

function pm2ApiLaunch() {
  const { apps } = createRequire(import.meta.url)(path.join(REPOSITORY, 'ecosystem.config.cjs'));
  const { args, env } = apps.find(({ name }) => name.endsWith('-api'));
  return { args: args.split(' '), env };
}

function devScriptLaunch() {
  const [command, ...args] = readJson('apps', 'api', 'package.json').scripts.dev.split(' ');
  assert.equal(command, 'tsx');
  return { args };
}

describe('how a started API resolves the workspace packages', () => {
  const roots = {};

  before(() => {
    roots.mapped = createWorkspace();
    roots.unmapped = createWorkspace();
    removePathMapping(roots.unmapped);
  });

  after(() => {
    for (const root of Object.values(roots)) {
      rmSync(path.dirname(root), { force: true, recursive: true });
    }
  });

  it('loads the sources through the path mapping in a process started before the condition existed', async () => {
    assert.equal(await packagesLoadedBy(roots.mapped, { args: ARGUMENTS_BEFORE_THE_CONDITION }), 'source');
  });

  it('loads dist in such a process once the path mapping is gone', async () => {
    assert.equal(await packagesLoadedBy(roots.unmapped, { args: ARGUMENTS_BEFORE_THE_CONDITION }), 'dist');
  });

  it('loads the sources through the condition alone when PM2 starts it', async () => {
    assert.equal(await packagesLoadedBy(roots.unmapped, pm2ApiLaunch()), 'source');
  });

  it('loads the sources through the condition alone when the dev script starts it', async () => {
    assert.equal(await packagesLoadedBy(roots.unmapped, devScriptLaunch()), 'source');
  });
});
