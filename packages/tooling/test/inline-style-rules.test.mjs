import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findFixedInlineStyles } from '../src/inline-styles/find-fixed-inline-styles.mjs';
import { isInlineStyleGatedFile } from '../src/inline-styles/inline-style-scope.mjs';

const FILE = 'apps/web/src/modules/чаты/meter.tsx';

function fixedPropertiesIn(text) {
  return findFixedInlineStyles(FILE, text).map(({ line, property }) => `${property}:${line}`);
}

function fixedPropertiesOfStyle(style, before = '') {
  return fixedPropertiesIn(
    `${before}\nexport function Meter({ isWide, size, width }: MeterProps) {\n  return <i style={${style}} />;\n}\n`,
  );
}

describe('findFixedInlineStyles', () => {
  for (const [value, name] of [
    ["'var(--danger)'", 'a string'],
    ['12', 'a number'],
    ['-12', 'a negative number'],
    ['`1px solid`', 'a template literal without expressions'],
    [`\`1px \${'solid'}\``, 'a template literal over fixed parts'],
    ["isWide ? 'red' : 'blue'", 'a conditional between fixed values'],
    ["isWide ? 'red' : size > 4 ? 'blue' : undefined", 'a nested conditional between fixed values'],
    ["isWide ? ('red' as const) : 'blue'", 'a conditional behind a type assertion'],
    ["isWide && 'red'", 'a fixed value behind &&'],
    ["null ?? 'red'", 'a choice through ??'],
    ["'' || 'red'", 'a choice through ||'],
    ['4 * 2', 'arithmetic over numbers'],
    ['undefined', 'undefined'],
  ]) {
    it(`refuses ${name}`, () => {
      assert.deepEqual(fixedPropertiesOfStyle(`{ value: ${value} }`), ['value:3']);
    });
  }

  for (const [value, name] of [
    ['width', 'a prop'],
    [`\`\${width}%\``, 'a template literal over a prop'],
    ['width * 2', 'arithmetic over a prop'],
    ['colorOf(size)', 'a call'],
    [`isWide ? \`\${width}px\` : undefined`, 'a conditional with one computed branch'],
    ["width ?? 'auto'", 'a fallback for a computed value'],
    ['isWide && width', 'a computed value behind &&'],
    ['props.width', 'a member of a value that is no constant'],
  ]) {
    it(`accepts ${name}`, () => {
      assert.deepEqual(fixedPropertiesOfStyle(`{ value: ${value} }`), []);
    });
  }

  it('refuses only the fixed properties of an object that mixes them with computed ones', () => {
    const style = `{
    width: \`\${width}%\`,
    color: 'red',
    ['--gap' as string]: 4,
    width,
    height: size,
  }`;

    assert.deepEqual(fixedPropertiesOfStyle(style), ['color:5', "['--gap' as string]:6"]);
  });

  it('refuses a constant, in full, as a shorthand, in a spread, through another constant and from an import', () => {
    const constants = [
      "import { PANEL_WIDTH } from './panel-width';",
      'const GAP = 4;',
      'const DOUBLE_GAP = GAP * 2;',
      "const CARD = { padding: 12, color: 'red' } as const;",
      'const color = "red";',
      '',
    ].join('\n');

    assert.deepEqual(
      fixedPropertiesOfStyle('{ ...CARD, gap: DOUBLE_GAP, color, maxWidth: PANEL_WIDTH, width }', constants),
      ['padding:4', 'color:4', 'gap:8', 'color:8', 'maxWidth:8'],
    );
  });

  it('refuses a constant object that is the whole style, declared here or imported', () => {
    assert.deepEqual(fixedPropertiesOfStyle('CARD', 'const CARD = { padding: 12 };'), ['padding:1']);
    assert.deepEqual(fixedPropertiesOfStyle('CARD', "import { CARD } from './card';"), ['CARD:3']);
    assert.deepEqual(fixedPropertiesOfStyle('isWide ? CARD : undefined', 'const CARD = { padding: 12 };'), [
      'padding:1',
    ]);
  });

  it('refuses a style object picked out of a constant table, by name or by a computed key', () => {
    const table = "const STYLES = { card: { padding: 12 }, 'строка': { gap: 4 } };";

    assert.deepEqual(fixedPropertiesOfStyle('STYLES.card', table), ['padding:1']);
    assert.deepEqual(fixedPropertiesOfStyle("STYLES['строка']", table), ['gap:1']);
    assert.deepEqual(fixedPropertiesOfStyle('{ ...STYLES[size], width }', table), ['padding:1', 'gap:1']);
    assert.deepEqual(fixedPropertiesOfStyle('styles.card', 'const { styles } = theme;'), []);
  });

  it('refuses a value looked up in a constant table of fixed values, a choice under another spelling', () => {
    const table = "const COLORS = { wide: 'red', narrow: 'blue' };";

    assert.deepEqual(fixedPropertiesOfStyle("{ color: COLORS[isWide ? 'wide' : 'narrow'] }", table), ['color:3']);
    assert.deepEqual(fixedPropertiesOfStyle('{ color: COLORS.wide }', table), ['color:3']);
    assert.deepEqual(fixedPropertiesOfStyle('{ width: WIDTHS[size] }', 'const WIDTHS = [measure(), 4];'), []);
  });

  it('accepts a computed style behind a condition that names a constant, and refuses a fixed one there', () => {
    const imports = "import { CARD, IS_COMPACT, LIMIT } from './limits';";

    for (const style of [
      '{ ...(size > LIMIT && { width: size }) }',
      '{ ...(IS_COMPACT && { width: size }) }',
      '{ ...(size === LIMIT || { width: size }) }',
      'IS_COMPACT ? { width: size } : undefined',
    ]) {
      assert.deepEqual(fixedPropertiesOfStyle(style, imports), [], style);
    }
    assert.deepEqual(fixedPropertiesOfStyle('{ ...(size > LIMIT && { width: 4 }) }', imports), ['width:3']);
    assert.deepEqual(fixedPropertiesOfStyle('{ ...(IS_COMPACT && CARD), width }', imports), ['CARD:3']);
    assert.deepEqual(fixedPropertiesOfStyle('theme.card ?? CARD', imports), ['CARD:3']);
  });

  it('accepts a value looked up in a table that starts empty', () => {
    const measured = 'const tops = [];\nfor (const item of items) tops.push(item.height);';

    assert.deepEqual(fixedPropertiesOfStyle('{ top: tops[size] }', measured), []);
    assert.deepEqual(fixedPropertiesOfStyle('{ height: heights[size] }', 'const heights = {};'), []);
  });

  for (const change of [
    'box.width = measure();',
    "box['width'] += measure();",
    'box.width++;',
    '--box.width;',
    'delete box.width;',
    '({ size: box.width } = measure());',
    '[box.width = 4, ...box.rest] = measure();',
    'for (box.width of measure()) draw();',
    '(box as Size).width = measure();',
    'Object.assign(box, measure());',
    'new Observer(box);',
    'const alias = box;\nalias.width = measure();',
  ]) {
    it(`accepts a constant object the file may change: ${change.replace('\n', ' ')}`, () => {
      const box = `const box = { width: 0 };\n${change}`;

      assert.deepEqual(fixedPropertiesOfStyle('{ width: box.width }', box), []);
      assert.deepEqual(fixedPropertiesOfStyle('box', box), []);
      assert.deepEqual(fixedPropertiesOfStyle('{ ...box, height: size }', box), []);
    });
  }

  it('accepts a table the component fills, whatever it started with', () => {
    const local = [
      'function List({ items }) {',
      '  const tops = [0];',
      '  items.forEach((item, index) => tops.push(tops[index] + item.height));',
      '  return items.map((item, index) => <i key={item.id} style={{ top: tops[index] }} />);',
      '}',
    ].join('\n');

    assert.deepEqual(fixedPropertiesIn(local), []);
  });

  it('refuses a constant table that is only read, and an `as const` one wherever it is passed', () => {
    const read =
      'const SIZES = [4, 8];\nconst last = SIZES.at(-1);\nconst all = SIZES.map(String);\nother.width = SIZES[0];';
    const listed = 'const SIZES = { small: 4 } as const;\nconst names = Object.keys(SIZES);';

    assert.deepEqual(fixedPropertiesOfStyle('{ width: SIZES[size] }', read), ['width:6']);
    assert.deepEqual(fixedPropertiesOfStyle('{ width: SIZES[size] }', listed), ['width:4']);
    assert.deepEqual(fixedPropertiesOfStyle('{ width: WIDTH }', 'const WIDTH = 4;\ndraw(WIDTH);'), ['width:4']);
  });

  it('follows a constant inside the component, and takes the nearest declaration of a name', () => {
    const local = [
      "const width = 'auto';",
      'function Local({ size }) {',
      "  const color = size > 4 ? 'red' : 'blue';",
      '  const frame = { height: size, color };',
      '  return <i style={frame} />;',
      '}',
      'function Shadowed({ width }) {',
      '  return <i style={{ width }} />;',
      '}',
      'function Listed({ sizes }) {',
      '  return sizes.map((width) => <i key={width} style={{ width }} />);',
      '}',
      'function Destructured(props) {',
      '  const { width } = props;',
      '  return <i style={{ width }} />;',
      '}',
      'function Assigned() {',
      '  let width = 4;',
      '  width += measure();',
      '  return <i style={{ width }} />;',
      '}',
    ].join('\n');

    assert.deepEqual(fixedPropertiesIn(local), ['color:4']);
  });

  it('refuses a style on a component, in a spread attribute and as an attribute string', () => {
    assert.deepEqual(fixedPropertiesIn('export const a = <Link style={{ inset: 0 }} to="/chat" />;'), ['inset:1']);
    assert.deepEqual(fixedPropertiesIn('export const a = <i {...{ style: { inset: 0 } }} />;'), ['inset:1']);
    assert.deepEqual(fixedPropertiesIn('export const a = <i style="color: red" />;'), ['"color: red":1']);
  });

  it('accepts a custom property that carries a computed value behind a cast', () => {
    assert.deepEqual(
      fixedPropertiesOfStyle(`isWide ? ({ '--width': \`\${width}px\` } as CSSProperties) : undefined`),
      [],
    );
  });

  it('accepts an element without a style, an empty style and a prop of another name', () => {
    assert.deepEqual(fixedPropertiesIn('export const a = <i className="card" />;'), []);
    assert.deepEqual(fixedPropertiesIn('export const a = <i style={undefined} />;'), []);
    assert.deepEqual(fixedPropertiesIn("export const a = <Chart axis={{ color: 'red' }} />;"), []);
  });

  it('ends on constants that refer to themselves', () => {
    assert.deepEqual(fixedPropertiesOfStyle('{ width: A, ...B }', 'const A = A;\nconst B = { ...B, top: 1 };'), [
      'top:2',
    ]);
  });
});

describe('isInlineStyleGatedFile', () => {
  it('covers every component source of the web app, tests included, and nothing else', () => {
    for (const file of ['apps/web/src/app/layout/sidebar.tsx', 'apps/web/src/shared/ui/avatar.test.tsx', FILE]) {
      assert.ok(isInlineStyleGatedFile(file), file);
    }
    for (const file of ['apps/web/src/main.ts', 'apps/web/tests/smoke.spec.tsx', 'apps/other/src/a.tsx', 'a.tsx']) {
      assert.ok(!isInlineStyleGatedFile(file), file);
    }
  });
});
