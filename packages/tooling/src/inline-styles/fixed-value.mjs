import ts from 'typescript';
import { unwrapExpression } from '../ast/unwrap-expression.mjs';
import { constantBindingOf } from './constant-binding.mjs';
import { resultOperandsOf } from './result-operands.mjs';

const FIXED_KEYWORDS = new Set([ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword]);

function isNonEmptyAndEvery(entries, decide) {
  return entries.length > 0 && entries.every(decide);
}

function isFixedTable(expression, resolving) {
  const { value } = unwrapExpression(expression);
  if (ts.isObjectLiteralExpression(value)) {
    return isNonEmptyAndEvery(
      value.properties,
      (property) => ts.isPropertyAssignment(property) && isFixed(property.initializer, resolving),
    );
  }
  if (ts.isArrayLiteralExpression(value)) {
    return isNonEmptyAndEvery(value.elements, (element) => isFixed(element, resolving));
  }
  if (!ts.isIdentifier(value)) return false;
  const binding = constantBindingOf(value);
  return binding?.kind === 'local' && isFixedOnce(binding.initializer, resolving, isFixedTable);
}

function isFixedOnce(initializer, resolving, decide) {
  return !resolving.has(initializer) && decide(initializer, new Set([...resolving, initializer]));
}

function isFixedIdentifier(identifier, resolving) {
  const binding = constantBindingOf(identifier);
  if (binding === null) return identifier.text === 'undefined';
  return binding.kind === 'imported' || isFixedOnce(binding.initializer, resolving, isFixed);
}

function isFixedBinary(binary, resolving) {
  const results = resultOperandsOf(binary);
  const deciding = results.length > 0 ? results : [binary.left, binary.right];
  return deciding.every((operand) => isFixed(operand, resolving));
}

function isFixed(expression, resolving) {
  const { value } = unwrapExpression(expression);
  if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value) || FIXED_KEYWORDS.has(value.kind)) return true;
  if (ts.isIdentifier(value)) return isFixedIdentifier(value, resolving);
  if (ts.isPrefixUnaryExpression(value)) return isFixed(value.operand, resolving);
  if (ts.isTemplateExpression(value)) return value.templateSpans.every((span) => isFixed(span.expression, resolving));
  if (ts.isConditionalExpression(value)) {
    return isFixed(value.whenTrue, resolving) && isFixed(value.whenFalse, resolving);
  }
  if (ts.isBinaryExpression(value)) return isFixedBinary(value, resolving);
  if (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) {
    return isFixedTable(value.expression, resolving);
  }
  return false;
}

export function isFixedValue(expression) {
  return isFixed(expression, new Set());
}
