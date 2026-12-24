type MessageListener = (message: MessageEvent) => void;

export class FakeEventSource {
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
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }

  fail(): void {
    this.onerror?.();
  }
}
