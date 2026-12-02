import { WarState as WarRun, type WarPanel } from '@formicarium/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatNumber, formatPercent, t } from '../i18n/index.ts';
import { useLocale } from '../i18n/use-locale.ts';
import {
  STAT_ROWS,
  aliveSummary,
  colonyLetter,
  durationMinutes,
  isObserver,
  isWar,
  nestStateKey,
  outcomeOf,
  playerColonyOf,
  pressurePercent,
  profileKey,
  reasonKey,
  statValue,
} from './war-format.ts';
import type { WarState, WarStore } from './war-store.ts';
import './war.css';

const cssVar = (name: string, value: string): Record<string, string> => ({ [name]: value });

export function useWarState(store: WarStore): WarState {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

const colonyName = (colony: number): string =>
  t('war.colony.name', { index: colonyLetter(colony) });

/** The colony's tint and body mark, drawn as a shape so it also reads without colour. */
function Mark(props: { colony: number }) {
  return <span class="war-mark" data-colony={props.colony} aria-hidden="true" />;
}

function controlText(panel: WarPanel, colony: number): string {
  return playerColonyOf(panel) === colony ? t('war.control.player') : t('war.control.ai');
}

/**
 * The war panel (ADR-011 section 6): one column per colony, one row per number, then the nest
 * state and the raid-pressure bar. It sits in the right column above the dock, a drill-in on
 * phones, and renders nothing in a normal scenario.
 */
export function WarDrawer(props: { store: WarStore; onReleaseFocus?: () => void }) {
  const { store } = props;
  const { panel, open } = useWarState(store);
  useLocale();
  const toggle = useRef<HTMLButtonElement>(null);
  if (!isWar(panel)) return null;
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    store.set({ open: false });
    toggle.current?.focus();
  };
  const ended = panel.state === WarRun.ENDED;
  return (
    <aside
      class="war-panel"
      id="war-panel"
      aria-label={t('war.hud.title')}
      data-open={open}
      data-state={ended ? 'ended' : 'running'}
      onKeyDown={onKey}
    >
      <button
        type="button"
        id="btn-war-toggle"
        ref={toggle}
        class="panel-toggle war-toggle"
        aria-expanded={open}
        aria-controls="war-body"
        title={open ? t('war.hud.close') : t('war.hud.open')}
        onClick={(e) => {
          if (e.detail > 0) props.onReleaseFocus?.();
          store.set({ open: !open });
        }}
      >
        <span aria-hidden="true">{open ? '−' : '+'}</span>
        <span class="war-toggle-title">{t('war.hud.title')}</span>
        {!open && (
          <span class="war-toggle-meta" id="war-tab-meta">
            {aliveSummary(panel)}
          </span>
        )}
        {open && <span class="sheet-close-label">{t('dialog.close')}</span>}
      </button>
      <div id="war-body" class="war-body" hidden={!open}>
        {isObserver(panel) && (
          <p class="war-observer" id="war-observer" role="status">
            {t('war.mode.observer')}
          </p>
        )}
        <table class="war-table" id="war-table">
          <caption class="sr-only">{t('war.hud.table')}</caption>
          <thead>
            <tr>
              <td />
              {panel.colonies.map((c, i) => (
                <th scope="col" key={i} class="war-col" data-colony={i} id={`war-colony-${i}`}>
                  <span class="war-col-name">
                    <Mark colony={i} />
                    {colonyName(i)}
                  </span>
                  <span class="war-col-sub">
                    {t(profileKey(c.profileId))} · {controlText(panel, i)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {STAT_ROWS.map(({ id, key }) => (
              <tr key={id}>
                <th scope="row">{t(key)}</th>
                {panel.colonies.map((c, i) => (
                  <td key={i} id={`war-${id}-${i}`} data-value={statValue(c, id)}>
                    {formatNumber(statValue(c, id))}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">{t('war.hud.nest')}</th>
              {panel.colonies.map((c, i) => (
                <td
                  key={i}
                  class="war-nest"
                  id={`war-nest-${i}`}
                  data-value={c.nestState}
                  data-state={c.nestState}
                >
                  {t(nestStateKey(c.nestState))}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">{t('war.hud.raidPressure')}</th>
              {panel.colonies.map((c, i) => {
                const pct = pressurePercent(c.raidPressureQ8);
                return (
                  <td key={i} id={`war-pressure-${i}`} data-value={pct}>
                    <span
                      class="war-bar"
                      role="meter"
                      aria-label={`${t('war.hud.raidPressure')}, ${colonyName(i)}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      aria-valuetext={formatPercent(pct)}
                    >
                      <span class="war-bar-fill" style={cssVar('--fill', `${pct}%`)} />
                    </span>
                    <span class="war-bar-text">{formatPercent(pct)}</span>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </aside>
  );
}

export interface WarBannerHandlers {
  /** The same scenario with the next seed. */
  onNewBattle(): void;
  /** Tutorial mode: one Continue button replaces New battle and Keep watching. */
  onTutorialContinue?(): void;
  onReleaseFocus?(): void;
}

/**
 * The battle-end banner in the dock: the winner or a draw, why, how long, and two buttons. It does
 * not cover the view or trap focus: "Keep watching" closes it, and the sim keeps running.
 */
export function WarBanner(props: { store: WarStore; handlers: WarBannerHandlers }) {
  const { store, handlers } = props;
  const { panel, bannerDismissed } = useWarState(store);
  useLocale();
  const first = useRef<HTMLButtonElement>(null);
  const shown = isWar(panel) && panel.state === WarRun.ENDED && !bannerDismissed;
  useEffect(() => {
    if (shown) first.current?.focus({ preventScroll: true });
  }, [shown]);
  if (!isWar(panel) || !shown) return null;
  const outcome = outcomeOf(panel);
  const rk = reasonKey(panel.endReason);
  const close = (): void => {
    store.set({ bannerDismissed: true });
    handlers.onReleaseFocus?.();
  };
  return (
    <section
      class="war-banner"
      id="war-banner"
      role="status"
      aria-labelledby="war-banner-title"
      data-outcome={outcome.kind}
      data-winner={outcome.kind === 'win' ? outcome.colony : ''}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
    >
      <h2 id="war-banner-title">
        {outcome.kind === 'win' && <Mark colony={outcome.colony} />}
        {outcome.kind === 'win'
          ? t('war.banner.wins', { colony: colonyName(outcome.colony) })
          : t('war.banner.draw')}
      </h2>
      {rk !== null && (
        <p id="war-banner-reason">
          {rk === 'war.reason.raidedOut' && outcome.kind !== 'win'
            ? t('war.reason.raidedOutBoth')
            : t(rk, { colony: colonyName(outcome.kind === 'win' ? 1 - outcome.colony : 0) })}
        </p>
      )}
      <p id="war-banner-duration" data-value={panel.endTick}>
        {t('war.banner.duration', {
          minutes: formatNumber(
            durationMinutes(panel.endTick),
            Number.isInteger(durationMinutes(panel.endTick)) ? 0 : 1,
          ),
        })}
      </p>
      <div class="row">
        {handlers.onTutorialContinue ? (
          <button
            type="button"
            id="war-tutorial-continue"
            class="btn-primary"
            ref={first}
            onClick={() => handlers.onTutorialContinue?.()}
          >
            {t('tutorial.action.continue')}
          </button>
        ) : (
          <>
            <button
              type="button"
              id="war-new-battle"
              class="btn-primary"
              ref={first}
              onClick={() => handlers.onNewBattle()}
            >
              {t('war.banner.newBattle')}
            </button>
            <button type="button" id="war-keep-watching" class="btn-quiet" onClick={close}>
              {t('war.banner.keepWatching')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/** A short notice in the dock (a refused brush stroke); `role="status"` so it is read out. */
export function WarNotice(props: { store: WarStore }) {
  const { notice } = useWarState(props.store);
  useLocale();
  if (notice === null) return null;
  return (
    <p class="war-notice" id="war-notice" role="status">
      {t('war.brushRefused')}
    </p>
  );
}

/**
 * A/B switch of the overlays (Home as territory, Alarm): which colony's fields are shown. It sits
 * in the dock next to the overlay buttons and is only there in a war.
 */
export function WarOverlayColony(props: {
  store: WarStore;
  onChange(colony: number): void;
  onReleaseFocus?(): void;
}) {
  const { panel, overlayColony } = useWarState(props.store);
  useLocale();
  if (!isWar(panel)) return null;
  return (
    <div
      role="group"
      aria-label={t('war.overlayColony')}
      class="war-overlay-colony"
      id="war-overlay-colony"
    >
      <span class="war-overlay-label" aria-hidden="true">
        {t('war.overlayColony')}
      </span>
      {panel.colonies.map((_, i) => (
        <button
          type="button"
          key={i}
          id={`war-overlay-colony-${i}`}
          aria-pressed={overlayColony === i}
          aria-label={colonyName(i)}
          title={colonyName(i)}
          onClick={(e) => {
            if (e.detail > 0) props.onReleaseFocus?.();
            props.onChange(i);
          }}
        >
          <Mark colony={i} />
          {colonyLetter(i)}
        </button>
      ))}
    </div>
  );
}
