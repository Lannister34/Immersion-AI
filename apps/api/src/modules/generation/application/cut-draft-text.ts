import { DRAFT_PLACEHOLDER_PATTERN } from './draft-placeholder-pattern.js';

export function cutDraftText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }

  for (const placeholder of text.matchAll(DRAFT_PLACEHOLDER_PATTERN)) {
    if (placeholder.index >= maxLength) {
      break;
    }

    if (placeholder.index + placeholder[0].length > maxLength) {
      return text.slice(0, placeholder.index);
    }
  }

  const endsInsideSurrogatePair = (text.codePointAt(maxLength - 1) ?? 0) > 0xffff;

  return text.slice(0, endsInsideSurrogatePair ? maxLength - 1 : maxLength);
}
