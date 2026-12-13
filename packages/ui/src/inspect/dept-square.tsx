import type { DeptGlyph } from './room-card-format.ts';
import './dept-square.css';

/** 10 x 10 filled glyphs, the same shapes as the room chips (one even-odd path each). */
const GLYPHS: Readonly<Record<Exclude<DeptGlyph, 'general'>, string>> = {
  queen: 'M1 8.5h8V3.8L7 5.8 5 1.8 3 5.8 1 3.8z',
  brood:
    'M1.3 4a1.7 2.1 0 1 0 3.4 0 1.7 2.1 0 1 0-3.4 0zM5.3 4a1.7 2.1 0 1 0 3.4 0 1.7 2.1 0 1 0-3.4 0zM3.3 7.6a1.7 2.1 0 1 0 3.4 0 1.7 2.1 0 1 0-3.4 0z',
  pupa: 'M2.4 5a2.6 4 0 1 0 5.2 0 2.6 4 0 1 0-5.2 0zM2.4 4.5h5.2v1H2.4z',
  store: 'M5 1C5 1 8.2 5 8.2 6.8a3.2 3.2 0 0 1-6.4 0C1.8 5 5 1 5 1z',
  granary: 'M5 1.2C8.4 3 8.6 7 5 8.8 1.4 7 1.6 3 5 1.2z',
  midden: 'M1 8.5 3.5 5 5 6.5 7 3l2 5.5z',
  entry: 'M2 9V5a3 3 0 0 1 6 0v4H6.5V5a1.5 1.5 0 0 0-3 0v4z',
  guard: 'M5 1 9 2.5V5c0 2.2-1.7 3.4-4 4.5C2.7 8.4 1 7.2 1 5V2.5z',
};

/** The department square: the department colour, a dark edge and its glyph (decorative; the name is text next to it). */
export function DeptSquare(props: { glyph: DeptGlyph }) {
  const { glyph } = props;
  return (
    <span class="dept-sq" data-dept={glyph} aria-hidden="true">
      {glyph !== 'general' && (
        <svg viewBox="0 0 10 10" focusable="false">
          <path d={GLYPHS[glyph]} fill-rule="evenodd" />
        </svg>
      )}
    </span>
  );
}
