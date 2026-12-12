// Dev-only entry of view3d-spike.html (ADR-012 section 6.1; since lane R3D it drives the real
// `Renderer3D`). Not part of the production bundle. The page starts a real sim worker for a
// scenario (`?scenario=env-garden`, default `bench-20k-terrain`), routes the `terrain` and
// `water` messages that `SimClient` does not consume yet to the renderer, and draws every
// animation frame. When WebGL2 is missing (or `?webgl=off`) it goes back to the 2D app. The main
// thread never imports the sim or its data.
import {
  PheromoneType,
  readTerrain,
  readWater,
  type FieldChunkEntry,
  type FromWorker,
  type ToWorker,
  type WorldObjects,
} from '@formicarium/protocol';
import type { Renderer3D, Renderer3DInfo, QualityPreset } from '@formicarium/render3d';
import { capacityFor } from './client/scenario-table.ts';
import { SimClient, type WorkerLike } from './client/sim-client.ts';

interface Stats {
  frames: number;
  /** Per-frame `Renderer3D.render` CPU ms (snapshot read, interpolate, pack, scene submission), latest 600. */
  cpuMs: number[];
  /** Interval between animation frames, ms. */
  frameMs: number[];
  info: Renderer3DInfo | null;
  heapMb: number | null;
}

interface Hook {
  state: 'loading' | 'running' | 'fallback' | 'error';
  renderer: Renderer3D | null;
  client: SimClient | null;
  stats(): Stats;
  /** The last `world` message and `soil` summary, for the tests. */
  world: WorldObjects | null;
  soil: { layer: number; nest: number; w: number; d: number }[];
  /** Brush batches (quantised pu points) the controls produced, for the stroke test. */
  strokes: number[][];
  loseContext(): boolean;
  restoreContext(): boolean;
}

const cpu: number[] = [];
const interval: number[] = [];
let frames = 0;
const hook: Hook = {
  state: 'loading',
  renderer: null,
  client: null,
  strokes: [],
  world: null,
  soil: [],
  stats: () => ({
    frames,
    cpuMs: cpu.slice(),
    frameMs: interval.slice(),
    info: hook.renderer?.info ?? null,
    heapMb:
      (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory === undefined
        ? null
        : (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize /
          1048576,
  }),
  loseContext: () => hook.renderer?.loseContext() ?? false,
  restoreContext: () => hook.renderer?.restoreContext() ?? false,
};
(globalThis as unknown as { __r3d: Hook }).__r3d = hook;
document.documentElement.dataset['r3d'] = 'loading';

function setState(s: Hook['state']): void {
  hook.state = s;
  document.documentElement.dataset['r3d'] = s;
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const mod = await import('@formicarium/render3d');
  if (params.get('webgl') === 'off' || !mod.hasWebGL2()) {
    setState('fallback');
    location.replace('/');
    return;
  }
  const scenario = params.get('scenario') ?? 'bench-20k-terrain';
  const theme = params.get('theme') === 'light' ? 'light' : 'dark';
  const quality = (params.get('quality') ?? 'medium') as QualityPreset;
  const host = document.getElementById('r3d-host') as HTMLElement;
  const antCount = params.get('ants') === null ? undefined : Number(params.get('ants'));
  const renderer = new mod.Renderer3D(host, {
    worldWidthCm: 600,
    worldHeightCm: 600,
    quality,
    theme,
    reducedMotion: true,
  });
  hook.renderer = renderer;
  const controls = mod.attachControls3D({
    target: renderer.canvas,
    renderer,
    getTool: () => (params.get('tool') === 'brush' ? 'brush' : 'pan'),
    getBrushRadiusCm: () => 4,
    onStroke: (points) => hook.strokes.push(Array.from(points)),
    onSpaceTap: () => {},
  });

  const real = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const proxy: WorkerLike = {
    postMessage: (m: ToWorker, t?: Transferable[]) => real.postMessage(m, t ?? []),
    get onmessage() {
      return real.onmessage as WorkerLike['onmessage'];
    },
    set onmessage(fn) {
      real.onmessage = (e: MessageEvent<FromWorker>): void => {
        const d = e.data;
        if (d.type === 'terrain') renderer.setTerrain(readTerrain(d.buffer));
        else if (d.type === 'water') renderer.setWater(readWater(d.buffer));
        else fn?.({ data: d });
      };
    },
    onerror: null,
    terminate: () => real.terminate(),
  };
  Object.defineProperty(proxy, 'onerror', {
    get: () => real.onerror,
    set: (fn) => {
      real.onerror = fn;
    },
  });
  const client = await SimClient.create({
    worker: proxy,
    scenario,
    seed: Number(params.get('seed') ?? 7),
    capacity: capacityFor(scenario, antCount),
    ...(antCount === undefined ? {} : { antCount }),
  });
  hook.client = client;
  let placed = false;
  let sliced = false;
  client.onWorld((w) => {
    hook.world = w;
    renderer.setWorld(w);
    const nest = w.nests?.[0];
    if (!sliced && nest !== undefined && params.get('slice') === '1') {
      sliced = true;
      client.subscribeSoil(0);
      renderer.setViewLayer(nest.layer);
    }
    const e = w.entrances.find((x) => x.layer === 0);
    if (!placed && e !== undefined && params.get('at') === 'nest') {
      placed = true;
      renderer.lookAt(e.x / 256, e.y / 256);
    }
  });
  client.onFields((_tick: number, entries: FieldChunkEntry[]) => renderer.applyFields(entries));
  client.onSoil((soil) => {
    hook.soil.push({ layer: soil.layer, nest: soil.nest, w: soil.sectionW, d: soil.sectionD });
    renderer.setSoil(soil);
  });
  client.setOverlay(0, [PheromoneType.FoodTrail, PheromoneType.Home]);
  if (params.get('paused') === '1') client.setPaused(true);
  if (params.get('speed') !== null) client.setSpeed(Number(params.get('speed')) as 1 | 3 | 10);

  const pitch = params.get('pitch');
  const yaw = params.get('yaw');
  const dist = params.get('dist');
  if (pitch !== null || yaw !== null || dist !== null) {
    const o = renderer.orbitState;
    renderer.setOrbit({
      ...o,
      pitch: pitch === null ? o.pitch : (Number(pitch) * Math.PI) / 180,
      yaw: yaw === null ? o.yaw : (Number(yaw) * Math.PI) / 180,
      dist: dist === null ? o.dist : Number(dist),
    });
  }

  let last = 0;
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    controls.frame(last === 0 ? 16 : now - last);
    const frame = client.reader.acquire();
    try {
      renderer.render(frame, now);
    } finally {
      if (frame !== null) client.reader.release();
    }
    frames++;
    cpu.push(renderer.lastRenderMs);
    if (last > 0) interval.push(now - last);
    if (cpu.length > 600) {
      cpu.shift();
      interval.shift();
    }
    last = now;
  };
  requestAnimationFrame(loop);
  setState('running');
}

main().catch((error: unknown) => {
  // A failed probe or context creation is a clean fallback to the 2D app, never a crash.
  console.warn('3D unavailable', error);
  setState('fallback');
  location.replace('/');
});
