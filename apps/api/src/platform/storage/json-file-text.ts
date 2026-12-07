export function jsonFileText(payload: unknown): string {
  return `${JSON.stringify(payload, null, 2)}\n`;
}
