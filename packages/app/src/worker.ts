/// <reference lib="webworker" />
import type { ToWorker } from '@formicarium/protocol';
import { SimHost } from './worker/sim-host.ts';
import { SimBackendReal } from './worker/real-backend.ts';
import { StubBackend } from './worker/stub-backend.ts';

// Sim worker entry (ADR-004 section 1). The real kernel is the default; `stub:N` scenarios
// select the stub (bridge tests and the stub frame-time check).
const host = new SimHost(
  {
    post: (message, transfer) => self.postMessage(message, transfer ?? []),
    now: () => performance.now(),
  },
  (scenario) => (scenario.startsWith('stub:') ? new StubBackend() : new SimBackendReal()),
);

self.onmessage = (event: MessageEvent<ToWorker>): void => host.handle(event.data);
// ~8 ms iterations (ADR-004 section 4); browsers may clamp the interval, pacing uses wall time.
setInterval(() => host.loop(), 8);
