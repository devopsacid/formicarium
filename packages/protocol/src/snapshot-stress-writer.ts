// Worker thread for snapshot-bridge.test.ts (run by Node's native type stripping).
import { parentPort, workerData } from 'node:worker_threads';
import { SharedSnapshotWriter } from './snapshot-bridge.ts';

const { sab, capacity, publishes } = workerData as {
  sab: SharedArrayBuffer;
  capacity: number;
  publishes: number;
};
const writer = new SharedSnapshotWriter(sab, capacity);
parentPort?.postMessage('ready');
// wait for the go signal
await new Promise<void>((resolve) => parentPort?.once('message', () => resolve()));
for (let tick = 1; tick <= publishes; tick++) {
  const v = writer.begin();
  v.header[0] = tick;
  v.header[1] = capacity;
  v.aggregates[0] = tick;
  for (let i = 0; i < capacity; i++) {
    v.posX[i] = tick;
    v.posY[i] = tick ^ i;
    v.heading[i] = tick & 0xffff;
  }
  writer.commit();
}
parentPort?.postMessage('done');
