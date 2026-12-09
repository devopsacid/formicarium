/**
 * Entity column layout the sim implements and hashes (ADR-006 section 11.1). Layout 3 (lane
 * M2-K) adds the `nest` column and hashes `contactTick`; `size` is in 0.1 mm. It equals the
 * protocol's `ENTITY_LAYOUT_VERSION` (3 since MS-P0). This constant is the hash header word and
 * the value written to and checked against the input log header.
 */
export const SIM_ENTITY_LAYOUT_VERSION = 3;
