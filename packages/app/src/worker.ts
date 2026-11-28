/// <reference lib="webworker" />
import type { ToWorker } from '@formicarium/protocol';
import { SimHost } from './worker/sim-host.ts';
import { StubBackend } from './worker/stub-backend.ts';

// Sim worker entry (ADR-004 section 1). The backend factory is the single place where the
// stub is swapped for the real kernel.
const host = new SimHost(
  {
    post: (message, transfer) => self.postMessage(message, transfer ?? []),
    now: () => performance.now(),
  },
  () => new StubBackend(),
);

self.onmessage = (event: MessageEvent<ToWorker>): void => host.handle(event.data);
// ~8 ms iterations (ADR-004 section 4); browsers may clamp the interval, pacing uses wall time.
setInterval(() => host.loop(), 8);
