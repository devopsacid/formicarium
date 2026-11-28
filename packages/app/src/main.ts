import {
  Hdr,
  PU_PER_CM,
  focusRectForViewCm,
  PheromoneType,
  type IntentPayload,
} from '@formicarium/protocol';
import {
  FocusThrottle,
  PHEROMONE_COLORS,
  Renderer,
  attachControls,
  cssColor,
  visibleRectCm,
} from '@formicarium/render';
import { createHudStore, mountHud, shortcutFor, toggleOverlay } from '@formicarium/ui';
import { SimClient, type WorkerLike } from './client/sim-client.ts';
import './style.css';

const FPS_WINDOW_MS = 250;
const COLONY = 0;

function applyPaletteTokens(): void {
  const root = document.documentElement.style;
  root.setProperty('--ph-food', cssColor(PHEROMONE_COLORS[PheromoneType.FoodTrail] as number));
  root.setProperty('--ph-home', cssColor(PHEROMONE_COLORS[PheromoneType.Home] as number));
  root.setProperty('--ph-noentry', cssColor(PHEROMONE_COLORS[PheromoneType.NoEntry] as number));
}

function wantsShortcuts(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return true;
  return el.closest('textarea, select, input:not([type="range"])') === null;
}

async function boot(): Promise<void> {
  applyPaletteTokens();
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
    const c = await SimClient.create({
      worker: worker as unknown as WorkerLike,
      scenario: dots > 0 ? `stub:${Math.floor(dots)}` : 'stub:5000',
    });
    client = c;
    const world = await c.whenWorld();
    const renderer = await Renderer.create(view, {
      worldWidthCm: world.widthPu / PU_PER_CM,
      worldHeightCm: world.heightPu / PU_PER_CM,
    });
    renderer.setWorld(world);
    const stats = { brushIntents: 0, brushAcks: 0, focusIntents: 0 };
    Object.assign(globalThis, { __formicarium: { client: c, renderer, stats, store } });

    store.set({ bridge: c.mode });
    c.onStatus((s) =>
      store.set({ speed: s.speed, paused: s.paused, lagTicks: s.lagTicks, tickMs: s.tickMsAvg }),
    );
    c.onAggregates((a) => store.set({ skipped: a[203] ?? 0 }));
    c.onError((code, message) => store.set({ error: `${code}: ${message}` }));
    c.onWorld((w) => renderer.setWorld(w));
    c.onFields((_tick, entries) => renderer.applyFields(entries));
    c.onIntentAck((_seq, _tick, kind) => {
      if (kind === 'brush') stats.brushAcks++;
    });

    // Overlay types: the renderer draws them, the worker streams them.
    let overlays: number[] = [];
    const syncOverlays = (next: number[]): void => {
      if (next.length === overlays.length && next.every((t, i) => t === overlays[i])) return;
      overlays = next;
      renderer.setOverlayTypes(next);
      c.setOverlay(COLONY, next as PheromoneType[]);
    };
    syncOverlays(store.get().overlays);
    store.subscribe((s) => syncOverlays(s.overlays));

    const controls = attachControls({
      target: renderer.canvas,
      renderer,
      getTool: () => store.get().tool,
      getBrushRadiusCm: () => store.get().brushRadius * 2,
      onStroke: (points) => {
        const s = store.get();
        const intent: IntentPayload = {
          kind: 'brush',
          pheromone: s.brushType,
          colony: COLONY,
          layer: 0,
          strength: s.brushStrength,
          radiusCells: s.brushRadius,
          points,
        };
        c.send(intent);
        stats.brushIntents++;
      },
      onSpaceTap: () => c.setPaused(!store.get().paused),
    });

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !wantsShortcuts(e.target)) return;
      const action = shortcutFor(e.key);
      if (action === null) return;
      if (action.kind === 'overlay') {
        store.set({ overlays: toggleOverlay(store.get().overlays, action.type) });
      } else store.set({ tool: action.tool });
    });

    const focus = new FocusThrottle();
    const sendFocus = (now: number): void => {
      const cam = renderer.camera;
      const r = visibleRectCm(cam);
      const rect = focusRectForViewCm(r.x0, r.y0, r.x1, r.y1, cam.worldW, cam.worldH);
      const next = focus.update(now, rect);
      if (next !== null) {
        c.send({ kind: 'focus', layer: 0, ...next });
        stats.focusIntents++;
      }
    };

    let frames = 0;
    let windowStart = performance.now();
    let prev = windowStart;
    const loop = (now: number): void => {
      controls.frame(now - prev);
      prev = now;
      const frame = c.reader.acquire();
      renderer.render(frame, now);
      let tick = -1;
      let live = 0;
      if (frame !== null) {
        tick = frame.latest.header[Hdr.TICK] as number;
        live = frame.latest.header[Hdr.LIVE_COUNT] as number;
        c.reader.release();
      }
      sendFocus(now);
      frames++;
      if (now - windowStart >= FPS_WINDOW_MS) {
        const fps = (frames * 1000) / (now - windowStart);
        frames = 0;
        windowStart = now;
        store.set(tick >= 0 ? { fps, tick, entities: live, acks: stats.brushAcks } : { fps });
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } catch (error) {
    store.set({ error: error instanceof Error ? error.message : String(error) });
  }
}

void boot();
