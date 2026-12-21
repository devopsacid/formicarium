import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import {
  MAX_NEW_WORLD_ANTS,
  needsNewWorldConfirm,
  parseNewWorld,
  type HudState,
  type HudStore,
  type NewWorldChoice,
} from '../hud-store.ts';
import { trapTab, type FocusHandlers } from '../release-focus.ts';
import { TAG_KEY, worldChoices } from './world-choices.ts';
import './world.css';

export interface WorldHandlers extends FocusHandlers {
  /** Start another world (the page reloads with the choice in its URL). */
  onNewWorld(choice: NewWorldChoice): void;
}

/**
 * The World dialog: scenario cards (title, description, tag), and Seed and Ants under
 * "Advanced". Start opens the world (after the "discard this run?" question when it is old).
 */
export function WorldDialog(props: { state: HudState; store: HudStore; handlers: WorldHandlers }) {
  const { state, store, handlers } = props;
  const open = state.worldOpen;
  const title = useRef<HTMLHeadingElement>(null);
  // Layout effect: focus is inside the dialog before the first paint, so an Escape pressed the
  // moment the dialog is visible reaches its key handler (a passive effect ran after the paint).
  useLayoutEffect(() => {
    if (open) title.current?.focus();
  }, [open]);
  if (!open) return null;
  // nothing runs after an unknown address: the default world is not "running now"
  const running = state.problem?.kind === 'unknownScenario' ? null : state.scenario;
  const cards = worldChoices(
    state.warScenarios,
    state.livingScenarios,
    state.nestScenarios,
    state.envScenarios,
  );
  // the Predators switch belongs to the worlds that have one, in builds that can run predators
  const hasSwitch =
    state.predatorsOffered && cards.some((c) => c.id === state.draftScenario && c.predatorSwitch);
  const choice = parseNewWorld(
    state.draftScenario,
    state.draftSeed,
    state.draftAnts,
    hasSwitch ? state.draftPredators : undefined,
  );
  const close = (): void => {
    store.set({ worldOpen: false });
    const opener = document.getElementById('btn-menu');
    if (opener) opener.focus();
    else handlers.onReleaseFocus?.();
  };
  const start = (): void => {
    if (choice === null) return;
    store.set({ worldOpen: false });
    if (needsNewWorldConfirm(state.tick)) store.set({ confirmNew: choice });
    else handlers.onNewWorld(choice);
  };
  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        class="modal world-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="world-title"
        id="world-dialog"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          } else trapTab(e, e.currentTarget as HTMLElement, title.current);
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
        >
          <div class="world-head">
            <h2 id="world-title" ref={title} tabIndex={-1}>
              {t('world.title')}
            </h2>
            <button type="button" id="world-close" class="btn-quiet" onClick={close}>
              {t('dialog.close')}
            </button>
          </div>
          <fieldset class="world-cards">
            <legend>{t('world.scenario')}</legend>
            {cards.map((c) => (
              <label
                class="world-card"
                key={c.id}
                data-scenario={c.id}
                data-current={running === c.id}
                data-selected={state.draftScenario === c.id}
              >
                <input
                  type="radio"
                  name="world-scenario"
                  id={`world-scenario-${c.id}`}
                  value={c.id}
                  checked={state.draftScenario === c.id}
                  onChange={() => store.set({ draftScenario: c.id })}
                />
                <span class="world-card-title">
                  {t(c.title)}
                  <span class={`world-tag world-tag-${c.tag}`}>{t(TAG_KEY[c.tag])}</span>
                  {c.biome !== undefined && (
                    <span class="world-tag world-tag-biome" data-biome={c.biome}>
                      {t(`biome.${c.biome}.name`)}
                    </span>
                  )}
                  {running === c.id && (
                    <span class="world-tag world-tag-current">{t('world.current')}</span>
                  )}
                </span>
                <span class="world-card-desc">{t(c.desc)}</span>
              </label>
            ))}
          </fieldset>
          {hasSwitch && (
            <div class="world-predators" id="world-predators-row">
              <label class="world-switch">
                <input
                  type="checkbox"
                  role="switch"
                  id="world-predators"
                  checked={state.draftPredators}
                  aria-describedby="world-predators-hint"
                  onChange={(e) => store.set({ draftPredators: e.currentTarget.checked })}
                />
                <span>{t('world.predators')}</span>
              </label>
              <p class="world-predators-hint" id="world-predators-hint">
                {t('world.predators.hint')}
              </p>
            </div>
          )}
          <details class="world-advanced">
            <summary>{t('world.advanced')}</summary>
            <label class="field">
              <span>{t('world.seed')}</span>
              <input
                id="world-seed"
                type="number"
                inputMode="numeric"
                min={0}
                max={4294967295}
                step={1}
                value={state.draftSeed}
                onInput={(e) => store.set({ draftSeed: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span>{t('world.ants')}</span>
              <input
                id="world-ants"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_NEW_WORLD_ANTS}
                step={1}
                value={state.draftAnts}
                onInput={(e) => store.set({ draftAnts: e.currentTarget.value })}
              />
            </label>
          </details>
          <p id="world-invalid" role="alert" hidden={choice !== null} class="invalid">
            {t('world.invalid')}
          </p>
          <div class="row world-actions">
            <button type="button" id="world-cancel" class="btn-quiet" onClick={close}>
              {t('saves.cancel')}
            </button>
            <button type="submit" id="btn-new-world" class="btn-primary" disabled={choice === null}>
              {t('world.start')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
