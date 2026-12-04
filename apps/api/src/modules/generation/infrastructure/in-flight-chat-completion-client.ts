import type {
  ChatCompletionClient,
  ChatCompletionRequest,
  ChatCompletionResponse,
} from '../application/chat-completion-client.js';
import type { ForegroundCompletionListener } from '../application/foreground-completion-listener.js';

export class InFlightChatCompletionClient implements ChatCompletionClient {
  private inFlight = 0;
  private readonly listeners = new Set<ForegroundCompletionListener>();

  constructor(private readonly inner: ChatCompletionClient) {}

  hasInFlightCompletion(): boolean {
    return this.inFlight > 0;
  }

  subscribe(listener: ForegroundCompletionListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  async completeChat(request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    this.inFlight += 1;

    try {
      if (this.inFlight === 1) {
        for (const listener of this.listeners) listener.foregroundStarted();
      }
      return await this.inner.completeChat(request);
    } finally {
      this.inFlight -= 1;
      if (this.inFlight === 0) {
        for (const listener of this.listeners) listener.foregroundEnded();
      }
    }
  }
}
