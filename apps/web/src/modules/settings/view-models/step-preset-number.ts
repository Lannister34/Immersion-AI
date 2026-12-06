import { parseDecimalText } from '../../../shared/forms/decimal-text';
import type { PresetNumberField } from './preset-number-fields';

function decimalsOf(value: number): number {
  return String(value).split('.')[1]?.length ?? 0;
}

export function stepPresetNumber(field: PresetNumberField, text: string, direction: 1 | -1): string {
  const parsed = parseDecimalText(text);
  const current = parsed !== undefined && Number.isFinite(parsed) ? parsed : (field.limits.minimum ?? 0);
  const decimals = Math.max(decimalsOf(field.step), decimalsOf(current));
  const next = Number((current + direction * field.step).toFixed(decimals));

  if (direction > 0) {
    const ceiling = Math.min(Math.max(field.stepCeiling, current), field.limits.maximum ?? Number.POSITIVE_INFINITY);
    return String(Math.min(next, ceiling));
  }

  const floor = field.limits.minimum === null ? Number.NEGATIVE_INFINITY : Math.min(field.limits.minimum, current);
  return String(Math.max(next, floor));
}
