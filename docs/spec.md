# Formicarium — ant colony simulation game spec

Nov 28, 2026 · @max

Formicarium (working title) is a browser game where you guide one ant colony from a single founding queen to a regional power, in a garden ecosystem simulated ant by ant. Every mechanic is modelled on real ant biology: pheromone trails, castes, brood cycles, food webs, colony warfare and the humans who own the garden.

## 1. Vision and design pillars

The player should finish a session knowing more about real ants than when they started. The game is a living-ecosystem simulation first and a strategy game second: strategy emerges from biology, not from an abstract tech tree.

| Pillar | What it means in the game | What it rules out |
| --- | --- | --- |
| Emergence over scripting | Trails, traffic jams, raids and famines arise from thousands of simple agents following local rules | Scripted events, unit production queues, direct unit orders |
| Biological fidelity | Every number (brood time, lifespan, carrying capacity, trail decay) starts from a published value for the species, then is time-compressed by one global factor | Fantasy castes, upgrades with no biological basis, ants that never starve |
| One energy currency | Everything runs on calories and protein that flow sun → plant → herbivore → ant → predator; nothing is spawned from nothing | Abstract gold or mana, infinite resource nodes |
| Two scales, one world | Zoom continuously from a single ant carrying a seed to the whole garden with five colonies | Separate battle screens, loading between nest and surface |
| The colony is the character | The player is the colony's collective will; individual ants are cheap and die constantly | Hero units, named ants with stats |

**Target platform:** desktop browsers first (Chrome, Firefox, Safari, Edge; WebGL2), tablets second. No install, no plugin. A session is 20–60 minutes; a full colony life is 8–15 hours of play across saves.

**Reference points:** SimAnt (1991) for scope, Empires of the Undergrowth for nest building, Dwarf Fortress and RimWorld for emergent simulation, OpenTTD for readable systems at scale. None of them models the full energy chain and pheromone chemistry together; that combination is the differentiator.

**Non-goals for version 1:** 3D rendering, story campaign with cutscenes, mobile phones, player-versus-player multiplayer (designed for, shipped later).

## 2. Player role and core loop

The player never selects or orders an individual ant. Real colonies have no commander, so the player acts through the same channels a colony uses: chemistry, architecture and investment.

**The three levers**

| Lever | Player action | What the sim does with it |
| --- | --- | --- |
| Pheromone brush | Paint a marker on the map: *recruit here*, *avoid*, *dig here*, *alarm*, *rally* | Deposits real pheromone into the field; ants respond by their own rules. The marker evaporates, so it must be reinforced by ants or repainted |
| Colony policy | Sliders for caste ratio of new brood (minor / major / reproductive), task bias (forage / nurse / dig / guard), and risk tolerance | Shifts response thresholds of every worker; change takes a brood cycle to show, as in real colonies |
| Blueprint | Mark tunnels and chamber types to excavate | Creates dig sites that emit dig pheromone; workers remove soil grain by grain and dump it on the mound |

**Core loop (2–10 minutes each turn of it)**

1. Scout: explorers random-walk outward and find food, threats or new terrain.
2. Recruit: a successful scout lays a trail home; the player can amplify or suppress it.
3. Harvest: traffic builds on the trail, food flows to the nest, stores rise.
4. Invest: the queen converts food into eggs; the player decides what the brood becomes and where to dig.
5. Respond: the source depletes, a rival colony finds the same trail, rain washes pheromone away, or a lawnmower passes. Back to scouting.

**Long loop (hours):** founding → ergonomic growth → territory conflict → reproductive phase (nuptial flight) → daughter colonies or collapse.

**Possession mode (optional):** the player can ride one ant in first person at any time to scout or fight by hand. It is a camera and a small skill bonus, never required.

## 3. World

The world is one suburban plot in Central Europe, about 30 × 30 m, simulated as a grid of 1 cm cells in two linked layers. One ant body length (about 5 mm for *Lasius niger*) is half a cell, so several ants share a cell and lanes form naturally.

**Map layers**

| Layer | Contents | Representation |
| --- | --- | --- |
| Surface | Terrain type, vegetation, food items, objects, human structures, pheromone fields, temperature, moisture | 2D grid, 3,000 × 3,000 cells, loaded in 64 × 64 chunks |
| Underground | Soil type and hardness, tunnels, chambers, roots, stones, groundwater level, nest pheromones | Side-view cross-section per nest: 2D grid, 1 cm cells, up to 2 m deep. Surface entrances link the layers |
| Indoor | House floor plan: kitchen, pantry, wall voids, bathroom | Same surface grid, separate chunk set reached through cracks and door gaps |

Underground is a vertical cross-section (ant-farm view), not a full 3D volume. It keeps digging readable, costs a hundredth of the memory, and matches how people picture an ant nest.

**Biomes within the plot**

| Zone | Offers | Dangers |
| --- | --- | --- |
| Lawn | Seeds, small insects, easy digging | Lawnmower, trampling, birds, sprinkler floods |
| Flower and vegetable bed | Aphid herds on roses and beans, nectar, caterpillars | Ladybirds, pesticide spray, hoe |
| Paving and patio | Warm stones for brood chambers beneath, dropped human food | No cover, *Tetramorium* colonies, pressure washer |
| Compost heap | Dense prey (springtails, larvae), heat in winter | Centipedes, rove beetles, pitchfork turning |
| Old tree and deadwood | Honeydew from tree aphids, nesting wood | *Lasius fuliginosus* and *Camponotus* colonies, woodpecker |
| Pond edge | Drowned insects, constant moisture | Flooding, frogs, water striders |
| House | Sugar, grease, crumbs, stable temperature all winter | Humans, bait stations, vacuum cleaner |

**Time**

- One game day is 12 real minutes at 1× speed (time compression 120:1). Movement, foraging trips and pheromone decay run on this clock.
- Speeds: pause, 1×, 3×, 10×. The sim is deterministic at every speed.
- A year has 4 seasons of 7 game days each (28 days, 5.6 hours at 1×). Life-history durations (brood time, lifespan) are scaled by 28/365, so their ratios to each other and to the seasons stay real. Season length is a tuning value.

**Environment fields, each stored per cell and updated on a slow tick**

- **Temperature:** air temperature from a seasonal and daily curve, modified by sun or shade, stone, and depth. Ant speed and brood development follow a temperature curve (Q10 ≈ 2): nothing moves below 6 °C, optimum 24–30 °C, lethal above 45 °C on bare paving.
- **Moisture:** rain raises it, sun and drainage lower it. Dry soil collapses when dug, wet soil floods chambers. Brood needs 60–90 % humidity.
- **Light:** day and night. Most species forage by day; some switch to night foraging in a heatwave. Bird predation happens only in daylight.
- **Weather events:** rain (washes surface pheromone, drowns foragers, floods low chambers), heatwave, frost, wind (disperses alate flights), thunderstorm before nuptial flight day.

**Winter:** temperate species hibernate. The colony retreats to deep chambers, the queen stops laying, and stored fat carries workers through. The player fast-forwards winter with a summary of losses. A colony with house access can stay active, a real and powerful advantage.

## 4. Ant biology model

Every ant is an individual agent with an age, a body, a stomach and a job that changes over its life. The reference species for all default numbers is the black garden ant, *Lasius niger*; real-world values below are approximate and must be checked against the literature during the data pass.

**Life cycle**

| Stage | Real duration (approx., 25 °C) | Game duration at 1× | Needs | Notes |
| --- | --- | --- | --- | --- |
| Egg | 10–14 days | 10 min | Humidity, licking by nurses | Unfed eggs can be eaten in famine (real behaviour) |
| Larva | 14–21 days | 16 min | Protein, fed by nurses mouth to mouth | Nutrition here decides caste; larvae are the colony's only digesters of solid protein |
| Pupa | 14–21 days | 16 min | Warmth; nurses move pupae toward warm chambers | No feeding; fully vulnerable to raids |
| Worker | 1–2 years | 28–56 game days | Carbohydrates | Dies mostly outside the nest, not of age |
| Queen | 15–25 years | Whole game | Fed by workers | One per colony for *L. niger*; her death ends egg laying |
| Male | Weeks | 2–3 game days | Fed by workers | Exists only to fly and mate |

Development speed follows chamber temperature, so moving brood between warm and cool chambers is a real management decision.

**Castes** are species data, not global rules. *L. niger* has one worker caste with size variation; *Messor* and *Camponotus* have distinct majors; leafcutters would have four.

| Caste | Role | Cost to raise | How it is produced |
| --- | --- | --- | --- |
| Minor worker | All tasks, fast, cheap | 1 protein unit | Default larval diet |
| Major worker (species with majors) | Defence, cracking seeds, cutting large prey, blocking entrances | 3–5 protein units | Extra larval feeding; only once the colony exceeds a size threshold |
| Gyne (winged virgin queen) | Founds daughter colonies | 10–20 protein units | Heavy feeding of late-summer larvae in a large colony |
| Male | Mating | 2 protein units | Unfertilised eggs |
| Queen | Egg laying, colony-identity pheromone | Not buildable | Mated gyne after nuptial flight |

**Two-nutrient economy.** Carbohydrates (nectar, honeydew, sugar) fuel adult workers. Protein (insect prey, seeds) grows larvae. A colony with sugar but no protein keeps its workforce alive and raises nothing; one with protein but no sugar loses foragers to starvation mid-trail. Lipids are folded into carbohydrates in version 1.

**Bodies and stomachs**

- Each worker has a **crop** (social stomach) and a small **private reserve**. Foragers fill the crop and pass liquid food mouth to mouth (trophallaxis) to nestmates, who pass it on. Food and information spread through the colony as a real diffusion network, so a distant chamber can starve while the entrance is full.
- Some species keep **repletes**: workers that hang in a chamber as living storage tanks.
- Metabolism burns the private reserve by activity: resting 1, walking 3, carrying 5, fighting 8 units per tick. At zero, the ant slows and dies.

**Age-based jobs (temporal polyethism).** An ant's age sets its default task; local need can override it.

| Age band | Default tasks | Why real colonies do this |
| --- | --- | --- |
| Young (first 20 %) | Nursing brood, tending the queen | Safest work for the most valuable, longest-remaining lives |
| Middle (20–60 %) | Digging, food storage, waste and corpse removal, guarding entrances | Inside the nest but more exposed |
| Old (last 40 %) | Foraging, scouting, fighting | The most dangerous jobs go to ants with the least life left |

**Task allocation** uses the response-threshold model: every task emits a stimulus (hungry larvae emit hunger signal, a cave-in emits dig stimulus, alarm pheromone emits threat). Each ant has a personal threshold per task, shifted by age, caste and the player's policy sliders. An ant takes a task when stimulus exceeds its threshold. About 30–40 % of workers are idle at any time, as in real colonies; they are the reserve that makes mass recruitment possible.

**Death and hygiene.** Ants die of starvation, age, predation, combat, drowning, heat, cold and disease. Corpses release a death cue after a delay; undertakers carry them to a midden chamber or outside. Unremoved corpses and waste raise fungal infection risk in that chamber, which spreads by contact and is reduced by grooming. A neglected nest can collapse from an epidemic.

**Colony identity.** Every colony has a chemical signature (cuticular hydrocarbon profile), stored as a short vector. Ants compare signatures on contact: match means nestmate, mismatch means intruder. Signatures drift slowly, which allows the infiltration and slave-making mechanics in section 8.

## 5. Colony systems

**Founding.** The game opens on nuptial flight day. The player's mated queen lands, sheds her wings, and the player picks a spot to dig the founding chamber. She seals herself in and raises the first 5–15 small workers (nanitics) from her own wing-muscle reserves, with no food coming in. If she is found by a rival colony, a spider or a bird before the nanitics open the nest, the run ends. About 1 queen in 1,000 survives this in nature; the game is kinder but the phase must feel dangerous.

**Digging.** Soil is a cell material with hardness and stability.

- A digger removes one grain (one cell takes 8 grains), carries it up and drops it near the entrance; the mound is made of real displaced cells.
- Materials: loose topsoil (fast, collapses when dry or over-spanned), clay (slow, stable, floods), sand (fast, unstable), roots and stones (impassable; stones are heat stores), rotting wood (carpenter species only).
- Unsupported ceilings wider than a species-specific span collapse; rain tests every shallow chamber.
- Tunnel width sets traffic capacity. Narrow tunnels jam under load and are easy to defend; wide ones move food fast and let raiders pour in.

**Chambers.** A chamber is any excavated room the player tags. The tag decides which stimulus it emits, so workers bring the right things there.

| Chamber | Function | Placement rule from biology |
| --- | --- | --- |
| Queen chamber | Queen lays here; eggs are carried out by nurses | Deep, central, stable humidity |
| Brood nursery (eggs and larvae) | Feeding and grooming of brood | Humid, 24–28 °C; workers shift brood up or down daily to follow warmth |
| Pupa chamber | Pupae mature | Warmest, driest: just under a sun-heated stone or the mound surface |
| Food store | Seeds, prey pieces, repletes | Dry and cool or seeds germinate and prey rots |
| Midden | Corpses and waste | Far from brood and food, or outside; reduces disease |
| Aphid stable | Root aphids kept underground on plant roots | Must touch live roots |
| Fungus garden (leafcutter species, later) | Grows the colony's food | Needs ventilation shafts |
| Winter chamber | Hibernation cluster | Below frost depth, 50+ cm |
| Guard post | Majors rest here | At entrance bottlenecks |

Ventilation and heat are simulated coarsely per chamber: depth, mound height, number of openings and surface sun set temperature, humidity and CO₂. Too few shafts in a big nest slows everything inside.

**Pheromone system.** Pheromones are scalar fields on the grid, one field per type per colony. Each tick they evaporate and diffuse; ants read the local gradient with their two antennae (left and right sample points) and steer toward or away.

| Pheromone | Laid when | Effect on nestmates | Half-life (game time) |
| --- | --- | --- | --- |
| Food trail | Returning with food; strength scales with food quality | Follow uphill; recruits idle workers at the nest | 4 min |
| Exploration / home marker | Leaving the nest | Helps return navigation; marks territory | 20 min |
| Alarm | Attacked, or enemy scent found | Nearby ants rush in (majors) or flee (nurses with brood) | 20 s |
| Dig | At blueprint sites and cave-ins | Recruits diggers | 2 min |
| No-entry | At a depleted trail branch or a danger spot | Repels foragers | 3 min |
| Brood hunger | By larvae | Recruits nurses with food | 1 min |
| Queen signal | By the queen, spread by contact | Suppresses rearing of new queens; its absence triggers orphan behaviour | 5 min |
| Death cue | By corpses after a delay | Recruits undertakers | Until removed |
| Territory mark | Passive, from footprints | Own ants fight harder on marked ground; foreign ants become cautious | 1 game day |

Rain multiplies surface evaporation by 10. Trails on paving last longer than on soil. Navigation also uses path integration (each ant keeps a home vector) and sun direction, so an ant that loses the trail can still get home, as real ants do.

**Reproduction.** Once the colony passes a size threshold (default 2,000 workers) and it is midsummer, the player may invest protein in gynes and males. On a warm, humid, still afternoon after rain, all colonies of a species fly on the same day. Each of the player's gynes that survives the flight scores toward the win condition and can be played as the next colony (section 10).

## 6. Food web

No food appears from nothing. Plants fix energy from sunlight at a rate set by season, water and soil; every other organism lives on that budget or on what humans bring in. Overharvest a prey population and it crashes, then the colony does.

&#91;embedded content: food web · arrows show where energy flows\]

Arrows point from the eaten to the eater. Ants also take nectar and seeds from plants directly, and predators eat aphids and prey as well as ants.

**Food sources**

| Source | Nutrient | How ants get it | Renewal | Risk |
| --- | --- | --- | --- | --- |
| Aphid honeydew | Carbohydrate | Workers stroke aphids; aphids are guarded, moved to fresh shoots and overwintered as eggs in the nest | Steady while the host plant thrives; aphid herd grows 10–20 % per day unpredated | Ladybirds, lacewing larvae, parasitic wasps, pesticide; over-large herds kill the plant |
| Floral and extrafloral nectar | Carbohydrate | Collected directly | Daily, in flowering season only | Competition with bees and wasps |
| Live prey (caterpillars, flies, springtails, larvae) | Protein | Hunted; large prey needs group retrieval or butchering on the spot | Populations breed on their own food plants | Prey fights back; some are toxic |
| Carrion (dead insects, worms) | Protein | Scavenged; first colony to recruit wins | Random deaths plus roadkill at paths and windows | Draws rival colonies and wasps |
| Seeds, especially with elaiosomes | Protein and fat | Carried home; the ant eats the fatty appendage and discards the seed, which sprouts by the nest | Seasonal seed fall | Stored seeds germinate or mould if the store is damp |
| Enemy brood | Protein | Taken in raids | Depends on rivals | War |
| Human food (sugar, crumbs, grease, pet food, fruit) | Both, very rich | Indoor and patio foraging | Follows the human routine (meals, bins, pet bowl) | Humans notice ant traffic and escalate (section 9) |
| Own brood | Protein | Cannibalised in famine, eggs first | n/a | Sets growth back a full cycle |

**Population dynamics for non-ant species.** Ants are individual agents everywhere. Other animals are individual agents only inside loaded chunks near ant activity; elsewhere each species is a population count per chunk updated by logistic growth and predation (Lotka–Volterra with carrying capacity from plant biomass). When a chunk loads, the count is turned into agents; when it unloads, back into a count.

**Plants** are sessile agents with biomass, sap pressure, flowering state and root extent. Aphid load drains sap; drained plants wilt and stop feeding the herd. Seeds dropped at the midden grow into new plants, so a colony slowly gardens its own surroundings.

**Mutualists and parasites, each a real relationship**

- **Aphids and scale insects:** livestock, as above.
- **Lycaenid caterpillars** (e.g. large blue): mimic ant brood scent, get carried into the nest and eat larvae. The player sees a slow unexplained brood loss until they inspect the nursery.
- **Rove beetles and silverfish:** nest guests that steal food; mostly harmless drain.
- **Parasitic fungus and phorid flies:** infect or harass foragers on specific trails; the counter is to move the trail or forage at another time of day.
- **Mycorrhiza and soil turnover:** nest digging raises local plant growth, a small positive feedback.

## 7. Species roster

All species are real and occur in Central Europe. Each is one data file (section 13), so adding a species is content work, not code.

**Ant species**

| Species | Role in game | Signature mechanics | Release |
| --- | --- | --- | --- |
| *Lasius niger* (black garden ant) | Playable, starter | Generalist; best aphid farmer; fast mass recruitment; one queen | MVP |
| *Tetramorium caespitum* (pavement ant) | AI rival, later playable | Nests under paving; huge ritual border battles in spring; stings | MVP |
| *Lasius flavus* (yellow meadow ant) | AI neutral | Lives almost fully underground on root aphids; its mounds are raid targets and obstacles | MVP |
| *Myrmica rubra* (red ant) | AI rival | Painful sting, several queens, damp zones; small but hard to dislodge | MVP |
| *Messor structor* (harvester ant) | Playable | Seed granaries, majors that mill seeds, drought-proof economy with no aphids | 1.1 |
| *Camponotus ligniperda* (carpenter ant) | Playable | Largest workers, nests in deadwood and house timber, night foraging, slow growth | 1.1 |
| *Formica rufa* (red wood ant) | Playable, AI boss | Thatch mound as solar collector, formic acid spray, many queens, colonies of 100,000+ (scaled) | 1.2 |
| *Formica fusca* | AI victim species | Timid, fast; main host of slave-makers | 1.2 |
| *Formica sanguinea* (blood-red ant) | Playable | Raids *F. fusca* nests for pupae that hatch as its workers | 1.2 |
| *Polyergus rufescens* (Amazon ant) | AI threat | Sabre jaws, cannot feed itself, lives only by raiding | 1.2 |
| *Solenopsis fugax* (thief ant) | AI parasite | Tiny tunnels into the player's nursery to steal brood; too small to chase | 1.1 |
| *Lasius fuliginosus* (jet ant) | AI rival | Carton nest in the old tree, founded by taking over another *Lasius* colony; dominates tree aphids | 1.2 |
| *Lasius neglectus* (invasive garden ant) | Late-game threat | Supercolony: no borders between nests, thousands of queens, spreads from the patio and displaces everything | 1.3 |
| *Monomorium pharaonis* (pharaoh ant) | AI rival indoors | Lives only in the heated house, splits into new nests when disturbed | 1.3 |

**Other animals**

| Group | Species | Interaction with the colony |
| --- | --- | --- |
| Livestock | Black bean aphid, rose aphid, root aphids, scale insects | Honeydew herds; can be relocated and defended |
| Prey | Caterpillars, fly larvae, springtails, small beetles, termite-sized soft insects | Protein; each breeds on its own plant or detritus |
| Aphid predators | Ladybird and larva, lacewing larva, hoverfly larva, parasitic wasp | Attack the herd, not the ants; must be driven off |
| Ambush predators | Antlion larva (pit in dry sand), crab spider on flowers, web spiders | Kill single foragers on fixed spots; trails learn to avoid them |
| Roaming predators | Wolf spider, jumping spider, ground beetle, centipede, rove beetle | Hunt on trails and inside wide tunnels; a group of ants can kill them for a large protein prize |
| Vertebrates | Green woodpecker, blackbird, toad, lizard, shrew, hedgehog | Area events: a woodpecker digs into the mound and eats hundreds; cannot be killed, only out-waited or deterred by acid spray |
| Competitors | Common wasp, honeybee, bumblebee, earwig | Take nectar and carrion; wasps kill foragers at food |
| Parasites | Phorid fly, entomopathogenic fungus, large blue caterpillar, mites | Section 6 |
| Engineers | Earthworm, mole, woodlouse, snail | Earthworm burrows cross tunnels; a mole run destroys whole galleries |
| Humans and pets | Adults, child, dog, cat | Section 9 |

Every non-ant animal has the same small stat block: size class, speed, attack, armour, diet list, activity window, sensing radius and a behaviour tree chosen from six templates (grazer, ambusher, hunter, flyer, burrower, giant).

## 8. Conflict between colonies

War is an economic decision, as it is for real colonies: every dead forager is lost food, so colonies escalate only when the prize (a food source, territory, brood) is worth it.

**Escalation ladder**

1. **Encounter.** Two foragers meet and compare scent. On neutral ground most species back off.
2. **Contest at a resource.** Both recruit to the same food. The side with more ants at the spot holds it; the loser lays no-entry pheromone and gives up the source.
3. **Border formation.** Repeated contests leave territory marks on both sides. A stable border emerges where recruitment strength is equal. Borders shift with colony size and season.
4. **Ritual display** (*Tetramorium*, *Formica*, honeypot-style behaviour): workers gather and posture without killing. Each colony estimates the other's size from how many displayers it meets. A clearly weaker colony retreats and cedes ground.
5. **Open battle.** Alarm pheromone saturates, majors pour out, fighting is lethal. Ends when one side's alarm recruitment drops below its losses.
6. **Nest raid.** The winner follows retreating ants home, forces the entrance, kills or drives off defenders and carries out brood and food stores.
7. **Elimination.** The queen is killed. Orphaned workers live on without brood until the colony fades.

The player triggers escalation with the rally and alarm brushes and with the risk-tolerance policy. AI colonies use the same ladder with thresholds from their species file.

**Combat resolution (per pair, per tick)**

- Each ant has size, bite force, armour, speed, and optionally sting or spray, all from caste data.
- Ants in contact form engagements. Up to 6 attackers can hold one victim (one per leg, the real spread-eagle tactic); each holder immobilises, extra attackers cut.
- Damage per tick = attacker bite × (1 − defender armour) × local-advantage factor. Local advantage rises with the ratio of nearby nestmates to enemies, capped at 3, so numbers matter more than individual quality. This reproduces Lanchester's square law on open ground and the linear law in tunnels, where only the front ants can fight.
- Home ground: ants fighting on their own territory mark get +20 % aggression (less likely to flee), not more damage.
- Chemical weapons: formic acid spray (*Formica*) is a short-range cone that damages and scatters; repellent secretions (*Lasius*, thief ants) make enemies drop what they carry; stings (*Myrmica*, *Tetramorium*) add damage over time.
- Injured ants move slower and are the first sent to forage, as in nature.

**Defence architecture.** Entrance count, tunnel width, guard posts and dead-end decoy chambers all matter. Some species have majors with plug-shaped heads that block the entrance. Closing entrances with soil at night or under attack is a blueprint action.

**Special strategies, each from a real species**

| Strategy | Who uses it | How it plays |
| --- | --- | --- |
| Slave raiding | *Formica sanguinea*, *Polyergus* | Scouts locate a host nest; a raiding column steals pupae. They hatch in the raider's nest, imprint on its scent and work for it |
| Brood theft by tunnel | *Solenopsis fugax* | Micro-tunnels too narrow to follow; counter by relocating the nursery |
| Social parasitism | *Lasius fuliginosus* line | A parasite queen enters a host nest, acquires its scent, kills the queen and takes over the workforce |
| Nest plugging | *Lasius*, *Messor* | Stones and soil dropped into a rival's entrance to keep it from foraging |
| Supercolony | *Lasius neglectus* | Sister nests share one scent, never fight each other and pool workers |
| Propaganda chemicals | Raiders | An alarm-like spray that makes defenders panic and flee with only part of the brood |

**Colony death and aftermath.** A dead colony's nest stays in the world as empty tunnels that others can occupy. Its territory marks fade over a game day and neighbours expand into the gap. Losing the queen is not instant game over: the player keeps the workforce for its remaining lifespan and can still score through males raised from worker-laid eggs.

## 9. Exploration and the human world

The map starts hidden. A cell is revealed when one of the colony's ants has been within sensing range (about 2 cm for smell, more for moving shapes) and fades to a remembered grey when no ant has visited for a game day. The colony knows only what its ants have touched.

**Exploration mechanics**

- Scouts are old workers on a correlated random walk biased away from home and away from existing exploration pheromone, so coverage spreads evenly without orders.
- The scout policy slider trades foragers for scouts. More scouts find new food sooner and lose more ants.
- Discoveries create map pins automatically: food source, rival entrance, predator lair, water, crack into the house.
- Barriers are real: a paving edge, a wall, a stream of sprinkler water, a sticky band on a tree trunk. Ants find the gap by search or build a route (some species bridge with soil grains or their bodies).

**Stages of the world, each a natural expansion of range**

| Stage | Area | New things met | Typical colony size |
| --- | --- | --- | --- |
| 1. Founding | 1 m around the nest | First prey, first aphids, a spider | 0–100 |
| 2. Lawn | 5 m radius | First rival colony, lawnmower, birds | 100–800 |
| 3. Garden | Whole beds, compost, pond | Several rivals, borders, aphid wars | 800–3,000 |
| 4. Patio and house wall | Paving, bins, door gap | Human food, pavement ants, first human reaction | 2,000–5,000 |
| 5. Indoors | Kitchen, pantry, wall voids | Constant food, pharaoh ants, bait and spray | 4,000+ |
| 6. Neighbouring plots | Reached only by nuptial flight | New map seed, new species mix | Next generation |

**Humans** are giants on another timescale: slow, scheduled, mostly unaware, and catastrophic when they act. They cannot be fought. They are simulated as a household routine plus an awareness meter.

- **Routine:** each human follows a daily and weekly schedule (meals, cooking, taking out bins, mowing on Saturday, watering in the evening, barbecue on warm weekends, holiday week with an empty house). Routines generate food (crumbs, spills, the pet bowl, a dropped ice cream) and hazards (feet, mower, hose).
- **Sensing humans:** ants feel ground vibration and shadow a few seconds before a footstep; foragers freeze or scatter. The player sees a vibration ring on the map.
- **Awareness meter (0–100), per area:** rises with visible ant traffic in human spaces, especially a dense trail on a kitchen counter; falls slowly when no ants are seen.

| Awareness | Human response | Effect on the colony |
| --- | --- | --- |
| 0–20 | Nothing | Free foraging |
| 20–40 | Wipes the trail, squashes visible ants | Indoor trail pheromone erased, small losses |
| 40–60 | Seals food, cleans thoroughly, follows the trail to the entry crack and blocks it | Food source gone; route must be re-found |
| 60–80 | Bait stations and ant powder | Slow poison carried home in the crop and shared by trophallaxis: the real mechanism. Kills brood and can kill the queen days later unless the player detects it and cuts the trail |
| 80–100 | Boiling water or spray on the nest, or an exterminator visit | Catastrophic; survive by depth, satellite nests or relocation |

The design tension: the house is the richest resource on the map, and greed is what gets the colony poisoned. Staying under the threshold (short night-time trails, routes inside wall voids, several small sources instead of one highway) is the indoor game.

**Other human factors**

- **Child:** unpredictable; may feed ants sugar, flood the nest with a watering can, or use a magnifying glass on the patio on sunny days.
- **Pets:** the dog bowl is a daily protein jackpot; the dog digs; the cat ignores ants.
- **Gardener actions:** pruning removes aphid colonies, pesticide spray kills herds and poisons honeydew, digging over a bed destroys shallow nests, new plants add food sources.
- **Objects:** the car leaks sweet coolant (toxic), the barbecue drips fat, the bird feeder drops seeds and attracts birds.
- **Relocation:** when a nest becomes untenable the colony can emigrate. Scouts assess candidate sites, a quorum forms at the best one, then workers carry brood and queen along a trail. The move is slow and exposed.

## 10. Progression, modes and win conditions

There is no tech tree. Progression is colony size, which unlocks what size unlocks in nature, plus the player's own growing knowledge.

**Size-gated capabilities**

| Colony size | Unlocks |
| --- | --- |
| 10 | Nest opens; foraging, digging |
| 100 | Mass recruitment trails, aphid tending, group prey retrieval |
| 500 | Satellite nests, dedicated guards, majors (species with majors) |
| 1,000 | Ritual displays and organised raids, aphid stables underground |
| 2,000 | Gynes and males: the colony can reproduce |
| 5,000 | Multiple permanent trunk trails, territory that excludes rivals outright |

**Score = evolutionary fitness.** The one true measure is how many of the player's gynes found surviving colonies. Secondary stats (peak population, territory, years survived, species discovered) are shown but never called winning.

**Modes**

| Mode | Description | Release |
| --- | --- | --- |
| Colony life (main) | One garden, founding to reproduction, 5–15 game years. Ends when the queen dies or the player retires the colony | MVP |
| Lineage | Continue as one of your daughters on a neighbouring plot with a new seed; difficulty and species mix escalate; the lineage tree is the meta-progress | 1.1 |
| Scenarios | Short set pieces with one lesson each: *Founding night*, *The aphid war*, *Flood*, *Kitchen heist*, *Slave raid*, *Last winter* | 1.1 |
| Sandbox / observatory | No player colony or full god tools; spawn species, change weather, watch. Doubles as the balance and debug tool | MVP |
| Daily garden | Same seed for everyone each day, 30-minute limit, shared leaderboard by fitness | 1.2 |
| Multiplayer garden | 2–8 player colonies on one plot (section 12) | 2.0 |

**Field guide (the collection layer).** Every species, behaviour and interaction the colony witnesses fills a field-guide entry with a short factual text and the real-world source. Completing the guide is the long-term goal for players who do not care about score, and it is where the educational value lives.

**Difficulty** changes the world, never the rules: rival density, predator density, human tidiness, weather volatility, founding-phase protection.

## 11. UI and controls

The screen is the world. Panels are thin and collapsible; anything the player needs to know should first be visible in the simulation itself (a starving colony looks sluggish before a number says so).

**Views**

| View | Shows | Switch |
| --- | --- | --- |
| Surface | Top-down garden, trails, ants as sprites, fog of war | Default; scroll to zoom from 1 ant to whole plot |
| Nest | Side cross-section of a nest with chambers, brood, stores | Click an entrance or press Tab; split-screen option on wide monitors |
| Possession | Close follow-camera on one ant | Double-click an ant |
| Colony panel | Population pyramid by age and caste, food stores (carbohydrate and protein), brood pipeline, births and deaths per day with causes | Right drawer |
| Field guide | Discovered species and behaviours | Book icon |

**Level of detail by zoom.** Close: animated individual ants with carried items. Mid: one-pixel ants, trails as flowing dots. Far: density heat per colony colour, territory outlines, pins.

**Overlays (toggle keys 1–9):** each pheromone type, territory, temperature, moisture, food discovered, danger memory, human awareness, traffic congestion.

**Tools:** pheromone brushes (5 types, size and strength), blueprint (tunnel, chamber, tag, seal entrance), pin, inspect (click any ant, animal, plant or cell for its full state), policy sliders.

**Time bar:** pause, 1×, 3×, 10×, plus auto-slow to 1× on alarm events. Clock shows season, day, temperature and weather forecast (ants sense pressure drops before rain).

**Alerts** are few and diegetic where possible: alarm pheromone pulses red at the map edge in its direction. Text alerts only for events outside the camera with lasting consequences (queen threatened, bait detected, brood starving, flight day tomorrow).

**Input:** mouse and keyboard first; every action reachable by touch (two-finger pan and zoom, long-press inspect) for tablets. Full key remapping, colour-blind-safe pheromone palettes, UI scale 80–150 %.

**Onboarding:** the founding phase is the tutorial. With one queen and ten ants there is one lever at a time to learn: dig, then forage, then trail, then brood.

## 12. Technical architecture

The game is a static single-page app: the whole simulation runs in the player's browser in a Web Worker, the main thread only renders and takes input, and no server is needed until multiplayer.

&#91;embedded content: architecture · browser client and optional server\]

The player's only path into the simulation is the intent queue; the renderer reads state and never writes it.

**Stack**

| Concern | Choice | Reason |
| --- | --- | --- |
| Language | TypeScript, strict mode | One language across client, tools and server |
| Build | Vite, pnpm workspace with packages `sim`, `render`, `ui`, `data`, `server` | `sim` has zero DOM dependencies so it also runs headless in Node for tests, balancing and the server |
| Rendering | PixiJS 8 (WebGL2, WebGPU where available) | Batched sprites and particle containers handle 30,000+ ants; tile chunks as cached textures |
| UI shell | Preact or Solid with plain CSS | Small bundle; UI is panels and sliders, not the hot path |
| Simulation | Custom data-oriented ECS on typed arrays (structure of arrays) | Cache-friendly, zero garbage in the tick loop, trivially serialisable |
| Threads | Sim in a dedicated Worker; state shared with the renderer through `SharedArrayBuffer` | The renderer reads positions directly, no copying. Needs COOP/COEP headers on the host; fallback is a transferable snapshot per frame |
| Hot-path option | Rust compiled to WebAssembly with SIMD for the pheromone fields and agent step | Only if the TypeScript profile misses the budget; the module boundary is designed for the swap from day one |
| Persistence | IndexedDB for saves, one compressed binary snapshot per slot; export and import as a file | Saves are 2–10 MB |
| Offline | Service worker, installable PWA | Browser game that works on a train |
| Audio | Web Audio, layered ambient beds driven by sim state (traffic, alarm, rain) |  |
| Hosting | Any static CDN; cache-busted hashed assets | No backend cost for single player |
| Telemetry | Opt-in, anonymous: run length, cause of colony death, frame and tick time | Feeds balancing |

**Loop.** The sim advances in fixed ticks of 100 ms of game time (10 Hz at 1×; 3× and 10× run more ticks per frame). The renderer runs at display rate and interpolates positions between the last two ticks. All randomness comes from one seeded generator per system, so a seed plus the player's input log replays a whole game exactly: this gives replays, bug reproduction, daily seeds and the basis for multiplayer.

**Multiplayer (2.0, designed for now).** The same `sim` package runs on an authoritative server (Node, one process per garden). Clients send only intents (brush strokes, policy changes, blueprints), which are small and infrequent because nobody micro-manages units. The server streams state for each client's revealed area at 5–10 Hz and the client interpolates. Fog of war is enforced server-side. Gardens are persistent or session-based; an absent player's colony runs on its policies.

**Constraints to respect from the first commit:** no `Math.random` or wall-clock time inside `sim`; no object allocation per ant per tick; all tunable numbers in data files; every system runnable headless.

## 13. Simulation algorithms, data model and budgets

**Performance budget (reference machine: 2020 mid-range laptop, integrated GPU)**

| Measure | Target |
| --- | --- |
| Individual ants simulated | 20,000 across all colonies |
| Other animal agents | 5,000 in loaded chunks |
| Sim tick at 1× | ≤ 25 ms (so 3× fits in real time; 10× uses the reduced-detail path below) |
| Render | 60 fps at any zoom |
| Memory | ≤ 600 MB |
| First load | ≤ 15 MB compressed, playable in under 5 s on broadband |
| Save and load | ≤ 2 s |

**Tick order (deterministic)**

1. Apply queued player intents.
2. Environment slow tick (every 50 ticks, staggered by chunk): temperature, moisture, light, plant growth, weather.
3. Pheromone fields: evaporation and diffusion on active chunks.
4. Sensing: each agent samples fields and the spatial hash.
5. Decision: task selection by response threshold (re-evaluated every 10 ticks per ant, staggered), then the state machine for the current task.
6. Movement and collision; tunnel capacity and congestion.
7. Interactions: pick up, drop, trophallaxis, feed brood, dig, fight.
8. Physiology: metabolism, ageing, brood development, disease, death.
9. Colony bookkeeping: queen laying, stimulus maps, statistics.
10. Population models for unloaded chunks (every 100 ticks).
11. Publish the render snapshot.

**Key algorithms**

- **Pheromone fields.** Sparse grid of 64 × 64-cell chunks at 2 cm resolution, `Float32`, one set per colony and type, allocated on first deposit and freed when the chunk sum falls below a floor. Evaporation is lazy: each chunk stores its last-updated tick and multiplies by `k^Δt` when next touched. Diffusion is a 5-point stencil every 5 ticks on active chunks only. Cost scales with trail area, not map area.
- **Trail following.** Each ant samples the field at two antenna points 30° left and right of its heading and turns toward the stronger with probability from a sigmoid of the difference, plus heading noise. Trail-loss probability falls as concentration rises (the classic bridge-experiment response), which produces shortest-path selection without any pathfinding.
- **Navigation without trails.** Path integration (a home vector updated every step) plus a hierarchical flow field toward the nest entrance for underground routes, recomputed only when tunnels change.
- **Spatial hash.** Uniform 4 cm buckets, rebuilt each tick by counting sort over the position arrays; all contact, combat and sensing queries go through it.
- **Task allocation.** Per colony, per chamber stimulus values; per ant a threshold vector derived from age, caste, a fixed individual offset and policy sliders. Fixed-point arithmetic.
- **Trophallaxis network.** On contact, the fuller crop transfers a fraction to the emptier. No global food counter exists; the panel's totals are sums over ants, repletes and stores.
- **Digging and collapse.** Cellular rules on the underground grid: a cell with no support path within the material's span is marked unstable and falls on the next moisture or vibration event.
- **Combat.** Engagement lists built from the spatial hash; resolution as in section 8.
- **AI colonies** run the same sim as the player's. Their only extra is a policy controller that moves the same sliders and paints the same brushes from a small rule set per species (expand when food per capita is high, raid when the size ratio exceeds a threshold, retreat when losses exceed births).
- **Level of detail.** Colonies outside every player's camera and beyond interaction range drop to a statistical model (population by caste, stores, territory radius, growth by income) and are re-expanded into agents when approached. At 10×, far-zone agents tick at one fifth the rate with five-fold step sizes.

**Entity components (typed-array columns)**

```
Position      x, y (fixed-point 1/256 cm), layer id
Motion        heading, speed
Body          species, caste, size, hp, age, max age
Energy        crop, reserve, carried item type and amount
Task          current task, task target, state, timer
Thresholds    8 task thresholds (uint8)
Nav           home vector x, y; last trail strength
Identity      colony id, scent vector index
Health        infection level, injury flags, toxin load
Brood         stage, progress, fed amount, destined caste
```

**Species definition (one JSON file per species, validated by schema)**

```json
{
  "id": "lasius_niger",
  "commonName": "Black garden ant",
  "queens": "single",
  "founding": "claustral",
  "maxColonySize": 10000,
  "activity": { "minTempC": 6, "optimumC": [24, 30], "diel": "day" },
  "castes": {
    "worker": { "sizeMm": 4, "speedCmS": 3.0, "bite": 2, "armour": 0.1,
                "lifespanDays": 500, "proteinCost": 1, "carryFactor": 20 }
  },
  "brood": { "eggDays": 12, "larvaDays": 18, "pupaDays": 18 },
  "diet": { "honeydew": 1.0, "nectar": 0.8, "prey": 0.7, "seeds": 0.2, "human": 0.9 },
  "pheromone": { "trailHalfLifeS": 240, "recruitGain": 1.4 },
  "weapons": ["bite", "formic_dab"],
  "aggression": { "neutralGround": 0.3, "homeGround": 0.8, "raidSizeRatio": 3.0 },
  "traits": ["aphid_farmer", "mass_recruiter", "hibernates"],
  "sources": ["citation keys for every number above"]
}
```

The `sources` field is mandatory: every biological number carries a reference, which also feeds the field guide.

**Save format.** Header (version, seed, tick, map id), then raw typed-array columns per component, sparse chunk tables for terrain deltas and pheromones, and the input log. Versioned migrations from the first public build.

**Testing**

- Unit tests per system on tiny hand-built worlds.
- Golden replays: seed plus input log must reproduce an identical state hash on every browser in CI.
- Emergence tests, run headless for thousands of ticks: *two food sources at unequal distance → over 80 % of traffic ends on the shorter path*; *colony with protein and no sugar → forager deaths rise, brood continues*; *remove the queen → no new workers after one brood cycle*. These are the acceptance criteria for "real".
- Balance runs: 1,000 headless AI-only gardens per night; track colony survival curves per species against target ranges.
- Performance gate in CI: the 20,000-ant benchmark scene must stay under the tick budget.

## 14. Roadmap

Build the simulation core first and prove emergence before any content. Each milestone ends with something playable and an exit test. Effort figures are rough estimates for one experienced developer working with an AI coding agent, part-time.

| Milestone | Scope | Exit test | Effort |
| --- | --- | --- | --- |
| M0 Trail toy | Flat map, one nest, food piles, food and home pheromone, 5,000 ants, worker thread, Pixi renderer, pheromone brush | Shortest-path emergence test passes; 60 fps | 2–3 weeks |
| M1 Living colony | Queen, brood stages, two nutrients, trophallaxis, age-based tasks, response thresholds, death and undertaking, colony panel | A colony grows from 10 to 1,000 and starves correctly when either nutrient is cut | 4–6 weeks |
| M2 Nest | Underground cross-section, digging, soil types, chambers and tags, temperature and humidity, blueprint tool, founding phase | Player can found, dig and run a nest for a full game year; save and load | 4–6 weeks |
| M3 Ecosystem | Plants, aphids, prey and predator populations, chunk load and unload, seasons, weather, hibernation | Food web stays stable for 10 game years headless without ants and with them | 5–7 weeks |
| M4 Rivals | Colony scent, AI policy controller, escalation ladder, combat, raids, territory, 3 AI species, fog of war | AI-only gardens produce borders, battles and eliminations at target rates | 5–7 weeks |
| M5 Humans and MVP | House and patio map, human routines, awareness meter, bait, nuptial flight and scoring, tutorial flow, field guide, audio, sandbox mode | Public MVP: one playable species, one garden, colony-life and sandbox modes | 6–8 weeks |
| 1.1 | *Messor* and *Camponotus* playable, thief ants, scenarios, lineage mode |  |  |
| 1.2 | *Formica* group, slave raiding, social parasites, daily garden |  |  |
| 1.3 | Supercolony and pharaoh ant threats, second map (forest edge) |  |  |
| 2.0 | Multiplayer gardens on the authoritative server |  |  |

MVP is roughly 6–9 months part-time on these estimates. M0 and M1 carry the technical risk; if 20,000 ants do not fit the tick budget there, decide on the Rust/WebAssembly path before M2.

**Main risks**

| Risk | Mitigation |
| --- | --- |
| Realism makes it unfun (waiting, opaque causes of death) | Time controls, death-cause statistics, inspect tool on everything, sandbox as a tuning lab |
| Indirect control frustrates players used to RTS | Founding-phase tutorial, possession mode, strong visual feedback on brushes |
| Performance on low-end machines | LOD model, colony cap setting, WebAssembly option, CI performance gate |
| Emergent systems are hard to balance | Nightly headless balance runs, all numbers in data files |
| Scope creep from the species list | One species file format; MVP ships 1 playable and 3 AI species only |
| Biological errors damage credibility | Mandatory sources per number; review by a myrmecologist before 1.0 |

## 15. Open questions

- [ ] **Name.** Formicarium is a working title; check domain and trademark.
- [ ] **Art direction.** Realistic macro-photo look, clean vector, or pixel art? Affects asset cost more than any other choice.
- [ ] **Underground model.** Side cross-section is specified; confirm it over a top-down layered nest before M2.
- [ ] **Business model.** Free and open, one-time premium unlock for extra species, or supporter cosmetics? Decides telemetry, accounts and hosting.
- [ ] **Language.** English only, or Slovak and Czech from MVP? Field-guide text is the bulk of localisation.
- [ ] **Combat violence.** Ant combat includes dismemberment; choose the level of visual detail and target age rating.
- [ ] **Setting.** Central European garden is assumed; a tropical map (leafcutters, army ants, weaver ants) is the obvious expansion but a much larger species set.
- [ ] **Accounts.** None for single player; needed for daily garden leaderboards and multiplayer.
- [ ] **Scientific advisor.** Identify a myrmecologist for a data review.
