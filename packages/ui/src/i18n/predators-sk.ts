import type { PredatorKey } from './predators-en.ts';

/** Slovak texts of the lazily loaded predator UI (glossary and tone: see sk.ts). */
export const predatorsSk: Record<PredatorKey, string> = {
  'predator.tool.group': 'Predátor na vypustenie', // TODO(sk-review)
  'predator.tool.mode': 'Vypúšťaš: {kind}', // TODO(sk-review)
  'predator.kind.wolf_spider': 'Slíďak', // TODO(sk-review)
  'predator.kind.jumping_spider': 'Skákavka', // TODO(sk-review)
  'predator.kind.ground_beetle': 'Bystruška', // TODO(sk-review)
  'predator.kind.bird': 'Vták',
  'predator.state.0': 'Hľadá', // TODO(sk-review)
  'predator.state.1': 'Striehne na mravca', // TODO(sk-review)
  'predator.state.2': 'Útočí', // TODO(sk-review)
  'predator.state.3': 'Žerie', // TODO(sk-review)
  'predator.state.4': 'Odpočíva', // TODO(sk-review)
  'predator.state.5': 'Číha', // TODO(sk-review)
  'predator.state.6': 'Prehľadáva miesto', // TODO(sk-review)
  'predator.state.7': 'Schováva sa', // TODO(sk-review)
  'predator.card.doing': 'Robí', // TODO(sk-review)
  'predator.card.kills': 'Chytených mravcov', // TODO(sk-review)
  'predator.card.origin': 'Pôvod', // TODO(sk-review)
  'predator.card.origin.wild': 'Divoký', // TODO(sk-review)
  'predator.card.origin.placed': 'Vypustený tebou', // TODO(sk-review)
  'predator.card.timer': 'Skončí o', // TODO(sk-review)
  'predator.panel.title': 'Predátori',
  'predator.panel.hint':
    'Predátori chytajú zberačky na povrchu. Mravce nablízku sa rozpŕchnu a niekoľko minút sa tomu miestu vyhýbajú.', // TODO(sk-review)
  'predator.panel.hunters': 'Lovcov v okolí', // TODO(sk-review)
  'predator.panel.bird': 'Vták', // TODO(sk-review)
  'predator.panel.bird.none': 'Teraz žiadny', // TODO(sk-review)
  'predator.panel.bird.circling': 'Krúži nad hlavou', // TODO(sk-review)
  'predator.panel.bird.striking': 'Kŕmi sa', // TODO(sk-review)
  'predator.panel.bird.leaving': 'Odlieta', // TODO(sk-review)
  'predator.panel.caughtYesterday': 'Chytení včera', // TODO(sk-review)
  'predator.panel.caughtTotal': 'Chytení spolu', // TODO(sk-review)
  'guide.predator.wolf_spider.title': 'Slíďak',
  'guide.predator.wolf_spider.body':
    'Lovec bez siete: čaká v tráve a okoloidúceho mravca dobehne krátkym šprintom.',
  'guide.predator.jumping_spider.title': 'Skákavka',
  'guide.predator.jumping_spider.body':
    'Loví cez deň a má ostrý zrak: prikradne sa a skočí. Väčšina skákaviek mravce nechá tak, len niektoré sa na ne špecializujú.',
  'guide.predator.ground_beetle.title': 'Bystruška',
  'guide.predator.ground_beetle.body':
    'Väčšina bystrušiek loví v noci: chodí, kým nenarazí na korisť, a potom prehľadáva to isté miesto.',
  'guide.predator.bird.title': 'Žlny a krutihlavy',
  'guide.predator.bird.body':
    'Žlna zelená a krutihlav sa živia najmä mravcami, ktoré vyzobávajú z trávnika a holej zeme.',
  'guide.behaviour.predatorAlarm.title': 'Poplach a obchádzka',
  'guide.behaviour.predatorAlarm.body':
    'Keď niekoho z kolónie chytia, mravce nablízku zacítia poplach, rozbehnú sa a ich stopa potom chvíľu obchádza to miesto.',
};
