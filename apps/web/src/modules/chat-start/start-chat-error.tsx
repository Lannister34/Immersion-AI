export interface StartChatErrorProps {
  message: string | null;
}

export function StartChatError({ message }: StartChatErrorProps) {
  if (message === null) {
    return null;
  }

  return (
    <div
      role="alert"
      style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)', marginTop: 4, overflowWrap: 'anywhere' }}
    >
      {message}
    </div>
  );
}
