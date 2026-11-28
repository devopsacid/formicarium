# Species research: a worldwide playable roster chosen by Blue Ocean value

- Status: Draft for review by the owner, the architect (simulation features) and a
  myrmecologist (section 8). Owner: game-designer.
- Date: 2026-11-28
- Read with: `docs/spec.md` §1 (pillars), §4–§8 (biology model, colony systems, food web,
  species roster, conflict); `docs/adr/008-m1-colony-model.md` (what the simulation models
  now); `docs/design/m1-colony-numbers.md` (table format); `docs/design/bibliography.md`
  (source keys).
- Brief: the owner wants the player to choose a colony type at the start. The first brief
  asked for Central European species; a change of brief widened it to the most advanced and
  most different ant types worldwide, selected with Blue Ocean strategy. Both are covered:
  section 2.1 keeps the Central European comparison, section 2.2 adds the worldwide pool.

## 0. How to read this file

**Sources and honesty.** Every value has a source key that resolves either in
`docs/design/bibliography.md` (biology sources, appended by this lane with status
`verified` only where the page or paper was actually opened) or in section 9 of this file
(game survey pages). All pages were opened on 2026-11-28. A search snippet was never used as a
source. Where a value could not be found, the table says "not found" and, if the game needs a
number, gives a design estimate marked `des` with its reasoning.

"Opened" means one of three things, stated per source in section 9: the full text was read;
the abstract was read through Europe PMC (facts used are only those in the abstract); or a
university or agency fact page was read. AntWiki, BioLib, Springer, the PMC HTML pages and
fandom wikis refused automated reading, so some standard sources (for example Keller 1998 on
queen lifespans, Seifert's 2018 book) are cited only as leads.

**Confidence codes** (the four levels the brief asks for):

| Code | Meaning |
| --- | --- |
| `sp` | measured for this species |
| `cong` | measured for a congener or the genus |
| `gen` | general ant literature, not specific to the genus |
| `des` | design estimate: no published value found, reasoning given |

**Parameter id suffixes** follow `m1-colony-numbers.md` §0 (`RealDays`, `RealYears`,
`PerRealDay`, `Mm`, `Mg`, `CmS`, `C`, `Fraction`, `Count`, plus `Flag` for booleans, `M` for
metres and `Deg` for degrees).

## 1. Summary

**Recommended playable roster (6), in release order:**

| # | Species | Axis it covers | Biome | Cost | Ship |
| --- | --- | --- | --- | --- | --- |
| 1 | *Lasius niger*, black garden ant | Holarctic baseline, generalist mass recruiter | Temperate garden (exists) | done | MVP (exists) |
| 2 | *Linepithema humile*, Argentine ant | Most widespread / invasive: unicolonial supercolony | Temperate garden, warm (Mediterranean or urban) variant | M | MVP |
| 3 | *Messor structor*, harvester ant | Seed harvesting, granaries, size castes | Temperate garden, dry sunny patch | M | MVP |
| 4 | *Cataglyphis fortis* (with *C. bicolor* data), desert ant | Most active / fastest: solitary path-integration forager in lethal heat | Arid salt pan or semi-desert (new) | M | 1.1 |
| 5 | *Atta cephalotes* / *A. sexdens*, leafcutter ant | Fungus farming, a whole extra trophic step, many size castes | Neotropical lowland rainforest (new) | L | 1.2 |
| 6 | *Eciton burchellii*, army ant | Most aggressive and nomadic: swarm raids, living bivouac, phase cycle | Neotropical lowland rainforest | L | 1.3 |

**Why these six.** Every surveyed competitor (section 3) is strong on unit control, combat or
monetisation and weak on biology. None lets the player *be* a supercolony, a granary
harvester, a path-integrating desert forager or a nomadic army-ant colony; leafcutters exist
as units in Empires of the Undergrowth, but no game models fungus as a real energy step. These
five strategies are five different shapes of one energy chain, which is exactly what
Formicarium's systems (pheromone fields, response thresholds, trophallaxis, sugar and protein
budgets) can show and others cannot. *Solenopsis invicta*, *Paraponera clavata* and wood ants
are deliberately not headline species: they are already the stars of the closest competitors.

**Smallest set of biomes:** three. The existing temperate garden (with a warm variant)
carries species 1–3; one new arid biome carries *Cataglyphis* (and later *Pogonomyrmex* and
honeypot ants); one new Neotropical rainforest carries *Atta* and *Eciton* (and *Paraponera*,
*Odontomachus* as non-player fauna).

**Findings for existing files** (not changed by this lane; for the owners of those files):

| # | File, id | Current | Found | Source |
| --- | --- | --- | --- | --- |
| F1 | `m1-colony-numbers.md` `workerFreshMassMg` | 1.0 mg (`des`) | Mean fresh mass of a *L. niger* nest population 1.544 mg (CS 977 µm) | `seifert2017` Table 3 |
| F2 | `m1-colony-numbers.md` `workerLifespanPotentialRealDays` | 500 (range 365–730, `gen`) | Lab, 22 °C: mean 434 ± 44 days (workers of 1-year colonies), 309 ± 36 days (2-year colonies); maxima 1129 and 1094 days | `kramer2016` |
| F3 | `bibliography.md` `kramer2015` | Named as an *L. niger* worker-lifespan study | It is a study of *Cardiocondyla obscurior*; the *L. niger* study is `kramer2016` | opened both; entry corrected in this lane |
| F4 | `m1-colony-numbers.md` `maxColonySize` 10,000 | 10,000 | Mean nest population 5,000 (`seifert2017`); "several hundred to about 10,000" (`bwars2026a`). 10,000 is a fair ceiling, 5,000 a typical mature colony | `seifert2017`, `bwars2026a` |
| F5 | spec §7 *Tetramorium caespitum* "pavement ant" | *T. caespitum* | The complex is split into 12 species (2022); the urban pavement ant is *T. immigrans* | `moss2022` |
| F6 | spec §7 *Messor structor* | one species | "*M. structor*" is five species; Central European *M. structor* s. str. is polygynous and unicolonial at Retz (Austria) | `steiner2018`, `schlicksteiner2006` |

## 2. Candidate pool

### 2.0 Columns

Each candidate has the parameter set of the first brief plus native range and biome. Long
lists of values are in the per-species parameter tables (section 5) for the recommended
species; for the others the fact blocks below are the record.

### 2.1 Holarctic and Central European candidates (incl. Slovakia)

Sizes are Seifert's mean head size CS and mean fresh mass of a nest population (`seifert2017`
Tables 2 and 3; for polymorphic species the mean of a nest with 75 % minors and 25 % majors).
Diet shares are Seifert's "fields of nutrition" (zoophagy / nectar / trophobiosis = honeydew /
plant parts incl. seeds; `seifert2017` Table 8, partly expert opinion as he says himself). TMAX
is the mean maximum soil temperature class of the plots where the species was found
(`seifert2017` Tables 6 and 7), a habitat-warmth index, not a physiological limit.

| Species | Worker size, polymorphism | Queens, founding | Mean nest population | Diet Z/N/T/P | Foraging style | Nest, habitat (TMAX °C) | Defence | Notes | Source keys |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| *Lasius niger* | CS 977 µm, 1.54 mg; monomorphic, size-variable | 1 queen; claustral (`bwars2026a`, `kramer2016`) | 5,000 (`seifert2017`); several hundred to about 10,000 (`bwars2026a`) | 0.34/0.05/0.56/0.05 | Mass recruitment trails; cooperative foraging from about 75 workers (`kramer2016` citing Mailleux 2003) | Soil, under sun-warmed stones and paving; open dry habitats (24.5) | Bite, formic acid (subfamily trait, not sprayed at range) | Aphid tending, earth tunnels over aphid colonies (`bwars2026a`); split from *L. platythorax* (Seifert 1991, via `bwars2026a`) | seifert2017, bwars2026a, kramer2016 |
| *Lasius flavus* | CS 828 µm, 0.94 mg; monomorphic | Single or groups of queens found; established nests normally 1 queen, some polygynous/polydomous in dense populations (`bwars2026b`) | 10,000 | 0.20/0/0.80/0 | Almost entirely underground; root aphids | Long-lived grassland mounds (23.8) | Bite | Mounds last many years with own flora (`bwars2026b`) | seifert2017, bwars2026b |
| *Lasius fuliginosus* | CS 1403 µm, 4.39 mg; monomorphic | Temporary social parasite of *Lasius* (Chthonolasius) which are themselves parasites (`bwars2026c`) | 30,000 | 0.25/0.07/0.64/0.04 | Long conspicuous trails to trees with aphids (`bwars2026c`) | Carton nest in hollow trees and stumps (15.8) | Bite | Not playable from founding: needs a host colony | seifert2017, bwars2026c |
| *Formica rufa* | CS 1812 µm, 15.2 mg; monomorphic but very size-variable | Continental *F. rufa* typically monodomous and monogynous, founding by temporary social parasitism of *Serviformica*; British/hybrid populations polygynous and polydomous, reproducing by budding (`bwars2026d`, `seifert2021`) | 60,000 (`seifert2017`); up to 400,000 individuals per nest (`bwars2026d`, likely the polygynous form) | 0.30/0.03/0.65/0.02 | Trunk trails, tree aphids, mass predation | Thatch mounds in woodland (24.0); heat core over 20 °C for 65–129 days a year in Finnish and Czech nests (`kadochova2014`) | Formic acid spray, bite | Mound thermoregulation; *F. rufa* x *polyctena* hybrids common (`seifert2021`) | seifert2017, seifert2021, bwars2026d, kadochova2014 |
| *Formica polyctena* | CS 1606 µm, 10.6 mg | Polygynous, polydomous; colony fission (`seifert2021` describes the type colony as polydomous) | 200,000 | 0.30/0.03/0.65/0.02 | As *F. rufa* | Mounds (18.7); pupae prefer 29 °C (`kadochova2014`) | Formic acid spray | Supercolonial tendencies in the group (`seifert2021`) | seifert2017, seifert2021, kadochova2014 |
| *Formica fusca* | CS 1304 µm, 4.30 mg; 4–7 mm (`bwars2026e`) | Usually 1 queen; independent founding (`bwars2026e`) | 1,500 (`seifert2017`); up to about 1,000 (`bwars2026e`) | 0.50/0.10/0.35/0.05 | Solitary foragers, no columns (`bwars2026e`) | Soil, stumps (22.1) | Flight, formic acid | Main host of slave-makers and wood-ant founding queens | seifert2017, bwars2026e |
| *Formica sanguinea* | CS 1823 µm, 15.3 mg; large workers to 9 mm (`bwars2026f`) | Colony fission or temporary social parasitism; no nuptial flight in UK, mating near the nest (`bwars2026f`) | 5,000 + 1,000 slaves | 0.48/0.02/0.48/0.02 | Individual foraging, mass raids on *Serviformica* nests (`bwars2026f`) | Stumps, under stones, sandy heath (24.3) | Bite; seldom sprays (`bwars2026f`) | Facultative slave-maker (dulosis) | seifert2017, bwars2026f |
| *Polyergus rufescens* | CS 1550 µm, 7.5 mg; sabre mandibles | Obligate social parasite | 1,500 + 15,000 slaves | does not forage (`seifert2017` "n.f.") | Raids only | Inside host nest (27.0) | Piercing mandibles | Not playable: cannot feed itself | seifert2017 |
| *Messor structor* (s. str.) | Polymorphic minors to majors (`steiner2018` redescription mentions minor, medium and major workers) | Central European populations polygynous and unicolonial, mating in spring without swarming (Retz, Austria; `schlicksteiner2005`, as reported in `schlicksteiner2006` and `steiner2018`) | not found for Central Europe | seeds (granivore) | Seed harvesting, granaries | Soil, dry steppe and vineyards; at its northern limit in Lower Austria | Bite | "*M. structor*" split into five species; *M. structor* s. str. recorded from Austria, Czechia, Hungary (`steiner2018`); German *Messor* swarm and are multicolonial (`schlicksteiner2006`), = *M. ibericus* per `steiner2018` | steiner2018, schlicksteiner2006 |
| *Camponotus ligniperda* | CS 2496 µm, 27.1 mg; polymorphic | Monogynous founding by single queen (lead: Keller & Passera 1990 via Wikipedia, not opened) | 3,000 | 0.27/0.05/0.63/0.05 | Individual and group foraging, day and night (lead only) | Wood 0.60, soil 0.31 (`seifert2017` Table 8); warmer sites (25.6) than *C. herculeanus* (20.0) | Bite, formic acid; alarm knocking (Markl & Fuchs 1972, lead) | Largest Central European ants with *C. herculeanus* (sk.wiki: largest ant of Slovakia, workers to 13 mm, `skwiki2026b`) | seifert2017, skwiki2026b |
| *Myrmica rubra* | CS 1138 µm, 2.14 mg; monomorphic | Polygynous, average 15 queens (`bwars2026g`) | 1,600 (`seifert2017`); 1,000 or more (`bwars2026g`) | 0.48/0.05/0.37/0.10 | Individual foragers with group recruitment | Damp meadows, river banks (TMAX 18.2, moisture 5.64, the dampest of this list) | Sting, "stings freely" (`bwars2026g`) | Invasive in North America (lead) | seifert2017, bwars2026g |
| *Tetramorium caespitum* complex | CS 774 µm, 0.59 mg; 2.5–4 mm (`bwars2026h`) | Normally 1 queen (`bwars2026h`) | 15,000 | 0.26/0.04/0.35/0.35 | Individual foraging, rapid recruitment to trails at large food (`bwars2026h`) | Soil, under stones, warm open ground (28.2) | Sting (`bwars2026h`) | Ritual border battles between colonies; the old "*T. caespitum*" is a complex: Wagner et al. (2017) delimited 10 species, 12 by 2022; the urban pavement ant of Europe and North America is *T. immigrans* (`moss2022`). All claims of polygyny are unconfirmed; colonies end with one queen (`moss2022`) | seifert2017, bwars2026h, moss2022 |
| *Solenopsis fugax* | CS 420/527 µm (minor/major), 0.13 mg; 1.5–3 mm (`bwars2026i`) | Several queens; claustral or budding (`bwars2026i` citing Seifert 1996) | 50,000 (`seifert2017`); up to 100,000 (`bwars2026i`) | 0.50/0/0.50/0 | Underground tunnels into host nests; brood theft with repellent venom (`bwars2026i`) | Deep soil, warm dry sites (28.2) | Repellent poison-gland secretion | Thief ant; not a good player species (lives off other colonies) | seifert2017, bwars2026i |

**Slovakia.** The Slovak decree 170/2021 Z. z., annex 5 (protected animals, original text)
lists only one ant, *Liometopum microcephalum* (mravec lužný); no *Formica* species is legally
protected there (`slovlex2021`). sk.wikipedia gives *F. rufa* the IUCN category Near
Threatened (`skwiki2026a`, to verify against the IUCN page). Werner & Wiezik (2009) list 108
ant species for Slovakia (lead, not opened).

### 2.2 Worldwide candidates

"nf" = not found in an opened source.

| Species, axis | Native range, biome | Worker size, polymorphism | Queens, founding | Mature colony | Diet, foraging | Activity, temperature | Nest | Brood times | Lifespans | Defence | Notable | Keys |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| *Cataglyphis fortis* / *bicolor* / *bombycina* (most active) | North African salt pans and deserts; arid | Body length nf (about 8 mm derived from speed in body lengths, `des`); size polymorphism nf | 1 queen per nest in *C. cursor*; colonies reproduce by budding, no independent founding in *C. cursor*; queen parthenogenesis in the genus | *C. bicolor* about 2,600 (secondary); *C. cursor* mean 675 (34–1,590) | Heat-killed insects, scavenged solo; no scent trails; trips of some hundred metres | Forages at body temperatures above 50 °C; CTmax 55.1 ± 1.1 °C (*C. bicolor*), 53.6 °C (*C. bombycina*); cruising 50 cm/s (*C. fortis*); record 85.5 cm/s = 108 body lengths/s (*C. bombycina*), only 5.7 cm/s at 10 °C | Soil | nf | Foragers of *C. bicolor* live days to weeks once foraging (`schmidhempel1984`, to verify); queen nf | Bite, flight | Path integration with sky compass and stride counter (stilts-and-stumps experiment) | ronacher2008, gehring1995, pfeffer2019, uniulm2019, wittlinger2006, lenoir1988, kuhn2020 |
| *Myrmecia pilosula* complex, jack jumper (active, visual) | South-eastern Australia, Tasmania; temperate woodland | 8–10 mm; genus 8–40 mm | M. gulosa and M. vindex monogynous in the lab; pilosula multi-queen claim not verified | Hundreds to thousands; one lab colony reared 5,000–7,000 in its life | Solo hunters, no trails; insects, honeydew, nectar; return to nest by memorised views from up to 25 m | Diurnal and nocturnal castes with matching eyes | Soil mound with gravel ring | nf | Queen about a decade (lab 10–12 years); workers a couple of years | Sting; about 3 % of Tasmanians severely allergic | Jumps 10 cm in defence | dpipwe2010, austmuseum2026, haskins1992, zeil2025, narendra2011 |
| *Linepithema humile*, Argentine ant (most widespread) | Paraná basin (South America); now six continents; Mediterranean, subtropical, urban | 2.2–2.6 mm, monomorphic, no sting | Many queens; no nuptial flight, mating in the nest; budding; workers may kill and replace queens after a year | Unicolonial; main European supercolony spans 6,000 km from Italy to the Spanish Atlantic coast; census nf | Sugar-preferring generalist; aphids and scale insects; trail recruitment | Foraging optimum up to 30–34 °C, stops at 40–44 °C | Shallow, opportunistic | Egg 58 days at 18 °C, under 15 days at 30 °C; pupa about 25 days at 21 °C, about 8 days at 30 °C; at best 16 % of eggs reach adulthood (26 °C); no egg survives at 32 °C | Workers nf; males 8.5–14.1 days | Bite, chemical | IUCN list of 100 worst invasive species (#48 per GISD) | carroll2021, abril2010, giraud2002, gisd2026a, gisd2026c |
| *Monomorium pharaonis*, pharaoh ant (widespread indoors) | Probably tropical Asia; heated buildings worldwide; urban indoor | 1.5–2 mm, monomorphic; queen about 4 mm | Several hundred queens in large colonies; mating in the nest; budding; queenless fragments rear new queens | A few dozen to several hundred thousand | Sweet and fatty food, trails along pipes and wiring | Nests at 27–30 °C, 80 % humidity | Wall voids | Egg to worker about 38 days, to sexuals 42 days | Queens 4–12 months; males 3–5 weeks | Sting, rarely used | Already in spec §7 as an indoor AI rival | nickerson2024, wetterer2010 |
| *Solenopsis invicta*, red imported fire ant (aggressive, invasive) | Central South America; invasive US, Australia, China, Caribbean; subtropical grassland, lawns | 2.4–6 mm, minor/median/major | Claustral founding, often several queens together; monogyne and polygyne social forms set by a supergene | Typically 80,000, up to 240,000 (400,000 in GISD); queen up to 1,500 eggs/day | Insects, earthworms, carrion, honeydew; prefers protein; 4th-instar larvae digest solid protein for the colony | Mating flights above 24 °C after rain | Soil mound up to 46 cm across | Egg 8–10, larva 6–12, pupa 9–16 days | Minors 30–60, medians 60–90, majors 90–180 days; queens 2–6 years | Sting, alkaloid venom | Flood rafts of linked workers | collins2013, gisd2026b, wang2013, mlot2011 |
| *Paraponera clavata*, bullet ant (aggressive sting) | Nicaragua to central Amazon; lowland rainforest | About 20 mm | Queen number and founding nf | 200–3,000 workers | Nectar (carried as drops between mandibles) and prey; nectar trips return 3.9 and prey trips 67 times their energy cost | Mostly nocturnal | At tree bases, about 0.5 m deep | nf | nf | Very painful sting (poneratoxin) | Colony energy intake roughly equals spending | dyer2002, mccluskey1972, fewell1996, aili2020 |
| *Odontomachus bauri* / *hastatus*, trap-jaw ant | Neotropics; rainforest, cerrado | *O. hastatus* about 13 mm; *O. bauri* 9.3–14.6 mg | One to several queens (*O. hastatus*) | About 500 (*O. hastatus*) | Solo nocturnal hunters | Nocturnal | Bromeliad roots (*O. hastatus*), leaf litter | nf | nf | Mandible strike 35–64 m/s in 0.13 ms; sting | Defence jumps up to 39.6 cm long | patek2006, camargo2012, raimundo2009 |
| *Atta cephalotes* / *A. sexdens*, leafcutter (fungus farming) | Southern US to South America; wet forest, savanna, cerrado | Workers under 1 mg to over 100 mg; continuous size range doing about 50 tasks; cutters average 2.2 mm head width | One claustral queen (400–800 mg), multiply mated, more than 10⁸ sperm | 1–8 million (*A. sexdens rubropilosa* up to 8 million) | Cut leaves feed a fungus; larvae eat the fungus; about 1 million foragers cut about 3,000 m² of leaf a year | Fungus damaged above 30 °C (`kadochova2014`); colony activity temperature nf | Hundreds to over 1,000 chambers with cabbage-sized gardens, wind-driven ventilation, waste chambers | Egg to adult 40–60 days (attines); first workers 40–60 days after founding | Foragers about 4 months, oldest move to waste work; queen nf (over 20 years per Wikipedia, uncited) | Bite; soldiers | Separate waste-worker subcaste; *Acromyrmex* (17,500–270,000 workers, semi-claustral) is the smaller option | mehdiabadi2010, li2020, puffel2023, gordon2016, kadochova2014 |
| *Eciton burchellii*, army ant (aggressive, nomadic) | Neotropical lowland rainforest | Four size classes by head width (under 1.16 mm to over 2.63 mm) | One wingless dichthadiiform queen, 13–25 matings (mean 16.7); colony fission | 100,000–600,000 (Schneirla 1971, secondary only); raids use up to 200,000 foragers | Swarm raids on other arthropods and ant brood; more than 3,000 prey items per hour; columns over 100 m; front over 5 m | Raids avoid surfaces above 43 °C (tolerate 45.5 °C with prey); cannot cross sunny pasture; bivouac core 27.5–29.5 °C | Living bivouac of workers; new site each night in the nomadic phase | Nomadic phase about 14.3 days (larvae growing), statary phase about 20.4 days (pupae, queen lays thousands of eggs) | nf | Sting (pain 1.5 on Schmidt's scale) | Statary raids leave about 123° apart day by day | dejean2025, jaffe2007, couzin2003, meisel2006, schmidt2019, kadochova2014 |
| *Dorylus* spp., driver ants | Tropical Africa; rainforest, savanna | Very variable size; queens never winged | Single queen, fission | *D. nigricans*, *D. wilverthi* up to 20 million; *D. laevigatus* 30,000–1 million | Swarm raids, mostly underground in five of six subgenera; *D. molestus* mostly earthworms | No phase cycle; *D. molestus* stays 17 days on average (up to 111) in a bivouac | Underground bivouacs | nf | nf | Bite, sting | Enemy in Empires of the Undergrowth | dejean2025, kronauer2007 |
| *Oecophylla smaragdina* / *longinoda*, weaver ant | Africa (*longinoda*); India to northern Australia (*smaragdina*); tropical canopy | Majors and minors, majors far more numerous; lengths only from a hobby site (`des`) | Usually one queen, several in parts of Australia; claustral, seals chamber with larval silk | Often over 500,000 over many tree nests; colony holds 50–75 % of trees; colony life about 8 years | Prey caught by sight and pinned by groups; honeydew | Foraging stops below 12 °C, optimum 28–33 °C; brood stalls below 20 °C and above 35 °C | Leaf nests sewn with larval silk; barrack nests at the border | At 30 °C: larva from day 8, pupa day 17, first worker day 28 | Minors outlive majors (no values) | Bite plus formic acid | Living chains pull leaves together | crozier2010, exelis2024, chapuisat2002 |
| *Myrmecocystus mimicus*, honeypot ant | South-western US and Mexico; desert | Tournament workers larger than foragers (head width 1.43 vs about 1.0 mm) | Pleometrotic founding, usually one queen survives; mature colonies can have several | *M. mimicus* nf; two *M. mexicanus* colonies about 5,000 ants together | Termites, dead insects, nectar, honeydew; group recruitment to termite patches | Diurnal; *M. mexicanus* forages at night between 0.6 and 27 °C | Soil, 1–1.8 m deep (*M. mexicanus*) | nf | nf | Bite | Repletes: 351–1,030 per colony, 22–25 % of workers (*M. mexicanus*); ritual tournaments; strong colonies raid weak ones and adopt their brood | holldobler1981, holldobler2011, conway1986, holldobler1976, kronauer2003 |
| *Pogonomyrmex barbatus*, red harvester ant | South-western US; desert grassland | Monomorphic | One queen, flight, founding alone about 150 m from the parent | 2,000 at age 2; stable 10,000 from age 5 when the colony first reproduces | Seeds; foraging switched on by returning patrollers and kept going by forager return rate | Summer foraging sunrise to about noon, stops near 50 °C ground temperature | Dense chambers 20–30 cm deep, sparse to about 1 m | nf | Workers about 1 year; queens mean 11, max 37 years; colonies 20–30 years | Sting, LD50 0.12–0.7 mg/kg (most toxic insect venoms) | Best-studied collective regulation (Gordon) | gordon2025, gordon2023, gordon2013, jaimesnino2025, schmidt2019, tamu2026 |


## 3. Blue Ocean analysis

### 3.1 What existing ant games cover

Surveyed from store pages, Wikipedia articles and press pages opened on 2026-11-28 (list in
section 9.2). Pages that blocked automated reading (fandom wikis, ModDB, age-gated Steam pages)
were not used. Not confirmed and left out: "Ant Life", Little Kingdoms, Formicide, Myrmidon. The
2016 *Ant Simulator* (Tereshinski) was cancelled before release (`gameinformer2016`); the 2025
Steam game of that name is an observe-only terrarium.

**Species per game.** P = playable, E = enemy only.

| Game (year, developer) | Real species named |
| --- | --- |
| SimAnt (1991, Maxis) | None: "black ants" (P) against "red ants" (E). Built on Hölldobler & Wilson's *The Ants* |
| Empires of the Undergrowth (EA 2017, 1.0 2024, Slug Disco) | P: fictional *Formica ereptor*, *F. fusca*, *Paraponera clavata*, *Solenopsis invicta*, *Atta cephalotes*, *Megaponera analis*, *Formica rufa*, *Pheidole* sp., *Colobopsis explodens*. E: *Eciton burchellii*, *Dorylus nigricans*, *Formica sanguinea*, *Odontomachus bauri*. The Wikipedia species list sits in a section tagged unsourced |
| Empire of the Ants (2024, Tower Five / Microids) | Unnamed red ants (P) against termites and other insects |
| Pocket Ants: Colony Simulator (2020, Ariel Villafane) | Unnamed; free-to-play PvP |
| The Ants: Underground Kingdom (StarUnion, mobile) | Collectible "special ants" with species-flavoured names (bullet ant, jack jumper, fire ant, driver ant, leafcutter, ...), from a fan page only |
| The Ant Game (EA Nov 2026, devappler) | Unnamed; you are one ant |
| Antopolis (EA, Turtletop) | Wood, fire and bullet ants at genus level; leafcutter and carpenter planned |
| Ant Keeping Simulator (2024, Kunstaat) | None named; keeper idle game |
| Ant Colony Simulator (2023, Cantalooza, iPad) | None |

**Mechanics per game.** Y = modelled, P = partial or abstract, N = absent, ? = not confirmed.

| Mechanic | SimAnt | EotU | Empire of the Ants | Pocket Ants | Ants: UK | The Ant Game | Antopolis | Ant Keeping Sim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Individual ants (not abstract units) | Y (you steer one ant) | P (RTS units) | P | N | N | Y (avatar ant) | ? | ? |
| Pheromone trails as an emergent field | P (rain washes trails) | N (player-placed markers are orders) | N | N | N | Y (reinforcing scent trails) | Y | N |
| Emergent task allocation | P (caste and task sliders) | N | N | N | N | P ("workers choose their own jobs") | ? | N |
| Castes / polymorphism | P | Y | ? | P | P | P | P | N |
| Brood development | P | P | ? | N | N | P | Y | ? |
| Nutrition | one food | several foods, one currency | ? | 4 game currencies | game currencies | meat, seeds | food, disease | protein + carbohydrate |
| Trophallaxis | P | N | N | N | N | N | N | N |
| Aphid farming | N | P | N | P | ? | N | Y | N |
| Fungus farming | N | ? (fungus as a food node) | N | P (currency) | ? | N | planned | N |
| Seeds, granaries | N | P (seeds as food) | N | N | N | P ("seeds must be milled") | N | N |
| Slave raids (playable) | N | N | N | N | N | N | N | N |
| Nomadic army-ant raids (playable) | N | N | N | N | N | N | N | N |
| Supercolony / polygyny | N | N | N | N | N | N | P (satellite nests) | N |
| Temperature, seasons | P (rain, floods) | N | ? | N | N | Y | P | P (humidity) |
| Nest digging | Y | Y | P | P | P | Y | Y | N |
| Combat | groups vs spiders and rivals | RTS squads | RTS | PvP raids | PvP, gacha | click to target | acid, biting | none |

### 3.2 ERRC grid

| Eliminate | Reduce |
| --- | --- |
| Direct unit orders and squad micro | Combat as the core loop: war only when the energy budget makes it pay |
| Gacha, collectible "special ants", PvP raids, gem shops | Number of currencies: one energy chain (sugar and protein) instead of 4–6 game currencies |
| Fantasy units and buffs (gene-thief hybrids, genome labs, captured tarantulas) | Scripted boss fights and missions |
| Hero or avatar ant as protagonist | Breadth of exotic enemies: depth per species instead |

| Raise | Create |
| --- | --- |
| Biological fidelity: every number sourced, shown in a field guide | Multi-type pheromone fields (trail, alarm, no-entry, queen signal) that every ant reads |
| Emergence: response-threshold task allocation with an idle reserve | Trophallaxis network: food and hunger signals spread mouth to mouth (no competitor has it) |
| Brood life cycle: temperature-paced, protein-gated | Real life strategies as playable economies: supercolony, army-ant bivouac cycle, path-integration desert forager, granary harvester, fungus agriculture |
| Ecosystem coupling (aphids, prey, plants) | One world at two scales with no screen change |
| Learning outcome | The colony as the character: no named ants |

### 3.3 Strategy canvas

Scores 1–5 are the surveyor's judgement from the opened pages, not measurements. SA = SimAnt,
EotU = Empires of the Undergrowth, EoA = Empire of the Ants, PA = Pocket Ants, UK = The Ants:
Underground Kingdom, TAG = The Ant Game, AP = Antopolis, AKS = Ant Keeping Simulator, F =
Formicarium target.

| Factor | SA | EotU | EoA | PA | UK | TAG | AP | AKS | F |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Biological fidelity (sourced values) | 3 | 2 | 1 | 1 | 1 | 2 | 2 | 3 | 5 |
| Real named species, playable | 1 | 4 | 1 | 1 | 2 | 1 | 3 | 1 | 4 |
| Emergent pheromone trails | 2 | 1 | 1 | 1 | 1 | 3 | 3 | 1 | 5 |
| Emergent task allocation | 2 | 1 | 1 | 1 | 1 | 3 | 2 | 1 | 5 |
| Nutrition / energy-chain realism | 1 | 2 | 1 | 1 | 1 | 2 | 3 | 3 | 5 |
| Brood life-cycle depth | 2 | 2 | 1 | 1 | 1 | 2 | 3 | 2 | 5 |
| Distinct life strategy per species | 1 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| Nest digging / architecture | 3 | 4 | 2 | 2 | 2 | 4 | 4 | 1 | 4 |
| Direct control and RTS combat | 3 | 5 | 5 | 4 | 4 | 4 | 3 | 1 | 1 |
| Monetisation / PvP social | 1 | 1 | 2 | 5 | 5 | 2 | 1 | 1 | 1 |
| Production polish / visuals | 2 | 4 | 5 | 3 | 4 | 2 | 2 | 3 | 3 |

The row "distinct life strategy per species" is added by this document (scores are my
judgement: EotU gives species different units and abilities but one shared RTS economy).
Reading: competitors cluster on control, combat and monetisation; Formicarium's curve is the
inverse. The two closest newcomers (The Ant Game, Antopolis) are moving into emergent trails but
stay at "fire ant / wood ant" level with fantasy progression, and both put the player in one
avatar ant or a builder role.

### 3.4 Uncontested space

1. **Life strategies as economies, not skins.** No surveyed game lets the player *be* an
   army-ant colony (EotU has *Eciton* and *Dorylus* as enemies only), an Argentine-ant
   supercolony, a *Cataglyphis* colony whose foragers navigate by path integration, or a
   granary harvester whose stores carry it through drought. Each of these is a different shape
   of the same energy chain, which is exactly what Formicarium's systems express.
2. **Mechanics only a field-based agent simulation can show:** trail choice and U-turns,
   traffic jams, trophallaxis spread, idle reserves recruited by need, brood carried to warmth.
3. **Fungus agriculture as a real energy step** (leaf → fungus → larva, with size castes):
   EotU has *Atta*, but whether its fungus is farmed or just a food source could not be
   confirmed; nobody models the extra trophic step with its losses.
4. **A sourced field guide.** SimAnt's 1991 manual is the only precedent.

Red ocean to avoid as a *headline*: *Solenopsis invicta* and *Paraponera clavata* (both in
EotU and Antopolis), leafcutters as a unit type (EotU), wood ants as acid sprayers (EotU,
Antopolis). These can still appear later, but they do not differentiate Formicarium.

## 4. Recommendation

### 4.1 Selection rule

A species earns a playable slot if (a) it covers an axis of the brief, (b) it gives the player
an experience no surveyed competitor offers faithfully (section 3.4), (c) its defining
behaviour follows from rules Formicarium already has or will need anyway (pheromone fields,
response thresholds, energy chain), and (d) enough of its biology is published to fill a data
file honestly.

### 4.2 The six species

**1. *Lasius niger* — the baseline (kept).** The generalist: aphid farming, mass-recruitment
trails, one long-lived queen. Everything in ADR-008 is built for it. Blue Ocean value: the
reference against which the other five read as different economies; the field guide starts
here. New features: none. Difficulty: easy.

**2. *Linepithema humile* — the supercolony.**
- *Player experience.* You never found a colony, you spread one. No nuptial flight; queens
  mate in the nest and walk out with workers to bud new nests (`carroll2021`). Nests of
  the supercolony do not fight each other but fight other supercolonies hard
  (`giraud2002`). Small, stingless workers (2.2–2.6 mm) win by numbers and trails on
  sugar. Brood is fragile and temperature-bound: at best 16 % of eggs become adults, and
  none at 32 °C (`abril2010`). The player manages a network, not a nest.
- *Blue Ocean value.* No surveyed game has polygyny or supercolonies; Antopolis has satellite
  nests as buildings. Formicarium can show a 6,000 km colony as a property of colony identity
  (spec §4 signature vectors) instead of a scripted rule.
- *New sim features.* (1) several queens per colony, each an entity with its own laying
  (ADR-008 §c.3 has one queen per colony); (2) several nests per colony linked by surface
  trails (polydomy) with one colony identity; (3) budding: a queen and a worker group move to
  a new nest site; (4) no nuptial flight, mating in the nest; (5) temperature-dependent brood
  survival (needs M3 temperature, can be stubbed at a fixed garden temperature).
- *MVP minimum.* Two to five queens; a second nest created by budding when the first passes a
  worker threshold; shared identity so nests exchange food by trophallaxis on the surface
  trail; brood survival as a constant 0.16–0.5 fraction at the garden's fixed temperature.
- *Biome.* Temperate garden, warm variant (Mediterranean or urban paving). *Difficulty:*
  medium (easy economy, hard to defend a sprawling network). *Cost:* M (polygyny and
  polydomy are also needed by *Messor*, *Myrmica rubra*, *Formica polyctena* and the spec's
  *Lasius neglectus*; build once).

**3. *Messor structor* — the granary harvester.**
- *Player experience.* No aphids, no sugar trails: the colony lives on seeds it carries home,
  opens and stores. Stored seed is a buffer against drought and winter, so the player trades
  foraging now against reserves later. Workers range from minors to big-headed majors
  (`steiner2018`); in a harvester ant majors speed up opening small and medium seeds but do
  not open bigger ones (`tschinkel2016`). Seeds germinate in a damp store, and in
  *Pogonomyrmex badius* the ants feed germinating seeds to larvae (`tschinkel2016`).
- *Blue Ocean value.* Granaries are absent from every surveyed game except a generic "seeds
  must be milled" in The Ant Game. It is also the only recommended species native to Slovakia
  apart from *L. niger*.
- *New sim features.* (1) a seed food type that is solid, storable and both protein and
  carbohydrate after opening; (2) a seed-opening task whose rate depends on worker size;
  (3) worker size polymorphism (continuous size drawn at eclosion from larval feeding; spec
  §4 already plans majors); (4) store humidity and germination or mould (later); (5) polygyny
  if the Retz life history is used (shared with species 2).
- *MVP minimum.* Seed piles on the dry patch; one granary zone; two size classes (minor,
  major) with majors opening seeds 1.5–2× faster (`des`, `tschinkel2016` shows only that
  majors increase the rate); opened seed counts as protein for larvae and sugar-equivalent for
  workers at a design conversion; single queen allowed as a simplification, with polygyny
  switched on once species 2 ships.
- *Biome.* Temperate garden, dry sunny patch. *Difficulty:* medium. *Cost:* M.

**4. *Cataglyphis fortis* — the fastest forager.**
- *Player experience.* No trails at all (`ronacher2008`): each forager runs alone at
  50 cm/s across a salt pan, finds an insect killed by the heat and returns in a straight line
  by path integration (sky compass plus step counting, `wittlinger2006`). The player times
  foraging to the narrow window between too cold to run and lethal heat (CTmax about 55 °C,
  `gehring1995`) and loses foragers to predators and heat instead of to rivals.
- *Blue Ocean value.* No surveyed game has it. It turns Formicarium's home-vector navigation
  (spec §5) from a fallback into the core mechanic and shows why pheromone trails are not
  universal.
- *New sim features.* (1) surface temperature field with a daily cycle and heat death above a
  species threshold (M3 temperature work); (2) a trail-off flag so foragers rely on the home
  vector with distance error (`sommer2004`: long distances are underestimated); (3) carrion
  produced by heat deaths of other insects; (4) speed of about 17 times *L. niger*'s 3 cm/s
  (a check on tick length and spatial hash cell size); (5) colony reproduction by budding in
  the genus (`lenoir1988`, *C. cursor*).
- *MVP minimum.* Arid map with a sun-driven surface temperature curve, solo foragers with home
  vector, heat-killed prey spawning with temperature, worker death above CTmax, single queen.
- *Biome.* Arid salt pan or semi-desert (new). *Difficulty:* medium-hard (few, valuable
  foragers; timing). *Cost:* M.

**5. *Atta* — the fungus farmers.**
- *Player experience.* Ants cannot eat what they carry. Leaves feed a fungus garden, the
  fungus feeds the larvae (`mehdiabadi2010`); the garden is damaged above 30 °C
  (`kadochova2014`). The player runs a farm with four or more size castes (cutters about
  2.2 mm head width, tiny gardeners, soldiers; `gordon2016`, `mehdiabadi2010`) and a separate
  waste caste that keeps the garden healthy (`mehdiabadi2010`).
- *Blue Ocean value.* Empires of the Undergrowth has *Atta* as a unit roster; whether its
  fungus is farmed could not be confirmed. No game models the extra trophic step with its
  conversion losses, which is a direct expression of the "one energy currency" pillar.
- *New sim features.* (1) leaf as a non-edible food type; (2) fungus garden as a living stock
  in a chamber converting leaf to larval food with an efficiency and a temperature and
  humidity window; (3) continuous worker size with task by size (more than two classes);
  (4) waste chambers and waste workers (spec §4 midden, extended); (5) aggregate rendering
  for colonies of millions (spec scaling); (6) claustral founding with a fungus pellet.
- *MVP minimum.* One garden chamber, leaf piles on plants, three size classes (gardener,
  cutter, soldier), garden output = leaf input × efficiency (`des`), garden damage above
  30 °C, a waste task that lowers garden disease.
- *Biome.* Neotropical rainforest (new). *Difficulty:* hard. *Cost:* L.

**6. *Eciton burchellii* — the nomads.**
- *Player experience.* No nest to dig. The colony is a living bivouac. For about 14 days it
  raids once a day and moves every night while larvae grow; for about 20 days it sits still
  while pupae mature and the queen lays thousands of eggs (`dejean2025`). Raids of up to
  200,000 foragers sweep a swarm front over 5 m wide (`couzin2003`, `dejean2025`). The player
  steers a cycle driven by brood, not a base.
- *Blue Ocean value.* Army ants appear only as enemies (Empires of the Undergrowth). Lane
  formation in army-ant traffic (`couzin2003`) is a pheromone-field phenomenon Formicarium's
  trail system can reproduce, not script.
- *New sim features.* (1) a colony with no excavated nest: bivouac as a cluster of worker
  entities with core temperature (`kadochova2014`: 27.5–29.5 °C); (2) synchronised brood
  batches that drive a two-phase cycle; (3) swarm raids on other colonies and arthropod
  populations as the only protein source; (4) colony fission instead of a nuptial flight;
  (5) heat limit on raid paths (43 °C, `meisel2006`).
- *MVP minimum.* Bivouac entity, phase timer coupled to the oldest brood batch, one raid a day
  in a direction 123° from the last during the statary phase (`dejean2025`), prey populations
  in the rainforest map, fission when the colony passes a threshold.
- *Biome.* Neotropical rainforest. *Difficulty:* hard. *Cost:* L.

### 4.3 Release order

**MVP (alongside *L. niger*): *Linepithema humile* and *Messor structor*.** Both live in the
existing garden, both reuse ADR-008 almost entirely (individual workers, thresholds, trails,
trophallaxis, two nutrients), and their new features are shared groundwork for later species:
polygyny and polydomy (species 2, later *Myrmica rubra*, *F. polyctena*, *L. neglectus*) and
size castes plus a third food type (species 3, later *Atta*, *Camponotus*). Together with
*L. niger* they give three clearly different economies (aphid sugar, supercolony sprawl,
seed reserves) on one map.

**Then:** 1.1 *Cataglyphis* with the M3 temperature work and the arid biome; 1.2 *Atta* with
the rainforest biome and continuous castes; 1.3 *Eciton* on the rainforest map, once the
nest model allows a colony without an excavated nest.

**Next candidates after six:** *Myrmecocystus mimicus* (repletes, tournaments, raids on weak
neighbours; arid biome reused), *Pogonomyrmex barbatus* (data donor now, playable on the arid
map; its patroller-triggered foraging, `gordon2025`, is the closest real match to the
response-threshold model and worth an in-game "experiment"), *Formica sanguinea* (facultative
slave raider, garden), *Oecophylla* (needs tree canopy 3D structure).

### 4.4 Species that should not be playable (or not yet)

| Species | Why not playable | Better role |
| --- | --- | --- |
| *Polyergus rufescens* | Obligate social parasite: does not forage ("n.f." in `seifert2017`), lives on 15,000 slaves per 1,500 own workers; cannot found or feed a colony alone | AI threat (spec §7) |
| *Lasius fuliginosus* | Founds only inside a host colony of a parasitic *Lasius* (`bwars2026c`) | AI rival in the old tree |
| *Solenopsis fugax* | Lives by stealing brood from larger ants through tiny tunnels (`bwars2026i`); the game would be about someone else's nest | AI parasite |
| *Formica sanguinea* | Playable later, but raids need a host species population (*Serviformica*) in the map first | 1.2+ |
| *Solenopsis invicta*, *Paraponera clavata* | Biologically fine but red ocean: headline species of Empires of the Undergrowth and Antopolis | AI fauna (*Paraponera* in the rainforest) |
| *Monomorium pharaonis* | Indoor-only in temperate countries (`wetterer2010`); needs the house biome | AI rival indoors (spec §7) |
| *Myrmecia* | Needs an Australian biome outside the three proposed | later |

## 5. Parameter tables (recommended species)

Same columns as `m1-colony-numbers.md` (`verify` = goes to the myrmecologist list). Values are
real-world; time compression follows ADR-001 as for *L. niger*. Rows marked `des` are needed by
the game but have no published value; the note gives the reasoning.

### 5.1 *Lasius niger* (additions and corrections to `m1-colony-numbers.md`)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerFreshMassMg` | 1.54 | 1.0–1.8 | mg | seifert2017 | sp | yes | Nest-population mean incl. callows and repletes-to-be; replaces the 1.0 mg design value (F1). Foragers are lighter than nest workers in *Formica* (72 %, Otto 1960 cited in `seifert2017`). |
| `workerHeadSizeUm` | 977 | — | µm | seifert2017 | sp | no | Mean of head length and width (CS). |
| `workerLifespanMeanRealDays` | 434 | 309–434 | real days | kramer2016 | sp | yes | Lab, 22 °C, no hibernation; workers from younger colonies live longer. |
| `workerLifespanMaxRealDays` | 1129 | 1094–1129 | real days | kramer2016 | sp | no | |
| `queenLifespanMaxRealYears` | 28 | — | real years | kramer2016, anage2017 | sp | no | Lab record. |
| `matureColonyWorkersCount` | 5000 | several hundred – 10,000 | workers | seifert2017, bwars2026a | sp | yes | Mean nest population; BWARS upper value 10,000. |
| `cooperativeForagingFromWorkersCount` | 75 | — | workers | kramer2016 (citing Mailleux et al. 2003) | sp | yes | Colonies switch to cooperative foraging at this size. |
| `dietShareTrophobiosisFraction` | 0.56 | — | fraction | seifert2017 | sp | yes | Seifert's diet shares: zoophagy 0.34, nectar 0.05, honeydew 0.56, plant parts 0.05 (expert estimate). |

### 5.2 *Linepithema humile*

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerBodyLengthMm` | 2.4 | 2.2–2.6 | mm | carroll2021 | sp | no | Monomorphic, no sting. |
| `workerFreshMassMg` | 0.4 | 0.2–0.6 | mg | — | des | yes | Not found. Scaled from *L. niger* 1.54 mg at 4 mm by length³: 1.54 × (2.4/4)³ ≈ 0.33; rounded up for a stockier body. |
| `queensPerColonyCount` | 5 | 2–100s | queens per nest | carroll2021 | sp | yes | "Many queens"; the per-nest count is a design value for the MVP. |
| `nuptialFlightFlag` | false | — | flag | carroll2021 | sp | no | Mating in the nest. |
| `buddingFlag` | true | — | flag | carroll2021, gisd2026a | sp | no | Nest fragments, also carried by vehicles. |
| `buddingFromWorkersCount` | 2000 | 500–5000 | workers per nest | — | des | yes | Threshold for the MVP; no census found. |
| `intraspecificAggressionFlag` | false | — | flag | carroll2021, giraud2002 | sp | no | Within a supercolony; high aggression between supercolonies (`giraud2002`). |
| `queenReplacementRealYears` | 1 | — | real years | gisd2026a | sp | yes | Workers may kill a queen after one year and replace her. |
| `eggDurationRealDays` | 15 | 15–58 | real days | abril2010 | sp | no | Under 15 days at 30 °C, 58 days at 18 °C. |
| `pupaDurationRealDays` | 8 | 8–25 | real days | abril2010 | sp | no | About 8 days at 30 °C, about 25 at 21 °C. |
| `larvaDurationRealDays` | 20 | 12–40 | real days | — | des | yes | Not in the abstract read; abril2010 full text has it, to transcribe. |
| `broodSurvivalMaxFraction` | 0.16 | — | fraction egg to adult | abril2010 | sp | yes | Best case at 26 °C. |
| `broodLethalAboveC` | 32 | — | °C | abril2010 | sp | no | No egg survives at 32 °C. |
| `foragingOptimumMaxC` | 34 | 30–34 | °C | abril2010, gisd2026a | sp | no | |
| `foragingStopC` | 42 | 40–44 | °C | gisd2026a | sp | no | |
| `maleLifespanRealDays` | 8.5 | 8.5–14.1 | real days | carroll2021 | sp | no | Longer if they fly. |
| `workerLifespanRealDays` | 300 | 100–365 | real days | — | des | yes | Not found. |
| `queenLifespanRealYears` | 1 | 0.5–3 | real years | — | des | yes | Not found; capped by worker replacement after about a year (`gisd2026a`). |
| `dietSugarShareFraction` | 0.7 | 0.5–0.9 | fraction of intake | gisd2026a | des | yes | "Prefers sugar"; the share is a design value. |

### 5.3 *Messor structor* (s. str., Central European populations)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerSizeClassCount` | 2 | 2–3 | classes | steiner2018 | sp | yes | Redescription mentions minor, medium and major workers. MVP: minor and major. |
| `workerBodyLengthMinorMm` | 4 | 3–6 | mm | — | des | yes | Not found in an opened source (Wikipedia's 4–10 mm cites a blog). |
| `workerBodyLengthMajorMm` | 9 | 7–10 | mm | — | des | yes | As above. |
| `majorShareFraction` | 0.15 | 0.05–0.3 | fraction of workers | — | des | yes | Not found. |
| `queensPerColonyCount` | 3 | 1–10s | queens | schlicksteiner2006 (reporting schlicksteiner2005) | sp | yes | Polygynous, unicolonial at Retz (Lower Austria); German *Messor* (= *M. ibericus*, `steiner2018`) are multicolonial. Count is a design value. |
| `nuptialFlightFlag` | false | — | flag | schlicksteiner2006, steiner2018 | sp | yes | No swarming at Retz; mating in spring after hibernation (abstract of schlicksteiner2005, not opened). |
| `matureColonyWorkersCount` | 5000 | 1000–20000 | workers | — | des | yes | Not found for Central Europe. Order of magnitude of *L. niger* and *P. barbatus* (10,000 at maturity, `gordon2025`). |
| `seedOpenMaxWidthMm` | 1.0 | — | mm | tschinkel2016 | cong | yes | *Pogonomyrmex badius* (other genus, same seed habit) opens seeds up to about 1 mm wide; larger seeds wait to germinate. |
| `majorSeedOpenSpeedupRatio` | 1.5 | 1.2–2.0 | × minor rate | tschinkel2016 | des | yes | Majors increase the number of small and medium seeds processed (significant), but the ratio is a design value. |
| `storeGerminationFlag` | true | — | flag | tschinkel2016 | cong | yes | Seeds germinate in store; ants remove them and feed them to larvae. |
| `seedStoreMaxMassMg` | 500000 | — | mg | tschinkel2016 | cong | yes | *P. badius* stores may exceed half a kilogram and 300,000 seeds; a ceiling, not a target. |
| `dietSeedShareFraction` | 0.8 | 0.6–0.95 | fraction | — | des | yes | Granivore; some insect prey. |
| `habitatTmaxClassC` | — | — | — | — | — | — | *M. structor* was not in Seifert's German plots; use a warm dry patch (*Tetramorium*, *Solenopsis fugax* level, TMAX about 28 °C in `seifert2017`) as the design reference. |

### 5.4 *Cataglyphis fortis* (with *C. bicolor*, *C. bombycina*, *C. cursor* data)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerCruiseSpeedCmS` | 50 | — | cm/s | ronacher2008 | sp | no | About 17 × the *L. niger* game speed. |
| `workerMaxSpeedCmS` | 85.5 | — | cm/s | pfeffer2019, uniulm2019 | cong | no | *C. bombycina* on 60 °C sand; 5.7 cm/s at 10 °C (uniulm2019). |
| `workerBodyLengthMm` | 8 | 6–12 | mm | derived | des | yes | 85.5 cm/s ÷ 108 body lengths/s ≈ 7.9 mm (*C. bombycina*); not measured for *C. fortis*. |
| `criticalThermalMaxC` | 55 | 53.6–55.1 | °C | gehring1995 | cong | no | *C. bicolor* 55.1, *C. bombycina* 53.6. |
| `foragingBodyTempMinC` | 50 | — | °C | gehring1995 | cong | yes | Workers forage at body temperatures above 50 °C. |
| `usesTrailPheromoneFlag` | false | — | flag | ronacher2008 | sp | no | |
| `pathIntegrationFlag` | true | — | flag | ronacher2008, wittlinger2006 | sp | no | Sky compass plus stride counting. |
| `homeVectorDistanceErrorFraction` | 0.1 | 0.05–0.2 | fraction short per trip | sommer2004 | des | yes | Long distances are underestimated (`sommer2004`); the size is a design value. |
| `foragingRangeM` | 100 | 20–300 | m | ronacher2008 | sp | yes | "Some hundred metres"; game map scale decides. |
| `matureColonyWorkersCount` | 1000 | 34–2600 | workers | lenoir1988 | cong | yes | *C. cursor* mean 675 (34–1,590); *C. bicolor* about 2,600 (secondary). |
| `queensPerColonyCount` | 1 | — | queens | lenoir1988 | cong | yes | *C. cursor*: one queen per nest in more than 150 nests. |
| `buddingFlag` | true | — | flag | lenoir1988 | cong | yes | No independent founding in *C. cursor*; *C. fortis* founding not found. |
| `foragerHazardPerRealDay` | 0.15 | 0.1–0.2 | per real day | — | des | yes | Desert-ant foragers live days to weeks once they start foraging (`schmidhempel1984`, to verify, not opened); 0.15 per day gives a mean foraging life of about 7 days. |
| `dietCarrionShareFraction` | 0.9 | 0.7–1.0 | fraction | ronacher2008 | des | yes | Mainly insects killed by heat; share is a design value. |
| `broodDurationsRealDays` | — | — | — | — | — | yes | Not found. Use *L. niger* values scaled to the arid nest temperature until found. |

### 5.5 *Atta cephalotes* / *A. sexdens*

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `matureColonyWorkersCount` | 3000000 | 1e6–8e6 | workers | mehdiabadi2010, li2020 | cong | yes | Game needs aggregate rendering at this scale. |
| `workerFreshMassMinMg` | 0.5 | <1 | mg | puffel2023 | cong | yes | "Under 1 mg"; 0.5 is a design value. |
| `workerFreshMassMaxMg` | 100 | >100 | mg | puffel2023 | cong | yes | Soldiers. |
| `cutterHeadWidthMm` | 2.2 | 1.1–3.1 | mm | gordon2016 (Wilson 1980) | sp | no | *A. sexdens*. Smaller and larger ants cut more slowly per unit mass. |
| `workerTaskCount` | 50 | — | tasks | mehdiabadi2010 (Oster & Wilson 1978) | cong | no | Game uses 4–5 task groups by size. |
| `workerSizeClassCount` | 4 | 3–5 | classes | mehdiabadi2010 | des | yes | Continuous in nature; 4 game classes: gardener/nurse, cutter, carrier, soldier. |
| `queenFreshMassMg` | 600 | 400–800 | mg | mehdiabadi2010 | cong | no | |
| `queenMatingsSpermCount` | 100000000 | >1e8 | sperm stored | mehdiabadi2010 | cong | no | |
| `foundingClaustralFlag` | true | — | flag | mehdiabadi2010 | cong | no | *Acromyrmex* semi-claustral. |
| `foundingToFirstWorkerRealDays` | 50 | 40–60 | real days | mehdiabadi2010 | cong | no | |
| `eggToAdultRealDays` | 50 | 40–60 | real days | mehdiabadi2010 | gen | yes | Attines generally. |
| `nestChamberCount` | 1000 | 100s–1000+ | chambers | mehdiabadi2010 | cong | no | Each with a cabbage-sized garden. |
| `fungusDamageAboveC` | 30 | — | °C | kadochova2014 | cong | yes | Garden wants 25–30 °C and high humidity (`kadochova2014`). |
| `leafToFungusEfficiencyFraction` | 0.1 | 0.05–0.3 | fraction | — | des | yes | Not found. One extra trophic step; a plant-to-consumer step of about 10 % is the textbook order of magnitude. |
| `leafAreaPerForagerPerRealYearCm2` | 30 | — | cm² per forager per year | puffel2023 | cong | yes | Derived: about 3,000 m² per year for about 1 million foragers = 30 cm² each. |
| `foragerLifeRealDays` | 120 | — | real days | puffel2023 | cong | yes | "Forage for about 4 months", then waste work. |
| `wasteCasteFlag` | true | — | flag | mehdiabadi2010 | cong | no | Separate subcastes for garden waste and dump work (Hart & Ratnieks 2002, cited). |
| `queenLifespanRealYears` | 15 | 10–20 | real years | — | des | yes | Not found (Keller 1998 paywalled). |

### 5.6 *Eciton burchellii*

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `nomadicPhaseRealDays` | 14.3 | 12–17 | real days | dejean2025 | sp | no | Raids daily, moves nightly, larvae growing. |
| `stataryPhaseRealDays` | 20.4 | 19–22 | real days | dejean2025 | sp | no | Pupae, queen lays a batch of thousands of eggs. |
| `raidsPerDayCount` | 1 | — | raids | dejean2025 | sp | no | |
| `stataryRaidAngleDeg` | 123 | — | ° | dejean2025 | sp | no | Between successive raids from one bivouac. |
| `swarmFrontWidthM` | 5 | >5 | m | dejean2025 | sp | no | |
| `raidForagersCount` | 200000 | — | workers | couzin2003 | sp | yes | Upper value. |
| `preyItemsPerHourCount` | 3000 | >3000 | items per hour | couzin2003 | sp | no | |
| `colonyWorkersCount` | 400000 | 100000–600000 | workers | — | des | yes | The only figure seen is Schneirla 1971 quoted by Wikipedia (not opened); kept as a design value until checked. |
| `workerSizeClassCount` | 4 | — | classes | jaffe2007 | sp | no | Head widths below 1.16 mm to above 2.63 mm. |
| `workerHeadWidthMinorMaxMm` | 1.16 | — | mm | jaffe2007 | sp | no | |
| `workerHeadWidthMajorMinMm` | 2.63 | — | mm | jaffe2007 | sp | no | |
| `queenMatingsCount` | 16.7 | 13–25 | males | jaffe2007 | sp | no | |
| `colonyFissionFlag` | true | — | flag | dejean2025 | sp | no | No nuptial flight of queens. |
| `bivouacCoreTempC` | 28.5 | 27.5–29.5 | °C | kadochova2014 (citing Franks 1989) | sp | no | |
| `raidAbandonSurfaceTempC` | 43 | 43–45.5 | °C | meisel2006 | sp | no | Tolerates 45.5 °C with prey present. |
| `lethalTimeAt43CMin` | 18.5 | — | min | meisel2006 | sp | no | |
| `stingPainSchmidtScale` | 1.5 | — | index | schmidt2019 | sp | no | Field guide only. |
| `broodBatchEggsCount` | 100000 | 50000–300000 | eggs per statary phase | — | des | yes | "Thousands of eggs" (`dejean2025`); batch size not found. |
| `workerLifespanRealDays` | 120 | 60–365 | real days | — | des | yes | Not found. |

## 6. Field-guide texts (EN and SK)

Plain language, two to three sentences, source keys in brackets for the data file. Slovak
names: see section 7 for confidence; unsure names are shown in the game with the Latin name.

**Lasius niger — black garden ant / mravec čierny (unsure)**

- EN: A small brown-black ant of sunny gardens and pavements. One queen founds the colony alone
  and can live for decades: the laboratory record is 28 years, while her workers live about a
  year on average (`kramer2016`, `anage2017`). The colony keeps aphids for their honeydew and
  calls nestmates to good food along scent trails (`bwars2026a`).
- SK: Malý hnedočierny mravec slnečných záhrad a chodníkov. Jedna kráľovná zakladá kolóniu
  sama a môže žiť desaťročia: v laboratóriu sa dožila 28 rokov, kým jej robotnice žijú v
  priemere asi rok (`kramer2016`, `anage2017`). Kolónia chová vošky pre ich medovicu a k dobrej
  potrave privoláva ďalšie robotnice po pachových stopách (`bwars2026a`).

**Linepithema humile — Argentine ant / mravec argentínsky (unsure)**

- EN: A tiny, stingless ant from South America that now lives on six continents
  (`carroll2021`, `gisd2026a`). Its queens mate inside the nest and leave on foot with
  workers to start new nests, so neighbouring nests stay one friendly family; in southern
  Europe one such supercolony stretches 6,000 km from Italy to the Atlantic coast of Spain
  (`giraud2002`).
- SK: Drobný mravec bez žihadla z Južnej Ameriky, ktorý dnes žije na šiestich kontinentoch
  (`carroll2021`, `gisd2026a`). Kráľovné sa pária priamo v hniezde a s robotnicami odchádzajú
  pešo zakladať nové hniezda, takže susedné hniezda zostávajú jednou zmierlivou rodinou; v
  južnej Európe sa jedna taká superkolónia tiahne 6 000 km od Talianska po atlantické pobrežie
  Španielska (`giraud2002`).

**Messor structor — harvester ant / mravec zrnojed (unsure)**

- EN: A seed-eating ant of warm, dry grassland at the northern edge of its range in Central
  Europe, with workers from small minors to big-headed majors (`steiner2018`). Harvester ants
  keep seeds in underground stores and open them with their jaws; in an American harvester ant
  the majors speed up this work (`tschinkel2016`). In Lower Austria the colonies have many
  queens and mix freely with neighbouring nests (`schlicksteiner2006`).
- SK: Mravec živiaci sa semenami, ktorý žije na teplých suchých trávnikoch na severnom okraji
  svojho areálu v strednej Európe; má malé aj veľkohlavé robotnice (`steiner2018`). Mravce
  zrnojedy ukladajú semená do podzemných zásob a otvárajú ich čeľusťami; u jedného amerického
  druhu túto prácu urýchľujú veľké robotnice (`tschinkel2016`). V Dolnom Rakúsku majú kolónie
  veľa kráľovien a voľne sa miešajú so susednými hniezdami (`schlicksteiner2006`).

**Cataglyphis fortis — Saharan desert ant / púštny mravec (descriptive, no established name)**

- EN: A desert ant of North African salt pans that runs at about half a metre per second and
  forages in heat that kills most insects; it feeds on those heat victims (`ronacher2008`,
  `gehring1995`). It lays no scent trails: each forager counts its steps and reads the sky to
  walk straight home (`wittlinger2006`, `ronacher2008`).
- SK: Púštny mravec zo solísk severnej Afriky, ktorý beží rýchlosťou asi pol metra za sekundu
  a zháňa potravu v horúčave, ktorá zabíja väčšinu hmyzu; živí sa práve jej obeťami
  (`ronacher2008`, `gehring1995`). Nekladie pachové stopy: každá robotnica počíta kroky a
  podľa oblohy sa vracia rovno domov (`wittlinger2006`, `ronacher2008`).

**Atta — leafcutter ants / listorezné mravce (unsure)**

- EN: Leafcutter ants do not eat the leaves they carry: they feed them to a fungus garden, and
  the fungus feeds their larvae (`mehdiabadi2010`). A mature colony can hold millions of
  workers of very different sizes, from tiny gardeners to big soldiers, and keeps a separate
  team of workers just for waste (`mehdiabadi2010`, `li2020`).
- SK: Listorezné mravce listy, ktoré nosia, nejedia: kŕmia nimi hubovú záhradu a huba potom
  živí ich larvy (`mehdiabadi2010`). Dospelá kolónia môže mať milióny robotníc veľmi rôznej
  veľkosti, od drobných záhradníčok po veľké vojačky, a osobitnú skupinu robotníc len na
  odpad (`mehdiabadi2010`, `li2020`).

**Eciton burchellii — army ant / kočovný mravec (descriptive, no established name)**

- EN: An army ant of Central and South American rainforest that builds no nest: the workers
  hang together as a living camp around the queen and brood (`dejean2025`). For about two
  weeks the colony raids every day and moves every night, then it rests for about three weeks
  while the pupae mature and the queen lays thousands of eggs (`dejean2025`).
- SK: Kočovný mravec z dažďových pralesov Strednej a Južnej Ameriky, ktorý si nestavia
  hniezdo: robotnice sa zavesia do seba a vytvoria živý tábor okolo kráľovnej a plodu
  (`dejean2025`). Asi dva týždne kolónia každý deň loví a každú noc sa sťahuje, potom asi tri
  týždne odpočíva, kým dozrievajú kukly a kráľovná kladie tisíce vajíčok (`dejean2025`).

## 7. Slovak names

No authoritative Slovak list of ant names was reachable online. The standard work, Ferianc, O.
(1975) *Slovenské mená hmyzu* (Veda), is cited by Slovak Wikipedia but was not opened. BioLib,
which lists Slovak names, blocked automated access. Confidence: **high** = Slovak source that
cites Ferianc or a legal text; **medium** = Slovak encyclopaedia without that backing;
**low** = weak Slovak source or Czech analogy; **proposal** = descriptive name made up for the
game, to be checked by a Slovak entomologist.

| Species | Slovak name | Confidence | Basis |
| --- | --- | --- | --- |
| *Formica rufa* | mravec hôrny, also mravec lesný | high | `skwiki2026a` (Ferianc 1975, Jasič 1984) |
| *Liometopum microcephalum* | mravec lužný | high | `slovlex2021` |
| *Camponotus herculeanus* | mravec horský, mravec obrovský | medium | `skwiki2026b` (article warns names are unclear) |
| *Camponotus ligniperda* | mravec drevokaz, mravec veľký | medium | `skwiki2026b` |
| *Monomorium pharaonis* | mravec faraónsky | medium | sk.wikipedia "Mravcovité" (link without article) |
| *Lasius niger* | mravec čierny (owner's suggestion); mravec obyčajný | low | No Slovak source found for "čierny"; "obyčajný" in `fotonet2026` (user atlas). Czech: mravenec obecný (seen in search results only) |
| *Lasius flavus* | mravec žltý | low | Czech analogy "mravenec žlutý"; no Slovak source opened |
| *Messor structor* | mravec zrnojed | low | sk.wikipedia article on a Czech reserve ("zrnojeda (*Messor structor*)"); Czech "mravenec zrnojed" |
| *Atta* | listorezné mravce | low | sk.wikipedia "Atta" (genus "rod listorezných mravcov", no references). "mravec lístkorez" not found anywhere |
| *Linepithema humile* | mravec argentínsky | proposal | Not found |
| *Cataglyphis* | púštny mravec | proposal | Not found |
| *Eciton burchellii* | kočovný mravec | proposal | Not found |
| *Myrmica rubra*, *Tetramorium caespitum*, *Formica fusca*, *F. sanguinea*, *Lasius fuliginosus*, *Solenopsis fugax*, *Polyergus rufescens* | not found | — | Searches on Slovak sites gave no name; Slovak names exist in Ferianc 1975 and should be taken from there |
| *Solenopsis invicta* | mravec ohnivý | proposal | Only in an unopened pest-control page snippet |

## 8. Open questions and myrmecologist checklist

### 8.1 Open questions for the owner and the architect

1. **Polygyny in ADR-008.** The M1 model has one queen per colony. *Linepithema* and (Retz
   life history) *Messor* need several. Does the queen become a list per colony, and is laying
   per queen or pooled? Decide before the MVP species lane.
2. **Polydomy and colony identity.** A supercolony is many nests with one identity. Is a
   "colony" in the sim a set of nests sharing an identity vector (spec §4), and do surface
   trails between own nests carry trophallaxis?
3. **Third food type.** Seeds (*Messor*) and leaves (*Atta*) are neither sugar nor prey. Add a
   generic "solid store item" with conversion rules, or species-specific types?
4. **Speed and tick.** *Cataglyphis* at 50 cm/s is about 17 × the *L. niger* game speed; check
   the tick length and spatial-hash cell size before promising it.
5. **Colonies without an excavated nest.** *Eciton* needs a nest model where the nest is a
   cluster of worker entities that moves. Is that one more colony model switch (ADR-008 §b.7)?
6. **Scale.** *Atta* (millions) and *Eciton* (hundreds of thousands) exceed the per-ant
   budget; they need the aggregate path the spec plans for distant areas, applied inside the
   player's own colony.
7. **Biomes.** Confirm the three-biome plan (temperate garden with warm variant, arid,
   Neotropical rainforest) and that species picks gate the biome, not the reverse.
8. ***Messor* life history.** Play the Retz form (polygynous, unicolonial, no flight) or the
   German *M. ibericus* form (multicolonial, swarming)? The first fits the supercolony work;
   the second fits the existing nuptial-flight win condition (spec §5).

### 8.2 Items a myrmecologist should verify

- [ ] *L. niger* nest-population mean fresh mass 1.54 mg (`seifert2017`) as the game's worker
      mass, and lab worker lifespan 309–434 days at 22 °C (`kramer2016`) as the default.
- [ ] *L. niger* brood durations at 25 °C (Kipyatkov & Lopatina series; not opened, still the
      main gap from `m1-colony-numbers.md`).
- [ ] *Linepithema humile*: larval duration (in `abril2010` full text), worker and queen
      lifespans (not found), realistic queens per nest and budding threshold (design values).
- [ ] *Messor structor* s. str.: worker length range and major share; mature colony size in
      Central Europe; whether Slovak populations are polygynous and unicolonial like Retz;
      seed-opening role of majors in *Messor* (only *Pogonomyrmex badius* data,
      `tschinkel2016`); confirm *M. structor* s. str. (not *M. muticus*) is the Slovak
      species.
- [ ] *Cataglyphis fortis*: worker length (derived only), colony size and founding mode
      (congener data), forager mortality (Schmid-Hempel 1984 not opened), brood times.
- [ ] *Atta*: queen lifespan (Keller 1998 table), leaf-to-fungus conversion efficiency
      (design 10 %), fungus temperature window, a defensible 4-class size split.
- [ ] *Eciton burchellii*: total colony size (Schneirla 1971 only through Wikipedia), egg
      batch size per statary phase, worker lifespan.
- [ ] Seifert's diet shares (`seifert2017` Table 8) are partly expert opinion by his own
      account; confirm they may be used as default foraging preferences.
- [ ] *Tetramorium*: which species of the complex occur in Slovak gardens (*T. caespitum*,
      *T. impurum*, *T. immigrans*?) before the spec's "pavement ant" rival is named.
- [ ] Slovak names: check every row of section 7 against Ferianc (1975) or a current Slovak
      checklist (Werner & Wiezik 2009 is a lead for species presence, not names).
- [ ] Field-guide sentences in section 6, both languages, for factual accuracy and register.

## 9. Sources

### 9.1 Biology sources

All biology source keys used above are in `docs/design/bibliography.md`, appended by this lane
under "Species research (2026-11-28)" with URL, access date and how the source was opened
(full text, abstract, or fact page). Secondary citations (a paper known only because an opened
source cites it, e.g. Schneirla 1971, Keller & Passera 1990, Wagner et al. 2017) are named in
the text as such and have no key of their own unless already in the bibliography.

Sources consulted but not used for any value: English Wikipedia articles on *Messor structor*,
*Camponotus ligniperda* and the six group-B species (leads to primary sources only).

### 9.2 Game survey sources (accessed 2026-11-28)

| key | page | used for |
| --- | --- | --- |
| `wpsimant2026` | https://en.wikipedia.org/wiki/SimAnt | Year, Maxis, platforms, black vs red ants, trails and rain, regurgitated food, digging, basis in *The Ants* |
| `lpsimant2026` | https://lparchive.org/SimAnt/Update%2002 | Caste and behaviour sliders, trails |
| `wpeotu2026` | https://en.wikipedia.org/wiki/Empires_of_the_Undergrowth | Dates, developer, species list (section tagged unsourced), narration |
| `steameotu2026` | https://store.steampowered.com/app/463530/Empires_of_the_Undergrowth/ | Digging, chambers, food types, pheromone groups as orders, egg tending, castes |
| `wpeota2026` | https://en.wikipedia.org/wiki/Empire_of_the_Ants_(2024_video_game) | Date, developer, RTS and adventure, unnamed ants |
| `appstorepa2026` | https://apps.apple.com/app/id1532712160 | Pocket Ants: developer, currencies, PvP, clans |
| `pgpa2026` | https://www.pocketgamer.com/pocket-ants-colony-simulator/pocket-ants-colony-simulator-is-a-strategy-game-for-android-that-lets-you-grow-a | Pocket Ants release, PvP |
| `pguk2026` | https://www.pocketgamer.com/the-ants-underground-kingdom/ | The Ants: Underground Kingdom developer and platforms |
| `allclash2026` | https://www.allclash.com/best-special-ants-in-ants-underground-kingdom/ | "Special ants" names and PvP focus (fan page, weak) |
| `gameinformer2016` | https://www.gameinformer.com/b/news/archive/2016/02/01/indie-dev-cancels-game-after-alleging-business-partners-embezzled%3B-questions-abound.aspx | Ant Simulator (Tereshinski) cancelled |
| `steamtag2026` | https://store.steampowered.com/app/5329910/ | The Ant Game: avatar ant, self-chosen jobs, reinforcing trails, digging, seasons, genome buffs |
| `steamantopolis2026` | https://store.steampowered.com/app/4916990/ | Antopolis: wood, fire, bullet ants; minor and major; trails; aphids; larvae fed; satellite nests |
| `steamantsim2026` | https://store.steampowered.com/app/3762500 | Ant Simulator (2025): observe-only terrarium |
| `appstoreacs2026` | https://apps.apple.com/np/app/ant-colony-simulator/id6457994365 | Ant Colony Simulator (Cantalooza) |
| `steamaks2026` | https://store.steampowered.com/app/2827520/Ant_Keeping_Simulator/ | Ant Keeping Simulator: protein and carbohydrate, humidity |
| `steamantqueen2026` | https://store.steampowered.com/app/491090 | Ant Queen (2016) |
| `steammlc2026` | https://store.steampowered.com/app/1871030 | My Little Colony (2022) |

Blocked and not used: fandom wikis, ModDB, TVTropes and age-gated Steam pages. Details that
could not be confirmed are marked "?" in section 3.1.
