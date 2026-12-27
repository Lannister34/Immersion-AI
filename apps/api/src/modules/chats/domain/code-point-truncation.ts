export function truncateToCodePoints(text: string, maxCodePoints: number): string {
  let kept = '';
  let count = 0;

  for (const character of text) {
    if (count === maxCodePoints) {
      break;
    }
    kept += character;
    count += 1;
  }

  return kept;
}
