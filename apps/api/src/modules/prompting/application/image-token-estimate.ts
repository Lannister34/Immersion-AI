const APPROXIMATE_TOKENS_PER_IMAGE = 1024;

export function estimateImageTokens(imageCount: number): number {
  return imageCount * APPROXIMATE_TOKENS_PER_IMAGE;
}
