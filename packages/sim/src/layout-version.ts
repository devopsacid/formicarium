/**
 * Entity column layout the sim implements and hashes. The protocol's `ENTITY_LAYOUT_VERSION` is 3
 * since MS-P0 (ADR-009 section 8.1: `nest` column, `size` in 0.1 mm, carried types 7 to 9), but
 * the sim still has layout 2 columns until lane S-A lands. This constant is the hash header word
 * and the value written to and checked against the input log header, so the contract bump does
 * not change the golden hash. S-A sets it to 3 together with the column change (and re-pins).
 */
export const SIM_ENTITY_LAYOUT_VERSION = 2;
