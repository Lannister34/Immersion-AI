export function withoutUrlLogin(url: string): string {
  const shown = new URL(url);
  shown.username = '';
  shown.password = '';

  return shown.href;
}
