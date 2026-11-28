import type { SimBackend } from './backend.ts';
import { StubBackend } from './stub-backend.ts';
import { STUB_V2_SCENARIO, STUB_V3_SCENARIO, StubV2Backend } from './stub-v2-backend.ts';

/** Backend for a `stub:` scenario: `stub:v2` and `stub:v3` speak protocol 4 (fixture colonies of layout 2 and 3), `stub:N` is N random dots. */
export function createStubBackend(scenario: string): SimBackend {
  if (scenario === STUB_V2_SCENARIO) return new StubV2Backend(2);
  if (scenario === STUB_V3_SCENARIO) return new StubV2Backend(3);
  return new StubBackend();
}
