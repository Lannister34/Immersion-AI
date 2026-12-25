import type { DirectoryPicker } from '../modules/runtime/index.js';

export const refusingDirectoryPicker: DirectoryPicker = {
  pick: () =>
    Promise.reject(
      new Error('Unexpected directory pick in a test: hand createTestApi a directoryPicker override to answer it.'),
    ),
};
