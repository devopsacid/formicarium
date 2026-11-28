import {
  CorpseVisual,
  EntityFlag,
  KindCode,
  LarvaVisual,
  Nutrient,
  WorkerVisual,
  packVisual,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  CLASS_LENGTH_FACTOR,
  Crumb,
  Marker,
  SPRITE_CLASS_COUNT,
  SpriteClass,
  crumbOf,
  markerOf,
  pileShapeOf,
  spriteClassOf,
} from './visual-style.ts';

const v = packVisual;

describe('visual style', () => {
  it('maps every kind code to a sprite class', () => {
    expect(spriteClassOf(v(KindCode.WORKER, WorkerVisual.NURSE))).toBe(SpriteClass.WORKER);
    expect(spriteClassOf(v(KindCode.QUEEN, 0))).toBe(SpriteClass.QUEEN);
    expect(spriteClassOf(v(KindCode.EGG, 0))).toBe(SpriteClass.EGG);
    expect(spriteClassOf(v(KindCode.LARVA, LarvaVisual.HUNGRY))).toBe(SpriteClass.LARVA);
    expect(spriteClassOf(v(KindCode.PUPA, 0))).toBe(SpriteClass.PUPA);
    expect(spriteClassOf(v(KindCode.CORPSE, CorpseVisual.CUE))).toBe(SpriteClass.CORPSE);
    expect(spriteClassOf(v(KindCode.MALE, 0))).toBe(SpriteClass.WORKER);
    expect(spriteClassOf(v(KindCode.GYNE, 0))).toBe(SpriteClass.QUEEN);
    expect(spriteClassOf(0xff)).toBe(SpriteClass.WORKER);
    expect(CLASS_LENGTH_FACTOR).toHaveLength(SPRITE_CLASS_COUNT);
  });

  it('flags starving workers, hungry larvae and stalled larvae', () => {
    const w = v(KindCode.WORKER, WorkerVisual.IDLE);
    expect(markerOf(w, EntityFlag.ALIVE)).toBe(Marker.NONE);
    expect(markerOf(w, EntityFlag.ALIVE | EntityFlag.STARVING)).toBe(Marker.STARVING);
    expect(markerOf(v(KindCode.LARVA, 0), 1)).toBe(Marker.NONE);
    expect(markerOf(v(KindCode.LARVA, LarvaVisual.HUNGRY), 1)).toBe(Marker.HUNGRY);
    expect(markerOf(v(KindCode.LARVA, LarvaVisual.HUNGRY | LarvaVisual.STALLED), 1)).toBe(
      Marker.STALLED,
    );
    expect(markerOf(v(KindCode.EGG, 0), EntityFlag.STARVING)).toBe(Marker.NONE);
  });

  it('picks the crumb by what is carried, falling back to the carrying flag for toy runs', () => {
    expect(crumbOf(v(KindCode.WORKER, WorkerVisual.CARRYING_PREY), 1)).toBe(Crumb.PREY);
    expect(crumbOf(v(KindCode.WORKER, WorkerVisual.CARRYING_SUGAR), 1)).toBe(Crumb.SUGAR);
    expect(crumbOf(v(KindCode.WORKER, WorkerVisual.FORAGE_OUTBOUND), 1)).toBe(Crumb.NONE);
    expect(crumbOf(v(KindCode.WORKER, 0), EntityFlag.CARRYING)).toBe(Crumb.SUGAR);
    expect(crumbOf(v(KindCode.LARVA, 0), EntityFlag.CARRYING)).toBe(Crumb.NONE);
  });

  it('draws prey piles differently in shape from sugar piles', () => {
    expect(pileShapeOf(Nutrient.SUGAR)).toBe('disc');
    expect(pileShapeOf(Nutrient.PREY)).toBe('diamond');
  });
});
