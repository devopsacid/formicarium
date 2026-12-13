import {
  BADGE_LINE_K,
  BADGE_PLATE_R,
  BADGE_RIM_W,
  BADGE_SHAPES,
  BADGE_STROKE_W,
  BadgePart,
  type BadgeShape,
} from '@formicarium/protocol';
import type { HudState, HudStore } from '../hud-store.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { legendRows, nextIsolate, workHintKey } from './work-legend-logic.ts';
import './work-legend.css';

/** The badge of a task: the plate, the rim and the shape, from the table the 2D renderer bakes (`BADGE_SHAPES`). */
export function WorkBadge(props: { task: number; size: number }) {
  const { task } = props;
  const c = `var(--work-${task})`;
  const shape = (BADGE_SHAPES[task] ?? BADGE_SHAPES[8]) as BadgeShape;
  const w = BADGE_STROKE_W;
  return (
    <svg
      class="work-badge"
      viewBox="-1.3 -1.3 2.6 2.6"
      width={props.size}
      height={props.size}
      aria-hidden="true"
    >
      <circle
        r={BADGE_PLATE_R}
        fill="var(--work-plate)"
        stroke="var(--work-rim)"
        stroke-width={BADGE_RIM_W}
      />
      {shape.map(([kind, ...n]) =>
        kind === BadgePart.DISC ? (
          <circle r={n[0]} fill={c} />
        ) : kind === BadgePart.RING ? (
          <circle r={n[0]} fill="none" stroke={c} stroke-width={w} />
        ) : kind === BadgePart.POLY ? (
          <polygon points={n.join(' ')} fill={c} />
        ) : (
          <path
            d={`M${n[0]} ${n[1]}L${n[2]} ${n[3]}M${n[4]} ${n[5]}L${n[6]} ${n[7]}`}
            stroke={c}
            stroke-width={w * BADGE_LINE_K}
            stroke-linecap="round"
          />
        ),
      )}
    </svg>
  );
}

/**
 * "Ants" group of the nest-view panel (docs/design/nest-detail-view.md 3.2): the switch for the work
 * marks and the key, one toggle row per task with its live count. A row isolates that task (the other
 * workers dim and lose their badge); pressing it again clears it. Store and Scout stay listed at 0.
 */
export function WorkLegend(props: {
  state: Pick<HudState, 'workMarks' | 'workIsolate' | 'workCounts' | 'workReduced' | 'warActive'>;
  store: HudStore;
  /** Larger rows for touch (the phone sheet). */
  touch?: boolean;
  onReleaseFocus?: () => void;
}) {
  const { state, store } = props;
  const rows = legendRows(state.workCounts, state.warActive);
  return (
    <fieldset class="nest-view work-legend" id="work-legend">
      <legend>{t('work.group')}</legend>
      <button
        type="button"
        id="work-marks-toggle"
        class="work-switch"
        aria-pressed={state.workMarks}
        onClick={(e) => {
          store.set({ workMarks: !state.workMarks, workIsolate: null });
          if (e.detail > 0) props.onReleaseFocus?.();
        }}
      >
        <span class="switch-dot" aria-hidden="true" />
        <span>{t('work.marks')}</span>
      </button>
      <ul
        class={props.touch ? 'task-legend touch' : 'task-legend'}
        id="work-task-legend"
        aria-label={t('work.keyLabel')}
      >
        {rows.map((r) => (
          <li key={r.task}>
            <button
              type="button"
              id={`work-task-${r.task}`}
              data-task={r.task}
              class={r.empty ? 'empty' : undefined}
              aria-pressed={state.workIsolate === r.task}
              onClick={(e) => {
                store.set({ workIsolate: nextIsolate(state.workIsolate, r.task), workMarks: true });
                if (e.detail > 0) props.onReleaseFocus?.();
              }}
            >
              <WorkBadge task={r.task} size={props.touch ? 20 : 16} />
              <span class="name">{t(`work.task.${r.task}` as MessageKey)}</span>
              <span class="n">{r.count}</span>
            </button>
          </li>
        ))}
      </ul>
      <p class="panel-hint" id="work-hint">
        {t(workHintKey(state.workReduced))}
      </p>
    </fieldset>
  );
}
