import type { Clock } from '../platform/clock/clock.js';
import type { LogPort } from '../platform/logging/log-port.js';
import { reclaimStaleTempFiles } from '../platform/storage/stale-temp-files.js';

export const STALE_TEMP_FILE_AGE_MS = 10 * 60_000;

export interface StartupMaintenanceDependencies {
  readonly dataRoot: string;
  readonly clock: Clock;
  readonly logger: LogPort;
}

export async function runStartupMaintenance({
  dataRoot,
  clock,
  logger,
}: StartupMaintenanceDependencies): Promise<void> {
  try {
    const olderThan = new Date(clock.now().getTime() - STALE_TEMP_FILE_AGE_MS);
    const { removed, failed } = await reclaimStaleTempFiles(dataRoot, { olderThan, logger });

    if (removed > 0 || failed > 0) {
      logger.info({ removed, failed }, 'Swept the data root for temporary files left by interrupted writes');
    }
  } catch (error) {
    logger.warn({ err: error }, 'Startup maintenance failed; the API starts anyway');
  }
}
