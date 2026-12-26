import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { getApiErrorMessage } from '../api/get-api-error-message';
import { findLibraryImportRefusal } from '../lib/library-import-refusal';
import { type ImportFile, readImportFile } from '../lib/read-import-file';

export interface LibraryImportOptions<Response> {
  failureMessage: string;
  onImported: (response: Response) => Promise<void>;
  sendImport: (command: ImportFile) => Promise<Response>;
}

export interface LibraryImport {
  errorMessage: string | null;
  importFile: (file: File) => void;
  isPending: boolean;
}

export function useLibraryImport<Response>({
  failureMessage,
  onImported,
  sendImport,
}: LibraryImportOptions<Response>): LibraryImport {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { isPending, mutate } = useMutation({
    mutationFn: async (file: File) => sendImport(await readImportFile(file)),
    onSuccess: onImported,
  });

  const importFile = (file: File) => {
    if (isPending) return;
    const refusal = findLibraryImportRefusal(file);
    setErrorMessage(refusal);
    if (refusal !== null) return;
    mutate(file, { onError: (error) => setErrorMessage(getApiErrorMessage(error, failureMessage)) });
  };

  return { errorMessage, importFile, isPending };
}
