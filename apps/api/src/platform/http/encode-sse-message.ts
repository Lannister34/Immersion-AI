export interface SseMessage {
  readonly event?: string;
  readonly data: string;
}

export function encodeSseMessage({ data, event }: SseMessage): string {
  const eventLine = event === undefined ? '' : `event: ${event}\n`;
  const dataLines = data
    .split(/\r\n|\r|\n/)
    .map((line) => `data: ${line}\n`)
    .join('');

  return `${eventLine}${dataLines}\n`;
}
