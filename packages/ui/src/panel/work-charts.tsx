import { formatNumber, plural, t, type MessageKey } from '../i18n/index.ts';
import { DeptSquare } from '../inspect/dept-square.tsx';
import { deptOfTag } from '../inspect/room-card-format.ts';
import type { HistorySample, WhereView } from './colony-store.ts';
import {
  CHART_H,
  CHART_W,
  SERIES_ORDER,
  WINDOW_SAMPLES,
  daysAgoText,
  historySummary,
  hourRows,
  whereSlices,
  workChart,
} from './work-history-format.ts';
import './work-charts.css';

const cssVar = (name: string, value: string): Record<string, string> => ({ [name]: value });

/** Zone tags with a short name (`nest.zone.*`), by `ZoneKind`. */
const ZONE_NAME: Readonly<Record<number, string>> = {
  1: 'queen',
  2: 'brood',
  3: 'store',
  4: 'midden',
  5: 'entry',
  6: 'pupa',
  7: 'guard',
  8: 'granary',
};
const zoneName = (tag: number): string =>
  ZONE_NAME[tag] === undefined ? t('nest.room') : t(`nest.zone.${ZONE_NAME[tag]}` as MessageKey);

/**
 * "Work over the last 3 days": the hourly samples of `TaskHistory` as a stacked area chart (SVG,
 * paths only; the colours are CSS series). The chart is a picture of the data, so it has a text
 * summary as its accessible name and a visually hidden table of the last day's hours.
 */
function WorkHistory(props: { history: readonly HistorySample[]; now: readonly number[] }) {
  const chart = workChart(props.history);
  const last = props.history[props.history.length - 1];
  const shortHistory = props.history.length < WINDOW_SAMPLES;
  const days = chart?.days ?? 3;
  return (
    <figure class="colony-figure" id="colony-work-history">
      <figcaption>{plural('colony.pop.overTime', 3)}</figcaption>
      {chart !== null ? (
        <>
          <svg
            class="work-chart"
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={historySummary(props.history)}
            data-samples={chart.count}
          >
            {chart.areas.map((a) => (
              <path key={a.id} d={a.d} data-series={`task-${a.id}`} />
            ))}
            {chart.dayLines.map((x) => (
              <line key={x} class="work-day" x1={x} x2={x} y1={0} y2={CHART_H} />
            ))}
          </svg>
          <p class="work-axis" aria-hidden="true">
            <span>{daysAgoText(days)}</span>
            <span>{t('colony.pop.now')}</span>
          </p>
        </>
      ) : null}
      {last !== undefined && (
        <ul class="colony-legend work-key" aria-hidden="true">
          {SERIES_ORDER.map((id) => (
            <li key={id} data-task={id} data-value={props.now[id] ?? last.tasks[id] ?? 0}>
              <span class="colony-swatch" data-series={`task-${id}`} />
              <span class="colony-legend-name">{t(`colony.task.${id}` as MessageKey)}</span>
              <span class="colony-legend-n">
                {formatNumber(props.now[id] ?? last.tasks[id] ?? 0)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {shortHistory && (
        <p class="colony-hint work-note" id="colony-work-note">
          {t('colony.pop.historyNote')}
        </p>
      )}
      {chart !== null && (
        <table class="sr-only">
          <caption>{plural('colony.pop.overTime', 3)}</caption>
          <thead>
            <tr>
              <th scope="col" />
              {SERIES_ORDER.map((id) => (
                <th key={id} scope="col">
                  {t(`colony.task.${id}` as MessageKey)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {hourRows(props.history).map((r) => (
              <tr key={r.hoursAgo}>
                <th scope="row">
                  {r.hoursAgo === 0
                    ? t('colony.pop.now')
                    : t('colony.pop.hoursAgo', { n: r.hoursAgo })}
                </th>
                {r.tasks.map((n, i) => (
                  <td key={SERIES_ORDER[i]}>{formatNumber(n)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}

/** "Where the workers are": one stacked bar by department and a list with the counts. */
function WhereWorkers(props: { where: WhereView }) {
  const slices = whereSlices(props.where);
  const total = slices.reduce((a, s) => a + s.n, 0);
  const name = (key: string, tag: number | null): string =>
    tag !== null
      ? zoneName(tag)
      : key === 'tunnels'
        ? t('nest.tunnels')
        : key === 'digging'
          ? t('nest.digFront')
          : t('colony.pop.outside');
  return (
    <figure class="colony-figure" id="colony-where">
      <figcaption>{t('colony.pop.where')}</figcaption>
      <div class="colony-stack" aria-hidden="true">
        {slices
          .filter((s) => s.n > 0)
          .map((s) => (
            <span
              key={s.key}
              class="colony-stack-part"
              data-where={s.tag === null ? s.key : deptOfTag(s.tag)}
              style={cssVar('--share', String(s.n))}
            />
          ))}
      </div>
      <ul class="where-list">
        {slices.map((s) => (
          <li key={s.key} data-where-row={s.key} data-value={s.n}>
            {s.tag !== null ? (
              <DeptSquare glyph={deptOfTag(s.tag)} />
            ) : (
              <span class="where-mark" data-where={s.key} aria-hidden="true" />
            )}
            <span class="where-name">{name(s.key, s.tag)}</span>
            <span class="where-n">{formatNumber(s.n)}</span>
          </li>
        ))}
      </ul>
      <p class="sr-only" id="colony-where-total" data-value={total}>
        {t('colony.pop.where')}: {formatNumber(total)}
      </p>
    </figure>
  );
}

/** Both charts of the Population section (a lazy chunk). */
export default function WorkCharts(props: {
  history: readonly HistorySample[];
  /** Live colony-wide ants per task (the panel's `taskCount`): the key's numbers are the chart's "now". */
  now: readonly number[];
  where: WhereView | null;
}) {
  return (
    <>
      {props.history.length > 0 && <WorkHistory history={props.history} now={props.now} />}
      {props.where !== null && <WhereWorkers where={props.where} />}
    </>
  );
}
