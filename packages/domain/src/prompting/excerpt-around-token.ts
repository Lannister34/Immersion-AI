const CONTEXT_LENGTH = 30;
const SHOWN_TOKEN_LENGTH = 40;

export function excerptAroundToken(text: string, tokenStart: number, tokenLength: number): string {
  const start = Math.max(0, tokenStart - CONTEXT_LENGTH);
  const end = Math.min(text.length, tokenStart + Math.min(tokenLength, SHOWN_TOKEN_LENGTH) + CONTEXT_LENGTH);
  const excerpt = text
    .slice(start, end)
    .replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return `${start > 0 ? '…' : ''}${excerpt}${end < text.length ? '…' : ''}`;
}
