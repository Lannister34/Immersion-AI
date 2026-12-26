import type { MessageFormatting } from '@immersion/contracts/settings';
import { useEffect, useState } from 'react';

import { Avatar } from '../../../shared/ui/avatar';
import { type StreamedReplySource, useStreamedReply } from '../../generation';
import { renderMessageContent } from '../view-models/message-content';
import { ReasoningBlock } from './reasoning-block';

export interface StreamingReplyProps {
  avatarUrl: string | null;
  formatting: MessageFormatting;
  isStreamLost: boolean;
  jobId: string;
  showReasoning: boolean;
  source: StreamedReplySource;
  startedAt: string | null;
  who: string;
}

function formatElapsed(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} с`;
  }

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function StreamingReply({
  avatarUrl,
  formatting,
  isStreamLost,
  jobId,
  showReasoning,
  source,
  startedAt,
  who,
}: StreamingReplyProps) {
  const { reasoning, reply } = useStreamedReply(source, jobId);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const startedAtMs = startedAt ? new Date(startedAt).getTime() : Date.now();
    const tick = () => setElapsedSeconds(Math.max(0, Math.round((Date.now() - startedAtMs) / 1000)));

    tick();
    const timer = setInterval(tick, 1000);

    return () => clearInterval(timer);
  }, [startedAt]);

  return (
    <div className="bubble-row bubble-row--streaming">
      <Avatar name={who} size={36} url={avatarUrl} />
      <div className="bubble-row__stream">
        <div className="muted row gap-6 bubble-row__typing">
          <span className="dot dot--typing" />
          <span>{who} печатает…</span>
          <span className="mono tnum">{formatElapsed(elapsedSeconds)}</span>
        </div>
        {showReasoning && reasoning.length > 0 ? <ReasoningBlock defaultOpen text={reasoning} /> : null}
        {reply.length > 0 ? <div className="bubble">{renderMessageContent(reply, formatting)}</div> : null}
        {isStreamLost ? (
          <p className="muted bubble-row__stream-lost" role="status">
            Связь с потоком ответа потеряна — ответ появится после завершения.
          </p>
        ) : null}
      </div>
    </div>
  );
}
