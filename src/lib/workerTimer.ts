export const createWorkerTimer = (callback: () => void, intervalMs: number) => {
  if (typeof window === 'undefined') return { clear: () => {} };

  const blob = new Blob([`
    let timerId = null;
    self.onmessage = function(e) {
      if (e.data.command === 'start') {
        timerId = setInterval(() => self.postMessage('tick'), e.data.interval);
      } else if (e.data.command === 'stop') {
        if (timerId) clearInterval(timerId);
      }
    };
  `], { type: 'application/javascript' });

  const worker = new Worker(URL.createObjectURL(blob));
  worker.onmessage = () => callback();
  worker.postMessage({ command: 'start', interval: intervalMs });

  return {
    clear: () => {
      worker.postMessage({ command: 'stop' });
      worker.terminate();
    }
  };
};
