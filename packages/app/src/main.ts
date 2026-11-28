import { Hdr } from '@formicarium/protocol';
import { Renderer } from '@formicarium/render';
import { createHudStore, mountHud } from '@formicarium/ui';
import { SimClient, type WorkerLike } from './client/sim-client.ts';
import { STUB_WORLD_PU } from './worker/stub-backend.ts';
import './style.css';

const FPS_WINDOW_MS = 250;

async function boot(): Promise<void> {
  const store = createHudStore();
  const view = document.getElementById('view');
  const hud = document.getElementById('hud');
  if (!view || !hud) throw new Error('missing mount points');

  let client: SimClient | null = null;
  mountHud(hud, store, {
    onPause: (paused) => client?.setPaused(paused),
    onSpeed: (level) => client?.setSpeed(level),
  });

  try {
    const params = new URLSearchParams(location.search);
    const dots = Number(params.get('dots'));
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    client = await SimClient.create({
      worker: worker as unknown as WorkerLike,
      scenario: dots > 0 ? `stub:${Math.floor(dots)}` : 'stub:5000',
    });
    const renderer = await Renderer.create(view, { worldPu: STUB_WORLD_PU });
    const c = client;
    store.set({ bridge: c.mode });
    c.onStatus((s) =>
      store.set({ speed: s.speed, paused: s.paused, lagTicks: s.lagTicks, tickMs: s.tickMsAvg }),
    );
    c.onError((code, message) => store.set({ error: `${code}: ${message}` }));
    Object.assign(globalThis, { __formicarium: { client: c, renderer } });

    let frames = 0;
    let windowStart = performance.now();
    const loop = (now: number): void => {
      const frame = c.reader.acquire();
      renderer.render(frame, now);
      let tick = -1;
      let live = 0;
      if (frame !== null) {
        tick = frame.latest.header[Hdr.TICK] as number;
        live = frame.latest.header[Hdr.LIVE_COUNT] as number;
        c.reader.release();
      }
      frames++;
      if (now - windowStart >= FPS_WINDOW_MS) {
        const fps = (frames * 1000) / (now - windowStart);
        frames = 0;
        windowStart = now;
        store.set(tick >= 0 ? { fps, tick, entities: live } : { fps });
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } catch (error) {
    store.set({ error: error instanceof Error ? error.message : String(error) });
  }
}

void boot();
