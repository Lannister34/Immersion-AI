import type { RuntimeProcessRecord, RuntimeProcessRecordStore } from '../modules/runtime/index.js';

export class InMemoryProcessRecord implements RuntimeProcessRecordStore {
  private stored: RuntimeProcessRecord | null = null;
  private nextWriteFailure: Error | null = null;

  failNextWrite(message: string): void {
    this.nextWriteFailure = new Error(message);
  }

  leave(record: RuntimeProcessRecord): void {
    this.stored = record;
  }

  read(): RuntimeProcessRecord | null {
    return this.stored;
  }

  async write(record: RuntimeProcessRecord): Promise<void> {
    const failure = this.nextWriteFailure;
    this.nextWriteFailure = null;

    if (failure !== null) {
      throw failure;
    }

    this.stored = record;
  }

  async remove(): Promise<void> {
    this.stored = null;
  }
}
