# Species choice: player-facing content (EN and SK)

- Status: Draft for the species-select screen and the field guide. Owner: game-designer.
- Date: 2026-11-28
- Read with: `docs/design/species-research.md` (§6 drafts, §7 Slovak names),
  `docs/design/m1-colony-numbers.md` (§11 field-guide seeds), the two species files, and the
  Slovak glossary at the top of `packages/ui/src/i18n/sk.ts` (lane `i18n-sk`; nest = mravenisko,
  forager = zberačka, store = zásobáreň, food trail = potravná stopa, prey = korisť,
  protein = bielkoviny, brood = plod).
- Consumers: the UI lane copies the strings into `en.ts` and `sk.ts` under the keys below. The
  catalogs merge by key union; nothing here edits them.

## 0. Rules

- English: plain, factual, present tense. Slovak: natural game-UI Slovak; tips speak to the
  player in the informal second person singular (ty), as the rest of `sk.ts`.
- Every field-guide body cites source keys from `bibliography.md` (status `verified` unless
  marked). `verify: yes` marks a sentence the myrmecologist must pass before release (an
  interpretation, a related-species fact, or an expert estimate).
- Slovak names with low confidence or made up for the game carry `TODO(sk-review)`; the game
  shows the Latin name next to them.
- Keys. ADR-009 §6.1 fixes `species.<id>.name`, `species.<id>.latin`, `species.<id>.guide`
  (the field-guide paragraph of species-research §6, EN and SK there) and `species.<id>.axis`.
  This file adds:
  - `species.<id>.axis` text (below), `species.<id>.card` (how the colony plays),
    `species.<id>.difficulty` (one of `species.difficulty.easy` / `medium` / `hard`; a species
    badge, not the world difficulty `difficulty.<level>` of ADR-009 §5.3),
    `species.<id>.difficultyNote`, `species.<id>.tip1` … `tip3`;
  - `guide.behaviour.<id>.title`, `guide.behaviour.<id>.body` (as N§11).
- Shared strings: `species.difficulty.label` Difficulty / Obtiažnosť;
  `species.difficulty.easy` Easy / Ľahká; `species.difficulty.medium` Medium / Stredná;
  `species.difficulty.hard` Hard / Ťažká.

## 1. *Lasius niger* (`lasius_niger`)

| Key | EN | SK |
| --- | --- | --- |
| `name` | Black garden ant | Mravec čierny `TODO(sk-review)`: low confidence, owner's suggestion; alternative "mravec obyčajný" (`fotonet2026`) |
| `latin` | *Lasius niger* | *Lasius niger* |
| `axis` | Aphid farmer | Chovateľ vošiek |
| `card` | The all-rounder of sunny gardens. One long-lived queen, aphids for sugar, insects for the brood, and scent trails that pull the colony onto the best food. Forgiving and steady: the colony to learn the game with. | Všestranný mravec slnečných záhrad. Jedna dlhoveká kráľovná, vošky pre cukor, hmyz pre plod a potravné stopy, ktoré privedú kolóniu k najlepšej potrave. Odpúšťa chyby a rastie rovnomerne: s touto kolóniou sa hru naučíš. |
| `difficulty` | Easy | Ľahká |
| `difficultyNote` | Forgiving: one nest, two foods. | Odpúšťa chyby: jedno mravenisko, dva druhy potravy. |
| `tip1` | Your colony needs two foods: sugar keeps the workers going, insect prey grows the brood. If the larvae stop growing, look for prey, not sugar. | Kolónia potrebuje dva druhy potravy: cukor drží robotnice pri živote, korisť z hmyzu živí plod. Keď larvy prestanú rásť, hľadaj korisť, nie cukor. |
| `tip2` | A small colony forages ant by ant; trails start to hold at around 75 workers. Paint a food trail to a rich source to help the first foragers. | Malá kolónia zháňa potravu mravec po mravcovi; stopy začnú držať pri zhruba 75 robotniciach. Nakresli potravnú stopu k bohatému zdroju a pomôž prvým zberačkám. |
| `tip3` | Protect the queen at all costs: she is the only one who lays eggs, and without her the colony slowly dies out. | Kráľovnú chráň za každú cenu: vajíčka kladie len ona a bez nej kolónia pomaly vymrie. |

### Field guide

| id | EN title | EN body | SK title | SK body | Sources | verify |
| --- | --- | --- | --- | --- | --- | --- |
| `lnAphidFarming` | Aphid farmers | Black garden ants tend aphids and drink the sugary honeydew they give off, and they build earth shelters over aphid colonies. By one expert estimate, honeydew is more than half of what this ant eats; most of the rest is insect prey. | Farmárky vošiek | Mravce čierne ošetrujú vošky a pijú sladkú medovicu, ktorú vylučujú, a nad kolóniami vošiek stavajú kryty zo zeminy. Podľa odborného odhadu tvorí medovica viac než polovicu ich potravy, zvyšok je najmä hmyzia korisť. | bwars2026a, seifert2017 | yes (diet shares are partly expert opinion) |
| `lnCooperativeForaging` | Strength in numbers | A young colony forages ant by ant. Studies of the black garden ant suggest that a colony switches to cooperative foraging, recruiting nestmates along scent trails, only once it has about 75 workers. | Sila v počte | Mladá kolónia zháňa potravu mravec po mravcovi. Výskumy mravca čierneho naznačujú, že na spoločné zháňanie potravy, pri ktorom robotnice privolávajú ďalšie po pachových stopách, prechádza kolónia až pri zhruba 75 robotniciach. | kramer2016 (citing Mailleux et al. 2003) | yes |
| `lnLongLivedQueen` | A queen for decades | A black garden ant queen kept in a laboratory lived 28 years, one of the longest lifespans known for an insect. Her workers lived about a year on average at 22 °C, and the oldest about three years. | Kráľovná na desaťročia | Kráľovná mravca čierneho chovaná v laboratóriu žila 28 rokov, čo je jeden z najdlhších známych životov hmyzu. Jej robotnice žili pri 22 °C v priemere asi rok a najstaršie asi tri roky. | kramer2016, anage2017 | no |
| `lnYoungColonyWorkers` | Long-lived workers for a young colony | In the laboratory, workers from one-year-old colonies lived longer than workers from two-year-old colonies: about 434 against 309 days on average. The researchers read this as an adaptation, because a small young colony can least afford to lose its workers. | Dlhoveké robotnice pre mladú kolóniu | V laboratóriu žili robotnice z ročných kolónií dlhšie než robotnice z dvojročných: v priemere asi 434 oproti 309 dňom. Výskumníci to vykladajú ako prispôsobenie, lebo malá mladá kolónia si najmenej môže dovoliť strácať robotnice. | kramer2016 | yes (interpretation) |

The general entries of N§11 (trophallaxis, idle reserve, brood stages and the rest) stay shared
by all species; their Slovak versions belong to the field-guide lane.

## 2. *Linepithema humile* (`linepithema_humile`)

| Key | EN | SK |
| --- | --- | --- |
| `name` | Argentine ant | Mravec argentínsky `TODO(sk-review)`: proposal, no Slovak source found |
| `latin` | *Linepithema humile* | *Linepithema humile* |
| `axis` | Supercolony | Superkolónia |
| `card` | A supercolony, not a single nest. Many queens, tiny stingless workers and dense sugar trails; new nests bud off on foot and stay one family. Easy to feed, hard to hold together: the brood is fragile and the network is wide. | Superkolónia, nie jedno mravenisko. Veľa kráľovien, drobné robotnice bez žihadla a husté stopy k cukru; nové mraveniská vznikajú pučaním `TODO(sk-review)` a zostávajú jednou rodinou. Ľahko sa kŕmi, ťažko drží pohromade: plod je krehký a sieť rozľahlá. |
| `difficulty` | Medium | Stredná |
| `difficultyNote` | Easy economy, wide front. | Ľahká ekonomika, široký front. |
| `tip1` | Sugar is your engine. Keep honeydew and nectar coming and your workers will carry it between all your nests. | Cukor je tvoj motor. Udrž prísun medovice a nektáru a robotnice ho roznesú medzi všetky tvoje mraveniská. |
| `tip2` | Most eggs never become workers, and above 32 °C none do. Many queens are how the colony keeps up, so don't panic when eggs disappear. | Väčšina vajíčok sa nikdy nestane robotnicou a nad 32 °C ani jedno. Veľa kráľovien je spôsob, ako to kolónia dobehne, tak nepanikár, keď vajíčka miznú. |
| `tip3` | Every new nest is a new front. Spread along your food trails and keep your nests close enough to help each other. | Každé nové mravenisko je nový front. Šír sa pozdĺž potravných stôp a drž mraveniská dosť blízko, aby si mohli pomáhať. |

### Field guide

| id | EN title | EN body | SK title | SK body | Sources | verify |
| --- | --- | --- | --- | --- | --- | --- |
| `lhSupercolony` | One colony, 6,000 kilometres | In southern Europe, Argentine ant nests spread over 6,000 km, from Italy to the Atlantic coast of Spain, belong to one supercolony: workers from distant nests do not fight each other. A second supercolony in Spain treats them as enemies. | Jedna kolónia na 6 000 kilometroch | V južnej Európe patria mraveniská mravca argentínskeho rozložené na 6 000 km, od Talianska po atlantické pobrežie Španielska, do jednej superkolónie: robotnice zo vzdialených mravenísk spolu nebojujú. Druhá superkolónia v Španielsku ich však považuje za nepriateľov. | giraud2002 | no |
| `lhBudding` | Nests on foot | Argentine ant queens mate inside the nest; there is no mating flight. New nests begin when queens walk out with a group of workers, and people carry nest fragments much farther, for example in vehicles. | Mraveniská pešo | Kráľovné mravca argentínskeho sa pária priamo v mravenisku, svadobný let nemajú. Nové mravenisko vzniká, keď kráľovné odídu pešo so skupinou robotníc, a ľudia prenášajú časti mravenísk oveľa ďalej, napríklad vo vozidlách. | carroll2021, gisd2026a | no |
| `lhFragileBrood` | Fragile brood | When Argentine ants were reared in the laboratory, at best 16 % of the eggs became adults, at 26 °C; at 32 °C no egg survived. Cold slows them down: an egg took 58 days at 18 °C but under 15 days at 30 °C. | Krehký plod | Pri laboratórnom chove mravca argentínskeho sa v najlepšom prípade, pri 26 °C, stalo dospelými jedincami 16 % vajíčok; pri 32 °C neprežilo ani jedno. Chlad vývoj brzdí: vajíčko sa vyvíjalo 58 dní pri 18 °C, no menej než 15 dní pri 30 °C. | abril2010 | no |
| `lhQueenTurnover` | Queens are replaced | Argentine ant workers may kill a queen after about a year and raise new ones, so the colony keeps renewing its queens instead of depending on one. | Výmena kráľovien | Robotnice mravca argentínskeho môžu kráľovnú asi po roku zabiť a vychovať nové, takže kolónia svoje kráľovné stále obnovuje a nezávisí od jednej. | gisd2026a | yes |
| `lhGlobalInvader` | A global invader | The Argentine ant comes from the Paraná river basin in South America and now lives on six continents. It is on the IUCN list of 100 of the world's worst invasive alien species. | Svetový votrelec | Mravec argentínsky pochádza z povodia rieky Paraná v Južnej Amerike a dnes žije na šiestich kontinentoch. Je na zozname IUCN 100 najhorších inváznych nepôvodných druhov sveta. | carroll2021, gisd2026a, gisd2026c | no |

## 3. *Messor structor* (`messor_structor`)

| Key | EN | SK |
| --- | --- | --- |
| `name` | Harvester ant | Mravec zrnojed `TODO(sk-review)`: low confidence (one sk.wikipedia mention, Czech "mravenec zrnojed") |
| `latin` | *Messor structor* | *Messor structor* |
| `axis` | Granary harvester | Zberač so sýpkou |
| `card` | Harvesters, not hunters. Your workers carry seeds home, big-headed majors open them, and the granary carries the colony through dry spells. Slow to start, very hard to starve. | Zberačky semien, nie lovkyne. Robotnice nosia domov semená, veľkohlavé robotnice ich otvárajú a sýpka prenesie kolóniu cez suché obdobia. Pomaly sa rozbieha, no vyhladovať ju je veľmi ťažké. |
| `difficulty` | Medium | Stredná |
| `difficultyNote` | Slow start, deep reserves. | Pomalý štart, hlboké zásoby. |
| `tip1` | Fill the granary while seeds are plentiful. A full store is what keeps the colony alive when the seed patches dry up. | Plň sýpku, kým je semien dosť. Plná zásobáreň udrží kolóniu pri živote, keď zdroje semien vyschnú. |
| `tip2` | Majors appear only once the colony has a few hundred workers. They open small and medium seeds faster than minors, so give the nest time to raise them. | Veľké robotnice sa objavia, až keď má kolónia niekoľko stoviek robotníc. Malé a stredné semená otvárajú rýchlejšie než malé robotnice, tak daj mravenisku čas, aby ich vychovalo. |
| `tip3` | Seeds too big to open wait in the store until they sprout, then feed the larvae. Insects still help: seeds alone are short of protein. | Semená priveľké na otvorenie čakajú v zásobárni, kým vyklíčia, a potom nimi robotnice kŕmia larvy. Hmyz sa stále hodí: samotné semená majú málo bielkovín. |

### Field guide

| id | EN title | EN body | SK title | SK body | Sources | verify |
| --- | --- | --- | --- | --- | --- | --- |
| `msGranary` | Underground granaries | Harvester ants keep seeds in underground chambers. In the Florida harvester ant, another seed-harvesting species, one colony's store can weigh more than half a kilogram and hold over 300,000 seeds. | Podzemné sýpky | Mravce zrnojedy si ukladajú semená do podzemných komôr. U iného zberača semien, floridského druhu *Pogonomyrmex badius*, môžu zásoby jednej kolónie vážiť viac než pol kilogramu a obsahovať vyše 300 000 semien. | tschinkel2016 | yes (related species) |
| `msMajorsMill` | Big heads for hard seeds | Harvester ants crack seeds open with their mandibles. In the Florida harvester ant, big-headed majors raise the number of small and medium seeds a colony opens, but even they cannot open seeds wider than about a millimetre. | Veľké hlavy na tvrdé semená | Mravce zrnojedy rozlúskavajú semená čeľusťami. U floridského zberača semien veľkohlavé robotnice zvyšujú počet malých a stredných semien, ktoré kolónia otvorí, no ani ony neotvoria semeno širšie než asi milimeter. | tschinkel2016 | yes (related species) |
| `msGermination` | Waiting for sprouts | Seeds too big to crack are not wasted. In the Florida harvester ant they germinate in the store, and the workers take out the sprouting seeds and feed them to the larvae. | Čakanie na klíčky | Semená priveľké na rozlúsknutie nevyjdú navnivoč. U floridského zberača semien vyklíčia v zásobárni a robotnice klíčiace semená vyberú a nakŕmia nimi larvy. | tschinkel2016 | yes (related species) |
| `msManyQueens` | Many queens, no flight | In Lower Austria this harvester ant lives in colonies with many queens that mix freely with neighbouring nests, and mating happens in spring without a swarming flight. The *Messor* of Germany, now known to be another species, swarm in the usual way. | Veľa kráľovien, žiadny let | V Dolnom Rakúsku žije tento mravec v kolóniách s mnohými kráľovnami, ktoré sa voľne miešajú so susednými mraveniskami, a párenie prebieha na jar bez svadobného letu. Mravce rodu *Messor* v Nemecku, dnes známe ako iný druh, sa rojia obvyklým spôsobom. | schlicksteiner2006, steiner2018 | yes |
| `msFiveSpecies` | One name, five species | What was long called *Messor structor* turned out to be five species when researchers combined genetics, body shape and ecology. The true *M. structor* is recorded from Austria, Czechia and Hungary, among other countries. | Jedno meno, päť druhov | To, čo sa dlho nazývalo *Messor structor*, sa ukázalo ako päť druhov, keď vedci spojili genetiku, tvar tela a ekológiu. Pravý *M. structor* je zaznamenaný okrem iného v Rakúsku, Česku a Maďarsku. | steiner2018 | yes |

## 4. Slovak review list (`TODO(sk-review)`)

| Item | Text | Why |
| --- | --- | --- |
| Species name | mravec čierny (*Lasius niger*) | Low confidence (species-research §7); no Slovak source; "mravec obyčajný" in a user atlas. Check Ferianc (1975). |
| Species name | mravec argentínsky (*Linepithema humile*) | Proposal for the game. |
| Species name | mravec zrnojed (*Messor structor*) | Low confidence. |
| Term | pučanie (colony budding) | Correct biological term for budding; check that players read it for ant nests, alternative "odčleňovanie". |
| Term | veľká robotnica / veľkohlavá robotnica (major), malá robotnica (minor) | Descriptive; check against Slovak myrmecology usage. |
| Term | sýpka (granary) | Plain Slovak; the glossary has zásobáreň for the store chamber. Proposal: sýpka in prose, zásobáreň in UI labels. |

## 5. Open questions

1. Difficulty labels: one word plus the `difficultyNote` line, or a 1–3 scale? This file uses
   one word and a note; *Linepithema* and *Messor* are both Medium for different reasons.
2. Should the species card show the real-world range (Holarctic, South America, Central Europe)
   as a small map, which needs one more string per species?
3. `tip2` for *Linepithema* mentions 32 °C. The MVP warm garden is at a constant 26 °C, so the
   heat limit is only visible once M3 temperature exists. Keep the tip for the field-guide value,
   or swap it for a nest-loss tip until M3?
