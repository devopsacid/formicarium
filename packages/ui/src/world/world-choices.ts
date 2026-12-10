import type { MessageKey } from '../i18n/index.ts';

export type WorldTag = 'toy' | 'war' | 'watch' | 'bench' | 'colony';

export interface WorldChoiceDef {
  id: string;
  title: MessageKey;
  desc: MessageKey;
  tag: WorldTag;
}

const TOYS: readonly WorldChoiceDef[] = [
  {
    id: 'trail-toy',
    title: 'world.scenario.trail-toy',
    desc: 'world.desc.trail-toy',
    tag: 'toy',
  },
  {
    id: 'two-sources',
    title: 'world.scenario.two-sources',
    desc: 'world.desc.two-sources',
    tag: 'toy',
  },
  {
    id: 'bench-20k',
    title: 'world.scenario.bench-20k',
    desc: 'world.desc.bench-20k',
    tag: 'bench',
  },
];

/** The living colony of the menu (ADR-008 k); the lean, cut, removed and bench ones are for the tools. */
const LIVING: readonly WorldChoiceDef[] = [
  {
    id: 'm1-colony',
    title: 'world.scenario.m1-colony',
    desc: 'world.desc.m1-colony',
    tag: 'colony',
  },
];

/** The founding runs of the menu (ADR-006 section 8): the queen lands and the player picks the nest site. */
const NESTS: readonly WorldChoiceDef[] = [
  {
    id: 'm2-founding',
    title: 'world.scenario.m2-founding',
    desc: 'world.desc.m2-founding',
    tag: 'colony',
  },
  {
    id: 'm2-nest',
    title: 'world.scenario.m2-nest',
    desc: 'world.desc.m2-nest',
    tag: 'colony',
  },
];

/** The war scenarios of the menu (ADR-011 section 2.2); the `-watch` ones and the duel are watched. */
const WARS: readonly WorldChoiceDef[] = [
  {
    id: 'war-symmetric',
    title: 'world.scenario.war-symmetric',
    desc: 'war.desc.war-symmetric',
    tag: 'war',
  },
  {
    id: 'war-symmetric-watch',
    title: 'world.scenario.war-symmetric-watch',
    desc: 'war.desc.war-symmetric',
    tag: 'watch',
  },
  {
    id: 'war-outnumbered',
    title: 'world.scenario.war-outnumbered',
    desc: 'war.desc.war-outnumbered',
    tag: 'war',
  },
  {
    id: 'war-outnumbered-watch',
    title: 'world.scenario.war-outnumbered-watch',
    desc: 'war.desc.war-outnumbered',
    tag: 'watch',
  },
  {
    id: 'war-pavement',
    title: 'world.scenario.war-pavement',
    desc: 'war.desc.war-pavement',
    tag: 'war',
  },
  {
    id: 'war-pavement-watch',
    title: 'world.scenario.war-pavement-watch',
    desc: 'war.desc.war-pavement',
    tag: 'watch',
  },
  {
    id: 'war-duel',
    title: 'world.scenario.war-duel',
    desc: 'war.desc.war-duel',
    tag: 'watch',
  },
];

/** The worlds the dialog offers, in order: the toys, the living colony, the founding runs, then the wars, each when the sim has them. */
export function worldChoices(
  warScenarios: boolean,
  livingScenarios = false,
  nestScenarios = false,
): readonly WorldChoiceDef[] {
  return [
    ...TOYS,
    ...(livingScenarios ? LIVING : []),
    ...(nestScenarios ? NESTS : []),
    ...(warScenarios ? WARS : []),
  ];
}

export const TAG_KEY: Record<WorldTag, MessageKey> = {
  toy: 'world.tag.toy',
  war: 'world.tag.war',
  watch: 'world.tag.watch',
  bench: 'world.tag.bench',
  colony: 'world.tag.colony',
};
