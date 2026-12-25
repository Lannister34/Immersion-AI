interface DragLeave {
  readonly currentTarget: Node;
  readonly relatedTarget: EventTarget | null;
}

export function dragLeavesZone({ currentTarget, relatedTarget }: DragLeave): boolean {
  return !(relatedTarget instanceof Node && currentTarget.contains(relatedTarget));
}
