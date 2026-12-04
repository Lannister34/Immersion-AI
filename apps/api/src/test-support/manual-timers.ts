import type { UpdaterTimers } from '../modules/generation/index.js';

export interface ManualTimers extends UpdaterTimers {
  fire(delayMs: number): number;
}

interface HeldTimer {
  readonly callback: () => void;
  readonly delayMs: number;
}

export function createManualTimers(): ManualTimers {
  const held = new Set<HeldTimer>();
  const immediate = new Map<object, ReturnType<typeof setImmediate>>();

  return {
    setTimeout(callback, delayMs) {
      if (delayMs <= 0) {
        const handle = {};
        immediate.set(
          handle,
          setImmediate(() => {
            immediate.delete(handle);
            callback();
          }),
        );
        return handle;
      }
      const timer: HeldTimer = { callback, delayMs };
      held.add(timer);
      return timer;
    },
    clearTimeout(handle) {
      if (typeof handle !== 'object' || handle === null) return;
      const pending = immediate.get(handle);
      if (pending !== undefined) {
        clearImmediate(pending);
        immediate.delete(handle);
      }
      for (const timer of held) {
        if (timer === handle) held.delete(timer);
      }
    },
    fire(delayMs) {
      const due = [...held].filter((timer) => timer.delayMs === delayMs);
      for (const timer of due) {
        held.delete(timer);
        timer.callback();
      }
      return due.length;
    },
  };
}
