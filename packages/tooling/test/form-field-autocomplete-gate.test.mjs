import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lintWithRepositoryConfig, repositoryLintPlugins } from './lint-with-repository-config.mjs';

const PLUGIN = 'packages/tooling/src/lint-plugins/form-field-autocomplete-off.grit';

function lintField(fieldMarkup) {
  return lintWithRepositoryConfig(
    'apps/web/src/fixture-form.tsx',
    `export function FixtureForm() {\n  return (\n    <form>\n      ${fieldMarkup}\n    </form>\n  );\n}\n`,
  );
}

describe('form field autocomplete gate', () => {
  it('is loaded by the repository biome.json', () => {
    assert.ok(repositoryLintPlugins().includes(`./${PLUGIN}`), `plugins: ${repositoryLintPlugins()}`);
  });

  for (const field of [
    '<input className="input" value="Эля" />',
    '<textarea rows={3} />',
    '<select value="a"><option>a</option></select>',
    '<input type="password" />',
    '<input autoComplete="off" type="password" />',
    '<input autoComplete="new-password" />',
    '<input autoComplete="on" />',
    '<input {...props} />',
    '<input autoComplete="off" {...props} />',
  ]) {
    it(`fails lint on ${field}`, () => {
      const { status, output } = lintField(field);

      assert.notEqual(status, 0, output);
      assert.match(output, /Form fields take autoComplete off, and password fields new-password/);
    });
  }

  for (const field of [
    '<input autoComplete="off" className="input" value="Эля" />',
    '<textarea autoComplete="off" rows={3}>{"text"}</textarea>',
    '<select autoComplete="off" value="a"><option>a</option></select>',
    '<input autoComplete="new-password" type="password" />',
    '<input checked readOnly type="checkbox" />',
    '<input readOnly type="radio" />',
    '<input readOnly type="range" />',
    '<input type="file" />',
    '<input type="hidden" value="x" />',
    '<Input className="input" />',
  ]) {
    it(`passes lint on ${field}`, () => {
      const { status, output } = lintField(field);

      assert.equal(status, 0, output);
    });
  }
});
