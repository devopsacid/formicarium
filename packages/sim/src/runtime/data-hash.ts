/**
 * The per-run data hash (ADR-005 section 8): murmur3_32, seed 0, over the canonical JSON of what
 * the run loads. Adding a scenario never changes another scenario's hash.
 */
import { dataBytesFor, dataFilesFor, type DataFiles } from '@formicarium/data';
import { murmur3Bytes } from '../murmur.ts';

export function dataHashFor(
  scenarioId: string,
  files: DataFiles = dataFilesFor(scenarioId),
): number {
  return murmur3Bytes(dataBytesFor(scenarioId, files), 0);
}
