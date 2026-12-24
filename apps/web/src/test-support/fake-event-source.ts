type EventSourcePort = Pick<EventSource, 'addEventListener' | 'close' | 'onerror' | 'url'>;
type MessageListener = ((message: MessageEvent) => void) | EventListenerObject;

export class FakeEventSource implements EventSourcePort {
  isClosed = false;
  onerror: (() => void) | null = null;
  readonly url: string;
  private readonly listeners = new Map<string, MessageListener[]>();

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: string, listener: MessageListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.isClosed = true;
  }

  emit(type: string, data: object): void {
    this.emitText(type, JSON.stringify({ ...data, type }));
  }

  emitText(type: string, data: string): void {
    if (this.isClosed) {
      return;
    }
    const message = new MessageEvent(type, { data });
    for (const listener of this.listeners.get(type) ?? []) {
      if (typeof listener === 'function') {
        listener(message);
      } else {
        listener.handleEvent(message);
      }
    }
  }

  fail(): void {
    if (this.isClosed) {
      return;
    }
    this.onerror?.();
  }
}
