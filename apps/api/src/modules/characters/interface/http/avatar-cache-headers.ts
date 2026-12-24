export interface CacheableAvatar {
  readonly bytes: Buffer;
  readonly version: number;
}

export interface AvatarCacheHeaders {
  readonly 'Cache-Control': string;
  readonly ETag: string;
}

export function avatarCacheHeaders(
  { bytes, version }: CacheableAvatar,
  requestedVersion: string | undefined,
): AvatarCacheHeaders {
  return {
    'Cache-Control':
      requestedVersion === String(version) ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    ETag: `W/"${version}-${bytes.length}"`,
  };
}
