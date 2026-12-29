import { expect, it, vi } from 'vitest';
import { FakeWorker } from '../test/clock.ts';
import { startTicker } from './ticker.ts';

it('ticks until it is stopped', () => {
  const tick = vi.fn();
  const stop = startTicker(tick);
  FakeWorker.running.forEach((w) => w.onmessage!());
  expect(tick).toHaveBeenCalledOnce();
  stop();
  expect(FakeWorker.running.size).toBe(0);
});
