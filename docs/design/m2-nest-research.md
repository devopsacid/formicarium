# M2 nest research: sourced values for the nest-numbers file

- Status: Research pass for `m2-nest-numbers.md` (lane `m2-research`). Owner of the fold-in:
  game-designer.
- Date: 2026-11-29 (every source below was accessed on this date).
- Read with: `docs/design/m2-nest-numbers.md` (row ids), `docs/design/bibliography.md` (keys; the
  new keys used here are appended there under "Entries added by the M2 research lane").
- **This file does not change `m2-nest-numbers.md` or any data.** §14 is the proposal table the
  game-designer folds in.

## 0. Method and rules

- Web access was available. A value is used only if I opened the page or file that states it:
  a full text (Europe PMC full-text XML, an author's or repository PDF, an arXiv preprint, the
  publisher page) or, where marked **abstract only**, the published abstract (read through the
  OpenAlex record of the DOI, which reproduces the publisher's abstract). Search-engine snippets
  were never used as a source.
- Numbers read off a figure (not stated in the text) are marked **(read from figure)**.
- Numbers I computed from a source are marked **(derived)** with the arithmetic.
- Confidence codes as in `m2-nest-numbers.md` §0: `sp` measured for *Lasius niger*; `rel`
  measured for a related *Lasius*, *Formica* or other ant species; `gen` general literature;
  `des` design estimate. The task brief also allows `Ln` (the M1 code); this file uses `sp`
  for it, as ADR-009 does.
- Many publisher pages (Springer, Wiley, Cell Press, Elsevier, JSTOR) and some repositories
  (HAL, Unil Iris, Zobodat, CORE, the Buenos Aires digital library) refused automated access
  (bot checks, 403, 429). Those works are listed in §13 with what was and was not seen.

---

## 1. Rasse & Deneubourg 2001 (*L. niger* excavation dynamics)

**Opened:** the DOI record (10.1023/A:1011163804217) in OpenAlex and Semantic Scholar; the
publisher page refused access. Two open papers by the same group that cite it (§2) were read in
full.

**Found:** bibliographic details only: Rasse, P. & Deneubourg, J.-L. (2001), *Journal of
Insect Behavior* 14(4), 433–449. The abstract is withheld by the publisher in both indexes. The
later papers cite it for two qualitative points: nest volume correlates with colony size, and
when workers are added the nest is enlarged again by the same dynamics as the first
excavation. **No number from this paper is used.** Status: `to verify` (§13).

## 2. Toffin et al. 2009 and Toffin, Kindekens & Deneubourg 2010 (*L. niger* digging, open)

These two replace Rasse & Deneubourg as the *L. niger* digging source: same lab, same species,
full text open.

### 2.1 Toffin, Di Paolo, Campo, Detrain & Deneubourg 2009 (`toffin2009`)

**Opened:** full text, PNAS 106(44), 18616–18620, via PMC2773997.

**Set-up:** *L. niger* workers from queenright lab colonies (reared at 20 °C); groups of 50 or
300 workers dig into a horizontal layer of wet Brussels sand 2 mm thick (15 % water) between
two 42 × 42 cm glass plates, from a central access hole (radius 5.5 mm). Each run 90 h. This is
a quasi-two-dimensional nest one ant high, the closest real analogue of the game's side section.

| Quantity | 50 workers | 300 workers |
| --- | --- | --- |
| Final excavated area A_M (runs with shape transition) | 20.18 ± 7.99 cm² (n = 12) | 75.18 ± 42.76 cm² (n = 29) |
| Final area, runs without transition | 11.95 ± 4.25 cm² (n = 8) | 53.81 ± 20.35 cm² (n = 4) |
| Area per worker (normalised A_M / N) | 0.404 ± 0.160 cm² | 0.251 ± 0.143 cm² |
| Half-digging time β (A = A_M / 2) | 12.17 ± 5.37 h (n = 20) | 8.84 ± 3.84 h (n = 33) |
| Runs that stayed a round chamber (no branching) | 40 % (of 20) | 12 % (of 33) |

- Digging starts as one round chamber, which turns into a branched (tunnelled) structure at
  about 60 % of the final area; branching is more frequent in larger groups.
- Nest area grows sublinearly with group size. **(derived)** 75.18 / 20.18 = 3.73 for a 6×
  larger group: exponent ln 3.73 / ln 6 = 0.73.
- **(derived)** Volume per worker = area × 0.2 cm: 0.08 cm³ (50 workers) and 0.05 cm³ (300).

### 2.2 Toffin, Kindekens & Deneubourg 2010 (`toffin2010`)

**Opened:** full text, Proc. R. Soc. B 277(1694), 2617–2625, via PMC2982035.

**Set-up:** as above, groups of 50 *L. niger* workers from 11 queenless colonies of 1,500–2,500
individuals, rearing at 20 ± 1 °C, 90 h. Two substrates, both moistened with 15 % water by dry
weight: granular (Brussels sand) and cohesive (25 % clay powder, 75 % sand).

| Quantity (mean ± s.d.) | Granular sand | Cohesive (25 % clay) |
| --- | --- | --- |
| Final nest area A_M, all runs | 16.63 ± 7.45 cm² (n = 24) | 15.52 ± 6.06 cm² (n = 25) |
| Half-digging time β | 11.07 ± 5.53 h | 14.50 ± 4.86 h |
| Digging rate at the 1st transition R₁ | 0.547 ± 0.535 cm²/h | 0.484 ± 0.290 cm²/h |
| Digging rate at the 2nd transition R₂ | 0.222 ± 0.304 cm²/h | 0.246 ± 0.205 cm²/h |
| Area at which digging stops (c_S) | 15.46 cm² | 14.61 cm² |

- Pellets were larger in the cohesive substrate (the paper says by about 30 %).
- Shape transitions happen at smaller areas in the cohesive substrate (more branching).
- **(derived)** Per worker: 0.33 cm² (sand) and 0.31 cm² (clay mix) of final area; group rate
  0.55 cm²/h at the first transition = 0.011 cm²/h per worker, 2.2 mm³/h per worker averaged over
  all 50 (not all dig).
- **(derived)** Clay-mix slowdown at group level: β 14.50 / 11.07 = **1.31×** slower; final size
  the same.

**What this means for M2.** The game's comfort density, 0.5 cm² of room per entity (adult or
brood), is the same order as the real *L. niger* quasi-2D figure of 0.25–0.40 cm² per worker.
Counting workers only, the game target (§6.1: about 1,380 cm² of rooms for about 1,200 workers)
gives about 1.15 cm² per worker, about 3× the lab value, which matches the 3× vertical
exaggeration of game rooms (§0.2). The real dig *rate* per worker (0.011 cm²/h of a 2 mm layer)
is thousands of times slower than the game's behaviour-class rate (a full-time digger opens 2–3
cells per game day of 12 minutes). That is the deliberate game compression of §0.2 and §1.6, and
it should stay a game rate; the real proportions worth keeping are listed in §14 (nest size
follows worker number, digging stops at a set size, clay slows digging only moderately).

## 3. Buhl et al. 2004 and Gautrais et al. 2014 (*Messor sancta* tunnel networks)

**Buhl, Gautrais, Deneubourg & Theraulaz 2004** (*Naturwissenschaften* 91, 602–606): metadata
confirmed (OpenAlex, DOI 10.1007/s00114-004-0577-x); the publisher page and HAL copy refused
access. Not used.

**Gautrais, Buhl, Valverde, Kuntz & Theraulaz 2014** (`gautrais2014`), PLoS ONE 9(10) e109436,
**opened** in full via PMC4198125 (the parameter values are typeset as images; I read those
images). It re-analyses the Buhl et al. experiments.

- Set-up: *M. sancta* groups dig into a sand disk of radius 100 mm and height 5 mm, moistened,
  under a glass plate, lit 24 h, for 3 days; 18 replicates with 200 ants used for fitting.
- Mean tunnel width g = 10.361 mm (in the 5 mm high layer).
- Individual digging rate w = 4.97 ± 2.5 × 10⁻³ mm of tunnel per ant per minute (at the start;
  activity then decays).
- Network length after 3 days 1,534 ± 480 mm; tunnel length per ant d = 8.09 ± 2.72 mm.
- **(derived)** Excavated volume per ant ≈ 8.09 mm × 10.36 mm × 5 mm ≈ 0.42 cm³ after 3 days;
  initial rate ≈ 0.005 × 10.36 × 5 ≈ 0.26 mm³ per ant per minute (15 mm³/h), several times the
  *L. niger* group figure (a larger, seed-harvesting ant).
- New tunnels start from the edge or from existing tunnels at a constant rate per ant and per
  mm of wall; growth stops as activity decays (qualitative, the model's structure).

Used only as `rel` support for tunnel geometry and for "digging decays to a stop".

## 4. Tschinkel nest casts (2003, 2004, 2015) and Mikheyev & Tschinkel 2004

### 4.1 Tschinkel 2003 (`tschinkel2003`)

**Opened:** Zenodo copy of *Palaeogeography, Palaeoclimatology, Palaeoecology* 192, 321–333
(record 995717; the copy has 6 pages of figures and text).

- The basic units of many soil nests are descending tunnels joining "flattened, generally
  horizontal chambers of oval to lobed outline" (abstract).
- The nine species' nests range "from 20–30 cm deep" (Figs. 3 and 6; Fig. 3 is a woodland
  *Aphaenogaster* with colonies of up to 200 workers and "very shallow" nests) to almost 4 m
  (*Prenolepis imparis*, up to 11,000 workers, no chambers within 1 m of the surface).
- *Pogonomyrmex badius*: a newly founded nest is a single chamber at the end of a simple
  vertical tunnel 20 cm deep; mature nests have up to 150 chambers in 4–5 vertical series and
  about 10 m of tunnel; more than half of the chamber area is in the top quarter of the nest;
  CO₂ at the bottom of the nest is about five times that at the surface.

### 4.2 Tschinkel 2004 (`tschinkel2004`)

**Opened:** full text, *Journal of Insect Science* 4:21, via PMC528881, including Figs. 7 and 17
(viewed as images).

- Total chamber area A vs number of dark (older, digging) workers W: log A = 0.551 + 0.873 log W,
  A in cm² (Fig. 7 axis), R² = 93 %. Every 10-fold rise in workers gives about 7.5× the area,
  so floor area per worker falls as nests grow. **(derived)** 1.98 cm² per dark worker at
  W = 100, 1.48 cm² at W = 1,000.
- Volume was computed from a mean chamber height of 1 cm and a shaft diameter of 1 cm.
- Maximum depth: log MaxDep = 0.95 + 0.37 log W; deepest nest 3.06 m; incipient nests 29–37 cm.
- Chamber area per depth decile falls 75 % per 10-fold increase in depth, at every colony size;
  the top decile holds about 40 % of the nest area **(read from Fig. 17B)**.
- Superficial chambers (< 10–15 cm deep) average 26 cm² in the smallest size class and about
  330 cm² in the largest.
- Excavation rate in 4-day penning trials (125–250 workers each): older workers about 0.45 cm²
  of chamber and 0.13 cm of shaft per worker-day; young workers 0.15 cm² and 0.06 cm. "A worker
  either digs consistently or does not dig at all": 82 % of old, 25 % of middle and 19 % of young
  workers were recaptured carrying soil out. A whole nest can be dug in 3–6 days.
- CO₂ in chambers rises from about ambient (≈ 0.04 %) near the surface to about 0.18 % at
  1.2–1.3 m depth **(read from Fig. 17A)**; the text says 5-fold.

### 4.3 Mikheyev & Tschinkel 2004 (`mikheyev2004`)

**Opened:** author PDF from the Tschinkel lab site, *Insectes Sociaux* 51, 30–36, including
Figs. 3 and 4 (page image). *Formica pallidefulva* (a Formicinae, like *Lasius*), north Florida.

- Nests 30–45 cm deep: more or less vertical shafts bearing chambers; colonies of 92–2,946
  workers (median 401), a size range that overlaps young and medium *L. niger* colonies.
- Nest volume is proportional to worker number: log-log slope 0.96, not different from 1
  (R² = 0.87). About 1 litre for about 1,000 workers **(read from Fig. 3)**, i.e. about
  1 cm³ per worker.
- Most of the volume lies in the top 15 cm; volume falls exponentially with depth; the depth
  profile does not change with colony size.
- Chamber height 15 ± 1.4 mm; tunnel diameter 13 ± 1.4 mm (chambers measured below 7 cm).
- Soil load 2.26 ± 0.18 mg per trip, about 30 % of the 7.54 ± 1.61 mg worker live mass
  (the paper prints "1.56 ± 0.37 ml" for the load volume, evidently µl). Loading time
  15 ± 3.0 s; climbing speed 3.1 ± 0.54 cm/s (lab, 28 °C).
- Warmer soil gave more excavated sand; sand water content correlated with the amount removed
  (r = 0.33); 0.4 % CO₂ had no detectable effect on digging.
- Cost of building a nest: 130–8,800 J (median 790 J); about 158 ± 66 h of digging per worker if
  all dig, about a week for a new nest; with two moves a year about 20 % of energy intake and at
  least 6 % of worker time.

### 4.4 Tschinkel 2015 (`tschinkel2015`)

**Opened:** author PDF, *Journal of Bioeconomics* 17, 271–291.

- Nest size grows with colony size; ants are usually more crowded deep in the nest and move up
  and down to track conditions.
- Natural fire-ant nests have dozens to hundreds of chambers averaging about 5 cm², which limits a
  work group to about 200 ants (citing Cassill et al. 2002).
- In harvester ants brood is mostly in the bottom third of the nest, seeds above it, foragers
  only in the top 10–15 cm; many species move brood into and out of near-surface chambers or
  under stones on a daily cycle.

## 5. Pielström & Roces 2014 (digging and soil moisture, *Atta vollenweideri*)

**Opened:** full text, PLoS ONE 9(4) e95658, via PMC3991694 (`pielstrom2014`).

Seven clay–water mixtures, 14–26 % gravimetric water (14 % hard and brittle, 26 % very soft and
sticky).

| Measure | Result |
| --- | --- |
| First choice of digging site (56 trials) | rises with moisture: 24 % chosen 37.5 %, 22 % chosen 30 %; 26 % chosen only 5 % |
| Time to excavate one pellet | 40.7 ± 24.4 s at 14 %; longest 60.3 ± 41.6 s at 18 %; 9.3 ± 4.1 s at 26 % |
| Individual excavation rate | 0.07 mg/s at 14 %; 0.03 mg/s at 18 %; 0.20 ± 0.16 mg/s at ≥ 22 % |
| Pellet mass | 2.2 mg at 14–16 %; excavated 2.7 mg, carried 4.9 mg above 16 %; heaviest at 22 % (3.7 / 5.2 mg) |
| Group excavation over 48 h (subcolonies) | maximum 136 g at 20.3 %, minimum 4 g at 26.0 %; fitted optimum 20.7 % |
| Worker mass | median 3.0 mg |

- **(derived)** Individual rate, driest vs wettest acceptable clay: 0.20 / 0.07 = 2.9× faster
  when wet; the slowest point is in between (18 %). Group output collapses near saturation.

## 6. Dussutour, Fourcassié, Helbing & Deneubourg 2004 (*L. niger* traffic)

**Opened:** arXiv preprint cond-mat/0403142 of *Nature* 428, 70–73, including the Fig. 2 page
(`dussutour2004`).

- Five queenless *L. niger* colonies of 500 workers, starved four days, recruited to 1 M sucrose
  over a diamond-shaped bridge with two branches of width 10.0, 6.0, 3.0 or 1.5 mm (12 runs
  each). The legend says the widths mimic underground galleries and plant stems.
- Flow over the bridge peaked at about 30–35 ants per minute in the first 10 minutes and settled
  at about 10–15 per minute after 30 minutes, **the same for all four widths (read from Fig. 2)**;
  traffic volume did not differ between widths (ANOVA, P = 0.69).
- At 10 mm most ants used one branch; at ≤ 6 mm most runs used both branches equally. The switch
  is driven by head-on "pushing", which was almost never seen on 10 mm and was frequent and
  proportional to flow on narrow branches. Opposite directions were not separated into lanes.
- The model puts the switch below the capacity flow, so narrow passages keep reserve capacity.

**For M2:** a passage 1.5 mm wide (about an ant's width) carried about 15–17 ants per minute per
branch without a measurable loss of colony flow, and crowding was relieved by spreading over
parallel routes rather than by jams.

## 7. Kleineidam & Roces 2000 and Kleineidam, Ernst & Roces 2001 (nest CO₂, *Atta vollenweideri*)

**Opened:** both author copies on the Konstanz repository (KOPS): *Insectes Sociaux* 47,
241–248 (`kleineidam2000`) and *Naturwissenschaften* 88, 301–305 (`kleineidam2001`).

- Mature field nests: CO₂ below 2.8 % at all depths sampled, down to 2 m; mean below 1 % in the
  fungus-chamber zone, about 2 % in the dump-chamber zone. One mature nest: 0.80 % at 2.0 m and
  0.90 % at 0.5 m. A small nest: mean 2.44–2.50 % at 1.2 m.
- When a small colony closed its openings during heavy rain, CO₂ rose from 1.09 % to 5.69 %
  within the closure; in the lab, total occlusion raised CO₂ from 1.88 % to 3.75 % in 6 h.
- The introduction quotes 0.05 % (normal) to 15 % CO₂ in nests of social insects.
- Nest air relative humidity was always above 90 %, although air in tunnels near the surface was
  sometimes hot and dry; 1 m below the surface tunnel air never exceeded 30 °C.
- In a closed-loop lab colony (*Atta sexdens*) up to about 7 % CO₂, colony respiration fell (the
  authors attribute it to the fungus) and "observations indicated no noticeable changes in ant
  activity".
- Ventilation is wind-driven; in autumn colonies close about 90 % of entrances (2001 paper,
  citing Jonkman 1980).

**Related, abstract only:** Halboth (2018, Würzburg dissertation, `halboth2018`): elevated CO₂
"hardly affect[s] the digging rate", but workers prefer to dig where CO₂ is lower.

## 8. Roces & Núñez 1989 and 1996 (brood translocation by temperature), plus two related papers

- **Roces & Núñez 1989** (*Oecologia* 81, 33–37): metadata confirmed; the abstract pages
  refused access. Not used.
- **Roces & Núñez 1996** (`roces1996`), *Physiological Entomology* 21, 138–142, **abstract only**:
  in a stable 20–40 °C gradient under LD 12:12, *Camponotus mus* nurses put the brood at
  **30.8 °C in the middle of the light period and 27.5 °C 8 h later**, an endogenous daily rhythm;
  when the temperature cycle matched the expected pattern, no translocation occurred.
- **Porter & Tschinkel 1993** (`porter1993`), *Behav. Ecol. Sociobiol.* 32, 321–329, **opened**
  (author PDF): well-fed *Solenopsis invicta* colonies grow fastest near 32 °C and choose 31 °C
  for brood; about 30 % of workers stay cooler than the brood; food-limited colonies choose
  30 °C for brood; respiration roughly doubles per 10 °C (introduction, citing earlier work).
- **Anderson & Munger 2003** (`anderson2003`), *Western North American Naturalist* 63(1), 17 ff.,
  **abstract only**: *Pogonomyrmex salinus* nurses moved brood from 21–22 °C to soil at
  29–36 °C; shading the mound at dawn reduced brood near the surface.

No *Lasius* brood-temperature preference figure was found.

## 9. Keller & Passera 1989 and Tschinkel 1993 (founding queen reserves)

- **Keller & Passera 1989** (*Oecologia* 80, 236–240): metadata only; no copy reachable. A
  companion paper (Keller & Passera 1990, *Insectes Sociaux* 37) is on the Lausanne repository
  but the repository blocked automated access. Not used.
- **Tschinkel 1993** (`tschinkel1993`), *Behav. Ecol. Sociobiol.* 33, 209–223, **opened**
  (author PDF of the JSTOR scan). Claustral *S. invicta* queens, field and lab, founding period
  30 days at 30 °C (lab) or 30–40 days (field plates):
  - initial queens: live 15.4 mg, dry 8.01 mg, lean 4.47 mg, fat 3.55 mg (dry matter 51.7 %);
  - during founding queens lost a mean 8.55 mg live mass (**about 54 %**), 64 % of dry mass, 57 %
    of lean mass, **73 % of fat** and **67 % of energy**; fat fell from about 44 % to 33 %
    (of dry mass);
  - after a fixed cost of 1.5–2.8 mg live mass before the first offspring, queens made
    0.31 mg dry progeny per mg live mass lost, i.e. **about 0.6 mg dry progeny per mg dry mass
    lost**; in energy, 0.34 J of progeny per J lost;
  - maintenance cost **0.029 J per mg lean mass per hour** (at 30 °C, unpublished data quoted in
    the paper); over 70 % of the 90 J fixed loss is maintenance;
  - the more minims a queen raised, the smaller they were and the faster they developed.

**(derived) Founding metabolism check for the game.** Assume a *L. niger* queen of 12 mg fresh
(M1 `queenFreshMassMg`) with the fire-ant lean share (4.47 / 15.4 = 29 %): 3.5 mg lean →
0.029 × 3.5 × 24 = 2.4 J per day at 30 °C, about 1.7 J per day at 25 °C with the doubling per
10 °C of `porter1993` (×2^−0.5). At 16.5 J/mg sucrose (M1) that is about 100 µg sugar per day,
**0.8× the game's 130 µg/d queen rest rate**, not 0.3×. The assumption about lean share is the
weak link (*L. niger* queen composition is not known to me).

## 10. Kipyatkov & Lopatina (brood development vs temperature, *L. niger*)

- The relevant paper is Kipyatkov, Lopatina, Imamgaliev & Shirokova (2004), "Effect of
  temperature on rearing of the first brood by the founder females of the ant *Lasius niger*:
  latitude-dependent variability of the response norm", *Journal of Evolutionary Biochemistry
  and Physiology* 40(2), 165–175 (St Petersburg University portal; DOI
  10.1023/B:JOEY.0000033808.45455.75). Abstract withheld in OpenAlex and Semantic Scholar;
  publisher refused access. The only accessible content is the Semantic Scholar machine summary
  (northern populations' development is more temperature-dependent), which is not citable.
- The open Kipyatkov & Lopatina 2002 paper in *European Journal of Entomology* is on *Myrmica*,
  not *Lasius*.
- **Gap unresolved: there is still no accessible peer-reviewed egg / larva / pupa duration for
  *L. niger* at 25 °C.** Ant-keeping care sheets give conflicting figures and are not used.

**Partial substitute (sp, founding total only).** Szabó, Nagy & Tartally 2023 (`szabo2023`),
*Biological Journal of the Linnean Society* 142(4), 397–401, **opened** (publisher page):
240 *L. niger* queens collected after the flight on 6 July 2021, kept dark at 24.5 ± 0.5 °C; the
run "lasted for 7 weeks (49 days; a week after the first workers appeared with some queens)", so
the **first nanitics appeared about 42 days after the flight** at 24.5 °C. Fed queens raised more
pupae and workers (regression coefficients only; no group means in the text).

## 11. Ugelvig & Cremer 2007 and Konrad et al. 2012 (social immunity, *Lasius neglectus*)

- **Ugelvig & Cremer 2007** (*Current Biology* 17, 1967–1971): metadata confirmed; Cell Press
  refused access. Not used.
- **Konrad et al. 2012** (`konrad2012`), *PLoS Biology* 10(4) e1001300, **opened** in full via
  PMC3317912. *L. neglectus* workers; one worker exposed to *Metarhizium anisopliae* (0.3 µl of
  10⁹ conidia/ml = LD50 for isolated ants) kept with 5 naive nestmates and 3 larvae in a 5.5 cm
  dish:
  - isolated exposed ants alive: 10/10 at day 1, 8/10 at day 3, **4/10 at day 5**;
  - conidia found on 37 % (17/45) of nestmates after 2 days of contact, mostly on antennae and
    legs (picked up while grooming);
  - surface sterilisation 3 h after exposure prevented any infection; the pathogen lost its
    transferability within 48 h;
  - internal low-level infections in 64 % of nestmates at days 3 and 5, but **only 2 % (3/150)
    of nestmates died** of infection, against about 50 % of directly exposed ants: the effect is
    strongly dose-dependent;
  - allogrooming of exposed ants was raised in the first 2 days only.
- **Pull et al. 2018** (`pull2018`), *eLife* 7 e32073, **opened** in full via PMC5760203
  (*L. neglectus*, *Metarhizium brunneum*):
  - conidia attach, germinate and **penetrate the cuticle within 24–48 h**; a non-infectious
    incubation (blastospore stage) of **1–2 days** follows; after the host dies the fungus grows
    through the corpse and **sporulates 1–3 days later**, releasing millions of conidia (up to
    12 million per cadaver, citing Hughes et al. 2002);
  - ants kept 30 days with a sporulating pupa died of infection in **42 %** of cases; none with a
    disinfected pupa;
  - ants detect infected pupae during incubation by chemical cues and destroy them
    ("destructive disinfection"); 1 day of this did not stop sporulation, 5 days largely did.
- **Stroeymeyt et al. 2018** (*Science* 362, 941–945), already in the bibliography, abstract
  read: *L. niger* colonies exposed to a fungal pathogen change their contact network in ways
  that inhibit transmission (qualitative; no full text reachable).

## 12. Sommer & Hölldobler 1995, Seifert 2018, Brian 1977

- **Sommer & Hölldobler 1995** (*Animal Behaviour* 50, 287–294): metadata confirmed by Crossref
  (DOI 10.1006/anbe.1995.0244); no abstract in the indexes, full text not reachable. Not used.
- **Seifert 2018** and **Brian 1977**: books, no accessible text. Not used.
- *L. niger* nest depth and chamber size: no field measurement was found. A Geoderma paper on
  *Lasius neoniger* nest structure (Wang et al. 1995) is paywalled and its abstract is withheld,
  so its figures were not used.

---

## 13. Leads not accessible (and why)

| Lead | What was seen | Why not used |
| --- | --- | --- |
| Rasse & Deneubourg 2001 | metadata; Semantic Scholar machine summary | Springer bot check; abstract withheld by publisher |
| Buhl et al. 2004 | metadata | Springer bot check; HAL bot check (Anubis) |
| Dussutour, Deneubourg & Fourcassié 2005 (*JEB*, *L. niger* bidirectional traffic) | metadata | journal behind Cloudflare check; HAL bot check |
| Roces & Núñez 1989 | metadata | Springer; UBA digital library bot check; SIU portal 429 |
| Keller & Passera 1989 (and 1990) | metadata | Springer; Unil Iris CAPTCHA |
| Kipyatkov et al. 2004 (*L. niger* first brood vs temperature) | metadata | Springer; abstract withheld; no repository copy |
| Ugelvig & Cremer 2007 | metadata | Cell Press 403 |
| Sommer & Hölldobler 1995 | metadata | Elsevier; no abstract in indexes |
| Fjerdingstad & Keller 2004 (*Evolution*, *L. niger* queen mass and brood at first eclosion) | abstract (qualitative) | Unil Iris CAPTCHA for the full text; would give *L. niger* queen fresh mass |
| Wang et al. 1995 (*L. neoniger* nest structure) | metadata | Elsevier 403; abstract withheld |
| Seifert 2018; Brian 1977 | — | books |
| MyrmeNews 7: 69–76 (Kipyatkov et al. 2005) | — | Zobodat 403; probably *Myrmica* |

The care-sheet figures for *L. niger* brood stages (several hobby shops) were found but are not
sources under the bibliography rules.

---

## 14. Proposal table (for the game-designer)

Row ids are those of `m2-nest-numbers.md`; *new* marks a row that file does not have. "Keep"
means the value is supported and only the source, confidence or range changes.

| Row id in m2-nest-numbers.md | Current | Proposed value | Range | Source key | Conf | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `comfortAreaPerEntityCm2` (§6.1) | 0.5, des | keep 0.5 | 0.25–1.0 | toffin2009, toffin2010 | sp | Real *L. niger* quasi-2D nests (2 mm layer, one ant high): 0.25–0.40 cm² per worker (groups of 300 and 50), 0.31–0.33 in the 2010 runs. Game counts brood too and has 3× taller rooms; per worker the game's 1.15 cm² is the lab value × the vertical exaggeration. |
| nest air after one game year (§6.1) | 1,700 cm², des | keep | 1,000–3,500 | toffin2009, mikheyev2004, tschinkel2004 | rel | Supported by the scaling below; no change. |
| *new* `nestSizeScalingExponentRatio` (for `fm nest` F8 and F10) | — | 0.9 | 0.73–1.0 | toffin2009 (0.73, *L. niger* lab), tschinkel2004 (0.87), mikheyev2004 (0.96) | rel | Nest volume ∝ workers^b. A band check: doubling workers should add 66–100 % air. *L. niger* lab groups are sublinear; field nests of two species near linear. |
| *new* check "digging stops at a set size" | — | qualitative | — | toffin2009, toffin2010, gautrais2014 | sp | Digging decays to zero at a group-size-dependent area (c_S ≈ 15 cm² for 50 workers). Matches ADR-006 crowding-driven digging; no change needed. |
| `grainDigS` CLAY (§1.2) | 6.0 s, des | 4.0 s | 2.6–6.0 | toffin2010 | sp (ratio) | *L. niger* in a moist 25 % clay mix took 1.31× as long as in sand to dig the same final area (β 14.5 vs 11.1 h). Game clay is purer than that mix, so 2× topsoil (4.0 s) rather than 3×; keep 6.0 only if "clay is slow" is a design goal. |
| `moistureDigFactorQ8` CLAY (§1.2) | 768 / 256 / 512, des | keep 768 / 256 / 512 | dry 512–1024, wet 256–1024 | pielstrom2014 | rel | *Atta* individual rate in dry clay is 2.9× slower than in wet clay (supports dry ×3). In wet clay individuals dig fastest, but group output collapses near saturation (4 g vs 136 g); the game's rain-soaked "wet" ×2 is the group-level reading. |
| `moistureDigFactorQ8` TOPSOIL (§1.2) | 384 / 256 / 320, gen | keep | as now | mikheyev2004, pielstrom2014 | rel | *F. pallidefulva* removed more sand when the sand was moister (r = 0.33); *Atta* prefer moist clay but avoid the wettest (26 %). |
| *new* check digging share of the workforce (§1.6 item 3) | 2–3 %, des | keep | 2–10 % | mikheyev2004, tschinkel2004 | rel | *F. pallidefulva*: at least 6 % of worker time for two moves a year; *P. badius*: a minority dig, and diggers dig consistently (82 % of old, 19 % of young workers seen carrying soil). Supports DIG as a persistent role. |
| *new* field-guide values for §1.6 item 2 (digger cycle) | — | load ≈ 30 % of body mass; loading ≈ 15 s; climb ≈ 3 cm/s | — | mikheyev2004 | rel | *F. pallidefulva* at 28 °C. For a 1.54 mg *L. niger* worker that is about 0.5 mg per load **(derived)**; one game grain (≈ 160 mg) stands for about 350 real loads. |
| `nestDepthTypicalCm` (§4.1) | 40, des | keep 40 | 25–100 | mikheyev2004, tschinkel2003, tschinkel2004 | rel | *F. pallidefulva* 30–45 cm for 92–2,946 workers; small *Aphaenogaster* nests 20–30 cm; incipient *P. badius* 29–37 cm. *L. niger* figure still unknown. |
| `chamberShape` (§4.1) | qualitative, gen | flat, horizontal chambers on descending tunnels; **top-heavy**: > 50 % of chamber area in the top quarter, about 40 % in the top tenth | — | tschinkel2003, tschinkel2004, mikheyev2004 | rel | Volume falls exponentially with depth at every colony size. Suggest a `fm nest` band: ≥ 50 % of room air above a quarter of the nest's maximum depth. |
| *new* `chamberHeightRealMm` (field guide) | — | 10–15 mm in ants of 5–8 mm | — | mikheyev2004 (15 ± 1.4), tschinkel2004 (≈ 10) | rel | Not a sim value; confirms "low, flat chambers". *L. niger* (smaller) presumably lower; `des`. |
| `tunnelWidthRealMm` (§4.1) | 3–5, des | keep 3–5 | 2–8 | mikheyev2004 (13 ± 1.4 mm), gautrais2014 (10.4 mm) | des | Measured widths are for larger ants; no *L. niger* figure. The real ratio of chamber height to tunnel width (15 : 13) shows tunnels nearly as high as chambers. |
| `foundingShaftDepthCm` (§3.2) | 10, des | keep 10 | 5–20 | tschinkel2003 | rel (weak) | Founding *P. badius* nest: one chamber at the end of a 20 cm vertical tunnel (a large ant in deep sand). No *L. niger* figure. |
| `tunnelAntsPerCmWidth` (§6.2) | 5, des | keep 5 | 3–8 | dussutour2004 | sp (qualitative) | *L. niger* passages 1.5–10 mm wide carried the same colony flow (peak ≈ 30–35 ants/min, read from figure); narrow passages are relieved by spreading over parallel routes, not by jams. The game's capacity (≈ 3.7 ants/s each way per cell) is well above observed demand; keep. |
| `co2MinSpeedQ8` (§5.3) | 128 (×0.5), des | 192 (×0.75) | 128–256 | kleineidam2000, mikheyev2004, halboth2018 | rel | No noticeable activity change at up to ≈ 7 % CO₂ (*Atta*); 0.4 % CO₂ did not change digging (*F. pallidefulva*); CO₂ hardly changes dig rate but steers where ants dig (*Atta*, abstract). A milder slowdown keeps "too few shafts" a nuisance, not a halving. Design choice. |
| *new* field-guide CO₂ values (§5.3, §10) | — | soil-nest air from ≈ 0.04 % near the surface to ≈ 0.2 % at 1.2 m (harvester ant); 1–2.5 % in large leaf-cutter nests; up to 5–6 % when entrances are closed; 0.05–15 % reported across social insects | — | tschinkel2004, kleineidam2000 | rel | Field-guide text only; the sim index stays dimensionless. |
| `broodHumidityMaxQ8` (§5.2) / N1 | 255 (no cap), des | keep 255 | 230–255 | kleineidam2000 | rel | Nest air in *Atta* nests was always above 90 % RH. Supports N1 (no upper humidity limit for brood). |
| `broodOptimumC` (§5.1) | 26, gen | 28 | 26–31 | roces1996, porter1993, anderson2003 | rel | Nurses of three species put brood at 27.5–31 °C (*C. mus* 30.8 / 27.5 day-night; *S. invicta* 31; *P. salinus* 29–36). No *Lasius* value; the spec's 24–28 band is at the cool end. |
| `pupaPreferredC` (§5.1) | 28, rel | keep 28 | 27–31 | kadochova2014, roces1996 | rel | Unchanged; the new sources agree. |
| *new* `broodDayNightOffsetC` (M3) | — | 3 | 2–4 | roces1996 | rel | *C. mus* nurses choose about 3.3 °C warmer for brood at midday than at night, an endogenous rhythm. For M3 brood translocation. |
| `foundingQueenMassLossFraction` (§3.4) | 0.4, gen | 0.5 | 0.4–0.65 | tschinkel1993 | rel | Claustral *S. invicta* queens lose 54 % of live mass, 64 % of dry, 73 % of fat, 67 % of energy. Field-guide fact. |
| `foundingQueenMetabolismRatio` (§3.4) | 0.3, des | 0.75 | 0.5–1.0 | tschinkel1993, porter1993 | rel (derived) | Sealed fire-ant queens spend 0.029 J per lean mg per h at 30 °C; scaled to a 12 mg queen at 25 °C this is ≈ 100 µg sugar/d, 0.8× the game's rest rate (§9 derivation; lean share assumed). A strong depression (0.3) is not supported. |
| `foundingReserveUgSugar` (§3.4) | 800, derived | 1,200 if the row above is accepted | 1,000–1,500 | derived | des | Budget redone: upkeep 130 × 0.75 × 5.0 = 488; + larval sugar 274 + nanitic upkeep 150 = 912; × 1.3 margin = 1,186. |
| *new* `queenToBroodDryEfficiencyRatio` (check for §3.4) | — | 0.6 | 0.3–0.6 | tschinkel1993 | rel | 0.6 mg dry progeny per mg dry queen mass lost (0.34 J per J) after a fixed cost of 1.5–2.8 mg live mass. Supports the prey-equivalent unit argument of §3.4 (queen tissue converts about twice as well as larvae convert prey at 30 %). |
| sealing → first nanitic (§3.1, N2) | 50 real days, gen | 42 | 40–50 | szabo2023 | sp | First *L. niger* workers appeared about 42 days after the flight at 24.5 °C ("with some queens", so the earliest). Either shorten founding egg → adult to about 40 days, or keep 50 as the batch mean; the first eclosion should come by about day 42. |
| egg → adult, founding (§3.3) | 48 real days, gen | 40 | 36–48 | szabo2023, tschinkel1993 | sp (total only) | Follows from the row above (first egg about 2 days after sealing). Nanitic broods develop faster when more minims are raised (*S. invicta*). The M1 colony stage split (12 / 18 / 18) remains unsourced (§10). |
| `exposedCarryRealDays` (§7.2) | 1, des | keep 1 | 1–2 | pull2018, konrad2012 | rel | Penetration within 24–48 h; transferability lost within 48 h; sterilising after 3 h prevents infection. |
| `infectionLethalRealDays` (§7.2) | 5, des | keep 5 | 3–7 | konrad2012, pull2018 | rel | At LD50, 20 % of isolated *L. neglectus* dead by day 3, 60 % by day 5; incubation 1–2 days after penetration. |
| `infectionKillFraction` (§7.2) | 0.6, des | keep 0.6 for room (cadaver) exposure | 0.4–0.6 | konrad2012, pull2018 | rel | About 50 % at the LD50 dose; 42 % of ants housed with a sporulating pupa died. |
| *new* `contactInfectionKillFraction` | — | 0.05 | 0.02–0.1 | konrad2012 | rel | Infections picked up from an exposed nestmate are low-dose: 64 % of nestmates infected, 2 % died. One more key; without it, contact spread is far too lethal. |
| `contactTransmissionFraction` (§7.2) | 0.05 per contact, des | keep (des) | 0.01–0.2 | konrad2012 | des | Anchor for tuning: over 2 days, 37 % of 5 nestmates sharing a 5.5 cm dish with one exposed worker carried conidia. |
| `corpseInfectiousAfterRealDays` (§7.2) | 3, des | 2 | 1–3 | pull2018 | rel | Sporulation 1–3 days after host death. |
| `roomExposurePerCorpsePerRealDay` (§7.2) | 0.02, des | keep (des) | 0.005–0.1 | pull2018 | des | Anchor for band D2: 42 % infection deaths among 5 ants kept 30 days with one sporulating pupa. |
| `groomingClearFraction` (§7.2) | 0.20, des | keep (des) | 0–0.5 | konrad2012 | des | Allogrooming of exposed ants rises in the first 2 days; no per-contact efficacy measured in the papers read. |
| `eggDurationRealDays` / `larvaDurationRealDays` / `pupaDurationRealDays` (M1) | 12 / 18 / 18, gen | no change | — | — | — | Gap unresolved (§10): Kipyatkov et al. 2004 is the source but was not reachable. |

## 15. Summary of the most important changes

1. **Founding metabolism**: the 0.3× sealed-queen rate is not supported; fire-ant data put a
   sealed queen's upkeep near the normal rest rate (proposed 0.75×), which raises the founding
   sugar reserve from 800 to about 1,200 µg.
2. **Founding duration**: *L. niger* queens at 24.5 °C had their first workers about 42 days after
   the flight (not 50).
3. **Queen mass loss**: 0.4 → 0.5 (fire ant: 54 % of live mass, 73 % of fat).
4. **Nest size**: the game's 0.5 cm² per entity is backed by *L. niger* lab nests (0.25–0.40 cm²
   per worker in a one-ant-high layer); nest volume follows worker number with an exponent of
   0.73–1.0; real nests are top-heavy (> 50 % of chamber area in the top quarter).
5. **Clay**: *L. niger* digs a moist clay–sand mix only 1.3× slower than sand (proposed clay
   `grainDigS` 6 → 4 s); dry clay is about 3× slower than wet clay per worker (*Atta*), which
   supports the dry factor.
6. **CO₂**: real nests reach 1–6 % CO₂ without a noticeable activity drop; proposed milder
   slowdown (×0.75 at index 255 instead of ×0.5).
7. **Disease**: the timeline (penetration 1–2 days, death in 3–7 days, sporulation 1–3 days after
   death) is now sourced; contact-acquired infections are low-dose and rarely kill (2 %), which
   argues for a separate contact kill fraction.
8. **Still open**: *L. niger* brood stage durations at 25 °C, *L. niger* nest depth and chamber
   size in the field, *L. niger* queen mass and fat share, and tunnel width in *Lasius*.
