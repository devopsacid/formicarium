import {
  Agg,
  EntityFlag,
  PU_PER_CM,
  PheromoneType,
  type SlotViews,
  type WorldObjects,
} from '@formicarium/protocol';
import {
  continueTarget,
  createHintEngine,
  createTutorialController,
  isWar,
  isObserver,
  type AckedStroke,
  type Anchor,
  type AnchorResolver,
  type ChapterId,
  type GhostId,
  type HintEngine,
  type HintFacts,
  type HudStore,
  type InspectStore,
  type KeyValueStore,
  type OverlayToggle,
  type Point,
  type Rect,
  type ResolvedAnchor,
  type SavesStore,
  type StepId,
  type TutorialController,
  type TutorialFacts,
  type WarStore,
} from '@formicarium/ui';
import { CHAPTERS, PHONE_QUERY } from '@formicarium/ui';
import type { SimClient } from './client/sim-client.ts';
import type { ViewHost } from './client/view-host.ts';

/** The part of the view the tutorial reads: both renderers have it (ADR-012 section 4.1). */
type Renderer = Pick<
  ViewHost,
  'canvas' | 'camera' | 'currentViewLayer' | 'lookAt' | 'screenToWorld'
>;
import { safeRect } from './safe-rect.ts';

/** CSS selectors of the anchor ids of docs/design/tutorial-and-hints.md section 2.4. */
const SELECTORS: Record<string, string[]> = {
  // (a phone has the tools in the dock: `#dock-tool-*`, the brush chips in the strip above them)
  'tools.brush': ['#tool-brush', '#dock-tool-brush', '#btn-tools-toggle'],
  'tools.inspect': ['#tool-inspect', '#dock-tool-inspect', '#btn-tools-toggle'],
  'brush.food': ['#brush-food', '#tool-brush', '#dock-tool-brush', '#btn-tools-toggle'],
  'brush.noEntry': ['#brush-noentry', '#tool-brush', '#dock-tool-brush', '#btn-tools-toggle'],
  'brush.alarm': ['#brush-alarm', '#tool-brush', '#dock-tool-brush', '#btn-tools-toggle'],
  'time.play': ['#btn-pause'],
  'time.speed1': ['#btn-speed-1'],
  'time.speed3': ['#btn-speed-3'],
  // (a phone keeps the overlays in the Layers sheet: point at its button until the sheet is open)
  'overlay.legend': ['.legend', '#layers-sheet', '#btn-layers'],
  'overlay.food': [`#overlay-${PheromoneType.FoodTrail}`, '.legend', '#btn-layers'],
  'saves.open': ['#menu-saves', '#btn-menu'],
  'war.panel': ['#war-body:not([hidden])', '#btn-war-toggle', '#war-panel', '#hud-status'],
  'war.overlayColony': ['#war-overlay-colony', '#btn-layers'],
  'lang.group': ['#language-switch', '#btn-menu'],
  'world.tutorial': ['#btn-tutorial-start', '#btn-tutorial-continue', '#btn-menu'],
  'view.reset': ['#btn-reset-view'],
};

/**
 * Canvas px of a world point (cm), from the renderer's own `screenToWorld`: the view sits under the
 * top bar and beside the panels, so the camera alone does not say where a point is drawn.
 */
export function worldToCanvas(r: Renderer, x: number, y: number): { x: number; y: number } {
  const o = r.screenToWorld(0, 0);
  const u = r.screenToWorld(1000, 1000);
  const kx = (u.x - o.x) / 1000 || 1;
  const ky = (u.y - o.y) / 1000 || 1;
  return { x: (x - o.x) / kx, y: (y - o.y) / ky };
}

const SMALL_CM = 0.4; // an ant is about 4 mm long

const rectOf = (el: Element): Rect | null => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
};

/** The first visible element of the selector list, as a screen rectangle. */
export function controlRect(id: string): Rect | null {
  for (const sel of SELECTORS[id] ?? []) {
    const el = document.querySelector(sel);
    if (el === null || (el as HTMLElement).hidden) continue;
    const r = rectOf(el);
    if (r !== null) return r;
  }
  return null;
}

export interface GlueDeps {
  store: HudStore;
  /** Late-bound: the glue exists before the worker does, so the HUD handlers can always call it. */
  client(): SimClient | null;
  renderer(): Renderer | null;
  war: WarStore;
  inspect: InspectStore;
  savesStore: SavesStore;
  storage: () => KeyValueStore | null;
  /** The URL asked for a tutorial chapter (already validated against the scenario). */
  param: { chapter: ChapterId; step: StepId | null } | null;
  scenario: string;
  seed: number;
  localeChosen: boolean;
  introDismissed: boolean;
  navigate(search: string): void;
  search(choice: {
    scenario: string;
    seed: number;
    tutorial?: { chapter: ChapterId; step: StepId };
  }): string;
  focusCanvas(): void;
  /** True while the app still has to apply its automatic first framing of the camera (phones). */
  cameraFraming(): boolean;
  /** Dev and e2e builds only: play-time multiplier for the hint timers (`?hintScale=`). */
  timeScale?: number;
}

export interface TutorialGlue {
  controller: TutorialController;
  hints: HintEngine;
  resolver: AnchorResolver;
  /** Brush stroke sent (before the ack): `points` in pu. */
  noteStroke(pheromone: number, radiusCells: number, points: Int32Array): void;
  noteAck(kind: string, tick: number): void;
  noteRefused(): void;
  noteSpeed(level: 1 | 3 | 10): void;
  noteAggregates(a: Int32Array): void;
  noteFrame(views: SlotViews): void;
  noteQuicksave(): void;
  noteQuickload(): void;
  noteOverlaySwitch(): void;
  /** The facts the tutorial reads now (the e2e tests and the Debug panel). */
  facts(): TutorialFacts;
  /** True while the tutorial tracker is open: autosave and tips rest. */
  isActive(): boolean;
  /** A save is about to load or the app hit a problem. */
  suspend(): void;
  /** Start a chapter from a menu or the intro card (a navigation). */
  launch(chapter: ChapterId, step?: StepId): void;
  menuStart(): void;
  menuContinue(): void;
  menuRestart(): void;
  start(): void;
}

const scenarioOf = (chapter: ChapterId): string =>
  (CHAPTERS.find((c) => c.id === chapter)?.scenario ?? 'tutorial-meadow') as string;

export function createTutorialGlue(d: GlueDeps): TutorialGlue {
  const { store, war, inspect, savesStore } = d;
  let seq = 0;
  const strokes: AckedStroke[] = [];
  const pending: { pheromone: number; radiusCm: number; points: number[] }[] = [];
  const speedIntents: { seq: number; level: 1 | 3 | 10; tick: number }[] = [];
  const toggles: OverlayToggle[] = [];
  let pileStock: number[] = [];
  let fightPoints: Point[] = [];
  let wantFrames = false;
  let lastStep: string | null | undefined = null;
  const FOLD_AFTER_MS = 8000;
  /** Fold the tracker `FOLD_AFTER_MS` after `step` began, if it is still the step and still open. */
  const foldLater = (step: string | undefined): void => {
    if (step === undefined) return;
    setTimeout(() => {
      const v = controller.get();
      if (v.active && v.step === step && !v.collapsed) controller.toggleCollapsed();
    }, FOLD_AFTER_MS);
  };
  let lastFrameMs = 0;
  let visibleMs = 0;
  let playMs = 0;
  let lastBeat = performance.now();
  let touch = false;
  let savedToasts = 0;
  let quicksaves = 0;
  let quickloads = 0;
  let pendingQuick = false;
  let abSwitched = false;
  let toastSeen = -1;
  let toastAt = -Infinity;
  const coarse = globalThis.matchMedia?.('(pointer: coarse)');

  const hints = createHintEngine({ storage: d.storage });
  store.set({ tipsOn: hints.stored().enabled });
  hints.subscribe(() => store.set({ tipsOn: hints.stored().enabled }));

  const search = (chapter: ChapterId, step: StepId, seed: number): string =>
    d.search({ scenario: scenarioOf(chapter), seed, tutorial: { chapter, step } });

  const ghost = (id: GhostId): void => {
    const renderer = d.renderer();
    if (renderer === null || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      return;
    const f = facts();
    const a = f.entrances[0];
    const b = f.piles[1];
    if (a === undefined || b === undefined) return;
    let from: Point;
    let to: Point;
    if (id === 'trail') {
      from = { x: a.x, y: a.y };
      to = { x: b.x, y: b.y };
    } else if (id === 'noEntry') {
      // across the trail at 40 % of its length, 26 cm wide
      const mx = a.x + (b.x - a.x) * 0.4;
      const my = a.y + (b.y - a.y) * 0.4;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      from = { x: mx - nx * 13, y: my - ny * 13 };
      to = { x: mx + nx * 13, y: my + ny * 13 };
    } else return;
    const box = renderer.canvas.getBoundingClientRect();
    const p0 = worldToCanvas(renderer, from.x, from.y);
    const p1 = worldToCanvas(renderer, to.x, to.y);
    const dot = document.createElement('div');
    dot.className = 'ghost-dot';
    dot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(dot);
    const move = dot.animate(
      [
        { transform: `translate(${box.left + p0.x}px, ${box.top + p0.y}px)`, opacity: 0.2 },
        {
          transform: `translate(${box.left + p0.x}px, ${box.top + p0.y}px)`,
          opacity: 0.9,
          offset: 0.1,
        },
        {
          transform: `translate(${box.left + p1.x}px, ${box.top + p1.y}px)`,
          opacity: 0.9,
          offset: 0.9,
        },
        { transform: `translate(${box.left + p1.x}px, ${box.top + p1.y}px)`, opacity: 0 },
      ],
      { duration: 2000, easing: 'ease-in-out' },
    );
    move.onfinish = () => dot.remove();
  };

  const controller = createTutorialController({
    storage: d.storage,
    now: () => Date.now(),
    effects: {
      pause: (p) => d.client()?.setPaused(p),
      speed: (l) => d.client()?.setSpeed(l),
      goTutorial: (chapter, step, seed) => d.navigate(search(chapter, step, seed)),
      goWorld: (scenario, seed) => d.navigate(d.search({ scenario, seed })),
      ghost,
    },
  });

  store.set({ tutorialStatus: controller.record().status });

  // ---------------------------------------------------------------- facts

  function facts(): TutorialFacts {
    const s = store.get();
    const world: WorldObjects | null = d.client()?.world ?? null;
    const cam = d.renderer()?.camera;
    const panel = war.get().panel;
    const target = inspect.get().target;
    return {
      seq,
      tick: s.tick,
      paused: s.paused,
      speed: s.speed as 1 | 3 | 10,
      visibleMs,
      playMs,
      cameraFraming: d.cameraFraming(),
      camera:
        cam === undefined
          ? { cx: 0, cy: 0, zoom: 1, viewWcm: 1 }
          : { cx: cam.x, cy: cam.y, zoom: cam.zoom, viewWcm: cam.viewW / cam.zoom },
      tool: s.tool,
      brushType: s.brushType,
      overlays: s.overlays,
      pileStock,
      entrances: (world?.entrances ?? []).map((e) => ({
        x: e.x / PU_PER_CM,
        y: e.y / PU_PER_CM,
        colony: e.colony,
      })),
      piles: (world?.piles ?? []).map((p) => ({
        x: p.x / PU_PER_CM,
        y: p.y / PU_PER_CM,
        r: p.radiusPu / PU_PER_CM,
      })),
      strokes,
      speedIntents,
      inspectOpen: target === null ? null : { kind: target.kind },
      savesPanelOpen: savesStore.get().open,
      savedToasts,
      war: panel !== null && isWar(panel) ? panel : null,
      fightPoints,
      overlayToggles: toggles,
      touch: touch || (coarse?.matches ?? false),
    };
  }

  function hintFacts(): HintFacts {
    const s = store.get();
    const f = facts();
    const panel = war.get().panel;
    const warBannerOpen =
      panel !== null && isWar(panel) && panel.state === 2 && !war.get().bannerDismissed;
    const rec = controller.record();
    return {
      ...f,
      scenario: s.scenario,
      warMode: s.warActive
        ? s.warObserver || (panel !== null && isObserver(panel))
          ? 'watched'
          : 'played'
        : 'none',
      tutorialStatus: rec.status,
      tutorialActive: controller.isActive(),
      introDismissed: d.introDismissed,
      locale: document.documentElement.lang === 'sk' ? 'sk' : 'en',
      localeChosen: d.localeChosen,
      browserLanguages: navigator.languages,
      everSavedByHand: hints.stored().everSavedByHand,
      everQuickloaded: hints.stored().everQuickloaded,
      quicksaves,
      quickloads,
      abSwitched,
      antPx: f.camera.zoom * SMALL_CM,
      nowMs: performance.now(),
      modalOpen:
        s.introOpen ||
        s.confirmNew !== null ||
        savesStore.get().open ||
        warBannerOpen ||
        s.problem !== null ||
        s.menuOpen ||
        s.worldOpen ||
        s.helpOpen ||
        s.layersOpen ||
        document.querySelector('.hud-layout[data-sheet="true"]') !== null ||
        performance.now() - toastAt < 4000,
    };
  }

  // ---------------------------------------------------------------- resolver

  const surface = (): boolean => (d.renderer()?.currentViewLayer ?? 0) === 0;

  function worldPoint(a: Anchor): { p: Point; r: number } | null {
    if (a.kind !== 'world') return null;
    const w = d.client()?.world ?? null;
    const [kind, arg] = a.at.split(':');
    if (w === null || kind === undefined || arg === undefined) return null;
    if (kind === 'entrance') {
      const e = w.entrances[Number(arg)];
      return e === undefined ? null : { p: { x: e.x / PU_PER_CM, y: e.y / PU_PER_CM }, r: 12 };
    }
    if (kind === 'colonyNest') {
      const e = w.entrances.find((x) => x.colony === Number(arg));
      return e === undefined ? null : { p: { x: e.x / PU_PER_CM, y: e.y / PU_PER_CM }, r: 12 };
    }
    if (kind === 'pile') {
      const p = w.piles[Number(arg)];
      return p === undefined
        ? null
        : { p: { x: p.x / PU_PER_CM, y: p.y / PU_PER_CM }, r: p.radiusPu / PU_PER_CM };
    }
    if (kind === 'point') {
      const [x, y] = arg.split(',').map(Number);
      return x === undefined || y === undefined || Number.isNaN(x) || Number.isNaN(y)
        ? null
        : { p: { x, y }, r: 8 };
    }
    return null;
  }

  const resolver: AnchorResolver = {
    resolve(a): ResolvedAnchor | null {
      if (a.kind === 'free') return null;
      if (a.kind === 'control') {
        const r = controlRect(a.id);
        return r === null ? null : { rect: r, offscreen: false };
      }
      const hit = worldPoint(a);
      const renderer = d.renderer();
      if (hit === null || renderer === null || !surface()) return null;
      const box = renderer.canvas.getBoundingClientRect();
      const c = worldToCanvas(renderer, hit.p.x, hit.p.y);
      const px = Math.max(24, hit.r * renderer.camera.zoom * 2 + 16);
      const cx = box.left + c.x;
      const cy = box.top + c.y;
      const margin = 8;
      const inView =
        cx >= box.left + margin &&
        cx <= box.right - margin &&
        cy >= box.top + margin &&
        cy <= box.bottom - margin;
      if (inView)
        return { rect: { x: cx - px / 2, y: cy - px / 2, w: px, h: px }, offscreen: false };
      const ex = Math.min(Math.max(cx, box.left + 40), box.right - 80);
      const ey = Math.min(Math.max(cy, box.top + 60), box.bottom - 120);
      return { rect: { x: ex, y: ey, w: 40, h: 40 }, offscreen: true };
    },
    goTo(a) {
      const hit = worldPoint(a);
      if (hit !== null) d.renderer()?.lookAt(hit.p.x, hit.p.y);
    },
    // a phone: the safe rectangle (clear of the strip, the dock, the keyboard and the safe areas)
    bounds: () =>
      document.documentElement.dataset['band'] === 'D'
        ? {
            x: 8,
            y: 8,
            w: Math.max(0, window.innerWidth - 16),
            h: Math.max(0, window.innerHeight - 16),
          }
        : (() => {
            const r = safeRect();
            return { x: r.x, y: r.y, w: r.w, h: r.h };
          })(),
    avoid() {
      const out: Rect[] = [];
      for (const sel of [
        '.dock',
        '.time-bar',
        '.tool-panel',
        '#mission',
        '.war-panel',
        '.inspect-card',
        '.zoom-stack',
        '.sheet',
      ]) {
        for (const el of document.querySelectorAll(sel)) {
          const r = rectOf(el);
          if (r !== null && r.h >= 40) out.push(r);
        }
      }
      // the nest and the food: a bubble never covers what the step is about
      const renderer = d.renderer();
      const world = d.client()?.world;
      if (renderer !== null && world !== null && world !== undefined && surface()) {
        const box = renderer.canvas.getBoundingClientRect();
        const cam = renderer.camera;
        const spots = [
          ...world.entrances.map((e) => ({ x: e.x / PU_PER_CM, y: e.y / PU_PER_CM, r: 10 })),
          ...world.piles.map((p) => ({
            x: p.x / PU_PER_CM,
            y: p.y / PU_PER_CM,
            r: p.radiusPu / PU_PER_CM,
          })),
        ];
        for (const sp of spots) {
          const c = worldToCanvas(renderer, sp.x, sp.y);
          const half = Math.max(24, sp.r * cam.zoom + 12);
          out.push({
            x: box.left + c.x - half,
            y: box.top + c.y - half,
            w: 2 * half,
            h: 2 * half,
            soft: true,
          });
        }
      }
      return out;
    },
    phone: () => globalThis.matchMedia?.(PHONE_QUERY).matches ?? false,
    bottomInset() {
      const dock = document.querySelector('.dock');
      return dock === null ? 0 : Math.max(0, window.innerHeight - dock.getBoundingClientRect().top);
    },
  };

  // ---------------------------------------------------------------- events

  const glue: TutorialGlue = {
    controller,
    hints,
    resolver,
    noteStroke(pheromone, radiusCells, points) {
      const cm: number[] = [];
      for (const v of points) cm.push(v / PU_PER_CM);
      pending.push({ pheromone, radiusCm: radiusCells * 2, points: cm });
    },
    noteAck(kind, tick) {
      if (kind !== 'brush') return;
      const p = pending.shift();
      if (p === undefined) return;
      seq++;
      strokes.push({ seq, ...p, tick, playMs, atMs: visibleMs });
    },
    noteRefused() {
      pending.shift();
    },
    noteSpeed(level) {
      seq++;
      speedIntents.push({ seq, level, tick: store.get().tick });
    },
    noteAggregates(a) {
      const n = Math.min(
        d.client()?.world?.piles.length ?? 0,
        Agg.PILE_AMOUNT_LAST - Agg.PILE_AMOUNT_FIRST + 1,
      );
      const next: number[] = [];
      for (let i = 0; i < n; i++) next.push(a[Agg.PILE_AMOUNT_FIRST + i] ?? 0);
      pileStock = next;
    },
    noteFrame(views) {
      const now = performance.now();
      if (!wantFrames || now - lastFrameMs < 250) return;
      lastFrameMs = now;
      const out: Point[] = [];
      for (let i = 0; i < views.capacity; i++) {
        const fl = views.flags[i] as number;
        if ((fl & EntityFlag.ALIVE) === 0 || (fl & EntityFlag.FIGHTING) === 0) continue;
        if (views.colony[i] !== 0) continue;
        out.push({
          x: (views.posX[i] as number) / PU_PER_CM,
          y: (views.posY[i] as number) / PU_PER_CM,
        });
        if (out.length >= 64) break;
      }
      fightPoints = out;
    },
    noteQuicksave() {
      pendingQuick = true;
    },
    noteQuickload() {
      quickloads++;
      hints.noteQuickloaded();
    },
    noteOverlaySwitch() {
      abSwitched = true;
    },
    facts,
    isActive: () => controller.isActive(),
    suspend() {
      controller.suspend();
      store.set({ tutorialActive: false });
      savesStore.set({ tutorialNote: false });
    },
    launch(chapter, step) {
      const first = CHAPTERS.find((c) => c.id === chapter)?.steps[0]?.id as StepId;
      d.navigate(
        search(chapter, step ?? first, chapter === 'duel' ? controller.record().duelSeed : 1),
      );
    },
    menuStart() {
      controller.reset();
      glue.launch('meadow', 'm1');
    },
    menuContinue() {
      const t = continueTarget(controller.record());
      glue.launch(t.chapter, t.step);
    },
    menuRestart() {
      controller.reset();
      glue.launch('meadow', 'm1');
    },
    start() {
      // time: page-visible ms, and the unpaused part of it
      setInterval(() => {
        const now = performance.now();
        const dt = Math.min(now - lastBeat, 2000);
        lastBeat = now;
        if (document.visibilityState !== 'visible') return;
        const scaled = dt * (d.timeScale ?? 1);
        visibleMs += scaled;
        if (!store.get().paused) playMs += scaled;
      }, 250);
      window.addEventListener(
        'pointerdown',
        (e) => {
          touch = e.pointerType === 'touch';
        },
        true,
      );
      // overlay toggles: a single type changing is a toggle (a war replaces the whole set)
      let prev = store.get().overlays;
      savesStore.subscribe((s) => {
        if (s.toast !== null && s.toast.id !== toastSeen) {
          toastSeen = s.toast.id;
          toastAt = performance.now();
          if (s.toast.key === 'saves.toast.saved') {
            savedToasts++;
            if (pendingQuick) quicksaves++;
            else hints.noteSavedByHand();
            if (pendingQuick) hints.noteSavedByHand();
            pendingQuick = false;
          }
        }
      });
      store.subscribe((s) => {
        // a worker or render error closes the tracker; the problem panel takes over
        if (s.problem !== null && controller.isActive()) glue.suspend();
        if (s.overlays !== prev) {
          const added = s.overlays.filter((t) => !prev.includes(t));
          const removed = prev.filter((t) => !s.overlays.includes(t));
          if (added.length + removed.length === 1) {
            seq++;
            const type = (added[0] ?? removed[0]) as number;
            toggles.push({ seq, type, on: added.length === 1, playMs });
          }
          prev = s.overlays;
        }
      });
      if (d.param !== null) {
        const chapter = d.param.chapter;
        const def = CHAPTERS.find((c) => c.id === chapter);
        controller.begin(chapter, d.param.step ?? (def?.steps[0]?.id as StepId), d.seed);
        store.set({ tutorialActive: true });
        savesStore.set({ tutorialNote: true });
        // phones fold the tracker to its head, except at the very first step: the first goal is
        // shown, then folds by itself (see `foldLater`)
        const first = d.param.step === null || d.param.step === def?.steps[0]?.id;
        if (glue.resolver.phone() && !first) controller.toggleCollapsed();
        else if (glue.resolver.phone()) foldLater(def?.steps[0]?.id);
      }
      store.set({ tutorialStatus: controller.record().status });
      const wasActive = { v: controller.isActive() };
      controller.subscribe(() => {
        const active = controller.isActive();
        store.set({
          tutorialActive: active,
          tutorialStatus: controller.record().status,
        });
        savesStore.set({ tutorialNote: active });
        if (wasActive.v && !active) {
          // the tutorial was left or finished: the view gets its focus back
        }
        wasActive.v = active;
        const step = controller.get().step;
        wantFrames = active && (step === 'd2' || step === 'd3');
        // the duel steps that need the map: the card covers the fight on a laptop, so it folds
        // once the player has had time to read the goal
        if (active && step !== lastStep && (step === 'd2' || step === 'd3')) foldLater(step);
        lastStep = step;
        const view = controller.get();
        if (view.end?.outcome === 'meadow') hints.retireChapter('meadow');
        else if (view.end !== null && view.chapter === 'duel') {
          hints.retireChapter('meadow');
          hints.retireChapter('duel');
        }
      });
      const tick = (): void => {
        const f = facts();
        // on a phone the tracker docks above the dock: tips go above both (main.ts publishes the
        // free rectangle as --hud-*; this is the one extra edge the tips need)
        const root = document.documentElement.style;
        const dock = document.querySelector('.dock');
        const m = document.querySelector('#mission');
        const mr = m === null ? null : rectOf(m);
        const dr = dock === null ? null : rectOf(dock);
        if (dr !== null) {
          const edge = mr !== null && mr.y > window.innerHeight / 2 ? Math.min(dr.y, mr.y) : dr.y;
          root.setProperty(
            '--tut-bottom',
            `${Math.max(0, Math.round(window.innerHeight - edge))}px`,
          );
        }
        if (controller.isActive() || controller.get().warOver) controller.update(f);
        wantFrames =
          controller.isActive() &&
          (controller.get().step === 'd2' || controller.get().step === 'd3');
        hints.evaluate(hintFacts());
      };
      setInterval(tick, 250);
    },
  };
  return glue;
}
