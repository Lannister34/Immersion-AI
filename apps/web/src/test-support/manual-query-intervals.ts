import { type ManagedTimerId, type TimeoutCallback, timeoutManager } from '@tanstack/react-query';

interface ManualQueryIntervals {
  fire: () => number;
  install: () => void;
}

function createManualQueryIntervals(): ManualQueryIntervals {
  const intervals = new Map<number, TimeoutCallback>();
  let nextId = 1;

  return {
    fire: () => {
      const callbacks = [...intervals.values()];
      for (const callback of callbacks) callback();
      return callbacks.length;
    },
    install: () => {
      timeoutManager.setTimeoutProvider({
        clearInterval: (id: ManagedTimerId | undefined) => {
          intervals.delete(Number(id));
        },
        clearTimeout: (id: ManagedTimerId | undefined) => clearTimeout(id as ReturnType<typeof setTimeout>),
        setInterval: (callback: TimeoutCallback) => {
          const id = nextId++;
          intervals.set(id, callback);
          return id;
        },
        setTimeout: (callback: TimeoutCallback, delay: number) => setTimeout(callback, delay),
      });
    },
  };
}

export const manualQueryIntervals = createManualQueryIntervals();
