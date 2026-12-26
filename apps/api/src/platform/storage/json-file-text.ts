export const JSON_FILE_INDENT = 2;

export function jsonFileText(payload: unknown): string {
  return `${JSON.stringify(payload, null, JSON_FILE_INDENT)}\n`;
}
