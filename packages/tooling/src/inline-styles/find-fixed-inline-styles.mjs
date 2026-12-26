import ts from 'typescript';
import { isFixedValue } from './fixed-value.mjs';
import { reachableObjects } from './reachable-objects.mjs';

const STYLE = 'style';

function isStyleProperty(property) {
  return ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === STYLE;
}

function styleExpressionsOf(attribute) {
  if (ts.isJsxSpreadAttribute(attribute)) {
    return reachableObjects(attribute.expression)
      .filter(ts.isObjectLiteralExpression)
      .flatMap(({ properties }) => properties.filter(isStyleProperty).map(({ initializer }) => initializer));
  }
  if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name) || attribute.name.text !== STYLE) return [];
  const { initializer } = attribute;
  if (initializer === undefined) return [];
  if (!ts.isJsxExpression(initializer)) return [initializer];
  return initializer.expression === undefined ? [] : [initializer.expression];
}

function fixedPropertiesOf(style) {
  if (ts.isStringLiteral(style)) return [style];
  return reachableObjects(style).flatMap((reached) => {
    if (!ts.isObjectLiteralExpression(reached)) return [reached];
    return reached.properties.filter((property) => {
      if (ts.isPropertyAssignment(property)) return isFixedValue(property.initializer);
      return ts.isShorthandPropertyAssignment(property) && isFixedValue(property.name);
    });
  });
}

export function findFixedInlineStyles(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Set();
  const visit = (node) => {
    if (ts.isJsxAttributes(node)) {
      for (const style of node.properties.flatMap(styleExpressionsOf)) {
        for (const property of fixedPropertiesOf(style)) found.add(property);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found]
    .sort((left, right) => left.pos - right.pos)
    .map((node) => ({
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      property: (node.name ?? node).getText(source),
    }));
}
