import { ProviderApiKeyTextSchema } from '@immersion/contracts/providers';

export function readUsableApiKey(storedKey: string | null | undefined): string | null {
  if (storedKey === undefined || storedKey === null) return null;

  const parsed = ProviderApiKeyTextSchema.safeParse(storedKey);

  return parsed.success && parsed.data.length > 0 ? parsed.data : null;
}
