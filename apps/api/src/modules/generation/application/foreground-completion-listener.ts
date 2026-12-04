export interface ForegroundCompletionListener {
  foregroundEnded(): void;
  foregroundStarted(): void;
}

export interface ForegroundCompletionSource {
  subscribe(listener: ForegroundCompletionListener): () => void;
}
