import type { HudState, HudStore } from '../hud-store.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { legendRows, nextIsolate, workHintKey } from './work-legend-logic.ts';
import './work-legend.css';

/** The badge of a task: the plate, the rim and the shape, as the renderers draw it (`work-marks.ts`). */
export function WorkBadge(props: { task: number; size: number }) {
  const { task } = props;
  const c = `var(--work-${task})`;
  const w = 0.36;
  let shape;
  switch (task) {
    case 0:
      shape = <circle r="0.6" fill="none" stroke={c} stroke-width={w} />;
      break;
    case 1:
      shape = <path d="M0 -0.84L0.79 0.6L-0.79 0.6Z" fill={c} />;
      break;
    case 2:
      shape = <circle r="0.72" fill={c} />;
      break;
    case 3:
      shape = (
        <path
          d="M-0.6 -0.6L0.6 0.6M0.6 -0.6L-0.6 0.6"
          stroke={c}
          stroke-width={w * 1.1}
          stroke-linecap="round"
        />
      );
      break;
    case 4:
      shape = <path d="M0 -0.9L0.9 0L0 0.9L-0.9 0Z" fill={c} />;
      break;
    case 5:
      shape = <rect x="-0.66" y="-0.66" width="1.32" height="1.32" fill={c} />;
      break;
    case 6:
      shape = <rect x="-0.86" y="-0.36" width="1.72" height="0.72" fill={c} />;
      break;
    case 7:
      shape = (
        <path
          d="M0 -0.78V0.78M-0.78 0H0.78"
          stroke={c}
          stroke-width={w * 1.1}
          stroke-linecap="round"
        />
      );
      break;
    default:
      shape = <path d="M-0.9 -0.6L0 0L-0.9 0.6ZM0.9 -0.6L0 0L0.9 0.6Z" fill={c} />;
  }
  return (
    <svg
      class="work-badge"
      viewBox="-1.3 -1.3 2.6 2.6"
      width={props.size}
      height={props.size}
      aria-hidden="true"
      data-task={task}
    >
      <circle r="1.15" fill="var(--work-plate)" stroke="var(--work-rim)" stroke-width="0.16" />
      {shape}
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
