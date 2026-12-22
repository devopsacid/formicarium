/** English texts of the predator UI that loads lazily (the picker, the animal card, the colony panel section, the field-guide notes). */
export const predatorsEn = {
  'predator.tool.group': 'Predator to let loose',
  'predator.tool.mode': 'Letting loose: {kind}',
  'predator.kind.wolf_spider': 'Wolf spider',
  'predator.kind.jumping_spider': 'Jumping spider',
  'predator.kind.ground_beetle': 'Ground beetle',
  'predator.kind.bird': 'Bird',
  'predator.state.0': 'Searching',
  'predator.state.1': 'Stalking an ant',
  'predator.state.2': 'Striking',
  'predator.state.3': 'Eating',
  'predator.state.4': 'Resting',
  'predator.state.5': 'Lying in wait',
  'predator.state.6': 'Searching the spot',
  'predator.state.7': 'Hiding',
  'predator.card.doing': 'Doing',
  'predator.card.kills': 'Ants caught',
  'predator.card.origin': 'Origin',
  'predator.card.origin.wild': 'Wild',
  'predator.card.origin.placed': 'Let loose by you',
  'predator.card.timer': 'Done in',
  'predator.panel.title': 'Predators',
  'predator.panel.hint':
    'Predators catch foragers on the surface. The ants nearby scatter and keep away from the spot for a few minutes.',
  'predator.panel.hunters': 'Hunters about',
  'predator.panel.bird': 'Bird',
  'predator.panel.bird.none': 'None now',
  'predator.panel.bird.circling': 'Circling overhead',
  'predator.panel.bird.striking': 'Feeding',
  'predator.panel.bird.leaving': 'Leaving',
  'predator.panel.caughtYesterday': 'Caught yesterday',
  'predator.panel.caughtTotal': 'Caught in total',
  'guide.predator.wolf_spider.title': 'Wolf spider',
  'guide.predator.wolf_spider.body':
    'A hunter without a web: it waits in the grass, then runs down a passing ant in a short dash.',
  'guide.predator.jumping_spider.title': 'Jumping spider',
  'guide.predator.jumping_spider.body':
    'It hunts by day with sharp eyes, creeps close and leaps; most jumping spiders leave ants alone, a few specialise in them.',
  'guide.predator.ground_beetle.title': 'Ground beetle',
  'guide.predator.ground_beetle.body':
    'Most ground beetles hunt at night, walking until they bump into prey, then search the same spot again.',
  'guide.predator.bird.title': 'Woodpeckers and wrynecks',
  'guide.predator.bird.body':
    'The green woodpecker and the wryneck live mostly on ants and lick them up from lawns and bare ground.',
  'guide.behaviour.predatorAlarm.title': 'Panic, then a detour',
  'guide.behaviour.predatorAlarm.body':
    'When a nestmate is caught, the ants nearby smell the alarm, scatter, and for a while their trail bends around the spot.',
} as const;

export type PredatorKey = keyof typeof predatorsEn;
