/// <reference lib="webworker" />
import type { ToWorker } from '@formicarium/protocol';
import type { SimBackend } from './worker/backend.ts';
import { SimHost } from './worker/sim-host.ts';
import { SimBackendReal } from './worker/real-backend.ts';
import { saveScenarioId } from './worker/save-host.ts';
import { STUBS_ENABLED } from './stubs-enabled.ts';

type StubFactory = (scenario: string) => SimBackend;

// Sim worker entry (ADR-004 section 1). The real kernel is the default. `stub:N` scenarios
// (bridge tests, the stub frame-time check) load the stub backend by dynamic import, and only
// in dev and e2e builds: STUBS_ENABLED is false in the production build, so the import and the
// stub's code are not part of it.
let stubFactory: StubFactory | null = null;
const host = new SimHost(
  {
    post: (message, transfer) => self.postMessage(message, transfer ?? []),
    now: () => performance.now(),
  },
  (scenario) => {
    if (!scenario.startsWith('stub:')) return new SimBackendReal();
    if (stubFactory === null) throw new Error(`unknown scenario ${scenario}`);
    return stubFactory(scenario);
  },
);

/** Messages that arrived while the stub module was loading (the init and what follows it). */
let waiting: ToWorker[] | null = null;

self.onmessage = (event: MessageEvent<ToWorker>): void => {
  const message = event.data;
  if (waiting !== null) {
    waiting.push(message);
    return;
  }
  // a save names its scenario in its header, so a saved stub run needs the stub module too
  const scenario =
    message.type === 'init'
      ? message.load === undefined
        ? message.scenario
        : (saveScenarioId(message.load) ?? '')
      : '';
  if (STUBS_ENABLED && message.type === 'init' && scenario.startsWith('stub:')) {
    waiting = [message];
    void import('./worker/stub-factory.ts')
      .then((m) => {
        stubFactory = m.createStubBackend;
      })
      .finally(() => {
        const queued = waiting ?? [];
        waiting = null;
        for (const m of queued) host.handle(m);
      });
    return;
  }
  host.handle(message);
};
// ~8 ms iterations (ADR-004 section 4); browsers may clamp the interval, pacing uses wall time.
setInterval(() => host.loop(), 8);
