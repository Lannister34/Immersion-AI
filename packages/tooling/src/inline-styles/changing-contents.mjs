import ts from 'typescript';
import { unwrapExpression } from '../ast/unwrap-expression.mjs';

const MUTATING_METHODS = new Set([
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
]);
const STEP_OPERATORS = new Set([ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken]);

function isAccess(node) {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
}

function isAssignment(node) {
  if (!ts.isBinaryExpression(node)) return false;
  const { kind } = node.operatorToken;
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

function assignedIn(target) {
  const { value } = unwrapExpression(target);
  if (isAssignment(value)) return assignedIn(value.left);
  if (ts.isSpreadElement(value)) return assignedIn(value.expression);
  if (ts.isArrayLiteralExpression(value)) return value.elements.flatMap(assignedIn);
  if (!ts.isObjectLiteralExpression(value)) return [value];
  return value.properties.flatMap((property) => {
    if (ts.isPropertyAssignment(property)) return assignedIn(property.initializer);
    return ts.isSpreadAssignment(property) ? assignedIn(property.expression) : [];
  });
}

function assignedBy(node) {
  if (isAssignment(node)) return assignedIn(node.left);
  if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
    return ts.isVariableDeclarationList(node.initializer) ? [] : assignedIn(node.initializer);
  }
  if (ts.isDeleteExpression(node)) return assignedIn(node.expression);
  const isStep =
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && STEP_OPERATORS.has(node.operator);
  return isStep ? assignedIn(node.operand) : [];
}

function changedBy(node) {
  if (!ts.isCallExpression(node)) {
    return assignedBy(node)
      .filter(isAccess)
      .map(({ expression }) => expression);
  }
  const { value: callee } = unwrapExpression(node.expression);
  return ts.isPropertyAccessExpression(callee) && MUTATING_METHODS.has(callee.name.text) ? [callee.expression] : [];
}

function handedOnBy(node) {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) return node.arguments ?? [];
  return ts.isVariableDeclaration(node) && node.initializer !== undefined ? [node.initializer] : [];
}

function isNamed(expression, name) {
  const { value } = unwrapExpression(expression);
  return ts.isIdentifier(value) && value.text === name;
}

function isPartOf(expression, name) {
  const { value } = unwrapExpression(expression);
  return isAccess(value) ? isPartOf(value.expression, name) : isNamed(value, name);
}

export function mayChangeContents({ initializer, name }) {
  const { value, assertedType } = unwrapExpression(initializer);
  if (assertedType !== undefined && ts.isConstTypeReference(assertedType)) return false;
  const isContainer = ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value);
  const changes = (node) =>
    changedBy(node).some((changed) => isPartOf(changed, name.text)) ||
    (isContainer && handedOnBy(node).some((handed) => isNamed(handed, name.text))) ||
    ts.forEachChild(node, changes) === true;
  return changes(initializer.getSourceFile());
}
