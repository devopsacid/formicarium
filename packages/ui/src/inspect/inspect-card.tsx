import { PU_PER_CM, type AnimalRow } from '@formicarium/protocol';
import type { AnimalView as AnimalViewResult } from '../predators/animal-view.ts';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { lazyModule } from '../lazy-module.ts';
import { predatorUi } from '../predators/module.ts';
import { cellView } from './cell-format.ts';
import {
  groundView,
  inspectView,
  pileView,
  zoneView,
  type InspectRow,
  type InspectView,
} from './inspect-format.ts';
import type { InspectState, InspectStore } from './inspect-store.ts';
import './inspect-card.css';

/** The room card is its own chunk: fetched the first time a room is inspected. */
const roomCardModule = lazyModule(() => import('./room-card.tsx'));

export interface InspectHandlers {
  /** Esc, the close button or a click on empty ground. */
  onClose(): void;
  /** Centre the view on a point in the frame of the viewed layer (cm). */
  onLocate?(xCm: number, yCm: number): void;
  /** Centre the view on the room being inspected (room card). */
  onLocateRoom?(): void;
  /** Open the Blueprint tag tool for the room being inspected (room card). */
  onTagRoom?(): void;
}

export function useInspectState(store: InspectStore): InspectState {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

const cssVar = (name: string, value: string): Record<string, string> => ({ [name]: value });

interface Shown {
  title: string;
  kind: string;
  rows: InspectRow[];
  alive: boolean;
  starving: boolean;
  gone: boolean;
  at: { x: number; y: number } | null;
  /** Field-guide entry of an animal card. */
  guide?: 'wolf_spider' | 'jumping_spider' | 'ground_beetle' | 'bird' | null;
}

/** What the card shows for the state: null while the first worker answer is still on its way. */
function shownFor(
  state: InspectState,
  animalView: ((row: AnimalRow) => AnimalViewResult) | null,
): Shown | null {
  const target = state.target;
  if (target === null) return null;
  if (target.kind === 'pile') {
    const pile = state.piles[target.index];
    if (pile === undefined) return null;
    const v = pileView(pile);
    const at =
      pile.xCm !== undefined && pile.yCm !== undefined ? { x: pile.xCm, y: pile.yCm } : null;
    return { ...v, kind: 'pile', alive: true, starving: false, gone: false, at };
  }
  if (target.kind === 'zone') {
    const zone = state.nests[target.nest]?.zones[target.zone];
    if (zone === undefined) return null;
    return { ...zoneView(zone), kind: 'zone', alive: true, starving: false, gone: false, at: null };
  }
  if (target.kind === 'animal') {
    if (state.animal === null || animalView === null) return null;
    const v = animalView(state.animal);
    return {
      title: v.title,
      kind: 'animal',
      rows: v.rows,
      alive: !state.animalGone,
      starving: false,
      gone: state.animalGone,
      at: { x: state.animal.posX / PU_PER_CM, y: state.animal.posY / PU_PER_CM },
      guide: v.guide,
    };
  }
  if (target.kind === 'ground') {
    return {
      ...groundView(target.feature, target.depthHq),
      kind: 'ground',
      alive: true,
      starving: false,
      gone: false,
      // terrain cells are 2 cm square: Locate centres on the middle of the cell
      at: { x: (target.tx + 0.5) * 2, y: (target.ty + 0.5) * 2 },
    };
  }
  if (target.kind === 'cell') {
    if (state.cell === null) return null;
    const v = cellView(state.cell, target.x, target.y);
    return {
      ...v,
      kind: 'cell',
      alive: true,
      starving: false,
      gone: false,
      at: { x: target.x + 0.5, y: target.y + 0.5 },
    };
  }
  const a = state.answer;
  if (a === null) return null;
  // A dead entity keeps the card of its last living state, with a notice.
  const shownAnswer = a.alive || state.lastAlive === null ? a : state.lastAlive;
  const v: InspectView = inspectView(shownAnswer.info, a.alive, shownAnswer.starving);
  const info = shownAnswer.info;
  return {
    title: v.title,
    kind: String(v.kindId),
    rows: v.rows,
    alive: a.alive,
    starving: v.starving,
    gone: !a.alive,
    at: { x: info.posX / PU_PER_CM, y: info.posY / PU_PER_CM },
  };
}

/**
 * The inspect card: a compact panel in the right-hand column that follows the inspected
 * entity's state (the worker answers at 4 Hz) until it is closed. Piles and zones are read from
 * the world tables the page keeps in the store.
 */
export function InspectCard(props: { store: InspectStore; handlers: InspectHandlers }) {
  const state = useInspectState(props.store);
  const { handlers } = props;
  const roomCard = roomCardModule.use(state.target?.kind === 'room');
  const predatorMod = predatorUi.use(state.target?.kind === 'animal');
  if (state.target === null) return null;
  if (state.target.kind === 'room') {
    // the room card is a view of one room and one occupancy row (nothing to show until both are known)
    if (roomCard === null || state.room === null) return null;
    const RoomCard = roomCard.default;
    const cellRows =
      state.cell !== null && state.target.cell !== undefined
        ? cellView(state.cell, state.target.cell.x, state.target.cell.y).rows
        : null;
    return (
      <RoomCard
        input={state.room}
        cellRows={cellRows}
        focusOnOpen={state.focusCard}
        handlers={{
          onClose: handlers.onClose,
          ...(handlers.onLocateRoom ? { onLocate: handlers.onLocateRoom } : {}),
          ...(handlers.onTagRoom ? { onTag: handlers.onTagRoom } : {}),
        }}
      />
    );
  }
  const shown = shownFor(state, predatorMod?.animalView ?? null);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    handlers.onClose();
  };
  return (
    <aside
      class="inspect-card"
      id="inspect-card"
      aria-label={t('inspect.title')}
      data-kind={shown?.kind ?? ''}
      data-alive={shown === null ? '' : String(shown.alive)}
      onKeyDown={onKey}
    >
      <div class="inspect-head">
        <h3 id="inspect-card-title">{shown?.title ?? t('inspect.title')}</h3>
        {shown?.starving && (
          <span class="inspect-badge" id="inspect-starving">
            {t('inspect.starving')}
          </span>
        )}
        {shown?.at && handlers.onLocate && (
          <button
            type="button"
            id="inspect-locate"
            class="inspect-btn"
            onClick={() => {
              if (shown.at) handlers.onLocate?.(shown.at.x, shown.at.y);
            }}
          >
            {t('inspect.locate')}
          </button>
        )}
        <button
          type="button"
          id="inspect-close"
          class="inspect-btn"
          aria-label={t('inspect.close')}
          title={t('inspect.close')}
          onClick={() => handlers.onClose()}
        >
          <span aria-hidden="true">×</span>
          <kbd>Esc</kbd>
        </button>
      </div>
      {shown?.gone && (
        <p class="inspect-gone" id="inspect-gone" role="status">
          {t('inspect.gone')}
        </p>
      )}
      {shown !== null && (
        <dl class="inspect-rows" id="inspect-rows">
          {shown.rows.map((r) => (
            <div class="inspect-row" key={r.id} id={`inspect-${r.id}`} data-value={r.raw ?? ''}>
              <dt>{r.label}</dt>
              <dd>
                <span class="inspect-value">{r.value}</span>
                {r.percent !== undefined && (
                  <span
                    class="inspect-bar"
                    role="meter"
                    aria-label={r.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={r.percent}
                    aria-valuetext={r.value}
                  >
                    <span class="inspect-bar-fill" style={cssVar('--fill', `${r.percent}%`)} />
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {shown?.guide != null && predatorMod !== null && (
        <predatorMod.PredatorGuide id={shown.guide} />
      )}
    </aside>
  );
}
