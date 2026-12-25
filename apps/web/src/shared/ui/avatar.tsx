import { useState } from 'react';

import { apiClient } from '../api/app-api-client';
import { avatarColor, avatarInitial } from '../lib/avatar';

type AvatarCircleSize = 26 | 32 | 36;

export type AvatarSize = AvatarCircleSize | 'card' | 'row';

export interface AvatarProps {
  name: string;
  size: AvatarSize;
  url: string | null;
}

export function Avatar({ name, size, url }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shownUrl = url === failedUrl ? null : url;
  const isCircle = typeof size === 'number';
  const isColored = !isCircle || !shownUrl;

  return (
    <span
      className={`avatar avatar--picture avatar--${size}`}
      style={isColored ? { background: avatarColor(name) } : undefined}
      title={isCircle ? name : undefined}
    >
      {shownUrl ? (
        <img
          alt=""
          className="avatar__image"
          draggable={isCircle}
          onError={() => setFailedUrl(shownUrl)}
          src={apiClient.url(shownUrl)}
        />
      ) : (
        avatarInitial(name)
      )}
    </span>
  );
}
