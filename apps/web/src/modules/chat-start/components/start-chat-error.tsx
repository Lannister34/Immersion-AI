export interface StartChatErrorProps {
  message: string | null;
}

export function StartChatError({ message }: StartChatErrorProps) {
  if (message === null) {
    return null;
  }

  return (
    <div className="error-line mt-4 start-chat-error" role="alert">
      {message}
    </div>
  );
}
