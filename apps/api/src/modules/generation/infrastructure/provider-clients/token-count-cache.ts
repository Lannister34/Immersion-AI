export class TokenCountCache {
  private readonly counts = new Map<string, number>();

  constructor(private readonly capacity: number) {}

  get(key: string): number | undefined {
    const count = this.counts.get(key);

    if (count !== undefined) {
      this.counts.delete(key);
      this.counts.set(key, count);
    }

    return count;
  }

  set(key: string, count: number): void {
    this.counts.delete(key);
    this.counts.set(key, count);

    if (this.counts.size > this.capacity) {
      const [leastRecentlyUsed] = this.counts.keys();

      if (leastRecentlyUsed !== undefined) {
        this.counts.delete(leastRecentlyUsed);
      }
    }
  }
}
