export interface ProviderKeyDraft {
  clearApiKey: boolean;
  newApiKey: string;
}

export function toProviderKeyChange({ clearApiKey, newApiKey }: ProviderKeyDraft): { apiKey?: string } {
  const typedKey = newApiKey.trim();

  if (typedKey.length > 0) return { apiKey: typedKey };
  if (clearApiKey) return { apiKey: '' };
  return {};
}
