export interface SharedOperations<K, T> {
  join(key: K, start: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal | undefined): Promise<T>;
}

interface RunningOperation<T> {
  readonly controller: AbortController;
  readonly outcome: Promise<T>;
  waiting: number;
}

function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abandon = () => reject(signal.reason);

    signal.addEventListener('abort', abandon, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abandon));
  });
}

export function createSharedOperations<K, T>(): SharedOperations<K, T> {
  const running = new Map<K, RunningOperation<T>>();

  function forget(key: K, controller: AbortController): boolean {
    return running.get(key)?.controller === controller && running.delete(key);
  }

  function begin(key: K, start: (signal: AbortSignal) => Promise<T>): RunningOperation<T> {
    const controller = new AbortController();
    const operation: RunningOperation<T> = {
      controller,
      outcome: start(controller.signal).finally(() => forget(key, controller)),
      waiting: 0,
    };
    running.set(key, operation);

    return operation;
  }

  return {
    async join(key, start, signal) {
      signal?.throwIfAborted();
      const operation = running.get(key) ?? begin(key, start);
      operation.waiting += 1;

      try {
        return await (signal ? untilAborted(operation.outcome, signal) : operation.outcome);
      } finally {
        operation.waiting -= 1;
        if (operation.waiting === 0 && forget(key, operation.controller)) {
          operation.controller.abort();
        }
      }
    },
  };
}
