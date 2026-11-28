import type { FromWorker, ReplayReport, ToWorker } from '@formicarium/protocol';
import type { WorkerLike } from './sim-client.ts';

/** Send `log` to a fresh worker and resolve with its replay report (no `init` needed). */
export function replayInWorker(worker: WorkerLike, log: ArrayBuffer): Promise<ReplayReport> {
  return new Promise((resolve, reject) => {
    worker.onerror = (e): void => reject(new Error(e.message ?? 'worker error'));
    worker.onmessage = (event: { data: FromWorker }): void => {
      if (event.data.type === 'replayResult') resolve(event.data.result);
      else if (event.data.type === 'error') {
        reject(new Error(`${event.data.code}: ${event.data.message}`));
      }
    };
    const message: ToWorker = { type: 'replay', log };
    worker.postMessage(message, [log]);
  });
}
