/**
 * The page's side of the nest detail view (docs/design/nest-detail-view.md, ADR-014): the room
 * table of the newest `soil` message, the newest `occupancy` rows and the colony's task history,
 * and what is built from them (chip counts, the room card input, "Where the workers are"). No DOM,
 * no sim import: `main.ts` feeds it and reads it, the unit tests feed it fixture messages.
 */
import type { ColonyPanel, OccupancyReader, SoilReader } from '@formicarium/protocol';
import type { GlyphName } from '@formicarium/render';
import type { RoomCardInput, RoomCardRoom, WhereView } from '@formicarium/ui';
import { OCC_NO_NEST, OccupancyStore } from './client/occupancy-store.ts';
import { TaskHistory, type HistorySample } from './client/task-history.ts';

/** Samples the colony chart draws (3 game days of one sample per hour). */
export const CHART_SAMPLES = 72;

const USE_OF_GLYPH: Partial<Record<GlyphName, 'brood' | 'midden' | 'queen'>> = {
  brood: 'brood',
  midden: 'midden',
  queen: 'queen',
};

export class NestDetail {
  readonly occupancy = new OccupancyStore();
  readonly history = new TaskHistory();
  private rooms = new Map<number, RoomCardRoom>();

  /** The nest row being viewed (-1 on the surface); the occupancy of any other nest is ignored. */
  setNest(row: number): void {
    this.occupancy.setNest(row < 0 ? OCC_NO_NEST : row);
    if (row < 0) this.rooms = new Map();
  }

  /** The room table of a `soil` message (copied: the reader is valid for the call only). */
  setSoil(soil: SoilReader): void {
    const rooms = new Map<number, RoomCardRoom>();
    for (let i = 0; i < soil.roomCount; i++) {
      const r = soil.room(i);
      rooms.set(r.id, {
        id: r.id,
        tag: r.tag,
        cells: r.cells,
        x0: r.x0,
        y0: r.y0,
        x1: r.x1,
        y1: r.y1,
        depthCm: r.depthCm,
        temperatureCQ8: r.temperatureCQ8,
        humidityQ8: r.humidityQ8,
        co2Q8: r.co2Q8,
        flags: r.flags,
      });
    }
    this.rooms = rooms;
    this.occupancy.setRooms([...rooms.values()]);
  }

  applyOccupancy(msg: OccupancyReader, nowMs: number, tick: number): void {
    this.occupancy.apply(msg, nowMs, tick);
  }

  /** Feed the colony panel of a status round into the task history; true when a sample was taken. */
  offerPanel(tick: number, panel: ColonyPanel): boolean {
    return this.history.offer(tick, {
      tasks: panel.taskCount,
      eggs: panel.eggs,
      larvae: panel.larvae,
      pupae: panel.pupae,
    });
  }

  chartHistory(): HistorySample[] {
    return this.history.recent(CHART_SAMPLES);
  }

  room(id: number): RoomCardRoom | null {
    return this.rooms.get(id) ?? null;
  }

  /** Centre of a room's box, in cells (= cm) of the nest frame. */
  roomCentre(id: number): { x: number; y: number } | null {
    const r = this.rooms.get(id);
    return r === undefined ? null : { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  }

  /** Observed uses of a room (the chip's dashed squares), as chip glyphs. */
  observedOf(id: number, nowMs: number): GlyphName[] {
    return this.occupancy.observedOf(id, nowMs);
  }

  /** What the room card shows for a room, or null when the room is not in the room table. */
  roomCardInput(id: number, panel: ColonyPanel | null, nowMs: number): RoomCardInput | null {
    const room = this.rooms.get(id);
    if (room === undefined) return null;
    const observed: ('brood' | 'midden' | 'queen')[] = [];
    for (const g of this.occupancy.observedOf(id, nowMs)) {
      const use = USE_OF_GLYPH[g];
      if (use !== undefined) observed.push(use);
    }
    return {
      room,
      row: this.occupancy.rowOf(id),
      hungryInNest: panel?.larvaeHungry ?? 0,
      storeSugarUg: panel?.storeSugarUg ?? 0,
      storePreyUg: panel?.storePreyUg ?? 0,
      observed,
    };
  }

  /** Workers by department for the colony panel; null until the worker has sent occupancy. */
  whereView(workersOutside: number): WhereView | null {
    if (this.occupancy.tick < 0 && this.occupancy.rowOf(0) === null) return null;
    const totals = this.occupancy.where();
    const tags = [...new Set([...this.rooms.values()].map((r) => r.tag))].sort((a, b) => a - b);
    return {
      departments: tags.map((tag) => ({ tag, n: totals.byTag.get(tag) ?? 0 })),
      tunnels: totals.tunnels,
      digging: totals.digging,
      outside: workersOutside,
    };
  }
}
