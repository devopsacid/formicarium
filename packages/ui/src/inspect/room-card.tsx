import { useEffect, useRef } from 'preact/hooks';
import { formatNumber, t, type MessageKey } from '../i18n/index.ts';
import { DeptSquare } from './dept-square.tsx';
import { roomCardView, type RoomCardInput } from './room-card-format.ts';
import type { InspectRow } from './inspect-format.ts';
import './room-card.css';

export interface RoomCardHandlers {
  onClose(): void;
  /** Centre the view on the room. */
  onLocate?(): void;
  /** Open the Blueprint tag tool for the room. */
  onTag?(): void;
}

const cssVar = (name: string, value: string): Record<string, string> => ({ [name]: value });

/**
 * The room card (nest-detail-view 3.3): a non-modal dialog in the inspect card's slot (a peek
 * sheet on phones). It is a pure view of one occupancy row and one room; the cell rows that the
 * old cell card showed sit in a closed "Cell details" disclosure at its foot. It does not announce
 * its updates (`aria-live` off): the title and counts are read on focus.
 */
export default function RoomCard(props: {
  input: RoomCardInput;
  /** Rows of the picked cell, when the card was opened by a click on a cell. */
  cellRows: InspectRow[] | null;
  handlers: RoomCardHandlers;
  /** Move the keyboard focus into the card when it opens (it was opened from the keyboard). */
  focusOnOpen: boolean;
}) {
  const { input, handlers } = props;
  const view = roomCardView(input);
  const root = useRef<HTMLElement>(null);
  const room = input.room;
  useEffect(() => {
    if (props.focusOnOpen) root.current?.focus({ preventScroll: true });
  }, [room.id, props.focusOnOpen]);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    handlers.onClose();
  };
  const total = view.classes.reduce((a, c) => a + c.n, 0);
  return (
    <section
      ref={root}
      class="inspect-card room-card"
      id="room-card"
      role="dialog"
      aria-modal="false"
      aria-labelledby="room-card-title"
      aria-live="off"
      tabIndex={-1}
      data-kind="room"
      data-room={room.id}
      data-tag={room.tag}
      onKeyDown={onKey}
    >
      <div class="inspect-head room-head">
        <DeptSquare glyph={view.glyph} />
        <div class="room-titles">
          <h3 id="room-card-title">{view.title}</h3>
          <p class="room-meta" id="room-meta">
            {view.meta}
          </p>
        </div>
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
      {view.flags.length > 0 && (
        <ul class="room-flags" id="room-flags">
          {view.flags.map((f) => (
            <li key={f} class="room-flag">
              {f}
            </li>
          ))}
        </ul>
      )}
      {view.alsoTagged !== null && (
        <p class="room-line" id="room-also-tagged">
          {view.alsoTagged}
        </p>
      )}
      <div class="room-cols">
        <section class="room-sec" id="room-ants" aria-labelledby="room-ants-title">
          <h4 id="room-ants-title">{t('room.antsHere')}</h4>
          {view.known && total === 0 && view.attendants === null && (
            <p class="room-muted" id="room-empty">
              {t('room.empty')}
            </p>
          )}
          {total > 0 && (
            <>
              <div class="colony-stack room-stack" aria-hidden="true">
                {view.classes.map((c) => (
                  <span
                    key={c.id}
                    class="colony-stack-part"
                    data-series={`task-${c.id}`}
                    style={cssVar('--share', String(c.n))}
                  />
                ))}
              </div>
              <ul class="room-tasks" id="room-tasks">
                {view.classes.map((c) => (
                  <li key={c.id} data-task={c.id} data-value={c.n}>
                    <span class="colony-swatch" data-series={`task-${c.id}`} aria-hidden="true" />
                    <span class="room-task-name">{c.name}</span>
                    <span class="room-task-n">{formatNumber(c.n)}</span>
                    {c.id === 0 && view.idleSplit.length > 0 && (
                      <span class="room-idle-split" id="room-idle-split">
                        {view.idleSplit.map((p) => (
                          <span key={p}>{p}</span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {view.attendants !== null && view.attendants > 0 && (
            <p class="room-attendants" id="room-attendants" data-value={view.attendants}>
              <span>{t('room.attendants')}</span>
              <span class="room-task-n">{formatNumber(view.attendants)}</span>
            </p>
          )}
        </section>
        {view.brood !== null && (
          <section class="room-sec" id="room-brood" aria-labelledby="room-brood-title">
            <h4 id="room-brood-title">{t('room.broodHere')}</h4>
            <ul class="room-tiles">
              {(['eggs', 'larvae', 'pupae'] as const).map((k) => (
                <li key={k} class="room-tile" data-stage={k} data-value={view.brood?.[k] ?? 0}>
                  <strong>{formatNumber(view.brood?.[k] ?? 0)}</strong>
                  <span>{t(`colony.brood.${k}` as MessageKey)}</span>
                  {k === 'larvae' && view.brood?.hungry != null && (
                    <span class="room-warn" id="room-hungry">
                      {view.brood.hungry}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {view.queen !== null && (
        <p class="room-line room-queen" id="room-queen">
          {view.queen}
        </p>
      )}
      {view.observed.map((line) => (
        <p key={line} class="room-line room-observed">
          {line}
        </p>
      ))}
      {view.food !== null && (
        <section class="room-sec" id="room-food" aria-labelledby="room-food-title">
          <h4 id="room-food-title">{view.food.label}</h4>
          <p class="room-line">{view.food.line}</p>
        </section>
      )}
      <p class="room-muted" id="room-climate">
        {view.climate}
      </p>
      <div class="room-actions">
        {handlers.onLocate && (
          <button type="button" id="inspect-locate" class="inspect-btn" onClick={handlers.onLocate}>
            {t('inspect.locate')}
          </button>
        )}
        {handlers.onTag && (
          <button type="button" id="room-tag" class="inspect-btn" onClick={handlers.onTag}>
            {t('room.tag')}
          </button>
        )}
      </div>
      {props.cellRows !== null && props.cellRows.length > 0 && (
        <details class="cell-details" id="room-cell-details">
          <summary>{t('room.cellDetails')}</summary>
          <dl class="inspect-rows">
            {props.cellRows.map((r) => (
              <div class="inspect-row" key={r.id} id={`inspect-${r.id}`} data-value={r.raw ?? ''}>
                <dt>{r.label}</dt>
                <dd>
                  <span class="inspect-value">{r.value}</span>
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
