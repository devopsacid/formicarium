import { describe, expect, it } from 'vitest';
import { createFrameLoop } from './frame-loop.ts';

function rig(renderThrows: (n: number) => boolean) {
  const calls = { acquire: 0, release: 0, render: 0, after: 0, errors: [] as unknown[] };
  let held = 0;
  let pending: ((t: number) => void) | null = null;
  const loop = createFrameLoop<{ id: number }>({
    acquire: () => {
      calls.acquire++;
      held++;
      return { id: calls.acquire };
    },
    render: () => {
      calls.render++;
      if (renderThrows(calls.render)) throw new Error(`frame ${calls.render} failed`);
    },
    release: () => {
      calls.release++;
      held--;
    },
    after: () => calls.after++,
    onError: (e) => calls.errors.push(e),
    schedule: (cb) => {
      pending = cb;
    },
  });
  return {
    calls,
    held: () => held,
    start: () => loop.start(),
    frame: () => {
      const cb = pending;
      if (cb === null) throw new Error('rAF chain ended');
      pending = null;
      cb(0);
    },
    scheduled: () => pending !== null,
  };
}

describe('createFrameLoop', () => {
  it('acquires, renders, releases and schedules the next frame', () => {
    const r = rig(() => false);
    r.start();
    for (let i = 0; i < 3; i++) r.frame();
    expect(r.calls).toMatchObject({ acquire: 3, render: 3, release: 3, after: 3, errors: [] });
  });

  it('releases the held slot and keeps the rAF chain alive when a frame throws', () => {
    const r = rig((n) => n <= 2);
    r.start();
    r.frame();
    expect(r.held()).toBe(0);
    expect(r.scheduled()).toBe(true);
    r.frame();
    r.frame(); // a good frame after two bad ones
    expect(r.calls).toMatchObject({ render: 3, release: 3, after: 1 });
    expect(r.held()).toBe(0);
  });

  it('reports only the first error', () => {
    const r = rig(() => true);
    r.start();
    for (let i = 0; i < 5; i++) r.frame();
    expect(r.calls.errors).toHaveLength(1);
    expect((r.calls.errors[0] as Error).message).toBe('frame 1 failed');
    expect(r.scheduled()).toBe(true);
  });

  it('does not release when there was no frame to acquire', () => {
    let released = 0;
    let next: ((t: number) => void) | null = null;
    createFrameLoop<number>({
      acquire: () => null,
      render: () => undefined,
      release: () => released++,
      onError: () => undefined,
      schedule: (cb) => {
        next = cb;
      },
    }).start();
    (next as unknown as (t: number) => void)(0);
    expect(released).toBe(0);
  });
});
