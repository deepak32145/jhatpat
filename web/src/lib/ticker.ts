/**
 * Calls back about 25 times a second, also while the tab is hidden: browsers slow down the timers of hidden pages
 * to as little as one call a minute, but not those of workers. Returns a function that stops it.
 */
export function startTicker(onTick: () => void): () => void {
  const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 40)'], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = onTick;
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}
