import type { WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';
import { onTestFinished } from 'vitest';

import type { WorldNotesUpdateStatusFeed } from '../modules/generation/index.js';

function isSettled(status: WorldNotesUpdateStatusDto): boolean {
  return status.state === 'idle' || status.state === 'failed';
}

export function waitForWorldNotesUpdate(
  updates: WorldNotesUpdateStatusFeed,
  chatId: string,
): Promise<WorldNotesUpdateStatusDto> {
  return new Promise<WorldNotesUpdateStatusDto>((resolve, reject) => {
    let settled = false;
    let unsubscribe: () => void = () => undefined;

    function finish(settle: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      unsubscribe();
      settle();
    }

    function readStatus(status: WorldNotesUpdateStatusDto): void {
      if (status.chatId === chatId && isSettled(status)) {
        finish(() => resolve(status));
      }
    }

    unsubscribe = updates.subscribe(readStatus);
    onTestFinished(() =>
      finish(() =>
        reject(new Error(`The test finished while waiting for the world notes update of chat ${chatId} to settle.`)),
      ),
    );
    readStatus(updates.getStatus(chatId));
  });
}
