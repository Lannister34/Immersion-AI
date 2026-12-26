import ts from 'typescript';

const RIGHT_RESULT = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.CommaToken]);
const EITHER_RESULT = new Set([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

export function resultOperandsOf({ left, operatorToken, right }) {
  if (RIGHT_RESULT.has(operatorToken.kind)) return [right];
  return EITHER_RESULT.has(operatorToken.kind) ? [left, right] : [];
}
