import { POLICY_DEFAULT, type ColonyPanel, type PolicyKey } from '@formicarium/protocol';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import {
  CASTE_SLIDER,
  RISK_SLIDER,
  SPECIES_HAS_MAJORS,
  TASK_SLIDERS,
  effectiveSliderValue,
  signedValue,
  type PolicySliderSpec,
} from './policy-format.ts';
import { PolicyThrottle } from './policy-throttle.ts';
import './policy-panel.css';

export interface PolicyHandlers {
  /** Send one `policy` intent (an integer inside the key's range). */
  onPolicy(key: PolicyKey, value: number): void;
}

const ALL_SLIDERS: readonly PolicySliderSpec[] = [...TASK_SLIDERS, RISK_SLIDER, CASTE_SLIDER];
const cssVar = (name: string, value: string): Record<string, string> => ({ [name]: value });
const percentAlong = (spec: PolicySliderSpec, v: number): number =>
  ((Math.min(Math.max(v, spec.min), spec.max) - spec.min) * 100) / (spec.max - spec.min);

/**
 * Colony policy sliders, a section of the colony drawer (only shown for a living colony). Each
 * ramped slider shows its target (what the sim holds) and the value in effect now (what the
 * ramp has reached); the sim takes about one game day to close the gap (ADR-008 g.2).
 */
export function PolicySection(props: { panel: ColonyPanel; handlers: PolicyHandlers }) {
  const { panel, handlers } = props;
  /** What the player asked for and the sim has not confirmed yet (it shows until it does). */
  const [drafts, setDrafts] = useState<Record<number, number>>({});
  const throttle = useMemo(
    () =>
      new PolicyThrottle({
        send: (k, v) => handlers.onPolicy(k, v),
        now: () => performance.now(),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      }),
    // The handler is stable for the page's life; a new one would only lose a pending send.
    [],
  );
  useEffect(() => () => throttle.dispose(), [throttle]);
  const target = (key: number): number => panel.policyTarget[key] ?? POLICY_DEFAULT;
  // Forget a draft once the sim reports the same target.
  useEffect(() => {
    setDrafts((d) => {
      const keys = Object.keys(d).map(Number);
      const kept = keys.filter((k) => d[k] !== target(k));
      if (kept.length === keys.length) return d;
      return Object.fromEntries(kept.map((k) => [k, d[k] as number]));
    });
  }, [panel.policyTarget]);
  const shown = (key: number): number => drafts[key] ?? target(key);
  const atDefaults = ALL_SLIDERS.every((s) => shown(s.key) === POLICY_DEFAULT);

  return (
    <section class="colony-section colony-policy" id="colony-policy" aria-labelledby="policy-title">
      <div class="colony-section-head">
        <h3 id="policy-title">{t('policy.title')}</h3>
        <button
          type="button"
          id="policy-reset"
          class="policy-reset"
          disabled={atDefaults}
          onClick={() => {
            const keys = ALL_SLIDERS.filter((s) => s.key !== CASTE_SLIDER.key).map((s) => s.key);
            throttle.reset(keys, shown);
            setDrafts(Object.fromEntries(keys.map((k) => [k, POLICY_DEFAULT])));
          }}
        >
          {t('policy.reset')}
        </button>
      </div>
      <p class="policy-delay" id="policy-delay">
        {t('policy.delay')}
      </p>
      {ALL_SLIDERS.map((spec) => {
        const disabled = spec.key === CASTE_SLIDER.key && !SPECIES_HAS_MAJORS;
        const value = shown(spec.key);
        const eff = spec.ramped ? effectiveSliderValue(panel.policyBiasEffQ8[spec.key] ?? 0) : null;
        const inputId = `policy-${spec.id}-input`;
        const noteId = `policy-${spec.id}-note`;
        const readId = `policy-${spec.id}-read`;
        return (
          <div class="policy-row" id={`policy-${spec.id}`} key={spec.key}>
            <label class="policy-head" for={inputId}>
              <span class="policy-name">{t(spec.label)}</span>
              <output class="policy-value" id={`policy-${spec.id}-value`} data-value={value}>
                {spec.min < 0 ? signedValue(value) : `${value} %`}
              </output>
            </label>
            <div class="policy-track">
              <input
                id={inputId}
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step}
                value={value}
                disabled={disabled}
                aria-valuetext={spec.min < 0 ? signedValue(value) : `${value} %`}
                aria-describedby={
                  [spec.note ? noteId : '', eff !== null ? readId : ''].filter(Boolean).join(' ') ||
                  undefined
                }
                onInput={(e) => {
                  const v = Number(e.currentTarget.value);
                  setDrafts((d) => ({ ...d, [spec.key]: v }));
                  throttle.drag(spec.key, v);
                }}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  setDrafts((d) => ({ ...d, [spec.key]: v }));
                  throttle.commit(spec.key, v);
                }}
              />
              {eff !== null && (
                <span
                  class="policy-eff-mark"
                  aria-hidden="true"
                  style={cssVar('--at', String(percentAlong(spec, eff) / 100))}
                />
              )}
            </div>
            {eff !== null && (
              <p class="policy-read" id={readId}>
                <span id={`policy-${spec.id}-target`} data-value={target(spec.key)}>
                  {t('policy.target', { value: signedValue(target(spec.key)) })}
                </span>
                <span id={`policy-${spec.id}-eff`} data-value={eff}>
                  {t('policy.effective', { value: signedValue(eff) })}
                </span>
              </p>
            )}
            {spec.note && (
              <p class="policy-note" id={noteId}>
                {t(spec.note)}
              </p>
            )}
          </div>
        );
      })}
      <p class="colony-hint">{t('policy.hint')}</p>
    </section>
  );
}
