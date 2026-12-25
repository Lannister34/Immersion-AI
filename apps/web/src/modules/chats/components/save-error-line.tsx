export interface SaveErrorLineProps {
  saveError: string | null;
}

export function SaveErrorLine({ saveError }: SaveErrorLineProps) {
  if (!saveError) {
    return null;
  }

  return <div className="error-line error-line--small">{saveError}</div>;
}
