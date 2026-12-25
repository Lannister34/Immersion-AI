export interface TextWithSharedEnding {
  readonly sharedEnding: string;
  readonly text: string;
}

export type SearchedText = string | TextWithSharedEnding;

function foldSearchText(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
}

function containsNeedle(searched: SearchedText, needle: string): boolean {
  if (typeof searched === 'string') return foldSearchText(searched).includes(needle);
  const text = foldSearchText(searched.text);
  const start = text.indexOf(needle);
  return start >= 0 && start < text.length - searched.sharedEnding.length;
}

export function searchCatalog<T>(
  items: readonly T[],
  query: string,
  haystackOf: (item: T) => readonly SearchedText[],
): readonly T[] {
  const needle = foldSearchText(query.trim());
  if (!needle) return items;
  return items.filter((item) => haystackOf(item).some((searched) => containsNeedle(searched, needle)));
}
