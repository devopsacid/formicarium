import {
  Agg,
  EntityFlag,
  FIELD_CELL_CM,
  Hdr,
  PU_PER_CM,
  focusRectForViewCm,
  PheromoneType,
  AnimalRowFlag,
  readAnimalRow,
  readNestBuildPanel,
  readPredatorPanel,
  readWarPanel,
  type IntentPayload,
  type NestBuildPanel,
  type PredatorPanel,
  type WorldObjects,
  type SlotViews,
  SkipEvent,
} from '@formicarium/protocol';
import {
  CLIMATE_RANGE,
  DIG_MARK_COLOR,
  FILL_MARK_COLOR,
  FocusThrottle,
  Renderer,
  applyCanvasTheme,
  SOIL_COLORS,
  SOIL_SKY,
  WET_COLOR,
  climateColor,
  climateValue,
  type RendererOptions,
  type WarNestView,
  attachControls,
  type ControlsOptions,
  cssColor,
  nestLayerOf,
  storeLevel,
  entityFlagsOf,
  pickEntity,
  pickPile,
  pickZone,
  ZONE_NAMES,
} from '@formicarium/render';
import { RoomChipsLayer } from './room-chips-layer.ts';
import { WorkMarksSync, sameCounts } from './work-marks-sync.ts';
import {
  PHONE_QUERY,
  applyCellAnswer,
  blueprintIntents,
  canPickSite,
  chooseSite,
  createBlueprintStore,
  discarded,
  findEntranceCell,
  formatNumber,
  nextFounding,
  normalizeDrag,
  previewKind,
  previewLabel,
  type BlueprintDraft,
  type BlueprintMode,
  type Cell,
  type CellRect,
  type FoundingInput,
  createHudStore,
  createSavesStore,
  formatHash,
  initialHudState,
  introDismissed,
  applyAnswer,
  clearInspect,
  createColonyStore,
  defaultQuality,
  detectLocale,
  getLocale,
  rememberQuality,
  rememberView,
  savedQuality,
  savedView,
  chosenView,
  clearFallback,
  rememberFallback,
  savedFallback,
  type QualityId,
  type ViewMode,
  createInspectStore,
  PredatorWatch,
  applyAnimal,
  pickAnimal,
  predatorToolState,
  createWarStore,
  isWar,
  playerColonyOf,
  samePanel,
  isObserver,
  mountHud,
  mountTutorial,
  missionSlot,
  needsNewWorldConfirm,
  mountSaves,
  savesKeyFor,
  savesToast,
  onLocaleChange,
  plural,
  rememberIntroDismissed,
  selectInspect,
  rememberLocale,
  rememberUiScale,
  savedLocale,
  savedUiScale,
  setLocale,
  shortcutFor,
  skipBlock,
  skipBlockNotice,
  t,
  type MessageKey,
  themeController,
  toggleOverlay,
  type HudStore,
  type InspectTarget,
  type UiScale,
  type PileCardInput,
  type ChapterId,
  type KeyValueStore,
  type SkipNotice,
  type StepId,
} from '@formicarium/ui';
import { createFrameLoop } from './client/frame-loop.ts';
import { NestDetail } from './nest-detail.ts';
import { createTutorialGlue, type TutorialGlue } from './tutorial-glue.ts';
import { replayInWorker } from './client/replay-client.ts';
import { ViewHost, type FallbackReason } from './client/view-host.ts';
import {
  ENV_SCENARIOS_ENABLED,
  LIVING_SCENARIOS_ENABLED,
  NEST_SCENARIOS_ENABLED,
  WAR_SCENARIOS_ENABLED,
  capacityFor,
  predatorsSwitchOf,
} from './client/scenario-table.ts';
import type { ColonyPanelData } from './client/colony-panel.ts';
import { LoadRefusedError, SimClient, type WorkerLike } from './client/sim-client.ts';
import {
  AutosaveClock,
  IdbStore,
  SaveManager,
  SavesService,
  inspectSave,
  loadParamRejected,
  parseLoadParam,
  refusalKey,
  withoutLoad,
  type SaveInspection,
} from './storage/index.ts';
import { STUBS_ENABLED } from './stubs-enabled.ts';
import { watchKeyboard } from './viewport.ts';
import { readSafeInputs, safeInsets, safeRect } from './safe-rect.ts';
import { MAX_REPLAY_BYTES } from './replay-limits.ts';
import {
  debugRequested,
  parseWorldParams,
  predatorsOffered,
  worldSearch,
} from './client/world-params.ts';
import { nightFractionOf } from './client/biome-table.ts';
import '@formicarium/ui/tokens.css';
import '@formicarium/ui/guide.css';
import '@formicarium/ui/saves.css';
import './style.css';
import './room-chips.css';

const FPS_WINDOW_MS = 250;
const COLONY = 0;
const CANVAS_HELP_ID = 'canvas-help';
/** A panel at least this tall is open; the folded ones are one button high. */
const PANEL_MIN_PX = 80;
/** Narrowest free strip the view is squeezed into between panels. */
const MIN_FREE_PX = 240;
/** Least free height worth fitting into; below it the panels simply float over the view. */
const MIN_FREE_H_PX = 160;
/** Gap between the HUD and the fitted world. */
const INSET_GAP_PX = 8;
/** Inspect pick radius in screen px: a mouse is precise, a finger is not. Keyboard: view centre. */
const PICK_RADIUS_PX = { mouse: 12, touch: 24, key: 48 } as const;
/** A press that moves farther than this (px) is a pan, not a click. */
const CLICK_SLOP_PX = 6;
/** A touch held this long (ms) without moving inspects what is under it. */
const LONG_PRESS_MS = 500;
const AUTOSAVE_KEY = 'formicarium.autosave.v1';
/** How often the work counts of the legend are copied to the HUD (ms). */
const WORK_COUNTS_MS = 250;
/** How long "Starting a new world…" shows before the page reloads. */
const NEW_WORLD_TOAST_MS = 500;

/** `localStorage` can be missing or throw (private mode, blocked storage): never rely on it. */
function storage(): KeyValueStore | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/** The texts the renderer draws on the canvas, in the active language. */
function rendererLabels(): NonNullable<RendererOptions['labels']> {
  return {
    nest: t('nest.label'),
    zones: {
      queen: t('nest.zone.queen'),
      brood: t('nest.zone.brood'),
      store: t('nest.zone.store'),
      midden: t('nest.zone.midden'),
      entry: t('nest.zone.entry'),
      pupa: t('nest.zone.pupa'),
      guard: t('nest.zone.guard'),
      granary: t('nest.zone.granary'),
    },
    surface: t('nest.surface'),
    sugar: t('nest.sugar'),
    prey: t('nest.prey'),
    room: t('nest.room'),
    climateText: (mode, word) =>
      mode === 'none'
        ? ''
        : t(`climate.value.${mode}`, {
            value: formatNumber(
              climateValue(mode, word),
              mode === 'humidity' ? 0 : mode === 'temperature' ? 1 : 2,
            ),
          }),
    previewText: (kind, stats) => previewLabel(kind, stats),
  };
}

/** Screen-reader help of the canvas: the surface text, plus the nest text when there is a nest. */
function canvasHelpText(hasNest: boolean, threeD = false): string {
  const parts = [t('app.canvasHelp'), t('inspect.canvasHelp')];
  if (hasNest) parts.push(t('app.canvasHelpNest'), t('blueprint.canvasHelp'));
  if (threeD) parts.push(t('view3d.canvasHelp'));
  return parts.reduce((a, b) => t('text.join', { a, b }));
}

/**
 * The meaning colours of the HUD (--ph-*, --food-*, --war-*) come from tokens.css per theme, and
 * a unit test keeps them equal to the canvas palette, so nothing is set inline here. The canvas
 * follows the theme on screen: the controller reports the system setting and the ⋯ menu choice.
 */
function applyCanvasThemeFromController(): void {
  applyCanvasTheme(themeController().theme);
}

/** Colours of the soil key and the climate scales, from the tables the renderer draws with. */
function applySoilTokens(): void {
  const root = document.documentElement.style;
  SOIL_COLORS.forEach((c, i) => root.setProperty(`--soil-${i}`, cssColor(c)));
  root.setProperty('--soil-sky', cssColor(SOIL_SKY));
  root.setProperty(
    '--soil-mark-dig',
    `repeating-linear-gradient(45deg, ${cssColor(DIG_MARK_COLOR)} 0 3px, #3a3410 3px 6px)`,
  );
  root.setProperty(
    '--soil-mark-fill',
    `repeating-conic-gradient(${cssColor(FILL_MARK_COLOR)} 0 25%, ${cssColor(SOIL_SKY)} 0 50%) 0 0 / 6px 6px`,
  );
  root.setProperty('--soil-mark-wet', cssColor(WET_COLOR));
  for (const mode of ['temperature', 'humidity', 'co2'] as const) {
    const [lo, hi] = CLIMATE_RANGE[mode];
    const stops = Array.from({ length: 6 }, (_, i) => {
      const v = lo + ((hi - lo) * i) / 5;
      const word = mode === 'humidity' ? (v / 100) * 256 : v * 256;
      return cssColor(climateColor(mode, word));
    });
    root.setProperty(`--climate-${mode}`, `linear-gradient(90deg, ${stops.join(', ')})`);
  }
}

const shallowEqual = (a: object | null, b: object | null): boolean => {
  if (a === b) return true;
  if (a === null || b === null) return false;
  const ka = Object.keys(a) as (keyof typeof a)[];
  return ka.every((k) => a[k] === b[k]);
};

/** The pile and nest tables the inspect card reads, from one colony panel update. */
function tablesOf(d: ColonyPanelData): {
  piles: PileCardInput[];
  nests: ColonyPanelData['nests'];
} {
  return {
    piles: d.piles.map((p) => ({
      nutrient: p.nutrient,
      stockUg: p.stockUg,
      capUg: p.capUg,
      xCm: p.xCm,
      yCm: p.yCm,
    })),
    nests: d.nests,
  };
}

function wantsShortcuts(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return true;
  return el.closest('textarea, select, input:not([type="range"])') === null;
}

function downloadBytes(buffer: ArrayBuffer, name: string): void {
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Same-origin only, no redirects, and never more than the worker would accept anyway. */
async function fetchReplayLog(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error(`fetch ${url}: ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > MAX_REPLAY_BYTES) throw new Error(`log is ${declared} bytes, over the limit`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_REPLAY_BYTES) throw new Error('log is over the size limit');
  return bytes;
}

/** `?replay=/path.flg`: replay a log headless in the worker and show the verification result. */
async function replayMode(store: HudStore, url: string | null): Promise<void> {
  store.set({ mode: 'replay' });
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  try {
    if (url === null) throw new Error('the replay path is not an acceptable same-origin path');
    const log = await fetchReplayLog(url);
    const report = await replayInWorker(worker as unknown as WorkerLike, log);
    Object.assign(globalThis, { __formicariumReplay: report });
    store.set({ replay: report });
  } catch (error) {
    const report = {
      ok: false,
      checkpointsChecked: 0,
      endTick: 0,
      finalHash: '',
      elapsedMs: 0,
      scenario: '',
      seed: 0,
      error: error instanceof Error ? error.message : String(error),
    };
    Object.assign(globalThis, { __formicariumReplay: report });
    store.set({ replay: report });
  } finally {
    worker.terminate();
  }
}

/** The interface scale (percent) as the `--ui-scale` factor the style tokens multiply by. */
function applyUiScale(percent: number): void {
  document.documentElement.style.setProperty('--ui-scale', String(percent / 100));
}

/** `<html lang>` and `<title>` follow the language. */
function applyDocumentLocale(): void {
  document.documentElement.lang = getLocale();
  document.title = t('app.title');
}

async function boot(): Promise<void> {
  applyCanvasThemeFromController();
  applySoilTokens();
  setLocale(detectLocale(savedLocale(storage), navigator.languages));
  applyDocumentLocale();
  const params = parseWorldParams(location.search);
  /** `?webgl=0`: the 3D view is never started (the toggle says so). */
  const forced2d = new URLSearchParams(location.search).get('webgl') === '0';
  const debugOpen = debugRequested(location.search);
  const store = createHudStore({
    ...initialHudState,
    toolsOpen: !window.matchMedia(PHONE_QUERY).matches, // phones start with the panel folded
    introOpen: !introDismissed(storage) && params.tutorial === null,
    warScenarios: WAR_SCENARIOS_ENABLED,
    livingScenarios: LIVING_SCENARIOS_ENABLED,
    nestScenarios: NEST_SCENARIOS_ENABLED,
    envScenarios: ENV_SCENARIOS_ENABLED,
    predatorsOffered: predatorsOffered(),
    view3d: forced2d ? 'unavailable' : 'ready',
    quality:
      savedQuality(storage) ?? defaultQuality(window.matchMedia('(pointer: coarse)').matches),
    // the developer panel is hidden unless asked for: `?debug=1` (here) or the menu item
    developerPanel: debugOpen,
    debugOpen,
    uiScale: savedUiScale(storage),
  });
  applyUiScale(store.get().uiScale);
  const view = document.getElementById('view');
  const hud = document.getElementById('hud');
  if (!view || !hud) throw new Error('missing mount points');

  let client: SimClient | null = null;
  /** The tutorial and tips (created once the client is up); saves and the HUD call it late-bound. */
  let tutorial: TutorialGlue | null = null;
  let renderer: ViewHost | null = null;
  themeController().subscribe((theme) => renderer?.setTheme(theme));
  // Saves (ADR-007): storage, panel and the service that joins them to the worker.
  const savesStore = createSavesStore();
  const manager = new SaveManager(new IdbStore(), {
    persist: async () => navigator.storage?.persist?.() ?? false,
  });
  const autosaveMs = STUBS_ENABLED
    ? Number(new URLSearchParams(location.search).get('autosaveMs')) || undefined
    : undefined;
  const clock = new AutosaveClock(autosaveMs);
  let playMs = 0;
  const saves = new SavesService({
    manager,
    store: savesStore,
    clock,
    getClient: () => client,
    playTimeMs: () => playMs,
    download: downloadBytes,
    navigate: (search) => {
      tutorial?.suspend(); // a loaded save leaves tutorial mode (it plays as an ordinary world)
      location.search = search;
    },
    currentSearch: () => location.search,
    rememberAutosave: (on) => {
      try {
        storage()?.setItem(AUTOSAVE_KEY, on ? '1' : '0');
      } catch {
        // the choice lasts for this visit only
      }
    },
  });
  savesStore.set({ autosaveOn: storage()?.getItem(AUTOSAVE_KEY) !== '0' });
  const savesRoot = document.createElement('div');
  savesRoot.id = 'saves-root';
  document.body.appendChild(savesRoot);
  const inReplay = params.replay !== null || params.replayRejected;
  if (!inReplay) {
    mountSaves(savesRoot, savesStore, {
      onOpen: saves.onOpen,
      onSave: saves.onSave,
      onLoad: saves.onLoad,
      onRename: saves.onRename,
      onDelete: saves.onDelete,
      onExport: saves.onExport,
      onImportFile: saves.onImportFile,
      onImportLoad: saves.onImportLoad,
      onImportStore: saves.onImportStore,
      onImportCancel: saves.onImportCancel,
      onAutosaveToggle: saves.onAutosaveToggle,
      onSaveToFile: saves.onSaveToFile,
      onExportLog: () => exportLog(),
      onReleaseFocus: () => focusCanvas(),
    });
    void saves.refresh();
    // Quicksave and quickload (F5, F9). preventDefault keeps F5 from reloading the page.
    window.addEventListener('keydown', (e) => {
      const quick = savesKeyFor(e);
      if (quick === null) return;
      e.preventDefault();
      if (store.get().confirmNew !== null) return;
      if (quick === 'quicksave') {
        tutorial?.noteQuicksave();
        saves.quicksave();
      } else {
        tutorial?.noteQuickload();
        saves.quickload();
      }
    });
  }
  // A saved run to start from (`?load=`): checked here, refused by the worker if still unfit.
  let loadFile: ArrayBuffer | null = null;
  let loadInfo: Extract<SaveInspection, { ok: true }> | null = null;
  let loadId: string | null = null;
  let loadNote: Parameters<typeof savesToast>[2] | null = null;
  if (!inReplay) {
    loadId = parseLoadParam(location.search);
    if (loadId !== null) {
      try {
        const bytes = await manager.read(loadId);
        const info = inspectSave(new Uint8Array(bytes));
        if (info.ok) {
          loadFile = bytes;
          loadInfo = info;
        } else loadNote = { key: refusalKey(info.reason) };
      } catch {
        loadNote = { key: 'saves.toast.empty' };
      }
    } else if (loadParamRejected(location.search)) loadNote = { key: 'saves.toast.empty' };
  }
  /** Called with each frame's slot views while a pick is pending (set once the client is up). */
  let pickSink: ((views: SlotViews | null) => void) | null = null;
  /** A phone's first framing runs two frames after the renderer is up (the tutorial waits for it). */
  let cameraFramingPending = false;
  const focusCanvas = (): void => renderer?.canvas.focus({ preventScroll: true });
  // The HUD covers parts of the canvas: the top bar, any open panel and the dock. The renderer
  // fits the world and bounds the camera to the free rectangle that is left, and the same numbers
  // are published as `--hud-top/left/right/bottom` (px) for the CSS (toasts, the hint placement).
  // A folded panel is a small pill and is ignored; if the panels would leave less than
  // MIN_FREE_PX of width (or MIN_FREE_H_PX of height), they simply float over the view.
  const published = { top: -1, left: -1, right: -1, bottom: -1 };
  const publishInsets = (i: { top: number; left: number; right: number; bottom: number }): void => {
    const root = document.documentElement.style;
    for (const side of ['top', 'left', 'right', 'bottom'] as const) {
      if (published[side] === i[side]) continue;
      published[side] = i[side];
      root.setProperty(`--hud-${side}`, `${i[side]}px`);
    }
  };
  // The page's own measurements for the CSS: the exact dock height (sheets end at its top) and
  // the height of the top strip.
  // Fit frames the nest and the food below the mission tracker (the founding banner, the tutorial's
  // tracker), which sits over the top of the world on a portrait phone.
  const coveredAtTop = (): number => {
    const slot = hud.querySelector('#mission-slot');
    if (slot === null || document.documentElement.dataset['band'] !== 'P') return 0;
    const b = slot.getBoundingClientRect();
    if (b.height === 0) return 0;
    return Math.max(0, Math.round(b.bottom - view.getBoundingClientRect().top + INSET_GAP_PX));
  };
  const publishedVars = new Map<string, number>();
  const publishVar = (name: string, px: number): void => {
    const v = Math.round(px);
    if (publishedVars.get(name) === v) return;
    publishedVars.set(name, v);
    document.documentElement.style.setProperty(name, `${v}px`);
  };
  const insetWatcher = new ResizeObserver(() => syncInsets());
  /**
   * A room just centred from the keyboard: the card that opens beside it changes the free area a
   * moment later, so the centring is repeated for that long.
   */
  let centreHold: { x: number; y: number; until: number } | null = null;
  const syncInsets = (): void => {
    // (re)observe what is on the page now: the dock and the drawers come and go
    for (const el of hud.querySelectorAll(
      '#hud-topbar, .dock, .tool-panel, .hud-right, .colony-drawer, .war-panel, .hud-top > .inspect-card',
    ))
      insetWatcher.observe(el);
    const box = view.getBoundingClientRect();
    const bar = hud.querySelector('#hud-topbar');
    const dock = hud.querySelector('.dock');
    let top = bar === null ? 0 : Math.max(0, bar.getBoundingClientRect().bottom - box.top);
    let left = 0;
    let right = 0;
    for (const el of hud.querySelectorAll(
      '.tool-panel, .colony-drawer, .war-panel, .debug-readout, .hud-top > .inspect-card',
    )) {
      const b = el.getBoundingClientRect();
      if (b.height < PANEL_MIN_PX || b.width === 0) continue;
      if (b.left + b.width / 2 < box.left + box.width / 2)
        left = Math.max(left, b.right - box.left + INSET_GAP_PX);
      else right = Math.max(right, box.right - b.left + INSET_GAP_PX);
    }
    let bottom =
      dock === null ? 0 : Math.max(0, box.bottom - dock.getBoundingClientRect().top + INSET_GAP_PX);
    publishVar('--dock-h', dock === null ? 0 : dock.getBoundingClientRect().height);
    publishVar('--top-h', top);
    // the safe rectangle of floating hints and marks, as distances from each edge
    const safe = safeInsets(readSafeInputs());
    for (const side of ['top', 'bottom', 'left', 'right'] as const)
      publishVar(`--safe-${side}`, safe[side]);
    if (top > 0) top += INSET_GAP_PX;
    if (box.width - left - right < MIN_FREE_PX) left = right = 0;
    if (box.height - top - bottom < MIN_FREE_H_PX) top = bottom = 0;
    const insets = {
      top: Math.round(top),
      left: Math.round(left),
      right: Math.round(right),
      bottom: Math.round(bottom),
    };
    publishInsets(insets);
    renderer?.setViewInsets(insets);
    if (centreHold !== null) {
      if (performance.now() > centreHold.until) centreHold = null;
      else renderer?.lookAt(centreHold.x, centreHold.y);
    }
  };
  insetWatcher.observe(hud);
  watchKeyboard((px) => {
    publishVar('--kb-inset', px);
    syncInsets();
  });
  let afterLayer: () => void = () => undefined;
  /** The view switched between 2D and 3D (set once the client is up; it rebinds the controls). */
  let onViewSwitched: (view: ViewMode) => void = () => undefined;
  /**
   * True while the start-up attempt at the default 3D runs for a player who never chose a view:
   * a browser that cannot do WebGL2 then starts in 2D without a toast on every visit.
   */
  let implicitStart = false;
  /**
   * 3D was wanted but the page is in 2D: say why. The saved choice is never overwritten (owner
   * decision 2026-12-12: 3D is the default and a device problem is not the player's pick), so
   * a slow or context-lost fallback leaves a separate device note so later visits start in 2D
   * silently until the player picks 3D again.
   */
  const onViewFallback = (reason: FallbackReason): void => {
    const key = {
      unavailable: 'view3d.toast.unavailable',
      forced: 'view3d.toast.forced',
      failed: 'view3d.toast.failed',
      'context-lost': 'view3d.toast.contextLost',
      slow: 'view3d.toast.slow',
    } as const;
    store.set({
      view: '2d',
      view3d: reason === 'unavailable' || reason === 'forced' ? 'unavailable' : 'ready',
    });
    if (reason === 'slow' || reason === 'context-lost') rememberFallback(storage, reason);
    if (implicitStart && (reason === 'unavailable' || reason === 'forced')) return;
    savesToast(savesStore, 'info', { key: key[reason] });
  };
  const showLayer = (layer: number): void => {
    if (renderer === null || renderer.currentViewLayer === layer) return;
    syncInsets();
    renderer.setViewLayer(layer);
    store.set({ viewLayer: layer });
    afterLayer();
  };
  /** Founding state changes the banner needs (set once the client is up). */
  let updateFounding: () => void = () => undefined;
  /**
   * Show the 2D or the 3D view. The 3D chunk loads on first use; where it cannot run the host
   * stays in 2D and `onViewFallback` tells the player. Only the player's own pick is remembered.
   */
  const setView = async (want: ViewMode, remember: boolean): Promise<void> => {
    const host = renderer;
    if (host === null) return;
    if (want === '3d' && host.mode !== '3d') store.set({ view3d: 'loading' });
    let got: ViewMode;
    try {
      got = await host.setMode(want);
    } catch {
      got = host.mode;
    }
    if (store.get().view3d === 'loading') store.set({ view3d: 'ready' });
    if (remember && got === want) {
      rememberView(storage, got);
      if (got === '3d') clearFallback(storage);
    }
  };
  const toggleView = (): void => {
    const nest = store.get().nestLayer;
    if (renderer === null || nest === null) return;
    showLayer(renderer.currentViewLayer === 0 ? nest : 0);
  };
  const applyNest = (w: WorldObjects): void => {
    const nest = nestLayerOf(w, COLONY);
    if (nest === store.get().nestLayer) return;
    store.set({ nestLayer: nest, ...(nest === null ? { viewLayer: 0 } : {}) });
    if (nest === null) showLayer(0);
    const help = document.getElementById(CANVAS_HELP_ID);
    if (help !== null) help.textContent = canvasHelpText(nest !== null, store.get().view === '3d');
    updateFounding();
  };
  const showWorld = (scenario: string, seed: number, ants: number | undefined): void =>
    store.set({
      scenario,
      seed,
      draftScenario: scenario,
      draftSeed: String(seed),
      draftAnts: ants === undefined ? '' : String(ants),
      // the switch of the next world starts as this run's, or as its default when this world has none
      draftPredators: predatorsSwitchOf(scenario) === 'hidden' ? true : params.predators,
    });
  if (loadInfo !== null) showWorld(loadInfo.header.id, loadInfo.header.seed, undefined);
  else showWorld(params.scenario, params.seed, params.antCount);
  const goNewWorld = (choice: Parameters<typeof worldSearch>[1]): void => {
    location.search = withoutLoad(worldSearch(location.search, choice)) || '?';
  };
  /** A New world the player asked for: say so, and leave the toast a moment before the reload. */
  const startNewWorld = (choice: Parameters<typeof worldSearch>[1]): void => {
    savesToast(savesStore, 'info', { key: 'world.starting' });
    setTimeout(() => goNewWorld(choice), NEW_WORLD_TOAST_MS);
  };
  const tutorialChoice = (
    chapter: ChapterId,
    step: StepId,
    seed: number,
  ): Parameters<typeof worldSearch>[1] => ({
    scenario: chapter === 'duel' ? 'tutorial-duel' : 'tutorial-meadow',
    seed,
    tutorial: { chapter, step },
  });
  const exportLog = (): void => {
    void client?.exportLog().then((buffer) => {
      const tick = store.get().tick;
      const { scenario, seed } = store.get();
      downloadBytes(buffer, `formicarium-${scenario}-seed${seed}-t${tick}.flg`);
    });
  };
  const colony = createColonyStore();
  /** Room table, occupancy rows and task history of the nest view (nest-detail-view, ADR-014). */
  const nestDetail = new NestDetail();
  // The war panel and the end banner start folded on a phone, like the other panels.
  const war = createWarStore({ open: !window.matchMedia(PHONE_QUERY).matches });
  const inspect = createInspectStore();
  /** What the Predators panel tells the player once: refusals, the bird landing, a colony too small. */
  const predatorWatch = new PredatorWatch();
  /** The control that had the focus when the card opened (a room chip, say): Escape gives it back. */
  let inspectReturn: HTMLElement | null = null;
  const closeInspect = (): void => {
    if (inspect.get().target === null) return;
    inspect.set(clearInspect(inspect.get()));
    client?.stopInspect();
    client?.stopInspectCell();
    renderer?.setCellMarker(null);
    const back = inspectReturn;
    inspectReturn = null;
    if (back !== null && back.isConnected && !back.hidden && back.style.visibility !== 'hidden') {
      back.focus({ preventScroll: true });
    } else focusCanvas();
  };
  // Blueprint tool (protocol 5): a drag or click becomes a draft, Confirm sends the intents.
  const bp = createBlueprintStore();
  const bpCounts = { pending: 0, pieces: 0 };
  /** Counters the e2e tests read (`__formicarium.stats`). */
  const stats = {
    brushIntents: 0,
    brushAcks: 0,
    focusIntents: 0,
    policyAcks: 0,
    blueprintIntents: 0,
    blueprintAcks: 0,
    siteIntents: 0,
    predatorIntents: 0,
  };
  const isAirCell = (x: number, y: number): boolean => {
    const c = renderer?.soilCellAt(x, y);
    return c !== null && c !== undefined && (c.soil & 15) === 0;
  };
  const makeDraft = (a: Cell, b: Cell): void => {
    const r = renderer;
    const sec = r?.soilSection;
    if (r === null || sec === null || sec === undefined) return;
    const { mode, tag } = bp.get();
    let rect: CellRect | null = null;
    if (mode === 'dig' || mode === 'cancel') rect = normalizeDrag(a, b, sec);
    else if (mode === 'room') {
      if (isAirCell(b.x, b.y)) rect = { x0: b.x, y0: b.y, x1: b.x + 1, y1: b.y + 1 };
    } else {
      const e = findEntranceCell(b, isAirCell, sec);
      if (e !== null) rect = { x0: e.x, y0: e.y, x1: e.x + 1, y1: e.y + 1 };
    }
    if (rect === null) {
      bp.set(discarded());
      return;
    }
    const st = r.blueprintStats(rect);
    const draft: BlueprintDraft = { mode, rect, tag };
    bp.set({
      ...discarded(),
      draft,
      stats: st === null ? null : { toDig: st.toDig, blocked: st.blocked, marked: st.marked },
      status: { kind: 'idle' },
    });
  };
  const confirmDraft = (): void => {
    const d = bp.get().draft;
    const c = client;
    const r = renderer;
    if (d === null || c === null || r === null) return;
    const intents = blueprintIntents(d, r.currentViewLayer - 2);
    if (intents.length === 0) {
      bp.set(discarded());
      return;
    }
    for (const i of intents) c.send(i);
    bpCounts.pending += intents.length;
    bpCounts.pieces = intents.length;
    stats.blueprintIntents += intents.length;
    bp.set({ ...discarded(), status: { kind: 'idle' } });
  };
  /** The rectangle the canvas shows for the blueprint state: a drag, a keyboard anchor or the draft. */
  const syncBlueprintPreview = (): void => {
    const r = renderer;
    if (r === null) return;
    const s = bp.get();
    const sec = r.soilSection;
    let rect: CellRect | null = null;
    if (s.draft !== null) {
      rect = s.draft.rect;
      if (s.draft.mode === 'room') {
        const room = r.roomAtCell(rect.x0, rect.y0);
        if (room !== null) rect = { x0: room.x0, y0: room.y0, x1: room.x1, y1: room.y1 };
      }
    } else if (s.drag !== null && sec !== null) rect = normalizeDrag(s.drag.a, s.drag.b, sec);
    else if (s.anchor !== null)
      rect = { x0: s.anchor.x, y0: s.anchor.y, x1: s.anchor.x + 1, y1: s.anchor.y + 1 };
    const mode = s.draft?.mode ?? s.mode;
    r.setBlueprintPreview(rect === null ? null : { kind: previewKind(mode), rect, tag: s.tag });
  };
  bp.subscribe(syncBlueprintPreview);
  // A language switch (the HUD buttons call setLocale): remember it and redraw what the HUD
  // does not own: the document, the canvas texts and the canvas help.
  onLocaleChange((locale) => {
    rememberLocale(storage, locale);
    applyDocumentLocale();
    renderer?.setLabels(rendererLabels());
    const help = document.getElementById(CANVAS_HELP_ID);
    if (help !== null)
      help.textContent = canvasHelpText(store.get().nestLayer !== null, store.get().view === '3d');
    // both the flat canvas and the 3D one (a 3D canvas made later reads the live language)
    for (const c of document.querySelectorAll(`canvas[aria-describedby='${CANVAS_HELP_ID}']`))
      c.setAttribute('aria-label', t('app.canvasLabel'));
  });
  tutorial = createTutorialGlue({
    store,
    client: () => client,
    renderer: () => renderer,
    war,
    inspect,
    savesStore,
    storage,
    param: params.tutorial,
    scenario: params.scenario,
    seed: params.seed,
    localeChosen: savedLocale(storage) !== null,
    introDismissed: introDismissed(storage),
    navigate: (search) => {
      location.search = search;
    },
    search: (choice) => withoutLoad(worldSearch(location.search, choice)) || '?',
    focusCanvas,
    cameraFraming: () => cameraFramingPending,
    ...(STUBS_ENABLED
      ? { timeScale: Number(new URLSearchParams(location.search).get('hintScale')) || 1 }
      : {}),
  });
  // "Skip to next event": the reason a skip stopped stays in the time bar for a few seconds.
  const SKIP_NOTICE_MS = 8000;
  let skipNoticeTimer = 0;
  const showSkipNotice = (notice: SkipNotice | null): void => {
    window.clearTimeout(skipNoticeTimer);
    store.set({ skipNotice: notice });
    if (notice !== null)
      skipNoticeTimer = window.setTimeout(() => store.set({ skipNotice: null }), SKIP_NOTICE_MS);
  };
  const toggleSkip = (): void => {
    const st = store.get();
    if (st.skipping) {
      client?.skip(false);
      return;
    }
    const block = skipBlock(st);
    if (block !== null) {
      showSkipNotice(skipBlockNotice(block));
      return;
    }
    showSkipNotice(null);
    client?.skip(true);
  };
  mountHud(
    hud,
    store,
    {
      onPause: (paused) => client?.setPaused(paused),
      onSkip: (on) => {
        if (on) showSkipNotice(null);
        client?.skip(on);
      },
      onSkipBlocked: (block) => showSkipNotice(skipBlockNotice(block)),
      onSpeed: (level) => {
        tutorial?.noteSpeed(level);
        client?.setSpeed(level);
      },
      onReleaseFocus: focusCanvas,
      onExportLog: exportLog,
      onNewWorld: startNewWorld,
      onResetView: () => renderer?.fitContent(coveredAtTop()),
      onZoom: (factor) => {
        const c = renderer?.viewCentre;
        if (c) renderer?.zoomAbout(factor, c.x, c.y);
      },
      onOpenSaves: () => {
        savesStore.set({ open: true });
        saves.onOpen();
      },
      onUiScale: (percent) => {
        applyUiScale(percent);
        rememberUiScale(storage, percent as UiScale);
      },
      onToggleView: () => toggleView(),
      onView: (view) => void setView(view, true),
      onRotate: (dir) => renderer?.rotateStep(dir),
      onTilt: (dir) => renderer?.tiltStep(dir),
      onQuality: (quality: QualityId) => {
        renderer?.setQuality(quality);
        rememberQuality(storage, quality);
      },
      onStartTutorial: () => {
        if (store.get().introOpen) rememberIntroDismissed(storage);
        if (store.get().introOpen || !needsNewWorldConfirm(store.get().tick)) {
          tutorial?.menuStart();
          return;
        }
        store.set({ confirmNew: tutorialChoice('meadow', 'm1', 1) });
      },
      onContinueTutorial: () => tutorial?.menuContinue(),
      onRestartTutorial: () => tutorial?.menuRestart(),
      onTips: (on) => tutorial?.hints.setEnabled(on),
      onTipsReset: () => tutorial?.hints.reset(),
      onTutorialContinue: () => tutorial?.controller.continueAfterWar(),
      onDismissIntro: () => {
        store.set({ introOpen: false });
        rememberIntroDismissed(storage);
      },
      onReload: () => location.reload(),
    },
    colony,
    {
      mission: missionSlot(
        (tutorial as TutorialGlue).controller,
        (tutorial as TutorialGlue).resolver,
      ),
      war: {
        store: war,
        onOverlayColony: (c) => {
          tutorial?.noteOverlaySwitch();
          war.set({ overlayColony: c });
        },
      },
      policy: { onPolicy: (key, value) => client?.setPolicy(key, value) },
      inspect: {
        store: inspect,
        handlers: {
          onClose: closeInspect,
          onLocate: (x, y) => renderer?.lookAt(x, y),
          onLocateRoom: () => {
            const target = inspect.get().target;
            const mid = target?.kind === 'room' ? nestDetail.roomCentre(target.room) : null;
            if (mid !== null) renderer?.lookAt(mid.x, mid.y);
          },
          // Tag room: the Blueprint tool in room mode, then a click in the room tags it
          onTagRoom: () => {
            closeInspect();
            store.set({ tool: 'blueprint' });
            bp.set({ mode: 'room', ...discarded() });
          },
        },
      },
      blueprint: {
        store: bp,
        handlers: {
          onConfirm: () => confirmDraft(),
          onDiscard: () => bp.set(discarded()),
          onMode: (mode: BlueprintMode) => bp.set({ mode, ...discarded() }),
          onReleaseFocus: focusCanvas,
        },
      },
    },
  );

  if (params.unknownScenario !== null) {
    store.set({ problem: { kind: 'unknownScenario', detail: params.unknownScenario } });
    return;
  }
  if (params.replay !== null || params.replayRejected) {
    await replayMode(store, params.replay);
    return;
  }
  try {
    const start = async (
      load: Extract<SaveInspection, { ok: true }> | null,
    ): Promise<SimClient> => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      try {
        return await SimClient.create(
          load !== null && loadFile !== null
            ? {
                worker: worker as unknown as WorkerLike,
                seed: load.header.seed,
                capacity: load.header.capacity,
                load: loadFile,
              }
            : {
                worker: worker as unknown as WorkerLike,
                scenario: params.scenario,
                seed: params.seed,
                capacity: capacityFor(params.scenario, params.antCount),
                ...(params.antCount === undefined ? {} : { antCount: params.antCount }),
                ...(params.predators ? { predators: true } : {}),
              },
        );
      } catch (error) {
        worker.terminate();
        throw error;
      }
    };
    let c: SimClient;
    try {
      c = await start(loadInfo);
    } catch (error) {
      if (loadInfo === null || !(error instanceof LoadRefusedError)) throw error;
      // the worker refused the file: say why and start the default world instead
      loadNote = {
        key: error.reason === undefined ? 'saves.refusal.corrupt' : refusalKey(error.reason),
      };
      loadInfo = null;
      loadFile = null;
      showWorld(params.scenario, params.seed, params.antCount);
      c = await start(null);
    }
    client = c;
    {
      // the Predators switch of this run: no tool without one in the world, a disabled one when it is off
      const run = store.get().scenario;
      const has = predatorsSwitchOf(run) !== 'hidden' && predatorsOffered();
      store.set({
        predators: !has ? 'hidden' : c.predators ? 'on' : 'off',
        predatorNightFraction: nightFractionOf(run),
        // a loaded save keeps its own flag; a new run follows the URL, so a real sim that
        // cannot run predators yet does not flip the switch of the next world
        ...(has && loadId !== null ? { draftPredators: c.predators } : {}),
      });
    }
    savesStore.set({ canSave: c.canSave, saveUnsupported: !c.canSave });
    if (loadId !== null) {
      if (loadNote === null && loadInfo !== null) {
        savesToast(savesStore, 'info', { key: 'saves.toast.loaded' });
        const meta = (await manager.list().catch(() => [])).find((m) => m.id === loadId);
        playMs = meta?.playTimeMs ?? 0;
      }
      // a picked file was a one-shot hand-over; a slot stays in the URL so a reload reopens it
      const keep = loadId !== 'pending-load' && loadInfo !== null;
      if (loadId === 'pending-load') void manager.dropStash().catch(() => undefined);
      if (!keep) history.replaceState(null, '', location.pathname + withoutLoad(location.search));
    }
    if (loadNote !== null) savesToast(savesStore, 'error', loadNote);
    // Unpaused play time and the 5-minute autosave (ADR-007 section 5.3).
    let lastBeat = performance.now();
    setInterval(() => {
      const now = performance.now();
      const dt = now - lastBeat;
      lastBeat = now;
      // not before the worker has reported once: loading time is not play time
      const running = !store.get().paused && client?.status != null;
      if (running) playMs += dt;
      // autosave rests during the tutorial, so the player's own autosaves stay as they are
      if (
        client?.canSave === true &&
        savesStore.get().autosaveOn &&
        !tutorial?.isActive() &&
        clock.advance(dt, running)
      )
        void saves.autosave('timer');
    }, 1000);
    // "New world" over a run worth keeping: autosave first and go on; if nothing could be saved
    // the existing confirm dialog (with the log export) stays.
    let newWorldBusy = false;
    let dialogAfterFailure = false;
    store.subscribe((s) => {
      if (s.confirmNew === null) {
        dialogAfterFailure = false;
        return;
      }
      if (newWorldBusy || dialogAfterFailure) return;
      const choice = s.confirmNew;
      if (tutorial?.isActive()) {
        // leaving a tutorial run never asks or autosaves: there is nothing to lose
        store.set({ confirmNew: null });
        goNewWorld(choice);
        return;
      }
      newWorldBusy = true;
      store.set({ confirmNew: null });
      void saves.autosave('newWorld').then((ok) => {
        newWorldBusy = false;
        if (ok)
          setTimeout(() => goNewWorld(choice), 700); // long enough to read "autosaved"
        else {
          dialogAfterFailure = true;
          store.set({ confirmNew: choice });
        }
      });
    });
    const world = await c.whenWorld();
    // A renderer that cannot start (no WebGL) must not take the HUD, the worker or the clock
    // with it: the sim keeps running and the message is shown over the canvas area only.
    let r: ViewHost | null = null;
    try {
      const r2d = await Renderer.create(view, {
        worldWidthCm: world.widthPu / PU_PER_CM,
        worldHeightCm: world.heightPu / PU_PER_CM,
        labels: rendererLabels(),
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      r = new ViewHost({
        renderer2d: r2d,
        // the three.js chunk is fetched on first use only (ADR-012 section 4.1)
        load3d: () => import('@formicarium/render3d'),
        parent: view,
        worldWidthCm: world.widthPu / PU_PER_CM,
        worldHeightCm: world.heightPu / PU_PER_CM,
        quality: store.get().quality,
        forced2d,
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        labels: rendererLabels,
        prepareCanvas: (canvas) => makeCanvasReachable(view, canvas),
        onSwitch: (v) => onViewSwitched(v),
        onFallback: (reason) => onViewFallback(reason),
      });
    } catch (error) {
      store.set({
        problem: {
          kind: 'noWebgl',
          detail: error instanceof Error ? error.message : String(error),
        },
      });
    }
    renderer = r;
    // room chips: one DOM layer over both renderers (nest-detail-view 3.1, decision D1)
    const roomChips =
      r === null
        ? null
        : new RoomChipsLayer({
            parent: view,
            rects: () => (r as ViewHost).roomRects(),
            canvas: () => ({
              w: (r as ViewHost).canvas.clientWidth,
              h: (r as ViewHost).canvas.clientHeight,
            }),
            insets: () => (r as ViewHost).viewInsets,
            nameOf: (tag) => {
              const name = ZONE_NAMES[tag];
              return name === undefined ? t('nest.room') : t(`nest.zone.${name}` as MessageKey);
            },
            groupLabel: () => t('room.chipsGroup'),
            countOf: (id) => nestDetail.occupancy.workersIn(id),
            observedOf: (id) => nestDetail.observedOf(id, performance.now()),
            labelOf: (name, count) =>
              count === null ? name : plural('room.chipLabel', count, { name }),
            onActivate: (id) => openRoom(id, { keyboard: true }),
          });
    r?.setWorld(world);
    // terrain and water (ADR-012 section 5): what arrived before the view existed, then the rest
    if (r !== null) {
      for (const part of c.terrainParts) r.setTerrain(part);
      if (c.water !== null) r.setWater(c.water);
    }
    c.onTerrain((part) => r?.setTerrain(part));
    c.onWater((water) => r?.setWater(water));
    if (r) makeCanvasReachable(view, r.canvas);
    applyNest(world);
    if (r !== null && window.matchMedia(PHONE_QUERY).matches) {
      // a portrait phone starts on the nest and the food, not on the whole (square) plot
      const first = r;
      cameraFramingPending = true;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          syncInsets();
          first.fitContent(coveredAtTop());
          cameraFramingPending = false;
        }),
      );
    }
    const bindEscape = (canvas: HTMLCanvasElement, signal: AbortSignal): void =>
      listenOn(canvas, signal, 'keydown', (e) => {
        const hasNest = store.get().nestLayer !== null;
        // Tab is never taken (it moves focus, WCAG 2.1.2); N switches the view (window handler).
        // Escape leaves the canvas for the tools toggle.
        if (
          hasNest &&
          e.key === 'Escape' &&
          inspect.get().target === null &&
          store.get().tool !== 'inspect' &&
          store.get().tool !== 'blueprint'
        ) {
          // (with an inspect card open, or the inspect or blueprint tool on, Escape is the tool's first)
          (
            document.getElementById('btn-tools-toggle') ?? document.getElementById('btn-menu')
          )?.focus();
        }
      });
    Object.assign(globalThis, {
      __formicarium: {
        client: c,
        renderer: r,
        view: r,
        stats,
        store,
        colony,
        inspect,
        blueprint: bp,
        war,
        theme: themeController(),
        safeRect,
      },
    });
    // Soil of the viewed nest (protocol 5): streamed while its view is open, drawn by the renderer.
    let soilNest = -1;
    let openRoom: (
      id: number,
      opts: { keyboard: boolean; cell?: { x: number; y: number } },
    ) => void = () => undefined;
    let syncRoomViews: () => void = () => undefined;
    const syncSoil = (): void => {
      const layer = r?.currentViewLayer ?? 0;
      const want = layer === 0 ? -1 : layer - 2;
      if (want !== soilNest) {
        soilNest = want;
        nestDetail.setNest(want);
        if (want < 0) colony.set({ where: null });
        if (want < 0) c.stopSoil();
        else c.subscribeSoil(want);
      }
      const ready = r !== null && r.soilSection !== null;
      if (ready !== store.get().soilReady) store.set({ soilReady: ready });
    };
    afterLayer = () => {
      syncSoil();
      syncBlueprintPreview();
    };
    c.onSoil((soil) => {
      r?.setSoil(soil);
      nestDetail.setSoil(soil);
      syncSoil();
      syncBlueprintPreview();
    });
    // Work marks (nest-detail-view 3.2): on in the nest view, off on the surface, remembered per view
    const workSync = new WorkMarksSync(storage);
    const badgePx = window.matchMedia('(pointer: coarse)').matches ? 12 : 11;
    // per-room counts of the viewed nest (ADR-014): the chips read them each frame, the room
    // card and the colony panel are refreshed here (the worker sends at most 2 per second)
    c.onOccupancy((occ, tick) => {
      nestDetail.applyOccupancy(occ, performance.now(), tick);
      syncRoomViews();
    });
    c.onLoaded(() => {
      nestDetail.history.clear();
      colony.set({ history: [] });
      predatorWatch.reset();
    });
    store.subscribe((st) => {
      r?.setClimateMode(st.roomColour);
      r?.setWorkMarks({ on: st.workMarks, isolate: st.workIsolate, badgePx });
      const marksPatch = workSync.step(st.viewLayer, st.workMarks);
      if (marksPatch !== null) store.set(marksPatch);
      // the blueprint tool exists only in a nest view that has soil
      if (st.tool === 'blueprint' && !(st.viewLayer !== 0 && st.soilReady))
        store.set({ tool: 'pan' });
      // the Predator tool works on the surface of a run that has predators
      if (st.tool === 'predator' && (st.predators !== 'on' || st.viewLayer !== 0))
        store.set({ tool: 'pan' });
      if (
        st.tool !== 'blueprint' &&
        (bp.get().draft !== null || bp.get().drag !== null || bp.get().anchor !== null)
      )
        bp.set(discarded());
    });
    // Founding story: banners, the run-end screen and the site pick read these aggregates.
    let living = false;
    updateFounding = () => {
      const st = store.get();
      const input: FoundingInput = {
        panel: st.nestBuild,
        living,
        nestAvailable: st.nestLayer !== null,
      };
      const model = nextFounding(st.founding, input);
      if (
        model === st.founding &&
        input.living === st.foundingInput.living &&
        input.nestAvailable === st.foundingInput.nestAvailable &&
        input.panel === st.foundingInput.panel
      )
        return;
      store.set({ founding: model, foundingInput: input });
      if (!model.siteChosen) r?.setSiteMarker(null);
      const help = document.getElementById(CANVAS_HELP_ID);
      if (help !== null) help.textContent = canvasHelpText(st.nestLayer !== null, st.view === '3d');
    };
    const pickSiteAt = (xCm: number, yCm: number): void => {
      const w = c.world;
      if (w === null) return;
      const x = Math.min(Math.max(Math.round(xCm * PU_PER_CM), 0), w.widthPu);
      const y = Math.min(Math.max(Math.round(yCm * PU_PER_CM), 0), w.heightPu);
      c.send({ kind: 'nestSite', colony: COLONY, x, y });
      stats.siteIntents++;
      r?.setSiteMarker({ x: x / PU_PER_CM, y: y / PU_PER_CM });
      store.set({ founding: chooseSite(store.get().founding) });
    };

    store.set(r ? { bridge: c.mode, zoom: r.camera.zoom } : { bridge: c.mode });
    const tut = tutorial as TutorialGlue;
    Object.assign((globalThis as { __formicarium?: object }).__formicarium ?? {}, {
      tutorial: tut,
    });
    const tutorialRoot = document.createElement('div');
    tutorialRoot.id = 'tutorial-root';
    document.body.appendChild(tutorialRoot);
    mountTutorial(tutorialRoot, {
      tutorial: tut.controller,
      hints: tut.hints,
      resolver: tut.resolver,
      onClosed: focusCanvas,
    });
    tut.start();
    if (params.tutorial !== null && params.scenario.startsWith('tutorial-'))
      store.set({ draftScenario: 'trail-toy' }); // the World menu does not list the tutorial worlds
    let shownZoom = r?.camera.zoom ?? 1;
    r?.setViewListener((cam) => {
      if (Math.abs(cam.zoom - shownZoom) > shownZoom * 0.01) {
        shownZoom = cam.zoom;
        store.set({ zoom: cam.zoom });
      }
    });
    c.onStatus((s) =>
      store.set({
        speed: s.speed,
        paused: s.paused,
        lagTicks: s.lagTicks,
        tickMs: s.tickMsAvg,
        skipping: s.skipping === true,
        // the tick the skip began at: the first status that says "skipping" carries it
        ...(s.skipping === true && !store.get().skipping ? { skipFromTick: s.tick } : {}),
      }),
    );
    c.onSkipEnd((_tick, event, detail) =>
      showSkipNotice(event === SkipEvent.CANCELLED ? null : { event, detail }),
    );
    // War (layout 5): the panel words drive the war UI, the tint and the nest markers. In a normal
    // scenario every war word is 0, so nothing of this shows.
    let warSeen = false;
    const syncWar = (a: Int32Array): void => {
      const panel = readWarPanel(a);
      const active = isWar(panel);
      if (!active && !warSeen) return;
      if (!samePanel(war.get().panel, panel)) war.set({ panel: active ? panel : null });
      if (!active) return;
      const observer = isObserver(panel);
      const hud = store.get();
      if (!warSeen) {
        warSeen = true;
        // a war starts with the two fields that matter in it: territory and alarm
        store.set({
          warActive: true,
          warObserver: observer,
          overlays: [PheromoneType.Home, PheromoneType.Alarm],
          ...(observer ? {} : { brushType: PheromoneType.Alarm }),
        });
        r?.setWar(panel.colonyCount);
      } else if (hud.warObserver !== observer) store.set({ warObserver: observer });
      if (observer && store.get().tool === 'brush') store.set({ tool: 'pan' });
      const nests: WarNestView[] = panel.colonies.map((row, i) => ({
        colony: i,
        pressureQ8: row.raidPressureQ8,
        nestState: row.nestState,
      }));
      r?.setWarNests(nests);
    };
    // Predators (ADR-015): the panel words drive the colony panel lines, the refusal and bird
    // notices and the animal inspect card. In a run without predators every word is 0.
    const say = (keys: readonly MessageKey[]): void => {
      for (const key of keys) savesToast(savesStore, 'info', { key });
    };
    const syncPredators = (a: Int32Array): void => {
      if (!c.predators) return;
      const p: PredatorPanel = readPredatorPanel(a);
      if (!p.enabled) return;
      say(predatorWatch.update(p));
      if (!shallowEqual(p, colony.get().predators)) colony.set({ predators: p });
      const target = inspect.get().target;
      if (target?.kind !== 'animal') return;
      // the card follows its row; a freed row or another generation means the animal is gone
      let row: ReturnType<typeof readAnimalRow> | null = null;
      const frame = c.reader.acquire();
      if (frame !== null) {
        try {
          const r0 = readAnimalRow(frame.latest.animals, target.slot);
          row = (r0.flags & AnimalRowFlag.ALIVE) !== 0 && r0.gen === target.gen ? r0 : null;
        } finally {
          c.reader.release();
        }
      }
      inspect.set(applyAnimal(inspect.get(), row));
    };
    c.onAggregates((a) => {
      tutorial?.noteAggregates(a);
      const none =
        (a[Agg.CHECKPOINT_TICK] as number) < 0 ||
        ((a[Agg.CHECKPOINT_HASH_A] as number) === 0 && (a[Agg.CHECKPOINT_HASH_B] as number) === 0);
      store.set({
        skipped: a[Agg.SKIPPED_PUBLISHES] ?? 0,
        carrying: a[Agg.ANTS_CARRYING] ?? 0,
        delivered: a[Agg.FOOD_DELIVERED] ?? 0,
        remaining: a[Agg.FOOD_REMAINING] ?? 0,
        chunks: a[Agg.ACTIVE_FIELD_CHUNKS] ?? 0,
        checkpointTick: none ? -1 : (a[Agg.CHECKPOINT_TICK] as number),
        checkpointHash: none
          ? ''
          : formatHash(a[Agg.CHECKPOINT_HASH_A] as number, a[Agg.CHECKPOINT_HASH_B] as number),
        phaseUs: Array.from(a.subarray(Agg.PHASE_US_FIRST, Agg.PHASE_US_LAST + 1)),
      });
      syncWar(a);
      syncPredators(a);
      const nb: NestBuildPanel = readNestBuildPanel(a);
      if (!shallowEqual(nb, store.get().nestBuild)) {
        store.set({ nestBuild: nb });
        updateFounding();
      }
    });
    c.onError((code, message) => {
      // a refused save is the saves service's toast, never the worker-crash card
      if (code === 'save_failed') return;
      store.set({ error: `${code}: ${message}` });
      if (code === 'bad_intent') {
        if (message.startsWith('brush:')) {
          tutorial?.noteRefused();
          r?.rejectStrokePreview();
          if (isWar(war.get().panel)) {
            war.set({ notice: 'brushRefused' });
            setTimeout(() => war.set({ notice: null }), 5000);
          }
        }
        if (message.startsWith('blueprint:')) {
          bpCounts.pending = Math.max(0, bpCounts.pending - 1);
          bp.set({
            status: { kind: 'rejected', detail: message.slice('blueprint:'.length).trim() },
          });
        }
        return; // one refused intent does not stop the run
      }
      store.set({ problem: { kind: 'worker', detail: message } });
    });
    c.onWorld((w) => {
      r?.setWorld(w);
      applyNest(w);
    });
    // Colony panel (protocol v3): shown only while a living colony runs. Inspect: `client.inspect(id)`.
    c.onColonyPanel((d) => {
      colony.set({ panel: d.living ? d.panel : null });
      if (d.living && nestDetail.offerPanel(d.tick, d.panel))
        colony.set({ history: nestDetail.chartHistory() });
      syncRoomViews();
      if (d.living !== living) {
        living = d.living;
        updateFounding();
      }
      r?.setNestStores(
        storeLevel(d.panel.storeSugarUg, d.panel.targetSugarUg),
        storeLevel(d.panel.storePreyUg, d.panel.targetPreyUg),
      );
      if (inspect.get().target?.kind === 'pile' || inspect.get().target?.kind === 'zone') {
        inspect.set(tablesOf(d));
      }
    });
    c.onCellInfo((res) => {
      inspect.set(applyCellAnswer(inspect.get(), { nest: res.nest, x: res.x, y: res.y }, res.info));
    });
    c.onFields((tick, entries) => {
      r?.applyFields(entries);
      r?.fieldsApplied(tick);
    });
    c.onIntentAck((_seq, tick, kind) => {
      if (kind === 'policy') stats.policyAcks++;
      if (kind === 'blueprint') {
        stats.blueprintAcks++;
        bpCounts.pending = Math.max(0, bpCounts.pending - 1);
        if (bpCounts.pending === 0 && bp.get().status.kind !== 'rejected')
          bp.set({ status: { kind: 'sent', pieces: bpCounts.pieces } });
      }
      if (kind !== 'brush') return;
      tutorial?.noteAck(kind, tick);
      stats.brushAcks++;
      r?.ackStrokePreview(tick);
    });

    // Overlay types: the renderer draws them, the worker streams them.
    let overlays: number[] = [];
    let overlayColony = -1;
    const syncOverlays = (all: number[]): void => {
      // the alarm field exists only in a war
      const next = store.get().warActive ? all : all.filter((t) => t !== PheromoneType.Alarm);
      const viewed = store.get().warActive ? war.get().overlayColony : COLONY;
      if (
        viewed === overlayColony &&
        next.length === overlays.length &&
        next.every((t, i) => t === overlays[i])
      )
        return;
      overlays = next;
      overlayColony = viewed;
      r?.setOverlayColony(viewed);
      r?.setOverlayTypes(next);
      c.setOverlay(viewed, next as PheromoneType[]);
    };
    syncOverlays(store.get().overlays);
    store.subscribe((s) => syncOverlays(s.overlays));
    war.subscribe(() => syncOverlays(store.get().overlays));

    /** The Predator tool's drop: one `placePredator` intent at a surface point (cm). */
    const letLoosePredator = (xCm: number, yCm: number): void => {
      const st = store.get();
      const w = c.world;
      if (w === null || r === null) return;
      const tool = predatorToolState({
        predators: st.predators,
        viewLayer: r.currentViewLayer,
        tick: st.tick,
        nightFraction: st.predatorNightFraction,
      });
      if (tool.disabled) return;
      const night = tool.kindDisabled[st.predatorKind];
      if (night !== undefined) {
        say([night]); // the bird at night: told here, nothing is sent
        return;
      }
      const x = Math.min(Math.max(Math.round(xCm * PU_PER_CM), 0), w.widthPu);
      const y = Math.min(Math.max(Math.round(yCm * PU_PER_CM), 0), w.heightPu);
      c.send({ kind: 'placePredator', animal: st.predatorKind, x, y });
      stats.predatorIntents++;
      say(predatorWatch.noteDrop());
    };

    const controlOptions = (): Omit<ControlsOptions, 'target' | 'renderer'> => ({
      // the brush paints the surface fields: in the nest view the primary pointer pans
      getTool: () =>
        r?.currentViewLayer === 0 && store.get().tool === 'brush'
          ? 'brush'
          : store.get().tool === 'blueprint' && r?.currentViewLayer !== 0
            ? 'select'
            : 'pan',
      onSelect: (phase, x, y) => {
        const sec = r?.soilSection;
        if (r === null || sec === null || sec === undefined) return;
        const cell = r.screenToCell(x, y, phase !== 'start');
        if (cell === null) return;
        const s = bp.get();
        if (phase === 'start')
          bp.set({ ...discarded(), status: { kind: 'idle' }, drag: { a: cell, b: cell } });
        else if (phase === 'move') {
          if (s.drag !== null) bp.set({ drag: { a: s.drag.a, b: cell } });
        } else {
          const a = s.drag?.a ?? cell;
          bp.set({ drag: null });
          makeDraft(a, cell);
        }
      },
      getBrushRadiusCm: () => store.get().brushRadius * FIELD_CELL_CM,
      onStroke: (points) => {
        const s = store.get();
        if (s.warObserver) return; // watching: there is no colony of yours to paint for
        const intent: IntentPayload = {
          kind: 'brush',
          pheromone: s.brushType,
          colony: playerColonyOf(war.get().panel) ?? COLONY,
          layer: 0,
          strength: s.brushStrength,
          radiusCells: s.brushRadius,
          points,
        };
        c.send(intent);
        tutorial?.noteStroke(s.brushType, s.brushRadius, points);
        // Show the stroke at once: it only reaches the field when its tick runs (never, while
        // paused). The preview fades out when the real field has caught up.
        (r as ViewHost).addStrokePreview(points, s.brushRadius * FIELD_CELL_CM, s.brushType);
        stats.brushIntents++;
      },
      onSpaceTap: () => {
        const st = store.get();
        if (st.skipping) {
          // Space during a skip stops it and leaves the game paused
          c.skip(false);
          if (!st.paused) c.setPaused(true);
        } else c.setPaused(!st.paused);
      },
      onTap: (x, y) => {
        if (store.get().tool === 'inspect') return; // a click inspects; it does not travel
        if (store.get().tool === 'predator') {
          // a click lets the picked predator loose there (surface only; the tool says why when it cannot)
          const w = (r as ViewHost).screenToWorld(x, y);
          letLoosePredator(w.x, w.y);
          return;
        }
        const st = store.get();
        if ((r as ViewHost).currentViewLayer === 0 && canPickSite(st.foundingInput, st.founding)) {
          const w = (r as ViewHost).screenToWorld(x, y);
          pickSiteAt(w.x, w.y); // the queen waits for a site: a click on the ground picks it
          return;
        }
        const layer = (r as ViewHost).layerAtPoint(x, y);
        if (layer !== null) showLayer(layer);
      },
    });

    // Inspect: a click (not a drag) with the inspect tool, or Enter at the view centre, picks the
    // nearest entity of the viewed layer, else a food pile, else a nest zone; empty ground closes.
    const select = (target: InspectTarget): void => {
      if (inspect.get().target === null) {
        const a = document.activeElement;
        inspectReturn =
          a instanceof HTMLElement && a !== document.body && a !== r?.canvas ? a : null;
      }
      const tables = c.colonyPanel;
      inspect.set({ ...selectInspect(inspect.get(), target), ...(tables ? tablesOf(tables) : {}) });
      if (target.kind === 'entity') void c.inspect(target.id);
      else c.stopInspect();
      // a room card keeps the clicked cell for its "Cell details" disclosure
      const cellAt =
        target.kind === 'cell'
          ? target
          : target.kind === 'room' && target.cell !== undefined
            ? { nest: target.nest, ...target.cell }
            : null;
      if (cellAt !== null) c.inspectCell(cellAt.nest, cellAt.x, cellAt.y);
      else c.stopInspectCell();
      r?.setCellMarker(cellAt === null ? null : { x: cellAt.x, y: cellAt.y });
      if (window.matchMedia(PHONE_QUERY).matches) store.set({ debugOpen: false });
    };
    c.onInspect((res) => {
      let starving = false;
      const frame = c.reader.acquire();
      if (frame !== null) {
        try {
          const flags = entityFlagsOf(frame.latest, res.id);
          starving = flags !== null && (flags & EntityFlag.STARVING) !== 0;
        } finally {
          c.reader.release();
        }
      }
      inspect.set(applyAnswer(inspect.get(), { ...res, starving }));
    });
    let pendingPick: { xCm: number; yCm: number; radiusCm: number } | null = null;
    const requestPick = (xCm: number, yCm: number, radiusPx: number): void => {
      pendingPick = { xCm, yCm, radiusCm: radiusPx / (r as ViewHost).camera.zoom };
    };
    // On a phone the inspect card takes the bottom (or the left) of the view: bring the picked
    // thing into the free area that is left, once the card has been laid out and measured.
    const keepInView = (xCm: number, yCm: number): void => {
      if (!window.matchMedia(PHONE_QUERY).matches) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const rr = r;
          if (rr === null) return;
          syncInsets();
          // in a nest the point is a cell: 3D has to project it onto the slice
          let sx: number;
          let sy: number;
          if (rr.currentViewLayer !== 0) {
            ({ x: sx, y: sy } = rr.cellToScreen(xCm, yCm));
          } else {
            const cam = rr.camera;
            const c = rr.viewCentre;
            sx = (xCm - cam.x) * cam.zoom + c.x;
            sy = (yCm - cam.y) * cam.zoom + c.y;
          }
          const i = published;
          const pad = 24;
          const inside =
            sx >= i.left + pad &&
            sx <= window.innerWidth - i.right - pad &&
            sy >= i.top + pad &&
            sy <= window.innerHeight - i.bottom - pad;
          if (!inside) rr.lookAt(xCm, yCm);
        }),
      );
    };
    // Room card (nest-detail-view 3.3): a room of the viewed nest, from a click in it or Enter on its chip.
    const refreshRoomCard = (): void => {
      const target = inspect.get().target;
      if (target === null || target.kind !== 'room') return;
      const input = nestDetail.roomCardInput(target.room, colony.get().panel, performance.now());
      if (input === null)
        closeInspect(); // the room went away with a rebuild of the nest
      else inspect.set({ room: input });
    };
    openRoom = (id, opts) => {
      const layer = r?.currentViewLayer ?? 0;
      if (r === null || layer === 0) return;
      const input = nestDetail.roomCardInput(id, colony.get().panel, performance.now());
      if (input === null) return;
      select({
        kind: 'room',
        nest: layer - 2,
        room: id,
        ...(opts.cell === undefined ? {} : { cell: opts.cell }),
      });
      inspect.set({ room: input, focusCard: opts.keyboard });
      // Centre the room (in 3D the camera moves along the slice and keeps facing it).
      const mid = nestDetail.roomCentre(id);
      if (mid !== null) {
        if (opts.keyboard) {
          r.lookAt(mid.x, mid.y);
          centreHold = { x: mid.x, y: mid.y, until: performance.now() + 1500 };
        } else keepInView(mid.x, mid.y);
      }
    };
    const syncWhere = (): void => {
      const w = nestDetail.whereView(colony.get().panel?.workersOutside ?? 0);
      if (JSON.stringify(w) !== JSON.stringify(colony.get().where)) colony.set({ where: w });
    };
    syncRoomViews = () => {
      syncWhere();
      refreshRoomCard();
    };
    const resolvePick = (views: SlotViews | null): void => {
      const p = pendingPick;
      pendingPick = null;
      if (p === null || r === null) return;
      const pickTarget = (target: InspectTarget): void => {
        select(target);
        keepInView(p.xCm, p.yCm);
      };
      const layer = r.currentViewLayer;
      // before the first snapshot (a world still waiting for its founding) there is no entity to pick
      if (views !== null && layer === 0 && c.predators) {
        const hwm = readPredatorPanel(views.aggregates).hwm;
        const a = pickAnimal(views.animals, hwm, p.xCm, p.yCm, p.radiusCm);
        if (a !== null) {
          pickTarget({ kind: 'animal', slot: a.slot, gen: a.gen });
          inspect.set({ animal: readAnimalRow(views.animals, a.slot), animalGone: false });
          return;
        }
      }
      const hit = views === null ? null : pickEntity(views, layer, p.xCm, p.yCm, p.radiusCm);
      if (hit !== null) return pickTarget({ kind: 'entity', id: hit.id });
      const world = c.world;
      const pile = pickPile(world?.piles ?? [], layer, p.xCm, p.yCm, p.radiusCm);
      if (pile !== null) return pickTarget({ kind: 'pile', index: pile });
      // a click inside a room of the viewed nest opens the room card (the cell rows move into it)
      if (layer !== 0) {
        const cell = r.cellOfNestPoint(p.xCm, p.yCm);
        const room = cell === null ? null : r.roomAtCell(cell.x, cell.y);
        if (
          cell !== null &&
          room !== null &&
          isAirCell(cell.x, cell.y) &&
          nestDetail.room(room.id)
        ) {
          openRoom(room.id, { keyboard: false, cell });
          return;
        }
      }
      const zone = pickZone(world?.nests ?? [], layer, p.xCm, p.yCm);
      if (zone !== null) return pickTarget({ kind: 'zone', nest: zone.nest, zone: zone.zone });
      const cell = layer === 0 ? null : r.cellOfNestPoint(p.xCm, p.yCm);
      if (cell !== null) return pickTarget({ kind: 'cell', nest: layer - 2, x: cell.x, y: cell.y });
      // ground of an environment world (2D and 3D): the surface kind and the water over it
      const ground = layer === 0 ? r.surfaceAt(p.xCm, p.yCm) : null;
      if (ground !== null)
        return pickTarget({
          kind: 'ground',
          tx: ground.tx,
          ty: ground.ty,
          feature: ground.feature,
          depthHq: ground.depthHq,
        });
      closeInspect();
    };
    pickSink = resolvePick;
    const bindPicking = (canvas: HTMLCanvasElement, signal: AbortSignal): void => {
      let press: {
        id: number;
        x: number;
        y: number;
        at: number;
        moved: boolean;
        fired: boolean;
      } | null = null;
      let pressTimer: ReturnType<typeof setTimeout> | undefined;
      const pickAtClient = (cx: number, cy: number, kind: 'mouse' | 'touch'): void => {
        const box = canvas.getBoundingClientRect();
        const w = (r as ViewHost).screenToWorld(cx - box.left, cy - box.top);
        requestPick(w.x, w.y, PICK_RADIUS_PX[kind]);
      };
      listenOn(canvas, signal, 'pointerdown', (e) => {
        if (!e.isPrimary) {
          if (press) press.moved = true; // a second finger: a pinch, not a click
          clearTimeout(pressTimer);
          return;
        }
        press = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          at: e.timeStamp,
          moved: e.button !== 0,
          fired: false,
        };
        clearTimeout(pressTimer);
        if (e.pointerType === 'touch') {
          // Long-press inspects with any tool but the brush and the blueprint (their drags are
          // strokes); the Inspect tool in the dock is the visible control for the same thing.
          const id = e.pointerId;
          pressTimer = setTimeout(() => {
            const p = press;
            const tool = store.get().tool;
            if (p === null || p.id !== id || p.moved || tool === 'brush' || tool === 'blueprint')
              return;
            p.fired = true;
            pickAtClient(p.x, p.y, 'touch');
            navigator.vibrate?.(10);
          }, LONG_PRESS_MS);
        }
      });
      listenOn(canvas, signal, 'pointermove', (e) => {
        if (
          press?.id === e.pointerId &&
          Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP_PX
        ) {
          press.moved = true;
          clearTimeout(pressTimer);
        }
      });
      listenOn(canvas, signal, 'pointercancel', () => {
        press = null;
        clearTimeout(pressTimer);
      });
      listenOn(canvas, signal, 'pointerup', (e) => {
        const p = press;
        press = null;
        clearTimeout(pressTimer);
        if (p === null || p.id !== e.pointerId || p.moved || p.fired) return;
        if (e.timeStamp - p.at > 800) return;
        if (store.get().tool !== 'inspect') return;
        pickAtClient(e.clientX, e.clientY, e.pointerType === 'touch' ? 'touch' : 'mouse');
      });
    };

    /** Controls and listeners of the canvas that is shown; rebuilt when the view switches. */
    let controls: { frame(dtMs: number): void; dispose(): void } | null = null;
    let bound: AbortController | null = null;
    const bindView = (): void => {
      controls?.dispose();
      bound?.abort();
      bound = new AbortController();
      controls = null;
      if (r === null) return;
      const three = r.active3d;
      controls =
        three !== null && r.module3d !== null
          ? r.module3d.attachControls3D({
              ...controlOptions(),
              target: three.canvas,
              renderer: three,
            })
          : attachControls({ ...controlOptions(), target: r.canvas, renderer: r.renderer2d });
      bindPicking(r.canvas, bound.signal);
      bindEscape(r.canvas, bound.signal);
    };
    bindView();
    onViewSwitched = (view) => {
      store.set({ view, view3d: 'ready' });
      bindView();
      // the nest soil goes to the active renderer only: ask for it again
      soilNest = -1;
      syncSoil();
      syncBlueprintPreview();
      syncInsets();
      const help = document.getElementById(CANVAS_HELP_ID);
      if (help !== null)
        help.textContent = canvasHelpText(store.get().nestLayer !== null, view === '3d');
      if (document.activeElement === document.body) focusCanvas();
    };
    // The remembered view (or `?view=3d|2d`, for links and tests). The tutorial's spotlights are
    // laid out for the flat view, so it starts in 2D.
    const asked = new URLSearchParams(location.search).get('view');
    // a slow or context-lost fallback left a device note: start flat and silent until 3D is picked
    const startView =
      asked === '3d' || asked === '2d'
        ? asked
        : savedFallback(storage) !== null
          ? '2d'
          : savedView(storage);
    if (startView === '3d' && params.tutorial === null) {
      implicitStart = asked === null && chosenView(storage) === null;
      void setView('3d', false).finally(() => {
        implicitStart = false;
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !wantsShortcuts(e.target)) return;
      const hudNow = store.get();
      // a modal dialog owns the keyboard: its own keys, Tab and Escape, never the game's
      if (hudNow.confirmNew !== null || hudNow.worldOpen || hudNow.helpOpen) return;
      if (savesStore.get().open) return;
      if (e.key === 'Escape' && store.get().workIsolate !== null) {
        // the work filter clears first (nest-detail-view 3.2)
        e.preventDefault();
        store.set({ workIsolate: null });
        return;
      }
      if (e.key === 'Escape') {
        const b = bp.get();
        if (b.draft !== null || b.drag !== null || b.anchor !== null) {
          e.preventDefault();
          bp.set(discarded());
          return;
        }
        if (store.get().tool === 'blueprint') {
          store.set({ tool: 'pan' });
          return;
        }
        if (inspect.get().target !== null) {
          e.preventDefault();
          closeInspect();
        } else if (store.get().tool === 'inspect' || store.get().tool === 'predator')
          store.set({ tool: 'pan' });
        return;
      }
      if (
        e.key === 'Enter' &&
        bp.get().draft !== null &&
        !(e.target as HTMLElement | null)?.closest?.('button')
      ) {
        e.preventDefault();
        confirmDraft();
        return;
      }
      if (e.key === 'Enter' && r !== null && e.target === r.canvas) {
        const st = store.get();
        const v = r.visibleRect;
        const cx = (v.x0 + v.x1) / 2;
        const cy = (v.y0 + v.y1) / 2;
        if (st.tool === 'blueprint' && r.soilSection !== null) {
          // keyboard route of the drag: Enter sets the first corner at the view centre, Enter again the second
          e.preventDefault();
          const cell = r.cellOfNestPoint(cx, cy, true);
          const b = bp.get();
          if (cell !== null) {
            if ((b.mode === 'dig' || b.mode === 'cancel') && b.anchor === null)
              bp.set({ ...discarded(), anchor: cell, status: { kind: 'idle' } });
            else {
              makeDraft(b.anchor ?? cell, cell);
            }
          }
          return;
        }
        if (
          st.tool === 'pan' &&
          r.currentViewLayer === 0 &&
          canPickSite(st.foundingInput, st.founding)
        ) {
          e.preventDefault();
          pickSiteAt(cx, cy);
          return;
        }
      }
      if (
        e.key === 'Enter' &&
        r !== null &&
        e.target === r.canvas &&
        store.get().tool === 'predator'
      ) {
        // keyboard route of the click: Enter lets the predator loose at the view centre
        const v = r.visibleRect;
        e.preventDefault();
        letLoosePredator((v.x0 + v.x1) / 2, (v.y0 + v.y1) / 2);
        return;
      }
      if (
        e.key === 'Enter' &&
        r !== null &&
        e.target === r.canvas &&
        store.get().tool === 'inspect'
      ) {
        const v = r.visibleRect;
        e.preventDefault();
        requestPick((v.x0 + v.x1) / 2, (v.y0 + v.y1) / 2, PICK_RADIUS_PX.key);
        return;
      }
      if ((e.key === '[' || e.key === ']') && roomChips !== null && r !== null) {
        // step through the rooms of the nest view (focus moves to the room chip)
        if (r.currentViewLayer !== 0 && roomChips.step(e.key === ']' ? 1 : -1)) e.preventDefault();
        return;
      }
      const action = shortcutFor(e.key);
      if (action === null) return;
      if (action.kind === 'overlay') {
        if (action.type === PheromoneType.Alarm && !store.get().warActive) return;
        store.set({ overlays: toggleOverlay(store.get().overlays, action.type) });
      } else if (action.kind === 'view') r?.fitContent(coveredAtTop());
      else if (action.kind === 'nest') {
        // N: the same switch as the button, but not behind an open menu, Layers or phone drawer
        if (document.querySelector('.hud-layout[data-sheet="true"]') === null) toggleView();
      } else if (action.kind === 'skip') {
        toggleSkip();
      } else if (action.kind === 'work') {
        store.set({ workMarks: !store.get().workMarks, workIsolate: null });
      } else if (action.kind === 'colony') {
        if (colony.get().panel !== null) colony.set({ open: !colony.get().open });
      } else if (action.tool === 'blueprint') {
        const st = store.get();
        if (st.viewLayer !== 0 && st.soilReady) store.set({ tool: 'blueprint' });
      } else if (action.tool === 'brush' && store.get().warObserver) {
        // watching a war: no brush
      } else store.set({ tool: action.tool });
    });

    const focus = new FocusThrottle();
    const sendFocus = (now: number): void => {
      if (r === null || r.currentViewLayer !== 0) return; // fields are streamed for the surface only
      const cam = r.camera;
      const rect = r.canvasRect; // all of the canvas: the world shows through the gaps of the HUD
      const fr = focusRectForViewCm(rect.x0, rect.y0, rect.x1, rect.y1, cam.worldW, cam.worldH);
      const next = focus.update(now, fr);
      if (next !== null) {
        c.send({ kind: 'focus', layer: 0, ...next });
        stats.focusIntents++;
      }
    };

    // the legend's live counts and the crowd rule, a few times a second, only while a nest is shown
    let workCountsAt = 0;
    const syncWorkCounts = (view: ViewHost): void => {
      const st = store.get();
      if (st.viewLayer === 0 && !st.workMarks) return;
      const counts = view.workCounts;
      const reduced = view.workMarksReduced;
      if (sameCounts(counts, st.workCounts) && reduced === st.workReduced) return;
      store.set({ workCounts: Array.from(counts), workReduced: reduced });
    };

    let frames = 0;
    let windowStart = performance.now();
    let prev = windowStart;
    createFrameLoop({
      acquire: () => c.reader.acquire(),
      render: (frame, now) => {
        r?.render(frame, now);
        roomChips?.update();
        pickSink?.(frame === null ? null : frame.latest);
        if (r !== null && now - workCountsAt >= WORK_COUNTS_MS) {
          workCountsAt = now;
          syncWorkCounts(r);
        }
        if (frame !== null) tutorial?.noteFrame(frame.latest);
      },
      release: () => c.reader.release(),
      before: (now) => {
        controls?.frame(now - prev);
        prev = now;
      },
      after: (now, frame) => {
        let tick = -1;
        let live = 0;
        if (frame !== null) {
          tick = frame.latest.header[Hdr.TICK] as number;
          live = frame.latest.header[Hdr.LIVE_COUNT] as number;
        }
        sendFocus(now);
        frames++;
        if (now - windowStart >= FPS_WINDOW_MS) {
          syncInsets();
          const fps = (frames * 1000) / (now - windowStart);
          frames = 0;
          windowStart = now;
          store.set(tick >= 0 ? { fps, tick, entities: live, acks: stats.brushAcks } : { fps });
        }
      },
      // A frame that throws is surfaced once; the loop and the snapshot slot recover by themselves.
      onError: (error) =>
        store.set({
          problem: {
            kind: 'render',
            detail: error instanceof Error ? error.message : String(error),
          },
        }),
      schedule: (cb) => requestAnimationFrame(cb),
    }).start();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    store.set({ error: detail, problem: { kind: 'worker', detail } });
  }
}

/** `addEventListener` that goes away with the signal (the controls of a canvas that is hidden). */
function listenOn<K extends keyof HTMLElementEventMap>(
  target: HTMLElement,
  signal: AbortSignal,
  type: K,
  listener: (e: HTMLElementEventMap[K]) => void,
): void {
  target.addEventListener(type, listener, { signal });
}

/** The canvas takes keyboard focus and says what it is and how to drive it. */
function makeCanvasReachable(view: HTMLElement, canvas: HTMLCanvasElement): void {
  if (document.getElementById(CANVAS_HELP_ID) === null) {
    const help = document.createElement('p');
    help.id = CANVAS_HELP_ID;
    help.className = 'sr-only';
    help.textContent = `${t('app.canvasHelp')} ${t('inspect.canvasHelp')}`;
    view.appendChild(help);
  }
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', t('app.canvasLabel'));
  canvas.setAttribute('aria-describedby', CANVAS_HELP_ID);
}

void boot();
