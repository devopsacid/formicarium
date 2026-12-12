import { describe, expect, it, vi } from 'vitest';
import type { TerrainReader, WaterMessage, WorldObjects } from '@formicarium/protocol';
import {
  ViewHost,
  type FallbackReason,
  type View3dModule,
  type ViewHostOptions,
} from './view-host.ts';

interface Fake {
  calls: string[];
  canvas: { style: { display: string }; dataset: Record<string, string> };
  camera: Record<string, number>;
  options: Record<string, unknown> & { quality: string; onFallback(reason: string): void };
}

/** A renderer double: records every call as `name(args)` and holds a camera. */
function fakeRenderer(kind: string) {
  const calls: string[] = [];
  const canvas = { style: { display: '' }, dataset: {} as Record<string, string> };
  const cam = { x: 50, y: 60, zoom: 4, viewW: 800, viewH: 600, worldW: 600, worldH: 600 };
  const target: Record<string, unknown> = {
    kind,
    calls,
    canvas,
    cam,
    camera: cam,
    orbitState: { yaw: 0, pitch: 1.5, dist: 100, x: 0, y: 0 },
    lastRenderMs: 0,
    isFitted: true,
    currentViewLayer: 0,
    dispose: () => calls.push('dispose'),
    setOrbit: (o: unknown) => calls.push(`setOrbit(${JSON.stringify(o)})`),
    rotateBy: (a: number) => calls.push(`rotateBy(${a})`),
    adoptCamera: (c: { x: number; y: number }) => calls.push(`adoptCamera(${c.x},${c.y})`),
  };
  return new Proxy(target, {
    get(t, name: string) {
      if (name in t) return t[name];
      return (...args: unknown[]) => {
        calls.push(
          `${name}(${args.map((a) => (typeof a === 'object' && a !== null ? 'obj' : String(a))).join(',')})`,
        );
      };
    },
  }) as unknown as Fake;
}

const world = { widthPu: 1, heightPu: 1 } as unknown as WorldObjects;
const part = (i: number, n: number) => ({ partIndex: i, partCount: n }) as unknown as TerrainReader;
const water = { ew: 3 } as unknown as WaterMessage;

function setup(
  extra: Partial<ViewHostOptions> = {},
  webgl = true,
  throwOnNew = false,
  onCreate?: (r: Fake) => void,
) {
  const r2d = fakeRenderer('2d');
  const created: Fake[] = [];
  const parent = {} as HTMLElement;
  const events: string[] = [];
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const load = vi.fn(async (): Promise<View3dModule> => ({
    hasWebGL2: () => webgl,
    attachControls3D: (() => ({ frame: () => undefined, dispose: () => undefined })) as never,
    Renderer3D: class {
      constructor(
        _p: unknown,
        public options: Record<string, unknown>,
      ) {
        if (throwOnNew) throw new Error('no context');
        const r = fakeRenderer('3d');
        created.push(r);
        r.options = options as Fake['options'];
        onCreate?.(r);
        return r as never;
      }
    } as unknown as View3dModule['Renderer3D'],
  }));
  const fallbacks: FallbackReason[] = [];
  const host = new ViewHost({
    renderer2d: r2d as never,
    load3d: load,
    parent,
    worldWidthCm: 600,
    worldHeightCm: 600,
    quality: 'low',
    labels: () => ({ nest: 'Nest' }) as never,
    prepareCanvas: () => events.push('prepare'),
    onSwitch: (v) => events.push(`switch:${v}`),
    onFallback: (r) => fallbacks.push(r),
    timers: {
      set: (fn, ms) => {
        const t = { fn, ms, cleared: false };
        timers.push(t);
        return t;
      },
      clear: (h) => {
        (h as { cleared: boolean }).cleared = true;
      },
    },
    ...extra,
  });
  return { host, r2d, created, load, events, fallbacks, timers };
}

describe('ViewHost', () => {
  it('starts in 2D, forwards to the 2D renderer and loads nothing', () => {
    const { host, r2d, load } = setup();
    expect(host.mode).toBe('2d');
    host.panByPx(1, 2);
    host.render(null, 5);
    expect(r2d.calls).toEqual(['panByPx(1,2)', 'render(null,5)']);
    expect(load).not.toHaveBeenCalled();
    expect(r2d.canvas.dataset['renderer']).toBe('2d');
  });

  it('switches to 3D: lazy load, quality, camera carried, state replayed, 2D canvas hidden', async () => {
    const { host, r2d, created, load, events } = setup();
    host.setWorld(world);
    host.setTerrain(part(0, 2));
    host.setTerrain(part(1, 2));
    host.setWater(water);
    host.setViewInsets({ top: 40 });
    host.setViewLayer(0);
    expect(await host.setMode('3d')).toBe('3d');
    expect(load).toHaveBeenCalledTimes(1);
    const r3 = created[0]!;
    expect(r3.options.quality).toBe('low');
    expect(r3.calls).toEqual(
      expect.arrayContaining([
        'setViewInsets(obj)',
        'setWorld(obj)',
        'setWater(obj)',
        'adoptCamera(50,60)',
      ]),
    );
    expect(r3.calls.filter((c) => c.startsWith('setTerrain'))).toHaveLength(2);
    expect(r3.calls.findIndex((c) => c.startsWith('render('))).toBeLessThan(
      r3.calls.findIndex((c) => c.startsWith('adoptCamera')),
    );
    expect(r2d.canvas.style.display).toBe('none');
    expect(events).toEqual(['prepare', 'switch:3d']);
    host.render(null, 1);
    expect(r3.calls).toContain('render(null,1)');
    expect(r2d.calls).not.toContain('render(null,1)');
    expect(host.canvas).toBe(r3.canvas);
  });

  it('keeps only the newest terrain send for a later replay', async () => {
    const { host, created } = setup();
    host.setTerrain(part(0, 1));
    host.setTerrain(part(0, 2));
    host.setTerrain(part(1, 2));
    await host.setMode('3d');
    expect(created[0]!.calls.filter((c) => c.startsWith('setTerrain'))).toHaveLength(2);
  });

  it('switches back with the 3D camera, keeps the 3D renderer 60 s, then frees it', async () => {
    const { host, r2d, created, timers, events } = setup();
    await host.setMode('3d');
    const r3 = created[0]!;
    r3.camera = { x: 10, y: 20, zoom: 8 };
    expect(await host.setMode('2d')).toBe('2d');
    expect(r2d.canvas.style.display).toBe('');
    expect(r3.canvas.style.display).toBe('none');
    expect(r2d.calls).toEqual(expect.arrayContaining(['setZoom(8)', 'lookAt(10,20)']));
    expect(events.at(-1)).toBe('switch:2d');
    expect(timers).toHaveLength(1);
    expect(timers[0]!.ms).toBe(60_000);
    expect(r3.calls).not.toContain('dispose');
    host.render(null, 2);
    expect(r3.calls).not.toContain('render(null,2)');
    timers[0]!.fn();
    expect(r3.calls).toContain('dispose');
    expect(host.renderer3d).toBeNull();
  });

  it('reuses the kept 3D renderer when flipped back in time, and cancels the timer', async () => {
    const { host, created, timers, load } = setup();
    await host.setMode('3d');
    await host.setMode('2d');
    await host.setMode('3d');
    expect(created).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(timers[0]!.cleared).toBe(true);
    expect(host.mode).toBe('3d');
  });

  it('creates a fresh 3D renderer after the keep-alive ended', async () => {
    const { host, created, timers } = setup();
    await host.setMode('3d');
    await host.setMode('2d');
    timers[0]!.fn();
    await host.setMode('3d');
    expect(created).toHaveLength(2);
  });

  it('stays in 2D without loading the chunk when 3D is forced off (?webgl=0)', async () => {
    const { host, load, fallbacks } = setup({ forced2d: true });
    expect(await host.setMode('3d')).toBe('2d');
    expect(load).not.toHaveBeenCalled();
    expect(fallbacks).toEqual(['forced']);
  });

  it('stays in 2D when there is no WebGL2 or the renderer cannot start', async () => {
    const none = setup({}, false);
    expect(await none.host.setMode('3d')).toBe('2d');
    expect(none.fallbacks).toEqual(['unavailable']);
    const broken = setup({}, true, true);
    expect(await broken.host.setMode('3d')).toBe('2d');
    expect(broken.fallbacks).toEqual(['failed']);
    expect(broken.r2d.canvas.style.display).toBe('');
    const noChunk = setup({
      load3d: () => Promise.reject(new Error('offline')),
    });
    expect(await noChunk.host.setMode('3d')).toBe('2d');
    expect(noChunk.fallbacks).toEqual(['failed']);
  });

  it('goes back to 2D when the 3D renderer asks for a fallback', async () => {
    const { host, created, fallbacks, r2d } = setup();
    await host.setMode('3d');
    created[0]!.options.onFallback('context-lost');
    expect(host.mode).toBe('2d');
    expect(fallbacks).toEqual(['context-lost']);
    expect(r2d.canvas.style.display).toBe('');
  });

  it('falls back to a working 2D when the first 3D draw throws', async () => {
    const { host, created, fallbacks, r2d } = setup({}, true, false, (r) => {
      (r as unknown as Record<string, unknown>)['render'] = () => {
        throw new Error('GL error');
      };
    });
    expect(await host.setMode('3d')).toBe('2d');
    expect(fallbacks).toEqual(['failed']);
    expect(host.mode).toBe('2d');
    expect(host.renderer3d).toBeNull();
    expect(created[0]!.calls).toContain('dispose');
    expect(r2d.canvas.style.display).toBe('');
  });

  it('falls back to 2D when replaying state into the 3D renderer throws', async () => {
    const { host, fallbacks, r2d } = setup({}, true, false, (r) => {
      (r as unknown as Record<string, unknown>)['setWorld'] = () => {
        throw new Error('bad terrain');
      };
    });
    host.setWorld(world);
    expect(await host.setMode('3d')).toBe('2d');
    expect(fallbacks).toEqual(['failed']);
    expect(r2d.canvas.style.display).toBe('');
  });

  it('frees the 3D renderer after a fallback, so picking 3D again builds a fresh one', async () => {
    const { host, created, fallbacks } = setup();
    await host.setMode('3d');
    created[0]!.options.onFallback('context-lost');
    expect(created[0]!.calls).toContain('dispose');
    expect(host.renderer3d).toBeNull();
    expect(await host.setMode('3d')).toBe('3d');
    expect(created).toHaveLength(2);
    expect(fallbacks).toEqual(['context-lost']);
  });

  it('shares one load between quick repeated requests', async () => {
    const { host, created, load } = setup();
    const [a, b] = await Promise.all([host.setMode('3d'), host.setMode('3d')]);
    expect([a, b]).toEqual(['3d', '3d']);
    expect(created).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('applies the quality to a live 3D renderer and the camera buttons step it', async () => {
    const { host, created } = setup();
    host.rotateStep(1); // nothing happens in 2D
    await host.setMode('3d');
    const r3 = created[0]!;
    host.setQuality('high');
    expect(r3.calls).toContain('setQuality(high)');
    host.rotateStep(-1);
    expect(r3.calls.find((c) => c.startsWith('rotateBy'))).toBe(
      `rotateBy(${(-15 * Math.PI) / 180})`,
    );
    host.tiltStep(1);
    expect(
      JSON.parse(r3.calls.find((c) => c.startsWith('setOrbit'))!.slice(9, -1)).pitch,
    ).toBeCloseTo(1.5 + (8 * Math.PI) / 180);
  });

  it('keeps the layer, and does not move the camera, across a nest view', async () => {
    const { host, created, r2d } = setup();
    host.setViewLayer(2);
    await host.setMode('3d');
    const r3 = created[0]!;
    expect(r3.calls).toContain('setViewLayer(2)');
    expect(r3.calls.some((c) => c.startsWith('adoptCamera'))).toBe(false);
    await host.setMode('2d');
    expect(r2d.calls.some((c) => c.startsWith('lookAt'))).toBe(false);
    expect(host.currentViewLayer).toBe(2);
  });
});
