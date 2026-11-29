import { plural, t } from '../i18n/index.ts';
import type { BlueprintMode } from './blueprint-logic.ts';

/** The preview kinds the renderer draws (`cancel` is drawn as `unmark`). */
export type PreviewKind = 'dig' | 'unmark' | 'tag' | 'room' | 'seal';

export function previewKind(mode: BlueprintMode): PreviewKind {
  return mode === 'cancel' ? 'unmark' : mode;
}

/** What a draft would change, as the stats of its rectangle count it. */
export interface DraftStats {
  toDig: number;
  blocked: number;
  marked: number;
}

/**
 * Text lines of a draft's summary, in the active language. A dig with nothing to dig and a
 * cancel with nothing marked say so instead of showing "0 cells".
 */
export function summaryLines(kind: PreviewKind, stats: DraftStats | null): string[] {
  if (kind === 'room') return [t('blueprint.preview.room')];
  if (kind === 'seal') return [t('blueprint.preview.seal')];
  if (stats === null) return [];
  if (kind === 'unmark')
    return stats.marked > 0
      ? [plural('blueprint.preview.unmark', stats.marked)]
      : [t('blueprint.preview.nothing')];
  const lines: string[] = [];
  if (stats.toDig > 0) lines.push(plural('blueprint.preview.dig', stats.toDig));
  if (stats.blocked > 0) lines.push(plural('blueprint.preview.digBlocked', stats.blocked));
  if (lines.length === 0) lines.push(t('blueprint.preview.nothing'));
  return lines;
}

/** One-line label for the canvas (the first line, the blocked count appended). */
export function previewLabel(kind: PreviewKind, stats: DraftStats | null): string {
  return summaryLines(kind, stats).join(' · ');
}
