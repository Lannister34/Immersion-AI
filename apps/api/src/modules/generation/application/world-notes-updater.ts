import type { WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';

export type WorldNotesUpdateOutcome = 'done' | 'missing' | 'retry';

export interface WorldNotesUpdateRequest {
  readonly force: boolean;
  readonly signal: AbortSignal;
  onProgress(): void;
}

export type WorldNotesUpdateRun = (
  chatId: string,
  request: WorldNotesUpdateRequest,
) => Promise<WorldNotesUpdateOutcome>;

export type WorldNotesFailureClassifier = (error: unknown) => string | null;

export interface WorldNotesScheduleOptions {
  readonly force?: boolean;
}

export interface WorldNotesUpdater {
  getStatus(chatId: string): WorldNotesUpdateStatusDto;
  scheduleUpdate(chatId: string, options?: WorldNotesScheduleOptions): void;
}

export type WorldNotesUpdateStatusListener = (status: WorldNotesUpdateStatusDto) => void;

export interface WorldNotesUpdateStatusFeed {
  getStatus(chatId: string): WorldNotesUpdateStatusDto;
  subscribe(listener: WorldNotesUpdateStatusListener): () => void;
}
