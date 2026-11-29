import type { SimBackend } from './backend.ts';
import { StubBackend } from './stub-backend.ts';
import {
  STUB_V4_ENDED_SCENARIO,
  STUB_V4_FOUNDING_SCENARIO,
  STUB_V2_SCENARIO,
  STUB_V3_SCENARIO,
  STUB_V4_SCENARIO,
  StubV2Backend,
} from './stub-v2-backend.ts';

/**
 * Backend for a `stub:` scenario: `stub:v2`, `stub:v3` and `stub:v4` speak protocol 5 (fixture
 * colonies of layout 2, 3 and 4; `stub:v4` also serves the soil-v1 fixtures), `stub:N` is N random
 * dots.
 */
export function createStubBackend(scenario: string): SimBackend {
  if (scenario === STUB_V2_SCENARIO) return new StubV2Backend(2);
  if (scenario === STUB_V3_SCENARIO) return new StubV2Backend(3);
  if (scenario === STUB_V4_SCENARIO) return new StubV2Backend(4);
  if (scenario === STUB_V4_FOUNDING_SCENARIO) return new StubV2Backend(4, 'founding');
  if (scenario === STUB_V4_ENDED_SCENARIO) return new StubV2Backend(4, 'ended');
  return new StubBackend();
}
