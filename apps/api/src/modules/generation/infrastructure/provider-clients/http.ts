export async function readProviderErrorText(response: Response): Promise<string> {
  try {
    const text = await response.text();

    return text ? `: ${text.slice(0, 500)}` : '';
  } catch {
    return '';
  }
}
