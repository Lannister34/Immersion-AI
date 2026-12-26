import type { RuntimeServerStatus } from '@immersion/contracts/runtime';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { pollingInterval } from '../../../shared/api/poll-backoff';
import { useCopyFeedback } from '../../../shared/hooks/use-copy-feedback';
import { useStickToBottom } from '../../../shared/hooks/use-stick-to-bottom';
import { pluralRu } from '../../../shared/lib/plural';
import { ChevronDownIcon, ChevronRightIcon, CopyIcon } from '../../../shared/ui/icons';
import { runtimeLogsQueryOptions } from '../queries/runtime-logs-query';

const pollRuntimeLogs = pollingInterval(2_000);

const LOGS_BOTTOM_THRESHOLD_PX = 40;

interface ServerLogsCardProps {
  pid: number | null;
  status: RuntimeServerStatus;
}

export function ServerLogsCard({ pid, status }: ServerLogsCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [lastStatus, setLastStatus] = useState<RuntimeServerStatus>(status);
  const [launchPid, setLaunchPid] = useState(pid);
  const copyFeedback = useCopyFeedback();
  const logsScroll = useStickToBottom(LOGS_BOTTOM_THRESHOLD_PX);

  if (status !== lastStatus) {
    setLastStatus(status);
    if (status === 'error') {
      setExpanded(true);
    }
  }

  if (pid !== null && pid !== launchPid) {
    setLaunchPid(pid);
  }

  const logsQuery = useQuery({
    ...runtimeLogsQueryOptions(launchPid),
    enabled: expanded,
    refetchInterval: expanded ? pollRuntimeLogs : false,
  });

  const lines = logsQuery.data?.lines ?? [];
  const lineCount = lines.length;

  let logsBody: string;
  if (logsQuery.isError) {
    const problem = getApiErrorMessage(logsQuery.error, 'Не удалось загрузить логи сервера.');
    logsBody = lineCount > 0 ? [...lines, '', problem].join('\n') : problem;
  } else if (lineCount > 0) {
    logsBody = lines.join('\n');
  } else if (logsQuery.isPending) {
    logsBody = 'Загрузка логов…';
  } else {
    logsBody =
      status === 'running'
        ? 'Логи пусты: вывод этой модели не сохранился. Перезапустите модель, чтобы увидеть вывод.'
        : 'Логи пусты. Запустите модель, чтобы увидеть вывод llama-server.';
  }

  return (
    <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div className="between" style={{ padding: '12px 14px' }}>
        <button
          className="row gap-8 server-logs__toggle"
          onClick={() => setExpanded((current) => !current)}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            color: 'inherit',
            font: 'inherit',
          }}
          type="button"
        >
          {expanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
          <h2 style={{ margin: 0, fontSize: 'var(--fz-md)', fontWeight: 600 }}>Логи сервера</h2>
          {expanded ? (
            <span className="muted mono" style={{ fontSize: 'var(--fz-xs)' }}>
              {pluralRu(lineCount, ['строка', 'строки', 'строк'])}
            </span>
          ) : null}
        </button>
        {expanded ? (
          <div className="row gap-8" style={{ alignItems: 'center' }}>
            {copyFeedback.label ? (
              <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
                {copyFeedback.label}
              </span>
            ) : null}
            <button
              className="btn btn--xs btn--ghost-bordered"
              disabled={lineCount === 0}
              onClick={() => void copyFeedback.copy(lines.join('\n'))}
              type="button"
            >
              <CopyIcon size={12} /> Скопировать
            </button>
          </div>
        ) : null}
      </div>
      {expanded ? (
        <pre
          className="mono"
          ref={logsScroll.containerRef}
          style={{
            margin: 0,
            padding: '12px 14px',
            borderTop: '1px solid var(--hairline)',
            background: 'var(--bg)',
            color: 'var(--text-1)',
            fontSize: 'var(--fz-xs)',
            lineHeight: 1.5,
            maxHeight: 320,
            overflowY: 'auto',
            overflowX: 'auto',
            whiteSpace: 'pre',
          }}
        >
          <span ref={logsScroll.contentRef} style={{ display: 'block' }}>
            {logsBody}
          </span>
        </pre>
      ) : null}
    </section>
  );
}
