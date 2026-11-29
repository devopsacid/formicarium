import { packSave } from '../worker/save-host.ts';
import { StubBackend } from '../worker/stub-backend.ts';

/** A real `.fmsave` of a stub run at `ticks` (tests only). */
export async function makeSave(
  ticks = 10,
  options: { scenario?: string; seed?: number; compress?: boolean } = {},
): Promise<ArrayBuffer> {
  const b = new StubBackend();
  b.init({
    seed: options.seed ?? 3,
    scenario: options.scenario ?? 'stub:50',
    data: new ArrayBuffer(0),
    capacity: 256,
  });
  for (let i = 0; i < ticks; i++) b.step();
  const bytes = await packSave(
    b.saveState(),
    options.compress === undefined ? {} : { compress: options.compress },
  );
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
