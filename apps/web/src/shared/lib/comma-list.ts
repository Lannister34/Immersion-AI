export function parseCommaList(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function formatCommaList(items: readonly string[]): string {
  return items.join(', ');
}
