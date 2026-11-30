import { ZoneKind } from '@formicarium/protocol';
import { useEffect, useState } from 'preact/hooks';
import { GuideNote } from '../founding/guide-note.tsx';
import { plural, t, tt, type MessageKey } from '../i18n/index.ts';
import type { HudState } from '../hud-store.ts';
import {
  BLUEPRINT_MODES,
  rectHeight,
  rectWidth,
  splitRect,
  type BlueprintMode,
} from './blueprint-logic.ts';
import { previewKind, summaryLines } from './blueprint-summary.ts';
import type { BlueprintState, BlueprintStore } from './blueprint-store.ts';
import './blueprint-panel.css';

export interface BlueprintHandlers {
  /** Send the draft (Enter). */
  onConfirm(): void;
  /** Drop the draft (Escape). */
  onDiscard(): void;
  onMode(mode: BlueprintMode): void;
  onReleaseFocus?(): void;
}

export function useBlueprintState(store: BlueprintStore): BlueprintState {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

/** Zone kinds a new chamber can be tagged with, and the i18n key of their names. */
const TAGS: readonly { tag: number; key: MessageKey }[] = [
  { tag: ZoneKind.GENERAL, key: 'blueprint.tag.general' },
  { tag: ZoneKind.QUEEN, key: 'nest.zone.queen' },
  { tag: ZoneKind.BROOD, key: 'nest.zone.brood' },
  { tag: ZoneKind.STORE, key: 'nest.zone.store' },
  { tag: ZoneKind.MIDDEN, key: 'nest.zone.midden' },
  { tag: ZoneKind.ENTRY, key: 'nest.zone.entry' },
  { tag: ZoneKind.PUPA, key: 'nest.zone.pupa' },
  { tag: ZoneKind.GUARD, key: 'nest.zone.guard' },
];

const MODE_KEY: Record<BlueprintMode, { label: MessageKey; hint: MessageKey }> = {
  dig: { label: 'blueprint.mode.dig', hint: 'blueprint.mode.dig.hint' },
  room: { label: 'blueprint.mode.room', hint: 'blueprint.mode.room.hint' },
  seal: { label: 'blueprint.mode.seal', hint: 'blueprint.mode.seal.hint' },
  cancel: { label: 'blueprint.mode.cancel', hint: 'blueprint.mode.cancel.hint' },
};

/**
 * The blueprint tool's panel (nest view): what a drag does, the chamber type, the nest
 * figures and field-guide notes. The draft's summary and its Confirm and Discard buttons are in the
 * `BlueprintBar`; the rectangle itself is drawn on the canvas by the renderer.
 */
export function BlueprintPanel(props: {
  state: Pick<HudState, 'nestBuild' | 'soilReady'>;
  store: BlueprintStore;
  handlers: BlueprintHandlers;
  /** Phone strip: modes, the mode's one-line hint and the chamber type (the figures move to Layers). */
  compact?: boolean;
}) {
  const bp = useBlueprintState(props.store);
  const { handlers } = props;
  const nb = props.state.nestBuild;
  return (
    <fieldset class="blueprint" id="blueprint-panel">
      <legend>{t('blueprint.group')}</legend>
      {!props.compact && <p class="panel-hint">{t('blueprint.hint')}</p>}
      <div role="group" aria-label={t('blueprint.mode.group')} class="row mode-row">
        {BLUEPRINT_MODES.map((m) => (
          <button
            type="button"
            id={`blueprint-mode-${m}`}
            key={m}
            aria-pressed={bp.mode === m}
            onClick={() => handlers.onMode(m)}
          >
            {t(MODE_KEY[m].label)}
          </button>
        ))}
      </div>
      <p class="panel-hint" id="blueprint-mode-hint">
        {tt(MODE_KEY[bp.mode].hint)}
      </p>
      {(bp.mode === 'dig' || bp.mode === 'room') && (
        <label class="field">
          <span>{t('blueprint.tag')}</span>
          <select
            id="blueprint-tag"
            value={String(bp.tag)}
            onChange={(e) => props.store.set({ tag: Number(e.currentTarget.value) })}
          >
            {TAGS.map(({ tag, key }) => (
              <option key={tag} value={String(tag)} selected={bp.tag === tag}>
                {t(key)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!props.compact && (
        <p class="panel-hint" id="blueprint-keys">
          {t('blueprint.keys')}
        </p>
      )}
      {!props.compact && <NestBuildSummary nestBuild={nb} />}
    </fieldset>
  );
}

/** The nest figures (rooms, entrances, depth) and the field-guide notes they unlock. */
export function NestBuildSummary(props: { nestBuild: HudState['nestBuild'] }) {
  const nb = props.nestBuild;
  return (
    <>
      {nb !== null && (
        <dl class="nest-build" id="nest-build">
          <div>
            <dt>{t('nestbuild.rooms')}</dt>
            <dd id="nestbuild-rooms">{nb.roomCount}</dd>
          </div>
          <div>
            <dt>{t('nestbuild.entrances')}</dt>
            <dd id="nestbuild-entrances">
              {t('nestbuild.entrancesValue', {
                open: nb.entrancesOpen,
                sealed: nb.entrancesSealed,
              })}
            </dd>
          </div>
          <div>
            <dt>{t('nestbuild.deepest')}</dt>
            <dd id="nestbuild-deepest">{t('nestbuild.deepestValue', { n: nb.deepestCm })}</dd>
          </div>
          <div>
            <dt>{t('nestbuild.marked')}</dt>
            <dd id="nestbuild-marked">{nb.digMarkedCells}</dd>
          </div>
          <div>
            <dt>{t('nestbuild.mound')}</dt>
            <dd id="nestbuild-mound">{nb.grainsOnMound}</dd>
          </div>
        </dl>
      )}
      <GuideNote id="chambersTunnels" />
      {nb !== null && nb.grainsOnMound > 0 && <GuideNote id="diggingSoil" />}
      {nb !== null && nb.collapsesCum > 0 && <GuideNote id="collapseRain" />}
      {nb !== null && nb.broodCarried > 0 && <GuideNote id="broodMoving" />}
    </>
  );
}

/**
 * The blueprint action bar, in the dock: the summary of the draft with Confirm and Discard, and
 * what happened to the last plan. It lives outside the tool panel so that a phone can fold the
 * panel and still see (and reach) the buttons while it draws.
 */
export function BlueprintBar(props: {
  state: Pick<HudState, 'tool'>;
  store: BlueprintStore;
  handlers: BlueprintHandlers;
}) {
  const bp = useBlueprintState(props.store);
  const { handlers } = props;
  if (props.state.tool !== 'blueprint') return null;
  const draft = bp.draft;
  const status = bp.status;
  if (draft === null && status.kind === 'idle') return null;
  const lines = draft === null ? [] : summaryLines(previewKind(draft.mode), bp.stats);
  const pieces =
    draft === null || (draft.mode !== 'dig' && draft.mode !== 'cancel')
      ? 1
      : splitRect(draft.rect).length;
  const actionable =
    draft !== null &&
    (draft.mode === 'room' ||
      draft.mode === 'seal' ||
      (draft.mode === 'dig' ? (bp.stats?.toDig ?? 0) > 0 : (bp.stats?.marked ?? 0) > 0));
  return (
    <section class="blueprint-bar" id="blueprint-bar" aria-label={t('blueprint.group')}>
      <div class="draft" id="blueprint-draft" data-active={draft !== null} aria-live="polite">
        {draft !== null && (
          <>
            <p class="summary" id="blueprint-summary">
              {lines.join(' \u00b7 ')}
            </p>
            {(draft.mode === 'dig' || draft.mode === 'cancel') && (
              <p class="panel-hint" id="blueprint-size">
                {`${rectWidth(draft.rect)} \u00d7 ${rectHeight(draft.rect)}${
                  pieces > 1 ? ` \u00b7 ${plural('blueprint.pieces', pieces)}` : ''
                }`}
              </p>
            )}
            <div class="row">
              <button
                type="button"
                id="blueprint-confirm"
                disabled={!actionable}
                onClick={() => handlers.onConfirm()}
              >
                {t('blueprint.confirm')}
                <kbd>Enter</kbd>
              </button>
              <button type="button" id="blueprint-discard" onClick={() => handlers.onDiscard()}>
                {t('blueprint.discard')}
                <kbd>Esc</kbd>
              </button>
            </div>
          </>
        )}
      </div>
      <p class="status" id="blueprint-status" role="status" data-kind={status.kind}>
        {status.kind === 'sent'
          ? t('blueprint.sent')
          : status.kind === 'rejected'
            ? t('blueprint.rejected', { detail: status.detail })
            : ''}
      </p>
    </section>
  );
}
