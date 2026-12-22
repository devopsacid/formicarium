import type { SimBackend } from './backend.ts';
import { StubBackend } from './stub-backend.ts';
import {
  STUB_PREDATORS_PAUSED_SCENARIO,
  STUB_PREDATORS_SCENARIO,
  StubPredatorsBackend,
} from './stub-predators-backend.ts';
import { STUB_WAR_SCENARIOS, StubWarBackend } from './stub-war-backend.ts';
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
 * colonies of layout 2, 3 and 4; `stub:v4` also serves the soil-v1 fixtures), `stub:war`, `stub:war-watch` and `stub:war-draw` are scripted two-colony wars (layout 5),
 * `stub:predators` is the v4 fixture colony with scripted predators (layout 6), `stub:N` is N random dots.
 */
export function createStubBackend(scenario: string): SimBackend {
  if (scenario === STUB_V2_SCENARIO) return new StubV2Backend(2);
  if (scenario === STUB_V3_SCENARIO) return new StubV2Backend(3);
  if (scenario === STUB_V4_SCENARIO) return new StubV2Backend(4);
  if (scenario === STUB_V4_FOUNDING_SCENARIO) return new StubV2Backend(4, 'founding');
  if (scenario === STUB_V4_ENDED_SCENARIO) return new StubV2Backend(4, 'ended');
  if (STUB_WAR_SCENARIOS.includes(scenario)) return new StubWarBackend();
  if (scenario === STUB_PREDATORS_SCENARIO) return new StubPredatorsBackend();
  if (scenario === STUB_PREDATORS_PAUSED_SCENARIO) return new StubPredatorsBackend(true);
  return new StubBackend();
}
