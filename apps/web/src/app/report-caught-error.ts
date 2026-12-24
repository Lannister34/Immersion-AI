interface CaughtErrorInfo {
  componentStack?: string | undefined;
}

export function reportCaughtError(error: unknown, { componentStack }: CaughtErrorInfo): void {
  console.error('An error boundary caught an error:', error, componentStack);
}
