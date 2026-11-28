# Bibliography (source keys for data files and the field guide)

- Status: Draft, started for M1. Owner: game-designer.
- Date: 2026-11-28
- Used by: `docs/design/m1-colony-numbers.md`; later every `sources` field in `packages/data`
  (spec §13) and every field-guide entry.

## Rules

- Written without web access. Each entry has a **status**:
  - `verified`: I am certain of authors, year, title and what the work covers. Claims attributed
    to it in this repo are still general (no page numbers) and should be checked against the
    text before release.
  - `to verify`: I believe the work exists with these details, but authors, year, journal,
    volume, pages, or what exactly it reports may be wrong. Check before any value or
    field-guide sentence that cites it ships.
- No page numbers are given anywhere, and no precise figure is attributed to a `to verify`
  entry. Where a value in the numbers file is not backed by a source, it is marked `des` (design
  estimate) there.
- Keys: first author's surname in lower case (no diacritics) plus year, with a letter suffix if
  needed. Keys are stable once used in a data file; corrections change the entry, not the key.
- The "Used for" column lists what the numbers file or the field guide uses the source for.
  The reviewer should confirm that the source supports that use.

## Entries

| key | reference | status | used for |
| --- | --- | --- | --- |
| `holldobler1990` | Hölldobler, B. & Wilson, E. O. (1990). *The Ants*. Belknap Press of Harvard University Press, Cambridge, MA. | verified | General ant biology: trophallaxis and the crop, polyethism, brood care and cannibalism, necrophoresis and refuse, colony life cycle, queen longevity records. |
| `holldobler2009` | Hölldobler, B. & Wilson, E. O. (2009). *The Superorganism: The Beauty, Elegance, and Strangeness of Insect Societies*. W. W. Norton, New York. | verified | Background on colony-level organisation; not yet cited for a value. |
| `wilson1971` | Wilson, E. O. (1971). *The Insect Societies*. Belknap Press of Harvard University Press, Cambridge, MA. | verified | Crop and proventriculus as social stomach; general social-insect background. |
| `oster1978` | Oster, G. F. & Wilson, E. O. (1978). *Caste and Ecology in the Social Insects*. Princeton University Press, Princeton, NJ. | verified | Founding, ergonomic and reproductive phases of colony growth. |
| `seifert2007` | Seifert, B. (2007). *Die Ameisen Mittel- und Nordeuropas*. lutra Verlags- und Vertriebsgesellschaft, Tauer. (English edition: Seifert, B. (2018). *The Ants of Central and North Europe*. lutra.) | to verify | *L. niger* worker and queen body size; colony size; species identity notes. Year, publisher place and edition to verify. |
| `boomsma1982` | Boomsma, J. J., van der Lee, G. A. & van der Have, T. M. (1982). On the production ecology of *Lasius niger* (Hym., Formicidae) in successive coastal dune valleys. *Journal of Animal Ecology* 51, 975–991. | to verify | Lead for *L. niger* colony size and annual production; no figure taken from it yet. |
| `sommer1995` | Sommer, K. & Hölldobler, B. (1995). Colony founding by queen association and determinants of reduction in queen number in the ant *Lasius niger*. *Animal Behaviour* 50, 287–294. | to verify | Pleometrosis (joint founding by several queens) in *L. niger* and reduction to one queen. |
| `kutter1969` | Kutter, H. & Stumper, R. (1969). Hermann Appel, ein leidgeadelter Entomologe (1892–1966). *Proceedings of the VI Congress of the International Union for the Study of Social Insects*, Bern, 275–279. | to verify | Laboratory *L. niger* queen that lived about 28¾ years. The record itself is widely cited (e.g. in `holldobler1990`); the bibliographic details of the original are from memory. |
| `kramer2015` | Kramer, B. H., Schrempf, A., Scheuerlein, A. & Heinze, J. (2015). Ant colonies do not trade-off reproduction against maintenance. *PLoS ONE* 10(9), e0137969. | to verify | Named by the owner as a study of *L. niger* worker lifespan. I could not confirm the species or what it reports; no value is taken from it. |
| `beckers1990` | Beckers, R., Deneubourg, J. L., Goss, S. & Pasteels, J. M. (1990). Collective decision making through food recruitment. *Insectes Sociaux* 37, 258–267. | to verify | Collective choice of the richer food source in *Lasius niger* (field guide, trail recruitment). |
| `beckers1992` | Beckers, R., Deneubourg, J. L. & Goss, S. (1992). Trails and U-turns in the selection of a path by the ant *Lasius niger*. *Journal of Theoretical Biology* 159, 397–415. | to verify | Trail and path selection in *L. niger* (M0 background). |
| `beckers1993` | Beckers, R., Deneubourg, J. L. & Goss, S. (1993). Modulation of trail laying in the ant *Lasius niger* (Hymenoptera: Formicidae) and its role in the collective selection of a food source. *Journal of Insect Behavior* 6, 751–759. | to verify | Trail laying scaled to food quality (field guide; M0 deposit rule). |
| `portha2002` | Portha, S., Deneubourg, J. L. & Detrain, C. (2002). Self-organized asymmetries in ant foraging: a functional response to food type and colony needs. *Behavioral Ecology* 13, 776–781. | to verify | *L. niger* recruitment depending on food type and colony need (two forage stimuli, section 8). |
| `mailleux2000` | Mailleux, A.-C., Deneubourg, J. L. & Detrain, C. (2000). How do ants assess food volume? *Animal Behaviour* 59, 1061–1069. | to verify | Crop loads of *L. niger* foragers in relation to food drop size. No figure taken; reviewer to supply crop volume. |
| `dussutour2009` | Dussutour, A. & Simpson, S. J. (2009). Communal nutrition in ants. *Current Biology* 19, 740–744. | to verify | Colony-level regulation of protein and carbohydrate intake; costs of excess protein to workers. |
| `dussutour2008` | Dussutour, A. & Simpson, S. J. (2008). Carbohydrate regulation in relation to colony growth in ants. *Journal of Experimental Biology* 211, 2224–2232. | to verify | Background for carbohydrate regulation and colony growth; not yet cited for a value. |
| `cook2010` | Cook, S. C., Eubanks, M. D., Gold, R. E. & Behmer, S. T. (2010). Colony-level macronutrient regulation in ants: mechanisms, hoarding and associated costs. *Animal Behaviour* 79, 429–437. | to verify | Macronutrient regulation in fire ants (field guide, two nutrients). |
| `csata2019` | Csata, E. & Dussutour, A. (2019). Nutrient regulation in ants (Hymenoptera: Formicidae): a review. *Myrmecological News* 29, 111–124. | to verify | Review of protein : carbohydrate regulation; place to look for a *Lasius* intake target. |
| `bonabeau1996` | Bonabeau, E., Theraulaz, G. & Deneubourg, J.-L. (1996). Quantitative study of the fixed threshold model for the regulation of division of labour in insect societies. *Proceedings of the Royal Society of London B* 263, 1565–1569. | to verify | Fixed response-threshold model, response function s²/(s²+θ²). |
| `theraulaz1998` | Theraulaz, G., Bonabeau, E. & Deneubourg, J.-L. (1998). Response threshold reinforcement and division of labour in insect societies. *Proceedings of the Royal Society of London B* 265, 327–332. | to verify | Threshold variation and specialisation. |
| `gordon1996` | Gordon, D. M. (1996). The organization of work in social insect colonies. *Nature* 380, 121–124. | to verify | Overview of task allocation without central control. |
| `robinson1992` | Robinson, G. E. (1992). Regulation of division of labor in insect societies. *Annual Review of Entomology* 37, 637–665. | to verify | Age polyethism and its flexibility (accelerated foraging when foragers are lost). |
| `seeley1982` | Seeley, T. D. (1982). Adaptive significance of the age polyethism schedule in honeybee colonies. *Behavioral Ecology and Sociobiology* 11, 287–293. | to verify | Rationale "risky work to older workers" (honeybees); background, not yet cited for a value. |
| `mersch2013` | Mersch, D. P., Crespi, A. & Keller, L. (2013). Tracking individuals shows spatial fidelity is a key regulator of ant social organization. *Science* 340, 1090–1093. | to verify | Nurse → cleaner → forager groups that change with age (*Camponotus fellah*). |
| `charbonneau2015` | Charbonneau, D. & Dornhaus, A. (2015). Workers "specialized" on inactivity: behavioral consistency of inactive workers and their role in task allocation. *Behavioral Ecology and Sociobiology* 69, 1459–1472. | to verify | Large and consistent inactive share of workers (*Temnothorax*). |
| `charbonneau2017` | Charbonneau, D., Sasaki, T. & Dornhaus, A. (2017). Who needs "lazy" workers? Inactive workers act as a "reserve" labor force replacing active workers, but inactive workers are not replaced when they are removed. *PLoS ONE* 12(9), e0184074. | to verify | Inactive workers as a reserve (field guide, idle reserve). |
| `wilson1957` | Wilson, E. O. & Eisner, T. (1957). Quantitative studies of liquid food transmission in ants. *Insectes Sociaux* 4, 157–166. | to verify | Spread of labelled liquid food through colonies. |
| `greenwald2015` | Greenwald, E., Segre, E. & Feinerman, O. (2015). Ant trophallactic networks: simultaneous measurement of food intake by individual members of the colony. *Scientific Reports* 5, 12496. | to verify | Individual-level food flow through trophallaxis (*Camponotus*). |
| `wilson1958` | Wilson, E. O., Durlach, N. I. & Roth, L. M. (1958). Chemical releasers of necrophoric behavior in ants. *Psyche* 65, 108–114. | to verify | Oleic acid (decomposition products) releases corpse removal in harvester ants; live ants daubed with it are carried out; delay after death. |
| `choe2009` | Choe, D.-H., Millar, J. G. & Rust, M. K. (2009). Chemical signals associated with life inhibit necrophoresis in Argentine ants. *Proceedings of the National Academy of Sciences USA* 106, 8251–8255. | to verify | "Signals of life" that fade after death (about an hour) in *Linepithema humile*. |
| `hart2002` | Hart, A. G. & Ratnieks, F. L. W. (2002). Waste management in the leaf-cutting ant *Atta colombica*. *Behavioral Ecology* 13, 224–231. | to verify | Separation of waste workers and refuse from the rest of the colony (midden). |
| `schmidhempel1984` | Schmid-Hempel, P. & Schmid-Hempel, R. (1984). Life duration and turnover of foragers in the ant *Cataglyphis bicolor* (Hymenoptera, Formicidae). *Insectes Sociaux* 31, 345–360. | to verify | Short foraging life of desert-ant foragers (days to weeks); basis for an outside hazard. |
| `lighton1987` | Lighton, J. R. B., Bartholomew, G. A. & Feener, D. H. (1987). Energetics of locomotion and load carriage and a model of the energy cost of foraging in the leaf-cutting ant *Atta colombica*. *Physiological Zoology* 60, 524–537. | to verify | Metabolic cost of walking and carrying loads in ants (activity factors). |
| `lighton2008` | Lighton, J. R. B. (2008). *Measuring Metabolic Rates: A Manual for Scientists*. Oxford University Press, Oxford. | verified | Method: converting O₂ uptake to energy. |
| `chown2004` | Chown, S. L. & Nicolson, S. W. (2004). *Insect Physiological Ecology: Mechanisms and Patterns*. Oxford University Press, Oxford. | verified | Insect metabolic scaling and dry-matter fraction (order of magnitude). |

## Leads (not cited for any value; for the reviewer)

- **Kipyatkov, V. E. & Lopatina, E. B.** Series of papers (1990s–2010s) on temperature and
  development rates of ant brood, including *Lasius niger*. Exact references not recalled. Best
  source for the egg, larva and pupa durations at 25 °C and for the Q10 curve (M3.1).
- **Nielsen, M. G.** Studies of energetics, respiration and production in Danish *Lasius*
  species (1970s–1980s). Exact references not recalled. Possible source for worker metabolic
  rate and colony energy budgets.
- **Detrain, C., Deneubourg, J.-L. and co-workers (Brussels).** Many experimental papers on
  *L. niger* foraging, crop loads, trail laying and corpse handling. Exact references beyond
  those listed above not recalled.
- **Tschinkel, W. R.** Sociometry papers on fire-ant colony growth (brood : worker ratios over a
  year); a template for the measurements the balance pass needs, not a *Lasius* source.
