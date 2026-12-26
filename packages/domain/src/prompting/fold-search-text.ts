export function foldSearchText(text: string): string {
  return text.normalize('NFC').toLowerCase().replaceAll('ё', 'е');
}
