import type { SimBackend } from './backend.ts';
import { StubBackend } from './stub-backend.ts';
import { STUB_V2_SCENARIO, StubV2Backend } from './stub-v2-backend.ts';

/** Backend for a `stub:` scenario: `stub:v2` speaks protocol v3, `stub:N` is N random dots. */
export function createStubBackend(scenario: string): SimBackend {
  return scenario === STUB_V2_SCENARIO ? new StubV2Backend() : new StubBackend();
}
