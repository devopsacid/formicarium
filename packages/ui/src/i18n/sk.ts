import type { MessageKey } from './en.ts';

/**
 * Slovak message catalog (jazyková mutácia). Typed against the English keys, and a unit test
 * checks the key set and the placeholders, so a new English key fails CI until it is added here.
 * Informal second person singular ("ty"), as a game UI speaks to the player.
 *
 * Glossary (EN -> SK). Keep it when adding strings so the terms stay consistent:
 *   nest -> mravenisko            queen -> kráľovná            worker(s) -> robotnica / robotnice
 *   brood -> plod                 egg(s) -> vajíčko / vajíčka  larva(e) -> larva / larvy
 *   pupa(e) -> kukla / kukly      pheromone -> feromón         food trail -> potravná stopa
 *   no entry (pheromone) -> zákaz vstupu     home (pheromone) -> domov
 *   chamber / zone -> komora (zóna)          store (chamber) -> zásobáreň
 *   midden -> smetisko            entry -> vchod               guard (zone) -> stráž
 *   surface -> povrch             famine -> hladomor
 *   sugar / carbohydrate -> cukor / sacharidy
 *   prey -> korisť; protein -> bielkoviny    (prey is the item, protein the nutrient)
 *   forager -> zberačka; scout -> pátračka   (one word per role, never mixed)
 *   nurse -> ošetrovateľka        undertaker -> hrobárka       guard (ant) -> strážkyňa
 *   digger -> kopáčka             storer -> skladníčka         idle -> nečinné
 *   crop (social stomach) -> hrvoľ           trofalaxia (food sharing) -> trofalaxia, krmenie
 *   seed (world seed) -> seed     tick (sim step) -> takt      scenario -> scenár
 *   soil cell -> bunka pôdy       topsoil -> ornica            clay -> íl
 *   loose soil -> kyprá zemina    bedrock -> podložie          shaft -> šachta
 *   blueprint (dig plan) -> plán  seal (an entrance) -> zapečatiť   mound -> kopček
 *   nanitic (first small worker) -> nanitka   (all of these are TODO(sk-review))
 *   war -> vojna                  battle -> bitka              raid -> nájazd
 *   alarm (pheromone) -> poplach  territory -> územie          colony -> kolónia
 *   pavement ants -> mravce dláždicové (TODO(sk-review))
 *   tutorial -> tutoriál          tip (hint) -> tip            berry -> bobuľa
 *   3D view -> 3D pohľad         tilt -> nakláňať             steppe -> step   (approved 2026-12-12)
 *   view (setting) -> pohľad     ground (inspect card) -> terén (not "zem")   water depth -> hĺbka vody
 *   courtyard (urban biome) -> nádvorie      forest floor -> lesná pôda      dry crust -> suchá kôra
 *   log (on the ground) -> kmeň na zemi      (these view, terrain and biome terms: approved 2026-12-12)
 *   crumb -> omrvinka             step -> krok                 recruitment -> nábor   (TODO(sk-review))
 * Plural messages are `one|few|many` ("1 | 2 až 4 | 0 a 5+"), see `plural()` in index.ts.
 */
export const sk: Record<MessageKey, string> = {
  'time.group': 'Rýchlosť simulácie',
  'time.pause': 'Pauza',
  'time.speed1': '1×',
  'time.speed3': '3×',
  'time.speed10': '10×',
  'hud.title': 'Vývojár',
  'hud.bridge': 'Most',
  'hud.tick': 'Takt',
  'hud.tickMs': 'Takt (ms)',
  'hud.entities': 'Entity',
  'hud.fps': 'FPS',
  'hud.lag': 'Zaostávanie (takty)',
  'hud.bridge.shared': 'zdieľaný',
  'hud.bridge.copy': 'kopírovanie',
  'hud.bridge.none': '-',
  'hud.skipped': 'Vynechané publikácie',
  'hud.toggle': 'Panel pre vývojárov',
  'time.paused': 'Pozastavené',
  'time.clock': 'Svetový čas',
  'clock.dayN': 'Deň {day}',
  'clock.season.0': 'Jar',
  'clock.season.1': 'Leto',
  'clock.season.2': 'Jeseň',
  'clock.season.3': 'Zima',
  'tools.panel': 'Nástroje',
  'tools.collapse': 'Zbaliť nástroje',
  'tools.expand': 'Rozbaliť nástroje',
  'tools.group': 'Nástroj',
  'tools.pan': 'Posun',
  'tools.brush': 'Štetec',
  'brush.group': 'Feromón',
  'brush.food': 'Potravná stopa',
  'brush.noEntry': 'Zákaz vstupu',
  'brush.size': 'Veľkosť štetca',
  'brush.strength': 'Sila',
  'overlay.group': 'Vrstvy',
  'overlay.food': 'Potrava',
  'overlay.home': 'Domov',
  'overlay.noEntry': 'Zákaz vstupu',
  'hud.carrying': 'Nesú potravu',
  'hud.delivered': 'Doručená potrava',
  'hud.remaining': 'Zostávajúca potrava',
  'hud.chunks': 'Bloky poľa',
  'hud.checkpoint': 'Kontrolný bod',
  'hud.checkpoint.none': 'zatiaľ žiadny',
  'hud.phases': 'Fázy taktu (µs)',
  'hud.phase.intents': 'Zámery',
  'hud.phase.env': 'Prostredie',
  'hud.phase.fields': 'Polia',
  'hud.phase.sensing': 'Vnímanie',
  'hud.phase.decision': 'Rozhodovanie',
  'hud.phase.movement': 'Pohyb',
  'hud.phase.interactions': 'Interakcie',
  'hud.phase.physiology': 'Fyziológia',
  'hud.phase.colony': 'Kolónia',
  'hud.phase.population': 'Populácia',
  'hud.phase.commit': 'Zápis',
  'hud.phase.publish': 'Publikovanie',
  'world.group': 'Svet',
  'world.scenario': 'Scenár',
  'world.scenario.trail-toy': 'Skúška stopy',
  'world.scenario.two-sources': 'Dva zdroje',
  'world.scenario.bench-20k': 'Záťažový test, 20 000 mravcov',
  'world.seed': 'Seed', // TODO(sk-review): "seed" kept as the usual game word; alternative "zárodok"
  'world.ants': 'Mravce (voliteľné)',
  'world.new': 'Nový svet',
  'world.invalid': 'Seed alebo počet mravcov je mimo rozsahu',
  'log.export': 'Exportovať záznam',
  'replay.title': 'Referenčné prehranie', // TODO(sk-review): "golden replay"
  'replay.running': 'Prehrávam…',
  'replay.ok': 'Prehranie sa zhodlo v každom kontrolnom bode',
  'replay.failed': 'Prehranie zlyhalo',
  'replay.checkpoints': 'Skontrolované kontrolné body',
  'replay.ticks': 'Takty',
  'replay.hash': 'Záverečný hash',
  'replay.elapsed': 'Čas (ms)',
  'replay.scenario': 'Scenár',
  'replay.diverged': 'Rozchod v takte',
  'app.canvasLabel': 'Pohľad na simuláciu',
  'app.canvasHelp':
    'Ťahaním posúvaš, kolieskom približuješ. Šípky posúvajú, plus a mínus približujú, B vyberie štetec, V nástroj posunu, 0 obnoví pohľad, medzerník pauzuje.',
  'app.error': 'Chyba simulácie: {detail}',
  'clock.hint': '{season}. Jeden deň trvá pri 1× 12 minút: hodiny bežia 2 hodiny za minútu.',
  'clock.label': 'Deň {day}, {time}, {season}',
  'overlay.food.desc': 'Potravná stopa: mravce s potravou ju kladú na ceste domov',
  'overlay.home.desc': 'Domov: vedie mravce späť do mraveniska',
  'overlay.noEntry.desc': 'Zákaz vstupu: maľuješ ho ty, mravce sa pri ňom otočia',
  'overlay.legend': 'Feromóny (kliknutím zobrazíš alebo skryješ)',
  'view.reset': 'Obnoviť pohľad',
  'view.resetShort': 'Celok',
  'view.help': 'Pomoc',
  'scale.cm': '{n}\u00a0cm',
  'scale.m': '{n}\u00a0m',
  'scale.aria': 'Mierka: {value}',
  'nest.label': 'Mravenisko',
  'intro.title': 'Vitaj v kolónii',
  'intro.what':
    'Formicarium je malá mravčia kolónia, ktorá žije sama; môžeš ju popchnúť, nie ovládať.',
  'intro.step1': 'Mravce vychádzajú z mraveniska, nachádzajú potravu a kladú stopy.',
  'intro.step2': 'Stlač 10× a zrýchli čas.',
  'intro.step3': 'Stlač B a nakresli stopu z mraveniska k potrave.',
  'intro.dismiss': 'Rozumiem',
  'problem.dismiss': 'Zavrieť',
  'problem.noWebgl.title': 'Tento prehliadač nevie nakresliť kolóniu',
  'problem.noWebgl.body':
    'Formicarium potrebuje WebGL. Zapni hardvérovú akceleráciu alebo skús aktuálny Chrome, Edge, Firefox či Safari.',
  'problem.unknownScenario.title': 'Neexistuje svet s názvom „{name}“',
  'problem.unknownScenario.body':
    'Adresa uvádza svet, ktorý neexistuje. Otvor predvolený svet alebo si vyber iný.',
  'problem.unknownScenario.action': 'Otvoriť predvolený svet',
  'problem.worker.title': 'Simulácia sa zastavila',
  'problem.worker.body': 'Záznam behu môžeš stále exportovať. Podrobnosti: {detail}',
  'problem.render.title': 'Kreslenie zlyhalo',
  'problem.render.body':
    'Pohľad narazil na chybu; ak zostane prázdny, načítaj stránku znova. Podrobnosti: {detail}',
  'problem.reload': 'Načítať znova',
  'confirm.title': 'Začať nový svet?',
  'confirm.body':
    'Tento beh trvá {minutes} minútu (svetový čas). Nový svet ho zahodí.|Tento beh trvá {minutes} minúty (svetový čas). Nový svet ho zahodí.|Tento beh trvá {minutes} minút (svetový čas). Nový svet ho zahodí.',
  'confirm.export': 'Najprv exportovať záznam',
  'confirm.go': 'Začať nový svet',
  'confirm.cancel': 'Ponechať tento svet',
  'replay.rejected': 'Prehranie bolo odmietnuté',
  // colony panel (M1-F2)
  'colony.title': 'Kolónia',
  'colony.open': 'Otvoriť panel kolónie',
  'colony.close': 'Zavrieť panel kolónie',
  'colony.tabWorkers': '{n} robotnica|{n} robotnice|{n} robotníc',
  'colony.famine': 'Hladomor: potravy je málo a kolónia môže zožrať svoj plod.',
  'colony.queen.title': 'Kráľovná',
  'colony.queen.laying': 'Znáša vajíčka',
  'colony.queen.resting': 'Neznáša',
  'colony.queen.starving': 'Hladuje',
  'colony.queen.dead': 'Mŕtva',
  'colony.queen.absent': 'Bez kráľovnej',
  'colony.queen.rate': '{n} vajíčko denne|{n} vajíčka denne|{n} vajíčok denne',
  'colony.queen.srStatus': 'Kráľovná: {status}',
  'colony.queen.reserve': 'Rezerva',
  'colony.queen.fed': 'Nasýtenie',
  'colony.queen.age': 'Vek: {n} deň|Vek: {n} dni|Vek: {n} dní',
  'colony.queen.hint':
    'Znáša len vtedy, keď je dobre nakŕmená cukrom a korisťou. Bez nej kolónia nemôže rásť.',
  'colony.pop.title': 'Populácia',
  'colony.pop.workers': 'Robotnice',
  'colony.pop.outside': 'Vonku',
  'colony.pop.idle': 'Nečinné',
  'colony.pop.pyramid': 'Robotnice podľa veku (podiel ich dĺžky života)',
  'colony.pop.old': 'staré',
  'colony.pop.young': 'mladé',
  'colony.pop.decile': '{from}–{to}\u00a0% dĺžky života',
  'colony.pop.tasks': 'Robotnice podľa úlohy',
  'colony.pop.hint':
    'Mladé mravce ošetrujú plod, staršie zháňajú potravu. Nečinné sú rezerva: stopa k potrave ich zamestná.',
  'colony.task.0': 'Nečinné',
  'colony.task.1': 'Zberačky',
  'colony.task.2': 'Ošetrovateľky',
  'colony.task.3': 'Hrobárky',
  'colony.task.4': 'Strážkyne',
  'colony.task.5': 'Kopáčky',
  'colony.task.6': 'Skladníčky', // TODO(sk-review): robotnice ukladajúce potravu do zásobárne
  'colony.task.7': 'Pátračky',
  'colony.task.8': 'Bojujúce', // TODO(sk-review)
  'colony.pop.overTime':
    'Práca za posledný {n} deň|Práca za posledné {n} dni|Práca za posledných {n} dní',
  'colony.pop.daysAgo': 'pred {n} dňom|pred {n} dňami|pred {n} dňami',
  'colony.pop.hoursAgo': 'pred {n} h',
  'colony.pop.now': 'teraz',
  'colony.pop.historyNote':
    'Zaznamenáva sa od otvorenia stránky; po načítaní uloženej hry sa graf začína odznova.',
  'colony.pop.historySummary': '{task} teraz {n}, za {days} dni {change}',
  'colony.pop.where': 'Kde sú robotnice',
  'nest.tunnels': 'Chodby', // TODO(sk-review)
  'nest.digFront': 'Kopanie',
  'room.alsoTagged': 'Označené aj ako: {tags}',
  'room.attendants': 'Pri kráľovnej',
  'room.idle.rest': 'odpočívajú {n}',
  'room.idle.mill': 'potulujú sa {n}',
  'room.idle.feed': 'kŕmia sa {n}',
  'room.queenAway': 'Kráľovná nie je vo svojej komore.',
  'room.observed.brood': 'Využíva sa pre plod',
  'room.observed.corpses': 'Hromadia sa tu mŕtvoly',
  'room.hungryNest': '{n} hladná v mravenisku|{n} hladné v mravenisku|{n} hladných v mravenisku',
  'room.meta': 'Komora {id} · {w} × {h} cm · hĺbka {depth} cm',
  'room.antsHere': 'Mravce tu',
  'room.broodHere': 'Plod tu',
  'room.queen': 'Je tu kráľovná.',
  'room.empty': 'Teraz tu nie sú žiadne mravce.',
  'room.nestStore': 'Potrava v zásobách mraveniska',
  'room.foodLine': 'Cukor {sugar} · Korisť {prey}',
  'room.climate': 'Podnebie: {t} · {h} · CO₂ {c}',
  'room.cellDetails': 'Podrobnosti bunky',
  'room.chipLabel': '{name}: {n} robotnica|{name}: {n} robotnice|{name}: {n} robotníc',
  'room.card': 'Karta komory',
  'room.tag': 'Označiť komoru…',
  'colony.food.title': 'Zásoby potravy',
  'colony.food.sugar': 'Cukor',
  'colony.food.sugarKind': 'sacharidy',
  'colony.food.prey': 'Korisť',
  'colony.food.preyKind': 'bielkoviny',
  'colony.food.ofTarget': '{n}\u00a0% z cieľa {value}\u00a0{unit}',
  'colony.food.crops': 'Hrvole robotníc: plné na {n}\u00a0%', // TODO(sk-review): "hrvoľ" (crop) for the social stomach
  'colony.food.inBrood': 'V larvách: {value}\u00a0{unit}',
  'colony.food.carried': 'Práve prinášajú: cukor {sugar}, korisť {prey}.',
  'colony.food.hint':
    'Cukor dodáva energiu robotniciam, korisť kŕmi plod a kráľovnú. Veď zberačky k tomu, čoho je málo.',
  'colony.mass': '{value}\u00a0{unit}',
  'colony.brood.title': 'Plod',
  'colony.brood.eggs': 'Vajíčka',
  'colony.brood.larvae': 'Larvy',
  'colony.brood.pupae': 'Kukly',
  'colony.brood.eclosed': 'Nové robotnice',
  'colony.brood.perDay': 'včera',
  'colony.brood.hungry': '{n} hladná|{n} hladné|{n} hladných',
  'colony.brood.stalled': '{n} zastavená v raste|{n} zastavené v raste|{n} zastavených v raste',
  'colony.brood.hint':
    'Larvy rastú len na koristi. Hladné larvy znamenajú, že kolónia potrebuje bielkoviny.',
  'colony.day.title': 'Narodenia a úmrtia včera',
  'colony.day.laid': 'Znesené vajíčka',
  'colony.day.born': 'Narodené robotnice',
  'colony.day.died': 'Uhynuté robotnice',
  'colony.day.broodDied': 'Uhynutý plod',
  'colony.day.net': 'Zmena počtu robotníc:',
  'colony.day.causes': 'Úmrtia podľa príčiny',
  'colony.day.noDeaths': 'Žiadne úmrtia',
  'colony.day.total': 'Úmrtia od začiatku: robotnice {adults}, plod {brood}.',
  'colony.day.hint':
    'Viac narodení ako úmrtí znamená, že kolónia rastie. Úmrtia od hladu znamenajú, že potravy je málo.',
  'colony.cause.0': 'Neznáma',
  'colony.cause.1': 'Hlad',
  'colony.cause.2': 'Staroba',
  'colony.cause.3': 'Predátori',
  'colony.cause.4': 'Boj',
  'colony.cause.5': 'Utopenie',
  'colony.cause.6': 'Horúčava',
  'colony.cause.7': 'Chlad',
  'colony.cause.8': 'Choroba',
  'colony.cause.9': 'Zožraté počas hladomoru',
  'colony.cause.10': 'Jed',
  'colony.cause.11': 'Odstránené',
  'colony.cause.12': 'Stratené vonku',
  'colony.cause.13': 'Iné',
  'colony.cause.14': 'Iné',
  'colony.cause.15': 'Iné',
  'colony.table.count': 'Počet',
  'colony.table.share': 'Podiel',
  'view.nest': 'Mravenisko',
  'view.surface': 'Povrch',
  'view.toNest': 'Zobraziť mravenisko',
  'view.toSurface': 'Zobraziť povrch',
  'view.toggleHint': '{label}. N prepína pohľad',
  'app.canvasHelpNest':
    'N prepína medzi povrchom a rezom mraveniska. Tab ťa presunie na ostatné ovládacie prvky, rovnako Escape.',
  'nest.zone.queen': 'Kráľovná',
  'nest.zone.brood': 'Plod',
  'nest.zone.store': 'Zásobáreň',
  'nest.zone.midden': 'Smetisko',
  'nest.zone.entry': 'Vchod',
  'nest.zone.pupa': 'Kukly',
  'nest.zone.guard': 'Stráž',
  'nest.zone.granary': 'Sýpka', // TODO(sk-review)
  'nest.surface': 'Povrch',
  'nest.sugar': 'Cukor',
  'nest.prey': 'Korisť',
  // policy sliders (M1-F4)
  'policy.title': 'Riadenie kolónie',
  'policy.delay': 'Zmena sa prejaví asi za jeden herný deň: robotnice sa prerozdeľujú postupne.',
  'policy.hint':
    'Posuvníky menia, ako ochotne sa každá robotnica ujme úlohy. Značka na lište je to, čo platí teraz, jazdec je tvoj cieľ.',
  'policy.reset': 'Obnoviť',
  'policy.forage': 'Zber potravy',
  'policy.nurse': 'Ošetrovanie plodu',
  'policy.dig': 'Kopanie',
  'policy.guard': 'Stráženie',
  'policy.risk': 'Tolerancia rizika',
  'policy.risk.note': 'Zatiaľ sa nepoužíva: bude dôležitá, až keď vonku pribudnú nebezpečenstvá.',
  'policy.caste': 'Podiel veľkých robotníc',
  'policy.caste.note':
    'Zamknuté: tento druh má len jednu kastu robotníc, takže nie je z čoho vyberať.',
  'policy.target': 'Cieľ {value}',
  'policy.effective': 'Platí {value}',
  // inspect (M1-F4)
  'tools.inspect': 'Skúmať',
  'inspect.title': 'Preskúmať',
  'inspect.tool.hint': 'Klikni na mravca, kôpku potravy alebo komoru mraveniska a uvidíš jej stav.',
  'inspect.canvasHelp':
    'I vyberie nástroj na skúmanie: klikni alebo stlač Enter a preskúmaš, čo je v strede pohľadu; Escape zavrie kartu. C otvorí panel kolónie.',
  'inspect.close': 'Zavrieť',
  'inspect.locate': 'Vycentrovať',
  'inspect.gone': 'Už nežije: uhynul alebo bol odstránený.',
  'inspect.starving': 'Hladuje',
  'inspect.kind.0': 'Neznáme',
  'inspect.kind.1': 'Robotnica',
  'inspect.kind.2': 'Kráľovná',
  'inspect.kind.3': 'Samec',
  'inspect.kind.4': 'Mladá kráľovná',
  'inspect.kind.5': 'Plod',
  'inspect.kind.6': 'Mŕtvola',
  'inspect.brood.0': 'Vajíčko',
  'inspect.brood.1': 'Larva',
  'inspect.brood.2': 'Kukla',
  'inspect.caste': 'Kasta',
  'inspect.caste.0': 'Malá robotnica',
  'inspect.caste.1': 'Veľká robotnica',
  'inspect.task': 'Úloha',
  'inspect.doing': 'Práve robí',
  'inspect.age': 'Vek',
  'inspect.ageValue': '{age} z {life} dní',
  'inspect.ageOnly': '{age} dní',
  'inspect.crop': 'Hrvoľ',
  'inspect.reserve': 'Rezerva',
  'inspect.carrying': 'Nesie',
  'inspect.carried.0': 'Nič',
  'inspect.carried.1': 'Cukor',
  'inspect.carried.2': 'Korisť',
  'inspect.carried.3': 'Kus koristi',
  'inspect.carried.4': 'Mŕtvolu',
  'inspect.growth': 'Rast do ďalšieho štádia',
  'inspect.protein': 'Nakŕmené bielkovinami',
  'inspect.protein.of': '{fed} z {need}',
  'inspect.cause': 'Príčina úmrtia',
  'inspect.state.0.0': 'Odpočíva',
  'inspect.state.0.1': 'Potuluje sa',
  'inspect.state.0.2': 'Prijíma potravu',
  'inspect.state.1.0': 'Vychádza z mraveniska',
  'inspect.state.1.1': 'Hľadá',
  'inspect.state.1.2': 'Ide po stope',
  'inspect.state.1.3': 'Pije pri zdroji',
  'inspect.state.1.4': 'Nesie náklad domov',
  'inspect.state.1.5': 'Ide domov naprázdno',
  'inspect.state.1.6': 'Vykladá',
  'inspect.pile.title': 'Kôpka potravy',
  'inspect.pile.food': 'Potrava',
  'inspect.pile.stock': 'Zásoba',
  'inspect.pile.stockOf': '{value} {unit} z {cap} {capUnit}',
  'inspect.zone.title': 'Komora mraveniska',
  'inspect.zone.kind': 'Druh',
  'inspect.zone.size': 'Veľkosť',
  'inspect.zone.sizeValue': '{w} × {h} cm',
  'inspect.ground.title': 'Terén',
  'inspect.ground.surface': 'Povrch',
  'inspect.ground.water': 'Hĺbka vody',
  'inspect.ground.depthValue': '{value} cm',
  'inspect.zone.0': 'Všeobecná',
  'inspect.zone.1': 'Komora kráľovnej',
  'inspect.zone.2': 'Komora plodu',
  'inspect.zone.3': 'Zásobáreň potravy',
  'inspect.zone.4': 'Smetisko',
  'inspect.zone.5': 'Vchod',
  'inspect.zone.6': 'Komora kukiel',
  'inspect.zone.7': 'Strážne stanovište',
  'inspect.zone.8': 'Sýpka', // TODO(sk-review)
  'app.title': 'Formicarium: mravčia kolónia',
  'text.join': '{a} {b}',
  'lang.group': 'Jazyk',
  'theme.group': 'Vzhľad',
  'theme.system': 'Podľa systému',
  'theme.light': 'Svetlý',
  'theme.dark': 'Tmavý',
  'num.percent': '{n}\u00a0%',
  'replay.scenarioValue': '{scenario} (seed {seed})',
  // saves panel, quick keys, toasts (ADR-007 section 8.2)
  'saves.open': 'Uloženia',
  'saves.title': 'Uložené hry',
  'saves.close': 'Zavrieť',
  'saves.cancel': 'Zrušiť',
  'saves.slot.auto': 'Automatické uloženie {n}',
  'saves.slot.quick': 'Rýchle uloženie',
  'saves.slot.manual': 'Pozícia {n}',
  'saves.slot.empty': 'Prázdne',
  'saves.workers': '{n} robotnica|{n} robotnice|{n} robotníc',
  'saves.queen.alive': 'kráľovná žije',
  'saves.queen.dead': 'kráľovná zahynula',
  'saves.play.m': 'odohraté {m} min',
  'saves.play.hm': 'odohraté {h} h {m} min',
  'saves.row.detail': 'Deň {day}, {season}, {workers}, {queen}, {play}',
  'saves.row.meta': 'Uložené {saved}. {scenario}, seed {seed}, {size} KB',
  'saves.action.save': 'Uložiť sem',
  'saves.action.overwrite': 'Prepísať?',
  'saves.action.load': 'Načítať',
  'saves.action.rename': 'Premenovať',
  'saves.action.delete': 'Zmazať',
  'saves.action.deleteConfirm': 'Zmazať natrvalo?',
  'saves.action.export': 'Exportovať',
  'saves.aria.action': '{action}: {slot}',
  'saves.rename.label': 'Názov: {slot}',
  'saves.rename.ok': 'Premenovať',
  'saves.import': 'Importovať súbor',
  'saves.import.hint':
    'Vyber súbor .fmsave alebo ho pusť do tohto okna. Uložené hry zostávajú v tvojom prehliadači, nič sa nenahráva.',
  'saves.offer.text':
    'Súbor {file}: deň {day}, {scenario}, seed {seed}. Načítať ho hneď, alebo uložiť do pozície?',
  'saves.offer.load': 'Načítať hneď',
  'saves.offer.slot': 'Pozícia, do ktorej sa súbor uloží',
  'saves.offer.store': 'Uložiť do pozície',
  'saves.autosave.toggle': 'Automatické uloženie každých 5 minút hrania',
  'saves.autosave.last': 'Posledné automatické uloženie: {time}',
  'saves.autosave.never': 'Zatiaľ žiadne automatické uloženie',
  'saves.keys': 'Rýchle uloženie: {save}. Rýchle načítanie: {load}.',
  'saves.unavailable':
    'Úložisko nie je v tomto prehliadači dostupné (súkromný režim?), preto sa tu uložené hry nedajú uchovať. Hru si môžeš stále stiahnuť ako súbor.',
  'saves.toFile': 'Uložiť do súboru',
  'saves.toast.dismiss': 'Zavrieť správu',
  'saves.toast.saved': 'Uložené do: {slot}.',
  'saves.toast.autosaved': 'Automaticky uložené.',
  'saves.toast.autosavedNew': 'Pred novým svetom sa hra automaticky uložila.',
  'saves.toast.loading': 'Načítavam: {slot}...',
  'saves.toast.loaded': 'Načítané. Hra je pozastavená.',
  'saves.toast.deleted': 'Zmazané: {slot}.',
  'saves.toast.renamed': 'Premenované.',
  'saves.toast.exported': 'Stiahnuté: {file}.',
  'saves.toast.imported': 'Uložené do: {slot}.',
  'saves.toast.notYet': 'Ukladanie pribudne v neskoršej aktualizácii.',
  'saves.toast.tooEarly': 'Kolónia sa ešte len spúšťa — skús uložiť o chvíľu.',
  'saves.notYet':
    'Ukladanie pribudne v neskoršej aktualizácii. Uložené súbory môžeš stále importovať a načítať.',
  'saves.toast.noQuick': 'Rýchle uloženie zatiaľ neexistuje.',
  'saves.toast.empty': 'Táto pozícia je prázdna.',
  'saves.toast.failed': 'Uloženie zlyhalo: {detail}',
  'saves.toast.quota':
    'Úložisko je plné, uloženie sa neuchovalo. Stiahni ho ako súbor alebo zmaž staré uloženie.',
  'saves.toast.unavailable':
    'Úložisko nie je dostupné, nič sa neuchovalo. Stiahni hru radšej ako súbor.',
  'saves.toast.tooLarge': 'Uloženie je príliš veľké na uchovanie (limit 64 MB).',
  'saves.toast.storageError': 'Úložisko zlyhalo: {detail}',
  'saves.toast.noRun': 'Nebeží žiadny svet, ktorý by sa dal uložiť.',
  'saves.refusal.magic': 'Nenačítané: tento súbor nie je uložená hra Formicarium.',
  'saves.refusal.version':
    'Nenačítané: toto uloženie vytvorila staršia verzia hry (formát sveta sa odvtedy zmenil). Stále ho môžeš exportovať.',
  'saves.refusal.data_hash': 'Nenačítané: toto uloženie vzniklo s inými údajmi hry.',
  'saves.refusal.checksum': 'Nenačítané: uloženie je poškodené (kontrolný súčet nesedí).',
  'saves.refusal.too_large': 'Nenačítané: uloženie je príliš veľké.',
  'saves.refusal.corrupt': 'Nenačítané: uloženie je poškodené alebo neúplné.',
  'saves.refusal.hash_mismatch': 'Nenačítané: uloženie sa neobnoví do stavu, v akom bolo uložené.',
  'saves.refusal.capacity': 'Nenačítané: uloženie potrebuje väčší svet, než táto verzia podporuje.',
  // TODO(sk-review): nové pojmy bunka (cell), ornica (topsoil), íl (clay), kyprá zemina (loose soil),
  // podložie (bedrock), nanitka, hrvoľ ostáva; polia a plán stavby (blueprint) -> plán
  'nest.room': 'Komora',
  'nest.material.air': 'Vykopaný priestor',
  'nest.material.topsoil': 'Ornica',
  'nest.material.clay': 'Íl',
  'nest.material.sand': 'Piesok',
  'nest.material.loose': 'Kyprá zemina',
  'nest.material.root': 'Koreň',
  'nest.material.stone': 'Kameň',
  'nest.material.wood': 'Drevo',
  'nest.material.bedrock': 'Podložie',
  'soil.legend.title': 'Legenda pôdy',
  'soil.legend.dig': 'Označené na kopanie (šrafované)',
  'soil.legend.fill': 'Označené na zasypanie (šachovnica)',
  'soil.legend.wet': 'Mokré (modré)',
  'soil.legend.hint': 'Každý materiál má okrem farby aj vlastný vzor.',
  'climate.group': 'Podnebie v komorách',
  'climate.none': 'Vypnuté',
  'climate.temperature': 'Teplota',
  'climate.humidity': 'Vlhkosť',
  'climate.co2': 'CO₂',
  'climate.value.temperature': '{value} °C',
  'climate.value.humidity': '{value} %',
  'climate.value.co2': 'CO₂ {value}',
  'climate.scale.temperature': 'Od chladu po teplo',
  'climate.scale.humidity': 'Od sucha po vlhko',
  'climate.scale.co2': 'Od čerstvého po vydýchaný vzduch',
  'tools.blueprint': 'Plán',
  'blueprint.group': 'Plán stavby',
  'blueprint.hint': 'Označ, kde majú robotnice kopať. Značky vybavia postupne.',
  'blueprint.mode.group': 'Akcia plánu',
  'blueprint.mode.dig': 'Kopať',
  'blueprint.mode.room': 'Označiť komoru',
  'blueprint.mode.seal': 'Zapečatiť',
  'blueprint.mode.cancel': 'Zrušiť značky',
  'blueprint.mode.dig.hint': 'Potiahni obdĺžnik cez pôdu.',
  'blueprint.mode.room.hint': 'Klikni do komory, aby sa označila celá.',
  'blueprint.mode.seal.hint': 'Klikni na otvorený vchod na línii povrchu.',
  'blueprint.mode.cancel.hint': 'Potiahni cez označené bunky a značky sa zrušia.',
  'blueprint.tag': 'Typ komory',
  'blueprint.tag.general': 'Všeobecná',
  'blueprint.preview.dig': 'Vykopať {n} bunku|Vykopať {n} bunky|Vykopať {n} buniek',
  'blueprint.preview.digBlocked':
    '{n} bunku sa nedá vykopať (koreň alebo kameň)|{n} bunky sa nedajú vykopať (koreň alebo kameň)|{n} buniek sa nedá vykopať (koreň alebo kameň)',
  'blueprint.preview.unmark': 'Zrušiť {n} značku|Zrušiť {n} značky|Zrušiť {n} značiek',
  'blueprint.preview.room': 'Označiť túto komoru',
  'blueprint.preview.seal': 'Zapečatiť tento vchod',
  'blueprint.preview.nothing': 'Tu nie je čo robiť',
  'blueprint.pieces': 'Odošle sa v {n} kuse|Odošle sa v {n} kusoch|Odošle sa v {n} kusoch',
  'blueprint.confirm': 'Potvrdiť',
  'blueprint.discard': 'Zahodiť',
  'blueprint.keys': 'Enter potvrdí, Escape zahodí.',
  'blueprint.sent': 'Plán bol odoslaný kolónii.',
  'blueprint.rejected': 'Plán bol odmietnutý: {detail}',
  'blueprint.noSoil': 'Pôda ešte nedorazila.',
  'blueprint.canvasHelp':
    'Nástroj plán: potiahni obdĺžnik (alebo klikni na komoru či vchod), Enter potvrdí a Escape zahodí.',
  'nestbuild.title': 'Mravenisko',
  'nestbuild.rooms': 'Komory',
  'nestbuild.entrances': 'Vchody (otvorené / zapečatené)',
  'nestbuild.entrancesValue': '{open} / {sealed}',
  'nestbuild.deepest': 'Najhlbší bod',
  'nestbuild.deepestValue': '{n} cm',
  'nestbuild.marked': 'Bunky označené na kopanie',
  'nestbuild.mound': 'Zrnká na kopčeku',
  'founding.title': 'Zakladanie kolónie',
  'founding.state.0': 'Pristála',
  'founding.state.1': 'Kráča na miesto',
  'founding.state.2': 'Zakopáva sa',
  'founding.state.3': 'Uzavretá',
  'founding.state.4': 'Prvé robotnice',
  'founding.state.5': 'Mravenisko otvorené',
  'founding.hint.0': 'Mladá kráľovná pristála a zhodila krídla. Klikni na zem, kde má kopať.',
  'founding.hint.1': 'Kráča na miesto. Klikni inam, ak si to rozmyslíš.',
  'founding.hint.2': 'Kope šachtu a malú komoru. Potrvá to pár minút.',
  'founding.hint.3':
    'Šachta je zatvorená. Žije z vlastných zásob, kým sa vyvíjajú prvé vajíčka a larvy.',
  'founding.hint.4': 'Vyliahli sa prvé drobné robotnice. Keď ich bude dosť, otvoria mravenisko.',
  'founding.hint.5': 'Robotnice otvorili mravenisko. Kolónia je založená.',
  'founding.nanitics':
    'Vyliahla sa {n} prvá robotnica|Vyliahli sa {n} prvé robotnice|Vyliahlo sa {n} prvých robotníc',
  'founding.siteChosen': 'Miesto vybrané.',
  'founding.siteSent': 'Kráľovná ide na vybrané miesto.',
  'founding.dismiss': 'Rozumiem',
  'founding.canvasHelp':
    'Kým kráľovná čaká na povrchu, kliknutím na zem vyber miesto pre mravenisko.',
  'runend.title': 'Kolónia zanikla',
  'runend.body.founding':
    'Kráľovná uhynula skôr, než sa kolónia postavila na vlastné nohy. Väčšina zakladajúcich kráľovien neprežije prvé leto.',
  'runend.body': 'Nezostala nažive žiadna kráľovná, robotnica ani plod.',
  'runend.cause': 'Posledné úmrtie: {cause}',
  'runend.tick': 'Trvala {days} herných dní.',
  'runend.new': 'Začať nový svet',
  'runend.keep': 'Ďalej pozorovať',
  'guide.label': 'Atlas',
  'guide.behaviour.foundingQueen.title': 'Kráľovná sama',
  'guide.behaviour.foundingQueen.body':
    'Po svadobnom lete si mladá kráľovná odlomí krídla, vyhrabe úzku šachtu s malou komorou na dne a vchod za sebou zahrabe. Kým sa nevyliahnu prvé robotnice, je úplne sama. Na povrchu ju lovia vtáky, pavúky aj iné mravce a len veľmi málo kráľovien prežije svoje prvé leto.',
  'guide.behaviour.claustralReserves.title': 'Zo zásob vlastného tela',
  'guide.behaviour.claustralReserves.body':
    'Uzavretá kráľovná celé týždne nič neje. Žije z tuku uloženého v tele a zo svojich letových svalov, ktoré už nepotrebuje a rozloží ich. Z tých istých zásob kŕmi aj svoje prvé larvy, a kým sa objavia prvé robotnice, stratí veľkú časť svojej hmotnosti.',
  'guide.behaviour.nanitics.title': 'Prvé drobné robotnice',
  'guide.behaviour.nanitics.body':
    'Prvé robotnice, ktoré kráľovná vychová, sú citeľne menšie ako neskoršie; nazývajú sa nanitky. Sú malé, lebo ich kráľovná vychovala len z obmedzených zásob vlastného tela. Otvoria uzavreté mravenisko, prinesú prvú potravu a prevezmú starostlivosť o kráľovnú aj o plod.',
  'guide.behaviour.diggingSoil.title': 'Zrnko po zrnku',
  'guide.behaviour.diggingSoil.body':
    'Mravce kopú hryzadlami. Robotnica uvoľní malú hrudku zeminy, vynesie ju chodbou hore a odhodí vonku, takže okolo vchodu rastie kôpka alebo kráter z kyprej zeminy. Najľahšie sa pracuje s vlhkou pôdou: suchá je tvrdá a drobí sa, premočená sa lepí a zosúva.',
  'guide.behaviour.collapseRain.title': 'Keď sa strop zrúti',
  'guide.behaviour.collapseRain.body':
    'Strop komory vydrží len do určitej šírky. Najlepšie drží vlhká pôda; suchá, drobivá alebo dažďom premočená zemina drží oveľa menej, takže silný dážď môže zrútiť široké komory blízko povrchu. Kamene a korene podopierajú zeminu okolo seba.',
  'guide.behaviour.chambersTunnels.title': 'Komory a chodby',
  'guide.behaviour.chambersTunnels.body':
    'Mravenisko je sieť úzkych chodieb a širších, plochých komôr. Robotnice majú v rôznych komorách rôzne veci: kráľovnú, vajíčka a larvy, kukly, potravu. Úzke chodby sa ľahko bránia, ale pri hustej premávke sa upchajú; široké prepravia viac mravcov, no rovnako ľahko pustia dnu aj nepriateľa.',
  'guide.behaviour.broodMoving.title': 'Sťahovanie plodu',
  'guide.behaviour.broodMoving.body':
    'Robotnice prenášajú vajíčka, larvy a kukly z komory do komory, aby boli tam, kde im je najlepšie. Za slnečného dňa ich vynášajú do teplých komôr pod kopčekom alebo pod kameňom vyhriatym slnkom; v noci alebo v chlade ich znášajú hlbšie, kde pôda zostáva teplejšia. Kukly zvyčajne držia na najteplejších a najsuchších miestach.',
  'guide.behaviour.nestClimate.title': 'Podnebie pod zemou',
  'guide.behaviour.nestClimate.body':
    'Pôda vyrovnáva počasie. Pri povrchu teplota kolíše medzi horúcim popoludním a studenou nocou, no denné výkyvy s hĺbkou rýchlo slabnú a pol metra pod zemou takmer zmiznú. Vzduch vo vlhkej pôde je takmer nasýtený vodnou parou. Oxid uhličitý z dýchania mravcov a pôdnych organizmov sa v mravenisku hromadí a otvory na povrch ho vetrajú.',
  'inspect.cell.title': 'Bunka pôdy',
  'inspect.cell.position': 'Poloha',
  'inspect.cell.positionValue': '{x} cm do strany, {y} cm do hĺbky',
  'inspect.cell.positionAbove': '{x} cm do strany, {y} cm nad zemou',
  'inspect.cell.material': 'Materiál',
  'inspect.cell.grains': 'Zostáva zrniek',
  'inspect.cell.grainsValue': '{n} z {max}',
  'inspect.cell.tag': 'Značka',
  'inspect.cell.marks': 'Značky',
  'inspect.cell.marks.none': 'Žiadne',
  'inspect.cell.mark.dig': 'kopať',
  'inspect.cell.mark.fill': 'zasypať',
  'inspect.cell.mark.wet': 'mokré',
  'inspect.cell.exit': 'Vzdialenosť k východu',
  'inspect.cell.exitValue': '{n} cm',
  'inspect.cell.exit.unreachable': 'Nedostupné',
  'inspect.cell.room': 'Komora',
  'inspect.cell.room.none': 'Žiadna (chodba alebo pevná zem)',
  'inspect.cell.roomValue': 'Komora {id}, {n} buniek',
  'inspect.cell.temperature': 'Teplota v komore',
  'inspect.cell.humidity': 'Vlhkosť v komore',
  'inspect.cell.co2': 'Index CO₂ v komore',
  'inspect.cell.flooded': 'Zaplavené',
  'inspect.cell.yes': 'Áno',
  'inspect.cell.no': 'Nie',
  'inspect.cell.notes': 'Poznámky ku komore',
  'inspect.cell.note.flooded': 'zaplavená',
  'inspect.cell.note.preferredBrood': 'preferovaná komora plodu',
  'inspect.cell.note.preferredPupa': 'preferovaná komora kukiel',
  'inspect.cell.note.unstableCeiling': 'strop sa môže zrútiť, keď je vlhký',
  'inspect.cell.outside': 'Mimo mravenisko',
  // war slice (ADR-011): menu, panel, nest states, end banner, overlays and brush
  'world.scenario.war-symmetric': 'Vojna: rovnaké kolónie',
  'world.scenario.war-symmetric-watch': 'Vojna: rovnaké kolónie (pozorovanie)',
  'world.scenario.war-outnumbered': 'Vojna: proti presile',
  'world.scenario.war-outnumbered-watch': 'Vojna: proti presile (pozorovanie)',
  'world.scenario.war-pavement': 'Vojna: mravce dláždicové', // TODO(sk-review)
  'world.scenario.war-pavement-watch': 'Vojna: mravce dláždicové (pozorovanie)', // TODO(sk-review)
  'world.scenario.war-duel': 'Súboj: 20 proti 20',
  'war.desc.war-symmetric':
    'Dve kolónie po 300 mravcov so zrkadlovými mraveniskami a potravou. Boj sa začne pri spoločnej potrave v strede.',
  'war.desc.war-outnumbered':
    'Tvojich 200 mravcov proti 400. Na otvorenom priestore rozhoduje počet. Udržíš svoje mravenisko?',
  'war.desc.war-pavement':
    'Mravce čierne sú väčšie a majú kyselinu. Mravce dláždicové sú menšie, bodajú žihadlom a je ich viac.', // TODO(sk-review)
  'war.desc.war-duel': 'Dvadsať mravcov na každej strane, blízko seba. Koniec do dvoch minút.',
  'war.hud.title': 'Vojna',
  'war.hud.table': 'Kolónie vo vojne',
  'war.hud.open': 'Zobraziť panel vojny',
  'war.hud.close': 'Skryť panel vojny',
  'war.hud.alive': 'Nažive',
  'war.hud.inside': 'V mravenisku',
  'war.hud.fighting': 'Bojujú',
  'war.hud.injured': 'Zranené',
  'war.hud.dead': 'Mŕtve',
  'war.hud.kills': 'Zabití nepriatelia',
  'war.hud.food': 'Zásoba potravy',
  'war.hud.raidPressure': 'Tlak nájazdu', // TODO(sk-review)
  'war.hud.nest': 'Mravenisko',
  'war.nest.ok': 'Mravenisko je v bezpečí',
  'war.nest.underAttack': 'Mravenisko je pod útokom',
  'war.nest.breached': 'Vchod prelomený: obrancovia sa valia von', // TODO(sk-review)
  'war.nest.raidedOut': 'Mravenisko je vyplienené',
  'war.colony.name': 'Kolónia {index}',
  'war.control.player': 'Ty',
  'war.control.ai': 'Počítač',
  'war.profile.generic': 'Mravce',
  'war.profile.lasiusNiger': 'Mravce čierne',
  'war.profile.tetramoriumCaespitum': 'Mravce dláždicové', // TODO(sk-review)
  'war.banner.title': 'Výsledok bitky',
  'war.banner.wins': '{colony} vyhráva',
  'war.banner.draw': 'Remíza',
  'war.reason.elimination': 'Všetky nepriateľské mravce sú mŕtve.',
  'war.reason.raidedOut': '{colony}: mravenisko je vyplienené.',
  'war.reason.raidedOutBoth': 'Jedno mravenisko je vyplienené.',
  'war.reason.timeout': 'Čas vypršal: rozhodol počet živých mravcov.',
  'war.banner.duration': 'Vojna trvala {minutes} min',
  'war.banner.newBattle': 'Nová bitka',
  'war.banner.keepWatching': 'Ďalej pozorovať',
  'war.mode.observer': 'Pozoruješ: obe kolónie riadi počítač',
  'war.overlayColony': 'Prekrytia ukazujú kolóniu',
  'war.brushRefused': 'Maľovať môžeš len pre svoju kolóniu.',
  'brush.alarm': 'Poplach',
  'overlay.alarm': 'Poplach',
  'overlay.territory': 'Územie',
  'overlay.alarm.desc': 'Poplach: bojujúce mravce ho zanechávajú, ostatné bežia k nemu',
  'overlay.territory.desc': 'Územie: zem okolo mraveniska, kde jeho mravce bojujú tvrdšie',
  // --- UX-F: top bar, menu, World dialog, help, saves groups, problem actions ---
  'menu.label': 'Ponuka',
  'menu.title': 'Ďalšie možnosti',
  'menu.scale': 'Veľkosť rozhrania',
  'menu.help': 'Pomoc a skratky',
  'menu.developer': 'Panel pre vývojárov', // TODO(sk-review)
  'topbar.label': 'Čas a ponuka',
  'dialog.close': 'Zavrieť',
  // --- UX-M: touch wording (picked when the pointer is coarse; see tt() in index.ts) ---
  'intro.step1.founding':
    'Mladá kráľovná pristála. Klikni na terén, kde má hrabať; jej prvé robotnice nájdu potravu a budú klásť stopy.',
  'intro.step1.founding.touch':
    'Mladá kráľovná pristála. Ťukni na terén, kde má hrabať; jej prvé robotnice nájdu potravu a budú klásť stopy.',
  'intro.step3.founding':
    'Keď je mravenisko otvorené, stlač B a nakresli stopu z mraveniska k potrave.',
  'intro.step3.founding.touch':
    'Keď je mravenisko otvorené, ťukni na Štetec a potom potiahni stopu z mraveniska k potrave.',
  'intro.step2.touch': 'Ťukni na 10× a zrýchli čas.',
  'intro.step3.touch': 'Ťukni na Štetec a potom potiahni stopu z mraveniska k potrave.',
  'inspect.tool.hint.touch':
    'Ťukni na mravca, kôpku potravy alebo komoru mraveniska, alebo na ne podrž prst, a uvidíš ich stav.',
  'founding.hint.0.touch': 'Mladá kráľovná pristála a zhodila krídla. Ťukni na zem, kde má kopať.',
  'founding.hint.1.touch': 'Kráča na miesto. Ťukni inam, ak si to rozmyslíš.',
  'blueprint.mode.dig.hint.touch': 'Potiahni jedným prstom obdĺžnik cez pôdu.',
  'blueprint.mode.room.hint.touch': 'Ťukni do komory, aby sa označila celá.',
  'blueprint.mode.seal.hint.touch': 'Ťukni na otvorený vchod na línii povrchu.',
  'saves.import.hint.touch':
    'Vyber súbor .fmsave. Uložené hry zostávajú v tvojom prehliadači, nič sa nenahráva.',
  // --- TOUCH-COPY: phone wording for tutorial steps and tips (dock, Layers sheet, Menu sheet) ---
  'tutorial.m3.stuckTool.touch': 'Štetec nájdeš v paneli dole.',
  'tutorial.m4.stuck.touch': 'Ovládanie času je v paneli dole. Pauza zastaví a znova spustí čas.',
  'tutorial.m5.stuck.touch': 'Ťukni na Vrstvy: nájdeš tam Potravu, Domov a Zákaz vstupu.',
  'tutorial.m8.goal.touch':
    'Ťukni na Štetec, vyber Zákaz vstupu a nakresli krátku čiaru naprieč stopou, v polovici cesty k bobuli.',
  'tutorial.m8.stuck.touch':
    'Po ťuknutí na Štetec je Zákaz vstupu vedľa Potravnej stopy nad panelom. Kresli naprieč stopou, ďalej od mraveniska.',
  'tutorial.m9.stuck.touch': 'Uloženia nájdeš v Ponuke vľavo hore.',
  'tutorial.d2.goal.touch':
    'Spusti čas. Keď sa mravce zrazia, ťukni na Štetec, vyber Poplach a nakresli ho na bitku.',
  'tutorial.d2.stuck.touch':
    'Bitka je tam, kde sa mravce zvierajú v klbku. Po ťuknutí na Štetec je Poplach vedľa Potravnej stopy nad panelom.',
  'tutorial.end.meadow.touch': 'Súboj si môžeš zahrať neskôr: Ponuka, potom Svet.',
  'tutorial.end.hintsNote.touch': 'Občas sa objaví tip. Vypnúť ich môžeš v Ponuke.',
  'hint.tutorialOffer.touch':
    'Si tu nový? Tutoriál trvá asi 7 minút: Ponuka, potom Zahrať tutoriál.', // TODO(sk-review)
  'hint.brushFirst.touch':
    'Ťukni na Štetec a nakresli potravnú stopu z mraveniska k potrave. Mravce ju prijmú.',
  'hint.overlays.touch':
    'Ťukni na Vrstvy a uvidíš, čo mravce cítia: potravnú stopu, domov a zákaz vstupu.',
  'hint.saveFirst.touch':
    'Hra sa sama ukladá každých 5 minút hrania. V Uloženiach, v Ponuke, nájdeš rýchle uloženie, kedykoľvek chceš.',
  'hint.quickload.touch': 'Uložené. V Uloženiach, v Ponuke, načítaš svoje rýchle uloženie.',
  'hint.lang.touch': 'Formicarium hovorí aj po anglicky: vyber EN v časti Jazyk v Ponuke.',
  'hint.warFirst.touch':
    'Vedieš kolóniu A. Počet vojny vpravo hore otvorí panel so živými, bojujúcimi aj mŕtvymi na oboch stranách.', // TODO(sk-review)
  'hint.warAlarm.touch':
    'Tvoje mravce bojujú. Ťukni na Štetec, vyber Poplach a nakresli ho na bitku, aby k nej prišli družky.',
  'hint.warObserver.touch':
    'Pozoruješ. Prepínač A/B vo Vrstvách ukáže poplach a územie najprv jednej, potom druhej kolónie.',
  // --- UX-M: phone dock, brush strip, zoom stack, layers sheet ---
  'layers.button': 'Vrstvy',
  'layers.title': 'Vrstvy',
  'dock.tools': 'Nástroje',
  'brush.mode': 'Maľuješ: {type}',
  'brush.sizeDown': 'Menší štetec',
  'brush.sizeUp': 'Väčší štetec',
  'brush.strengthDown': 'Slabšia farba',
  'brush.strengthUp': 'Silnejšia farba',
  'zoom.group': 'Priblíženie',
  'zoom.in': 'Priblížiť',
  'zoom.out': 'Oddialiť',
  'status.open': 'Otvoriť panel {name}',
  'inspect.holdHint': 'Tip: podrž prst na mravcovi, kope alebo komore a preskúmaš ich.',
  'world.title': 'Vyber si svet',
  'world.menu': 'Svet…',
  'world.advanced': 'Rozšírené',
  'world.start': 'Spustiť',
  'world.starting': 'Spúšťam nový svet…',
  'world.current': 'Práve beží',
  'world.tag.toy': 'Hračka',
  'world.tag.war': 'Vojna',
  'world.tag.watch': 'Pozorovanie', // TODO(sk-review)
  'world.tag.bench': 'Záťažový test', // TODO(sk-review)
  'world.tag.colony': 'Kolónia',
  'world.scenario.m1-colony': 'Živá kolónia',
  'world.desc.m1-colony':
    'Kráľovná a hŕstka robotníc založia kolóniu. Sleduj, ako rastie, kŕmi plod a rozdeľuje si práce.', // TODO(sk-review)
  'world.scenario.m2-founding': 'Založ kolóniu', // TODO(sk-review)
  'world.desc.m2-founding':
    'Na zem pristane osamelá kráľovná. Vyber, kde sa zakope, a sleduj, ako prvé robotnice otvoria mravenisko a vykopú ho.', // TODO(sk-review)
  'world.scenario.m2-nest': 'Založ kolóniu, s dažďom', // TODO(sk-review)
  'world.desc.m2-nest':
    'Rovnaký začiatok, ale v priebehu týždňov prší. Mokrá pôda sa zosúva, tak premysli, ako tvaruješ chodby.', // TODO(sk-review)
  'world.desc.trail-toy':
    'Pár stoviek mravcov a jedna kopa potravy. Namaľuj stopu a sleduj, ako ju mravce nasledujú.',
  'world.desc.two-sources':
    'Dve kopy potravy rôznej veľkosti. Pozri sa, ako si mravce medzi ne rozdelia prácu.',
  'world.desc.bench-20k': 'Dvadsaťtisíc mravcov na záťažový test. Chce to rýchly počítač.',
  'help.title': 'Pomoc a skratky',
  'help.shortcuts': 'Klávesové skratky',
  'help.key.pause': 'Pozastaviť alebo pokračovať',
  'help.key.move': 'Posun a priblíženie pohľadu',
  'help.key.fit': 'Zmestiť celý svet do pohľadu',
  'help.key.overlays': 'Zobraziť alebo skryť prekrytia',
  'help.key.pan': 'Nástroj posun',
  'help.key.brush': 'Nástroj štetec',
  'help.key.inspect': 'Nástroj skúmanie',
  'help.key.blueprint': 'Nástroj plán (pohľad na mravenisko)', // TODO(sk-review)
  'help.key.colony': 'Otvoriť alebo zavrieť panel kolónie',
  'help.key.nest': 'Prepnúť medzi povrchom a mraveniskom',
  'help.key.quick': 'Rýchle uloženie a rýchle načítanie',
  'help.key.escape': 'Zavrieť kartu alebo opustiť nástroj',
  'help.key.tab': 'Prejsť na ďalší ovládací prvok',
  'intro.tutorial': 'Zahrať tutoriál',
  'intro.explore': 'Len skúmať',
  'problem.unknownScenario.choose': 'Vybrať svet…',
  'problem.worker.export': 'Exportovať záznam behu',
  'saves.group.auto': 'Automatické uloženia',
  'saves.group.quick': 'Rýchle uloženie',
  'saves.group.slots': 'Tvoje sloty',
  'saves.newSlot': 'Uložiť do nového slotu',
  'saves.slotsFull': 'Všetky sloty sú obsadené. Jeden prepíš alebo zmaž.',
  'saves.noSlots': 'Zatiaľ žiadne uložené sloty.',
  'help.cap.space': 'Medzerník',
  'help.cap.esc': 'Esc',
  'help.cap.home': 'Home',
  'help.cap.tab': 'Tab',
  'help.cap.arrows': 'Šípky',
  // Tutorial and tips (docs/design/tutorial-and-hints.md). Gender-neutral wording for the player where
  // possible; entries marked TODO(sk-review) still need a native review.
  'tutorial.intro.play': 'Zahrať tutoriál ({minutes} min)',
  'tutorial.menu.start': 'Zahrať tutoriál',
  'tutorial.menu.continue': 'Pokračovať v tutoriáli',
  'tutorial.menu.restart': 'Začať tutoriál odznova',
  'tutorial.tracker.label': 'Tutoriál',
  'tutorial.tracker.step': 'Krok {n} z {total}',
  'tutorial.chapter.meadow': 'Lúka',
  'tutorial.chapter.duel': 'Súboj',
  'tutorial.action.next': 'Ďalej',
  'tutorial.action.back': 'Späť',
  'tutorial.action.skip': 'Preskočiť krok',
  'tutorial.action.showMe': 'Ukáž mi',
  'tutorial.action.leave': 'Preskočiť tutoriál',
  'tutorial.action.restart': 'Začať znova',
  'tutorial.action.replay': 'Hrať znova',
  'tutorial.mission.complete': 'Misia splnená',
  'tutorial.leave.title': 'Opustiť tutoriál?',
  'tutorial.leave.body':
    'Svet ti zostane otvorený na hranie. Tutoriál môžeš znova spustiť v ponuke Svet.',
  'tutorial.leave.confirm': 'Opustiť',
  'tutorial.leave.cancel': 'Zostať',
  'tutorial.progress.loads':
    'Zatiaľ {n} náklad z bobule|Zatiaľ {n} náklady z bobule|Zatiaľ {n} nákladov z bobule',
  'tutorial.saves.note':
    'Počas tutoriálu sa automaticky neukladá, takže tvoje automatické uloženia zostanú, ako sú.', // TODO(sk-review)
  'world.scenario.tutorial-meadow': 'Tutoriál: lúka',
  'world.scenario.tutorial-duel': 'Tutoriál: súboj',
  'tutorial.m1.title': 'Kolónia bez veliteľa',
  'tutorial.m1.goal':
    'Žiadny mravec nevydáva rozkazy. Každý sleduje pach a pár jednoduchých pravidiel a ty ich môžeš len popchnúť, tiež pachom. Kým sa rozhliadaš, čas stojí.',
  'tutorial.m2.title': 'Rozhliadni sa',
  'tutorial.m2.goal': 'Ťahaním posúvaj pohľad a kolieskom si priblíž mravenisko.',
  'tutorial.m2.goal.touch':
    'Jedným prstom posúvaj pohľad, roztiahnutím dvoch prstov si priblíž mravenisko.',
  'tutorial.m2.stuck':
    'Skús koliesko nad mraveniskom alebo klávesy plus a mínus. Tlačidlo Celok ukáže znova celú lúku.',
  'tutorial.m2.stuck.touch':
    'Polož na obrazovku dva prsty a roztiahni ich. Tlačidlo Celok ukáže znova celú lúku.',
  'tutorial.m2.done':
    'Krúžok je mravenisko. Vpravo hore leží zrelá bobuľa: pre 4 mm mravca asi 300 dĺžok tela ďaleko.',
  'tutorial.m3.title': 'Polož stopu',
  'tutorial.m3.goal':
    'Vyber Štetec (B), nechaj Potravnú stopu a nakresli čiaru z mraveniska k bobuli.',
  'tutorial.m3.goal.touch':
    'Ťukni na Štetec, nechaj Potravnú stopu a nakresli čiaru z mraveniska k bobuli.',
  'tutorial.m3.stuckTool': 'Štetec nájdeš v paneli Nástroje.',
  'tutorial.m3.missNest':
    'Začni priamo na mravenisku: mravce, čo čakajú vnútri, zachytia pach práve tam.',
  'tutorial.m3.missBerry': 'Doveď čiaru až k bobuli.',
  'tutorial.m3.stuck':
    'Stačí jedna čiara z mraveniska k bobuli. Stlač Ukáž mi a uvidíš ju nakreslenú.',
  'tutorial.m3.done':
    'Zberačka, ktorá nájde potravu, kladie tento pach cestou domov. Dnes ho za ňu položila tvoja ruka.', // TODO(sk-review)
  'tutorial.m4.title': 'Pusti čas',
  'tutorial.m4.goal': 'Stlač medzerník alebo 1× a spusti čas.',
  'tutorial.m4.goal.touch': 'Ťukni na 1× a spusti čas.',
  'tutorial.m4.watch': 'Sleduj vchod: mravce, ktoré zacítia tvoju stopu, vychádzajú a idú po nej.',
  'tutorial.m4.stuck': 'Ovládanie času je dole. Medzerník tiež pozastaví a znova spustí čas.',
  'tutorial.m5.title': 'Pozri sa na pachy',
  'tutorial.m5.goal':
    'Mravce sa riadia čuchom. Stlač 1 a skry pach potravnej stopy, potom znova 1 a ukáž ho.',
  'tutorial.m5.goal.touch':
    'Mravce sa riadia čuchom. Ťukni na Vrstvy, potom na Potrava a skry pach, a ťukni znova, aby sa ukázal.',
  'tutorial.m5.stuck': 'Zoznam feromónov je pri pohľade: Potrava, Domov a Zákaz vstupu.',
  'tutorial.m5.done': 'Domov vedie mravce späť do mraveniska, Potrava ich vedie von k potrave.',
  'tutorial.m6.title': 'Zrýchli',
  'tutorial.m6.goal':
    'Stlač 3× a počkaj na prvé náklady z bobule. Medzerník kedykoľvek pozastaví čas.',
  'tutorial.m6.goal.touch': 'Ťukni na 3× a počkaj na prvé náklady z bobule.',
  'tutorial.m6.stuck': 'Je čiara prerušená? Pretiahni ju znova, od mraveniska k bobuli.',
  'tutorial.m6.done':
    'Každý mravec, ktorý donesie potravu domov, tiež kladie pach, takže dobrá stopa silnie sama. To je nábor.', // TODO(sk-review)
  'tutorial.m6.doneNoSpeed': 'Bobuľa tečie domov. Nabudúce skús 3× alebo 10× a čakaj kratšie.',
  'tutorial.m7.title': 'Zoznám sa so zberačkou',
  'tutorial.m7.goal': 'Vyber Skúmať (I) a klikni na mravca na stope.',
  'tutorial.m7.goal.touch': 'Ťukni na Skúmať a potom na mravca na stope.',
  'tutorial.m7.stuck': 'Najprv si priblíž pohľad: mravce sú malé. Poslúži hocijaký.',
  'tutorial.m7.stuck.touch':
    'Najprv si dvoma prstami priblíž pohľad: mravce sú malé. Poslúži hocijaký.',
  'tutorial.m7.done': 'Vie len to, čo má pod tykadlami. Celý plán nevidí nikto, iba ty.',
  'tutorial.m8.title': 'Otoč ich',
  'tutorial.m8.goal':
    'Vyber Zákaz vstupu a nakresli krátku čiaru naprieč stopou, v polovici cesty k bobuli.',
  'tutorial.m8.nearNest': 'Nie tak blízko mraveniska: zákaz vstupu tam nepustí tvoje mravce domov.',
  'tutorial.m8.stuck':
    'Zákaz vstupu je vedľa Potravnej stopy pri feromónoch. Kresli naprieč stopou, ďalej od mraveniska.',
  'tutorial.m8.watch':
    'Vidíš, ako sa pri čiare otáčajú? O pár minút vyprchá a stopa sa znova zaplní.',
  'tutorial.m8.done': 'Zákazom vstupu zatvoríš cestu alebo stiahneš mravce z nebezpečenstva.',
  'tutorial.m9.title': 'Ulož si kolóniu',
  'tutorial.m9.goal':
    'Otvor Uloženia a pozri si uložené hry. F5 rýchlo uloží (prepíše posledné rýchle uloženie) a F9 ho načíta.',
  'tutorial.m9.goal.touch': 'Otvor Uloženia a pozri si uložené hry.',
  'tutorial.m9.stuck': 'Uloženia sú tlačidlo so slotmi vedľa ponuky Svet.', // TODO(sk-review)
  'tutorial.m9.done': 'Hra sa sama ukladá každých 5 minút hrania, len nie počas tutoriálu.',
  'tutorial.m10.title': 'Lúka je tvoja',
  'tutorial.m10.goal':
    'Kolónia sa pohla len vďaka tvojmu pachu. Teraz príde súperova kolónia a krátka bitka.', // TODO(sk-review)
  'tutorial.m10.toDuel': 'Ďalej na súboj',
  'tutorial.m10.finish': 'Tu skončiť',
  'tutorial.d1.title': 'Súperi',
  'tutorial.d1.goal':
    'Dve kolónie a medzi nimi kvapka cukru. Tvoja je kolónia A. Na otvorenom rozhodujú počty: kde sa viac tvojich mravcov stretne s menej nepriateľskými, vyhrávaš.',
  'tutorial.d2.title': 'Zavolaj pomoc',
  'tutorial.d2.goal': 'Spusti čas. Keď sa mravce zrazia, vyber Poplach a nakresli ho na bitku.',
  'tutorial.d2.stuckPlay': 'Stlač medzerník alebo 1× a bitka sa začne.',
  'tutorial.d2.stuckPlay.touch': 'Ťukni na 1× a bitka sa začne.',
  'tutorial.d2.early': 'Počkaj na zrážku: poplachový pach vyprchá za pár sekúnd.',
  'tutorial.d2.stuck':
    'Bitka je tam, kde sa mravce zrážajú v klbku. Poplach je vedľa Potravnej stopy pri feromónoch.',
  'tutorial.d2.done':
    'Bojujúci mravec vypúšťa poplachový pach a blízke družky k nemu bežia. Tvoj poplach ich privolal viac.', // TODO(sk-review)
  'tutorial.d3.title': 'Vydrž',
  'tutorial.d3.goal': 'Drž poplach na bitke, kým jedna strana nepovolí. Ak chceš, zrýchli.',
  'tutorial.d3.stuck': 'Poplach rýchlo vyprchá. Nakresli ho znova tam, kde je klbko najhustejšie.',
  'tutorial.end.title': 'Tutoriál dokončený',
  'tutorial.end.titleMeadow': 'Prvá kapitola dokončená',
  'tutorial.end.win': 'Tvoje mravce vyhrali súboj. Rozhodli počty a poplach.',
  'tutorial.end.loss':
    'Tentoraz vyhrala kolónia B. Na otvorenom rozhodujú počty: priveď do bitky viac mravcov, a skôr.',
  'tutorial.end.draw': 'Žiadna strana nepovolila. Keď sú počty vyrovnané, nikto nevyhrá na body.',
  'tutorial.end.timeout': 'Bitka pokračuje bez teba. Mravčie vojny môžu trvať celé hodiny.',
  'tutorial.end.meadow': 'Súboj si môžeš zahrať neskôr z ponuky Svet.',
  'tutorial.end.skipped': 'Toto je koniec. Súboj si môžeš kedykoľvek zahrať znova.', // TODO(sk-review)
  'tutorial.end.learnedTitle': 'Na zapamätanie', // TODO(sk-review)
  'tutorial.end.learned.trail': 'Pachová stopa pohne celou kolóniou.',
  'tutorial.end.learned.noEntry': 'Zákaz vstupu otáča mravce späť, kým nevyprchá.',
  'tutorial.end.learned.alarm': 'Poplach privolá pomoc do bitky a vyhrávajú počty.',
  'tutorial.end.hintsNote': 'Občas sa objaví tip. Vypnúť ich môžeš v Ponuke.',
  'tutorial.end.war': 'Začať vojnu',
  'tutorial.end.trailToy': 'Hrať stopy',
  'tutorial.end.retryDuel': 'Skúsiť súboj znova',
  'tutorial.end.keepWatching': 'Ďalej pozorovať',
  'tutorial.end.later': 'Súboj neskôr',
  'tutorial.end.close': 'Zavrieť',
  'tutorial.stale.title': 'Mravce sú už vonku',
  'tutorial.stale.body':
    'Nakreslená stopa najlepšie zaberie, kým sú mravce ešte v mravenisku. Začať lúku znova a nakresliť stopu pred spustením času?',
  'tutorial.stale.restart': 'Začať lúku znova',
  'tutorial.stale.carryOn': 'Pokračovať',
  'hint.label': 'Tip',
  'hint.dismiss': 'Rozumiem',
  'hint.done': 'Hotovo!',
  'hint.turnOff': 'Vypnúť tipy',
  'hint.settings.toggle': 'Zobrazovať tipy',
  'hint.settings.reset': 'Zobraziť znova všetky tipy',
  'hint.pin.offscreen': '{label}: mimo obrazovky, ťukni a presuň sa tam',
  'hint.tutorialOffer': 'Si tu nový? Tutoriál trvá asi 7 minút: ponuka Svet, Zahrať tutoriál.', // TODO(sk-review)
  'hint.zoomIn': 'Kolieskom nad mraveniskom si priblížiš mravce.',
  'hint.zoomIn.touch': 'Roztiahni dva prsty nad mraveniskom a priblížiš si mravce.',
  'hint.brushFirst': 'Stlač B a nakresli potravnú stopu z mraveniska k potrave. Mravce ju prijmú.',
  'hint.trailFromNest':
    'Stopy začínaj pri mravenisku: mravce čakajúce vnútri zachytia pach pri vchode.',
  'hint.paintEarly':
    'Kresli teraz, ešte pred spustením času: stopa najlepšie zaberie, kým sú mravce doma.',
  'hint.speedUp': 'Mravce sú trpezlivé, ty nemusíš. 3× a 10× nájdeš dole.',
  'hint.overlays': 'Klávesy 1 až 3 ukážu, čo mravce cítia: potravnú stopu, domov a zákaz vstupu.',
  'hint.inspect': 'Stlač I a klikni na mravca: uvidíš, čo robí a čo nesie.',
  'hint.inspect.touch': 'Ťukni na Skúmať a potom na mravca: uvidíš, čo robí a čo nesie.',
  'hint.noEntryNest': 'Zákaz vstupu takto blízko mraveniska nepustí tvoje mravce domov.',
  'hint.pileEmpty':
    'Táto kôpka je prázdna. Vyčerpaný zdroj si mravce označia samy; doveď ich k ďalšiemu.',
  'hint.saveFirst': 'Hra sa sama ukladá každých 5 minút hrania. F5 rýchlo uloží, kedykoľvek chceš.',
  'hint.quickload': 'Uložené. F9 načíta tvoje rýchle uloženie.',
  'hint.lang': 'Formicarium hovorí aj po anglicky: vyber EN v časti Jazyk v Ponuke.',
  'hint.warFirst':
    'Vedieš kolóniu A. Panel vojny počíta živých, bojujúcich aj mŕtvych na oboch stranách.',
  'hint.warAlarm': 'Tvoje mravce bojujú. Nakresli na bitku Poplach a privolaj k nej družky.',
  'hint.warLosing':
    'Zostal ti len {n} mravec proti {enemy}. Ustúp: nakresli na bitku Zákaz vstupu a drž sa pri mravenisku, kde tvoje mravce bojujú tvrdšie.|Zostali ti len {n} mravce proti {enemy}. Ustúp: nakresli na bitku Zákaz vstupu a drž sa pri mravenisku, kde tvoje mravce bojujú tvrdšie.|Zostalo ti len {n} mravcov proti {enemy}. Ustúp: nakresli na bitku Zákaz vstupu a drž sa pri mravenisku, kde tvoje mravce bojujú tvrdšie.',
  'hint.warRaid':
    'Nájazdníci pri tvojom mravenisku! Nakresli Poplach pri vchode a privolaj obrancov.',
  'hint.warBreached': 'Tvoj vchod je prelomený. Všetko, čo máš, musí teraz k mravenisku.', // TODO(sk-review)
  'hint.warObserver':
    'Pozoruješ. Prepínač A/B ukáže poplach a územie najprv jednej, potom druhej kolónie.',
  'tutorial.action.continue': 'Pokračovať',
  'tutorial.tracker.collapse': 'Zbaliť tutoriál',
  'tutorial.tracker.expand': 'Rozbaliť tutoriál',
  'tutorial.tracker.stepAria': 'Krok {n} z {total}: {title}',
  'tutorial.tracker.progress': 'Postup',
  'tutorial.hint.show': 'Tip z tutoriálu',
  'hint.close': 'Zavrieť tip',
  'hint.region': 'Tipy a správy z tutoriálu',
  'tutorial.end.dialog': 'Tutoriál',
  // 3D view, quality, environments (ADR-012 section 4, lane UI-3D).
  // Approved by the owner's native review 2026-12-12: pohľad (view), nakláňať (tilt), step (steppe),
  // nádvorie (courtyard), lesná pôda (forest floor), suchá kôra (dry crust), kmeň na zemi (log),
  // terén (ground card), povrch (surface), hĺbka vody (water depth).
  // TODO(sk-review): spraš (loess, in world.desc.env-steppe) is still a first-pass term.
  'view3d.toggle': '3D pohľad',
  'view3d.short': '3D',
  'view3d.toggleOff': 'Zobraziť 3D pohľad',
  'view3d.toggleOn': '3D pohľad je zapnutý. Vrátiť sa k plochému 2D pohľadu',
  'view3d.loading': 'Načítava sa 3D pohľad...',
  'view3d.group': 'Uhol kamery',
  'view3d.angleShort': 'Uhol',
  'view3d.rotateLeft': 'Otočiť pohľad doľava',
  'view3d.rotateRight': 'Otočiť pohľad doprava',
  'view3d.tiltUp': 'Sklopiť nahor, pohľad zhora',
  'view3d.tiltDown': 'Sklopiť nadol, pohľad k obzoru',
  'view3d.setting': 'Pohľad',
  'view3d.setting.3d': '3D',
  'view3d.setting.2d': '2D',
  'view3d.quality': 'Kvalita 3D',
  'view3d.quality.low': 'Nízka',
  'view3d.quality.medium': 'Stredná',
  'view3d.quality.high': 'Vysoká',
  'view3d.canvasHelp':
    'V 3D pohľade otáčajú Q a E, nakláňajú R a F a pravé tlačidlo myši ťahaním krúži okolo stredu.',
  'view3d.toast.unavailable':
    '3D pohľad potrebuje WebGL 2, ktoré tento prehliadač nemá. Zostávaš v 2D.',
  'view3d.toast.forced': '3D pohľad je pre túto stránku vypnutý (webgl=0). Zostávaš v 2D.',
  'view3d.toast.failed': '3D pohľad sa nepodarilo spustiť. Zostávaš v 2D.',
  'view3d.toast.contextLost': 'Grafická karta sa resetovala a 3D pohľad sa neobnovil. Späť v 2D.',
  'view3d.toast.slow': '3D pohľad je na tomto zariadení príliš pomalý. Späť v 2D.',
  'help.key.rotate': 'Otáčať 3D pohľad',
  'help.key.tilt': 'Nakláňať 3D pohľad nahor alebo nadol',
  'help.key.rooms': 'Prechádzať komorami mraveniska',
  'help.key.workMarks': 'Označiť mravce podľa práce',
  'work.group': 'Mravce v mravenisku',
  'work.marks': 'Označiť mravce podľa práce',
  'work.isolateHint': 'Vyber úlohu a uvidíš len tieto mravce.',
  'work.zoomHint': 'Priblíž, aby si videl, čo robí každý mravec', // TODO(sk-review)
  'work.keyLabel': 'Práca mravcov: legenda a filter', // TODO(sk-review)
  'work.task.0': 'Nečinné',
  'work.task.1': 'Zberačky',
  'work.task.2': 'Ošetrovateľky',
  'work.task.3': 'Hrobárky',
  'work.task.4': 'Strážkyne',
  'work.task.5': 'Kopáčky',
  'work.task.6': 'Skladníčky', // TODO(sk-review): robotnice ukladajúce potravu do zásobárne
  'work.task.7': 'Pátračky',
  'work.task.8': 'Bojujúce', // TODO(sk-review): robotnice v boji
  'nestview.roomColour': 'Farba komôr',
  'nestview.departments': 'Účel komôr', // TODO(sk-review)
  'nestview.departmentsHint': 'Každá komora má názov a farbu podľa toho, načo slúži.',
  'room.chipsGroup': 'Komory mraveniska',
  'world.tag.env': 'Prostredie',
  'biome.garden.name': 'Záhrada',
  'biome.forest_floor.name': 'Lesná pôda',
  'biome.steppe.name': 'Step',
  'biome.urban.name': 'Nádvorie',
  'world.scenario.env-garden': 'Kolónia v záhrade',
  'world.desc.env-garden':
    'Trávnik s kvetinovými záhonmi, kameňmi, dláždeným chodníkom s prasklinami a jazierkom. Dážď robí kaluže.',
  'world.scenario.env-forest': 'Kolónia na lesnej pôde',
  'world.desc.env-forest':
    'Ihličnatý les so slnečnou čistinou, kmeňmi, koreňmi a machom. Koruny stromov tienia väčšinu zeme.',
  'world.scenario.env-steppe': 'Kolónia na stepi',
  'world.desc.env-steppe':
    'Suchý trávnatý porast na spraši a piesku, s holou kôrou a zriedkavým silným dažďom. Otvorené a horúce.',
  'world.scenario.env-urban': 'Kolónia na nádvorí',
  'world.desc.env-urban':
    'Dlažba a múry vedľa kuchyne. Málo pôdy, veľa hrán a omrvinky na nájdenie.',
  'surface.bare': 'Holá zem',
  'surface.short_grass': 'Nízka tráva',
  'surface.tall_grass': 'Vysoká tráva',
  'surface.leaf_litter': 'Opadané lístie',
  'surface.needle_litter': 'Ihličie',
  'surface.moss': 'Mach',
  'surface.stone': 'Kameň',
  'surface.gravel': 'Štrk',
  'surface.sand': 'Piesok',
  'surface.log': 'Kmeň na zemi',
  'surface.root': 'Koreň',
  'surface.plant': 'Rastlina',
  'surface.paving': 'Dlažba',
  'surface.crack': 'Prasklina',
  'surface.wall': 'Múr',
  'surface.floor': 'Podlaha',
  'surface.water': 'Voda',
  'surface.dry_crust': 'Suchá kôra',
  'surface.trunk': 'Kmeň stromu',
  'skip.button': 'Preskočiť',
  'skip.running': 'Preskakujem…',
  'skip.title': 'Preskočiť na ďalšiu udalosť ({key})',
  'skip.cancelTitle': 'Zastaviť preskakovanie ({key})',
  'skip.progress': 'Preskakujem na ďalšiu udalosť… {elapsed}',
  'skip.span': '{days} d {time}',
  'skip.block.noColony': 'Tu nie je žijúca kolónia, takže nie je na čo preskakovať.',
  'skip.block.needsSite':
    'Kráľovná čaká, kým vyberieš miesto pre mravenisko. Najprv klikni na zem.',
  'skip.block.ended': 'Kolónia zanikla, takže nie je na čo preskakovať.',
  'skip.stop.cap': 'Celé ročné obdobie sa nič nestalo, preto sa preskakovanie zastavilo.',
  'skip.stop.unavailable': 'Simulácia nebeží.',
  'skip.stop.dugIn': 'Kráľovná sa zakopala.',
  'skip.stop.sealed': 'Kráľovná sa zapečatila v mravenisku.',
  'skip.stop.firstWorkers': 'Vyliahli sa prvé nanitky.',
  'skip.stop.nestOpen': 'Robotnice otvorili mravenisko.',
  'skip.stop.firstEgg': 'Prvé vajíčko je znesené.',
  'skip.stop.firstLarva': 'Vyliahla sa prvá larva.',
  'skip.stop.firstPupa': 'Vytvorila sa prvá kukla.',
  'skip.stop.firstWorker': 'Vyliahla sa prvá robotnica.',
  'skip.stop.workers': 'Kolónia dosiahla {n} robotníc.',
  'skip.stop.season': 'Začína nové ročné obdobie: {season}.',
  'skip.stop.rain': 'Začalo pršať.',
  'skip.stop.queenDied': 'Kráľovná zomrela.',
  'skip.stop.nestAttacked': 'Mravenisko je pod útokom.',
  'skip.stop.nestBreached': 'Do mraveniska sa prelomili nepriatelia.',
  'skip.stop.nestRaided': 'Mravenisko bolo vyrabované.',
  'skip.stop.warEnded': 'Vojna sa skončila.',
  'help.key.skip': 'Preskočiť na ďalšiu udalosť',
  // Predators (ADR-015, docs/design/predators.md section 9)
  'world.predators': 'Predátori',
  'world.predators.hint': 'Pavúky, bystrušky a vtáky lovia tvoje zberačky mimo mraveniska.', // TODO(sk-review)
  'tools.predator': 'Predátor',
  'predator.tool.hint':
    'Vyber si predátora a klikni na zem, kde ho chceš vypustiť. Chvíľu loví, potom sa skryje.',
  'predator.tool.hint.touch':
    'Vyber si predátora a ťukni na zem, kde ho chceš vypustiť. Chvíľu loví, potom sa skryje.',
  'predator.tool.group': 'Predátor na vypustenie', // TODO(sk-review)
  'predator.tool.mode': 'Vypúšťaš: {kind}', // TODO(sk-review)
  'predator.tool.off': 'Predátori sú v tomto svete vypnutí. Zapni ich vo výbere sveta.', // TODO(sk-review)
  'predator.tool.nest':
    'Predátori lovia na povrchu. Vráť sa na pohľad na povrch, ak chceš nejakého vypustiť.', // TODO(sk-review)
  'predator.refused.ground': 'Predátor potrebuje suchú zem, po ktorej môže chodiť.',
  'predator.refused.night': 'Vtáky lovia len cez deň.',
  'predator.refused.limit': 'Predátorov je naraz priveľa. Počkaj, kým sa niektorý skryje.',
  'predator.refused.bird': 'Jeden vták už je tu. Skús to o chvíľu znova.',
  'predator.colonySmall': 'Tvoja kolónia je ešte príliš malá: predátori zatiaľ nikoho nechytia.',
  'predator.bird.landed': 'Vták sa kŕmi tvojimi zberačkami!',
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
  'colony.cause.3.hint': 'Na povrchu ich chytili pavúky, bystrušky alebo vtáky.', // TODO(sk-review)
  'overlay.noEntry.predator': 'Označuje aj miesta, kde udreli predátori', // TODO(sk-review)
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
  'skip.stop.bird': 'Nad kolóniou sa objavil vták.', // TODO(sk-review)
  'skip.stop.firstPredatorKill': 'Predátor chytil prvú zberačku.', // TODO(sk-review)
};
