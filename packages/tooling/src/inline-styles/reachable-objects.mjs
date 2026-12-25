import ts from 'typescript';
import { unwrapExpression } from '../ast/unwrap-expression.mjs';
import { constantBindingOf } from './constant-binding.mjs';
import { resultOperandsOf } from './result-operands.mjs';

function memberNameOf(access) {
  if (ts.isPropertyAccessExpression(access)) return access.name.text;
  return ts.isStringLiteralLike(access.argumentExpression) ? access.argumentExpression.text : null;
}

function reachMember(access, resolving) {
  const wanted = memberNameOf(access);
  return reach(access.expression, resolving)
    .filter(ts.isObjectLiteralExpression)
    .flatMap(({ properties }) => properties.filter(ts.isPropertyAssignment))
    .filter(({ name }) => wanted === null || name.text === wanted)
    .flatMap(({ initializer }) => reach(initializer, resolving));
}

function reach(expression, resolving) {
  const { value } = unwrapExpression(expression);
  if (ts.isObjectLiteralExpression(value)) {
    const spread = value.properties.filter(ts.isSpreadAssignment).map((property) => property.expression);
    return [value, ...spread.flatMap((source) => reach(source, resolving))];
  }
  if (ts.isConditionalExpression(value)) {
    return [...reach(value.whenTrue, resolving), ...reach(value.whenFalse, resolving)];
  }
  if (ts.isBinaryExpression(value)) return resultOperandsOf(value).flatMap((operand) => reach(operand, resolving));
  if (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) return reachMember(value, resolving);
  if (!ts.isIdentifier(value)) return [];
  const binding = constantBindingOf(value);
  if (binding?.kind === 'imported') return [value];
  if (binding === null || resolving.has(binding.initializer)) return [];
  return reach(binding.initializer, new Set([...resolving, binding.initializer]));
}

export function reachableObjects(expression) {
  return reach(expression, new Set());
}
