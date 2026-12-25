import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lintWithRepositoryConfig, repositoryLintPlugins } from './lint-with-repository-config.mjs';

const PLUGIN = 'packages/tooling/src/lint-plugins/process-env-by-name.grit';
const API_SOURCE = 'apps/api/src/platform/fixture.ts';
const REFUSAL = /Read process through its named properties/;

describe('process env by name gate', () => {
  it('is loaded by the repository biome.json', () => {
    assert.ok(repositoryLintPlugins().includes(`./${PLUGIN}`), `plugins: ${repositoryLintPlugins()}`);
  });

  for (const source of [
    "export const level = process['env'];\n",
    "export const level = process?.['env'];\n",
    "const key = 'env';\nexport const level = process[key];\n",
    'const { env } = process;\nexport { env };\n',
    'const { env: settings, ...rest } = process;\nexport { rest, settings };\n',
    'const host = process;\nexport const level = host.env;\n',
    'let env: unknown;\n({ env } = process);\nexport { env };\n',
    'const { env }: NodeJS.Process = process;\nexport { env };\n',
    'const host: NodeJS.Process = process;\nexport const level = host.env;\n',
    'export class Host {\n  readonly host = process;\n}\n',
    'export class Host {\n  readonly host: NodeJS.Process = process;\n}\n',
    'export class Host {\n  constructor(readonly host = process) {}\n}\n',
    'export function level(name: string, { env }: NodeJS.Process = process) {\n  return env[name];\n}\n',
  ]) {
    it(`fails lint on ${JSON.stringify(source)} in an API source`, () => {
      const { status, output } = lintWithRepositoryConfig(API_SOURCE, source);

      assert.notEqual(status, 0, output);
      assert.match(output, REFUSAL);
    });
  }

  for (const file of ['apps/web/src/shared/fixture.ts', 'packages/domain/src/chats/fixture.ts']) {
    it(`covers ${file}, as noProcessEnv does`, () => {
      const { status, output } = lintWithRepositoryConfig(file, 'const { env } = process;\nexport { env };\n');

      assert.notEqual(status, 0, output);
      assert.match(output, REFUSAL);
    });
  }

  it('leaves process.env itself to noProcessEnv', () => {
    const { status, output } = lintWithRepositoryConfig(API_SOURCE, 'export const level = process.env;\n');

    assert.notEqual(status, 0, output);
    assert.match(output, /lint\/style\/noProcessEnv/);
    assert.doesNotMatch(output, REFUSAL);
  });

  it('passes the named properties of process, and a test that steers the environment', () => {
    for (const [file, source] of [
      [API_SOURCE, 'export const platform = process.platform;\nexport const [node] = process.argv;\n'],
      [API_SOURCE, 'export class Host {\n  readonly pid: number = process.pid;\n}\n'],
      [API_SOURCE, 'export function isOwn(pid = process.pid) {\n  return pid === process.pid;\n}\n'],
      ['apps/api/src/platform/fixture.test.ts', 'const { env } = process;\nexport { env };\n'],
    ]) {
      const { status, output } = lintWithRepositoryConfig(file, source);

      assert.equal(status, 0, output);
      assert.doesNotMatch(output, /errored/);
    }
  });
});
