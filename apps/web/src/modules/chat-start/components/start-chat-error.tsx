export interface StartChatErrorProps {
  message: string | null;
}

export function StartChatError({ message }: StartChatErrorProps) {
  if (message === null) {
    return null;
  }

  return (
    <div className="error-line error-line--unbroken mt-4" role="alert">
      {message}
    </div>
  );
}
