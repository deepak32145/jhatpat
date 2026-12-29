import { act } from '@testing-library/react';

let ahead = 0;
const real = performance.now.bind(performance);
performance.now = () => real() + ahead;

/** Stands in for the worker that drives the scooter. It ticks only when a test says so. */
export class FakeWorker {
  static running = new Set<FakeWorker>();
  onmessage: (() => void) | null = null;
  constructor() {
    FakeWorker.running.add(this);
  }
  terminate() {
    FakeWorker.running.delete(this);
  }
}

/** Lets time pass for the scooter, without waiting for it. */
export async function rideFor(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    ahead += 1000;
    await act(async () => FakeWorker.running.forEach((w) => w.onmessage?.()));
  }
}
