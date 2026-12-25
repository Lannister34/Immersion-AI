const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const russianConsole = new TextDecoder('ibm866');

export function decodeDiagnosticOutput(bytes: Uint8Array): string {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return russianConsole.decode(bytes);
  }
}
