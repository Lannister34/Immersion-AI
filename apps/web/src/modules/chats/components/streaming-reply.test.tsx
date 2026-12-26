import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import { StreamingReply } from './streaming-reply';

const JOB_ID = 'job-1';
const STREAMED = { jobId: JOB_ID, reasoning: '', reply: 'Свет маяка погас' };

async function renderReply(isStreamLost: boolean): Promise<void> {
  await renderWithProviders(
    <StreamingReply
      avatarUrl={null}
      formatting={DEFAULT_MESSAGE_FORMATTING}
      isStreamLost={isStreamLost}
      jobId={JOB_ID}
      showReasoning
      source={{ read: () => STREAMED, subscribe: () => () => undefined }}
      startedAt={null}
      who="Смотритель"
    />,
  );
}

describe('StreamingReply', () => {
  it('keeps the text it has and says the reply will come later when the stream is lost', async () => {
    await renderReply(true);

    expect(screen.getByText('Свет маяка погас')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Связь с потоком ответа потеряна — ответ появится после завершения.',
    );
  });

  it('says nothing about the stream while it is connected', async () => {
    await renderReply(false);

    expect(screen.getByText('Свет маяка погас')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
