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
    <section className="card card--clipped">
      <div className="between server-logs__head">
        <button
          className="row gap-8 server-logs__toggle"
          onClick={() => setExpanded((current) => !current)}
          type="button"
        >
          {expanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
          <h2 className="heading">Логи сервера</h2>
          {expanded ? <span className="note mono">{pluralRu(lineCount, ['строка', 'строки', 'строк'])}</span> : null}
        </button>
        {expanded ? (
          <div className="row gap-8">
            {copyFeedback.label ? <span className="note">{copyFeedback.label}</span> : null}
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
        <pre className="mono server-logs__output" ref={logsScroll.containerRef}>
          <span ref={logsScroll.contentRef} className="server-logs__text">
            {logsBody}
          </span>
        </pre>
      ) : null}
    </section>
  );
}
