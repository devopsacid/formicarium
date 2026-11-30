import type { MessageKey } from '../i18n/index.ts';

export type WorldTag = 'toy' | 'war' | 'watch' | 'bench';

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

/** The worlds the dialog offers, in order: the toys, then the wars when the sim has them. */
export function worldChoices(warScenarios: boolean): readonly WorldChoiceDef[] {
  return warScenarios ? [...TOYS, ...WARS] : TOYS;
}

export const TAG_KEY: Record<WorldTag, MessageKey> = {
  toy: 'world.tag.toy',
  war: 'world.tag.war',
  watch: 'world.tag.watch',
  bench: 'world.tag.bench',
};
