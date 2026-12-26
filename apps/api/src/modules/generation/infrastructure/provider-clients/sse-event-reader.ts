export interface ServerSentEvent {
  readonly event: string | null;
  readonly data: string;
  readonly fields: ReadonlyMap<string, string>;
}

interface PendingEvent {
  event: string | null;
  dataLines: string[];
  fields: Map<string, string>;
}

const IGNORED_FIELDS: ReadonlySet<string> = new Set(['id', 'retry']);

function emptyPendingEvent(): PendingEvent {
  return { event: null, dataLines: [], fields: new Map() };
}

function hasContent(pending: PendingEvent): boolean {
  return pending.dataLines.length > 0 || pending.fields.size > 0;
}

function toServerSentEvent(pending: PendingEvent): ServerSentEvent {
  return { event: pending.event, data: pending.dataLines.join('\n'), fields: pending.fields };
}

function addField(pending: PendingEvent, line: string): void {
  const colon = line.indexOf(':');
  const name = colon === -1 ? line : line.slice(0, colon);
  const rawValue = colon === -1 ? '' : line.slice(colon + 1);
  const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

  if (name === 'data') {
    pending.dataLines.push(value);
    return;
  }

  if (name === 'event') {
    pending.event = value;
    return;
  }

  if (!IGNORED_FIELDS.has(name)) {
    pending.fields.set(name, value);
  }
}

function findLineEnd(text: string, from: number): number {
  for (let index = from; index < text.length; index += 1) {
    const char = text[index];

    if (char === '\n' || char === '\r') {
      return index;
    }
  }

  return -1;
}

function createLineSplitter(): { push(text: string): string[]; end(): string[] } {
  let pending = '';
  let skipLeadingLineFeed = false;

  function take(text: string): string[] {
    let input = text;

    if (skipLeadingLineFeed && input.length > 0) {
      skipLeadingLineFeed = false;

      if (input.startsWith('\n')) {
        input = input.slice(1);
      }
    }

    const buffer = pending + input;
    const lines: string[] = [];
    let start = 0;

    for (;;) {
      const end = findLineEnd(buffer, start);

      if (end === -1) {
        break;
      }

      lines.push(buffer.slice(start, end));

      if (buffer[end] === '\r') {
        if (end + 1 === buffer.length) {
          skipLeadingLineFeed = true;
          start = end + 1;
          break;
        }

        start = buffer[end + 1] === '\n' ? end + 2 : end + 1;
      } else {
        start = end + 1;
      }
    }

    pending = buffer.slice(start);

    return lines;
  }

  return {
    push: take,
    end() {
      const rest = pending;
      pending = '';

      return rest.length > 0 ? [rest] : [];
    },
  };
}

export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
  onChunk?: () => void,
): AsyncGenerator<ServerSentEvent, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const lines = createLineSplitter();
  let pending = emptyPendingEvent();
  let readToEnd = false;

  function* dispatch(newLines: readonly string[]): Generator<ServerSentEvent> {
    for (const line of newLines) {
      if (line === '') {
        if (hasContent(pending)) {
          yield toServerSentEvent(pending);
        }

        pending = emptyPendingEvent();
        continue;
      }

      if (!line.startsWith(':')) {
        addField(pending, line);
      }
    }
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        readToEnd = true;
        break;
      }

      onChunk?.();
      yield* dispatch(lines.push(decoder.decode(value, { stream: true })));
    }

    yield* dispatch(lines.push(decoder.decode()));
    yield* dispatch(lines.end());

    if (hasContent(pending)) {
      yield toServerSentEvent(pending);
    }
  } finally {
    if (!readToEnd) {
      await reader.cancel().catch(() => undefined);
    }

    reader.releaseLock();
  }
}
