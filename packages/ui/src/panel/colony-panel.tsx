import { ColonyFlag, DeathCause, type ColonyPanel } from '@formicarium/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatNumber, formatPercent, plural, t, type MessageKey } from '../i18n/index.ts';
import { useLocale } from '../i18n/use-locale.ts';
import {
  broodStages,
  dayBalance,
  deathSlices,
  formatMass,
  massText,
  massValue,
  idleShare,
  pyramidRows,
  q8Percent,
  queenStatus,
  signed,
  storeRow,
  taskSlices,
} from './colony-format.ts';
import type { ColonyState, ColonyStore } from './colony-store.ts';
import { predatorUi } from '../predators/module.ts';
import { PolicySection, type PolicyHandlers } from '../policy/policy-panel.tsx';
import { lazyModule } from '../lazy-module.ts';
import './colony-panel.css';

/** The two work charts are their own chunk: fetched the first time the panel has history or a nest to show. */
const chartsModule = lazyModule(() => import('./work-charts.tsx'));

const n = (v: number): string => formatNumber(v);
const mass = massText;
/** A CSS custom property for a computed size (CSP-safe: set through the CSSOM, not markup). */
const cssVar = (name: string, value: string): Record<string, string> => ({ [name]: value });

export function useColonyState(store: ColonyStore): ColonyState {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

/**
 * The colony panel: a right-hand drawer above the dock (a full-height drill-in on phones). It
 * renders nothing while there is no living colony (toy scenarios). Escape inside it closes it and
 * gives focus back to its toggle.
 */
export function ColonyDrawer(props: {
  store: ColonyStore;
  onReleaseFocus?: () => void;
  /** Sends policy intents; without it the policy section is not shown. */
  policy?: PolicyHandlers;
}) {
  const { store } = props;
  const { panel, open, history, where, predators } = useColonyState(store);
  useLocale();
  const predatorMod = predatorUi.use(predators !== null && predators.enabled);
  const toggle = useRef<HTMLButtonElement>(null);
  if (panel === null) return null;
  const status = queenStatus(panel);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    store.set({ open: false });
    toggle.current?.focus();
  };
  return (
    <aside
      class="colony-drawer"
      id="colony-drawer"
      aria-label={t('colony.title')}
      data-open={open}
      data-queen={status}
      onKeyDown={onKey}
    >
      <button
        type="button"
        id="btn-colony-toggle"
        ref={toggle}
        class="panel-toggle colony-toggle"
        aria-expanded={open}
        aria-controls="colony-body"
        title={open ? t('colony.close') : t('colony.open')}
        onClick={(e) => {
          // A pointer click hands focus back to the view; the keyboard keeps it on the toggle.
          if (e.detail > 0) props.onReleaseFocus?.();
          store.set({ open: !open });
        }}
      >
        <span aria-hidden="true">{open ? '−' : '+'}</span>
        <span class="colony-toggle-title">{t('colony.title')}</span>
        <span class="colony-dot" aria-hidden="true" />
        <span class="sr-only">
          {t('colony.queen.srStatus', { status: t(`colony.queen.${status}` as MessageKey) })}
        </span>
        {!open && (
          <span class="colony-toggle-meta" id="colony-tab-meta">
            {plural('colony.tabWorkers', panel.workers)}
          </span>
        )}
        {open && <span class="sheet-close-label">{t('dialog.close')}</span>}
      </button>
      {/* A scroll area: focusable so the keyboard can scroll it (it has no controls inside). */}
      <div
        id="colony-body"
        class="colony-body"
        hidden={!open}
        role="region"
        aria-label={t('colony.title')}
        tabIndex={0}
      >
        {(panel.flags & ColonyFlag.FAMINE) !== 0 && (
          <p class="colony-alert" id="colony-famine" role="status">
            {t('colony.famine')}
          </p>
        )}
        <QueenSection panel={panel} />
        <PopulationSection panel={panel} history={history} where={where} open={open} />
        {props.policy && <PolicySection panel={panel} handlers={props.policy} />}
        <FoodSection panel={panel} />
        <BroodSection panel={panel} />
        <DaySection panel={panel} />
        {predators !== null && predators.enabled && predatorMod !== null && (
          <predatorMod.PredatorSection panel={panel} predators={predators} />
        )}
      </div>
    </aside>
  );
}

function Section(props: {
  id: string;
  title: string;
  hint: string;
  extra?: ComponentChildren;
  children: ComponentChildren;
  class?: string;
}) {
  return (
    <section
      class={`colony-section ${props.class ?? ''}`}
      id={`colony-${props.id}`}
      aria-labelledby={`colony-${props.id}-title`}
    >
      <div class="colony-section-head">
        <h3 id={`colony-${props.id}-title`}>{props.title}</h3>
        {props.extra}
      </div>
      {props.children}
      <p class="colony-hint">{props.hint}</p>
    </section>
  );
}

function Meter(props: { id: string; label: string; percent: number }) {
  return (
    <div class="colony-meter" id={props.id} data-value={props.percent}>
      <span class="colony-meter-label">{props.label}</span>
      <span
        class="colony-bar"
        role="meter"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={props.percent}
        aria-valuetext={formatPercent(props.percent)}
      >
        <span class="colony-bar-fill" style={cssVar('--fill', `${props.percent}%`)} />
      </span>
      <span class="colony-meter-value">{formatPercent(props.percent)}</span>
    </div>
  );
}

function QueenSection({ panel }: { panel: ColonyPanel }) {
  const status = queenStatus(panel);
  const q = panel.queen;
  const alive = status !== 'dead' && status !== 'absent';
  return (
    <Section
      id="queen"
      class="colony-queen"
      title={t('colony.queen.title')}
      hint={t('colony.queen.hint')}
      extra={
        <span class="queen-badge" id="colony-queen-status" data-value={status}>
          {t(`colony.queen.${status}` as MessageKey)}
        </span>
      }
    >
      {alive && (
        <>
          <p class="queen-rate" id="colony-queen-rate" data-value={q.layRatePerGameDay}>
            <strong>{plural('colony.queen.rate', q.layRatePerGameDay)}</strong>
            <span class="queen-age">{plural('colony.queen.age', q.ageGameDays)}</span>
          </p>
          <Meter
            id="colony-queen-reserve"
            label={t('colony.queen.reserve')}
            percent={q8Percent(q.reserveQ8)}
          />
          <Meter
            id="colony-queen-fed"
            label={t('colony.queen.fed')}
            percent={q8Percent(q.satietyQ8)}
          />
        </>
      )}
    </Section>
  );
}

function Stat(props: { id: string; label: string; value: string; raw: number }) {
  return (
    <div class="colony-stat">
      <dt>{props.label}</dt>
      <dd id={props.id} data-value={props.raw}>
        {props.value}
      </dd>
    </div>
  );
}

function SrTable(props: { caption: string; rows: [string, string, string?][]; share?: boolean }) {
  return (
    <table class="sr-only">
      <caption>{props.caption}</caption>
      <thead>
        <tr>
          <th scope="col" />
          <th scope="col">{t('colony.table.count')}</th>
          {props.share && <th scope="col">{t('colony.table.share')}</th>}
        </tr>
      </thead>
      <tbody>
        {props.rows.map(([label, count, share]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{count}</td>
            {props.share && <td>{share}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PopulationSection(props: {
  panel: ColonyPanel;
  history: ColonyState['history'];
  where: ColonyState['where'];
  open: boolean;
}) {
  const { panel } = props;
  const Charts = chartsModule.use(props.open && (props.history.length > 0 || props.where !== null));
  const rows = pyramidRows(panel);
  const tasks = taskSlices(panel);
  const idle = idleShare(panel);
  const decileLabel = (d: number): string =>
    t('colony.pop.decile', { from: d * 10, to: d * 10 + 10 });
  return (
    <Section id="population" title={t('colony.pop.title')} hint={t('colony.pop.hint')}>
      <dl class="colony-stats">
        <Stat
          id="colony-workers"
          label={t('colony.pop.workers')}
          value={n(panel.workers)}
          raw={panel.workers}
        />
        <Stat
          id="colony-outside"
          label={t('colony.pop.outside')}
          value={n(panel.workersOutside)}
          raw={panel.workersOutside}
        />
        <Stat
          id="colony-idle"
          label={t('colony.pop.idle')}
          value={formatPercent(idle)}
          raw={idle}
        />
      </dl>
      <figure class="colony-figure">
        <figcaption>{t('colony.pop.pyramid')}</figcaption>
        <div class="pyramid" aria-hidden="true">
          {rows.map((r, i) => (
            <div class="pyramid-row" key={r.decile} data-decile={r.decile}>
              <span class="pyramid-axis">
                {i === 0 ? t('colony.pop.old') : i === rows.length - 1 ? t('colony.pop.young') : ''}
              </span>
              <span class="pyramid-track">
                <span class="pyramid-bar" style={cssVar('--w', `${r.width}%`)} />
              </span>
              <span class="pyramid-count">{n(r.count)}</span>
            </div>
          ))}
        </div>
        <SrTable
          caption={t('colony.pop.pyramid')}
          rows={rows.map((r) => [decileLabel(r.decile), n(r.count)])}
        />
      </figure>
      <figure class="colony-figure">
        <figcaption>{t('colony.pop.tasks')}</figcaption>
        <StackBar
          id="colony-task-bar"
          slices={tasks.map((s) => ({ key: `task-${s.id}`, share: s.share }))}
        />
        <ul class="colony-legend" id="colony-tasks" aria-hidden="true">
          {tasks.map((s) => (
            <li key={s.id} data-task={s.id} data-value={s.count}>
              <span class="colony-swatch" data-series={`task-${s.id}`} />
              <span class="colony-legend-name">{t(`colony.task.${s.id}` as MessageKey)}</span>
              <span class="colony-legend-n">{n(s.count)}</span>
            </li>
          ))}
        </ul>
        <SrTable
          caption={t('colony.pop.tasks')}
          share
          rows={tasks.map((s) => [
            t(`colony.task.${s.id}` as MessageKey),
            n(s.count),
            formatPercent(s.share),
          ])}
        />
      </figure>
      {Charts !== null && (
        <Charts.default history={props.history} now={props.panel.taskCount} where={props.where} />
      )}
    </Section>
  );
}

function StackBar(props: { id: string; slices: { key: string; share: number }[] }) {
  return (
    <div class="colony-stack" id={props.id} aria-hidden="true">
      {props.slices.map((s) => (
        <span
          key={s.key}
          class="colony-stack-part"
          data-series={s.key}
          style={cssVar('--share', String(s.share))}
        />
      ))}
    </div>
  );
}

function FoodRow(props: {
  id: string;
  name: string;
  kind: string;
  storeUg: number;
  targetUg: number;
  note: string;
}) {
  const row = storeRow(props.storeUg, props.targetUg);
  const target = formatMass(props.targetUg);
  return (
    <div class="food-row" id={props.id} data-value={props.storeUg}>
      <div class="food-head">
        <span class="colony-swatch" data-series={props.id} aria-hidden="true" />
        <span class="food-name">
          {props.name} <span class="food-kind">({props.kind})</span>
        </span>
        <span class="food-mass" id={`${props.id}-mass`}>
          {mass(row.mass)}
        </span>
      </div>
      <span
        class="colony-bar food-bar"
        data-series={props.id}
        role="meter"
        aria-label={props.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={row.fill}
        aria-valuetext={t('colony.food.ofTarget', {
          n: row.fill,
          value: massValue(target),
          unit: target.unit,
        })}
      >
        <span class="colony-bar-fill" style={cssVar('--fill', `${row.fill}%`)} />
      </span>
      <p class="food-sub">
        <span>
          {t('colony.food.ofTarget', { n: row.fill, value: massValue(target), unit: target.unit })}
        </span>
        <span>{props.note}</span>
      </p>
    </div>
  );
}

function FoodSection({ panel }: { panel: ColonyPanel }) {
  const inBrood = formatMass(panel.broodPreyUg);
  return (
    <Section id="food" title={t('colony.food.title')} hint={t('colony.food.hint')}>
      <FoodRow
        id="colony-sugar"
        name={t('colony.food.sugar')}
        kind={t('colony.food.sugarKind')}
        storeUg={panel.storeSugarUg}
        targetUg={panel.targetSugarUg}
        note={t('colony.food.crops', { n: q8Percent(panel.meanCropFillQ8) })}
      />
      <FoodRow
        id="colony-prey"
        name={t('colony.food.prey')}
        kind={t('colony.food.preyKind')}
        storeUg={panel.storePreyUg}
        targetUg={panel.targetPreyUg}
        note={t('colony.food.inBrood', { value: massValue(inBrood), unit: inBrood.unit })}
      />
      <p class="food-carried" id="colony-carried">
        {t('colony.food.carried', {
          sugar: mass(formatMass(panel.carriedSugarUg)),
          prey: mass(formatMass(panel.carriedPreyUg)),
        })}
      </p>
    </Section>
  );
}

function BroodSection({ panel }: { panel: ColonyPanel }) {
  const stages = broodStages(panel);
  return (
    <Section id="brood" title={t('colony.brood.title')} hint={t('colony.brood.hint')}>
      <ol class="brood-flow" id="colony-brood-flow">
        {stages.map((s) => (
          <li key={s.id} class="brood-stage" data-stage={s.id}>
            <span class="brood-n" id={`colony-brood-${s.id}`} data-value={s.count}>
              {n(s.count)}
            </span>
            <span class="brood-label">{t(`colony.brood.${s.id}` as MessageKey)}</span>
            {s.id === 'larvae' && panel.larvaeHungry > 0 && (
              <span class="brood-sub brood-warn" id="colony-larvae-hungry">
                {plural('colony.brood.hungry', panel.larvaeHungry)}
              </span>
            )}
            {s.id === 'larvae' && panel.larvaeStalled > 0 && (
              <span class="brood-sub brood-warn" id="colony-larvae-stalled">
                {plural('colony.brood.stalled', panel.larvaeStalled)}
              </span>
            )}
            {s.id === 'eclosed' && <span class="brood-sub">{t('colony.brood.perDay')}</span>}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function DaySection({ panel }: { panel: ColonyPanel }) {
  const d = dayBalance(panel);
  const deaths = deathSlices(panel.prevDayDeaths);
  const cause = (c: number): string => t(`colony.cause.${c}` as MessageKey);
  return (
    <Section id="day" title={t('colony.day.title')} hint={t('colony.day.hint')}>
      <dl class="colony-stats colony-stats-4">
        <Stat id="colony-day-laid" label={t('colony.day.laid')} value={n(d.laid)} raw={d.laid} />
        <Stat id="colony-day-born" label={t('colony.day.born')} value={n(d.born)} raw={d.born} />
        <Stat
          id="colony-day-died"
          label={t('colony.day.died')}
          value={n(d.adultDeaths)}
          raw={d.adultDeaths}
        />
        <Stat
          id="colony-day-brood-died"
          label={t('colony.day.broodDied')}
          value={n(d.broodDeaths)}
          raw={d.broodDeaths}
        />
      </dl>
      <p class="day-net" id="colony-day-net" data-value={d.net} data-sign={Math.sign(d.net)}>
        {t('colony.day.net')} <strong>{signed(d.net)}</strong>
      </p>
      <figure class="colony-figure">
        <figcaption>{t('colony.day.causes')}</figcaption>
        {deaths.length === 0 ? (
          <p class="colony-empty">{t('colony.day.noDeaths')}</p>
        ) : (
          <>
            <StackBar
              id="colony-death-bar"
              slices={deaths.map((s) => ({ key: `cause-${s.cause}`, share: s.share }))}
            />
            <ul class="colony-legend" id="colony-deaths" aria-hidden="true">
              {deaths.map((s) => (
                <li key={s.cause} data-cause={s.cause} data-value={s.count}>
                  <span class="colony-swatch" data-series={`cause-${s.cause}`} />
                  <span class="colony-legend-name">{cause(s.cause)}</span>
                  <span class="colony-legend-n">{n(s.count)}</span>
                </li>
              ))}
            </ul>
            <SrTable
              caption={t('colony.day.causes')}
              share
              rows={deaths.map((s) => [cause(s.cause), n(s.count), formatPercent(s.share)])}
            />
            {deaths.some((s) => s.cause === DeathCause.PREDATION) && (
              <p class="colony-cause-hint" id="colony-cause-hint">
                {t('colony.cause.3.hint')}
              </p>
            )}
          </>
        )}
      </figure>
      <p class="colony-total">
        {t('colony.day.total', {
          adults: n(panel.adultDeathsCum),
          brood: n(panel.broodDeathsCum),
        })}
      </p>
    </Section>
  );
}
