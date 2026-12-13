# Nest detail view: departments, work and occupancy (lane NEST-DETAIL-UX)

Owner request (2026-12-13): "during simulation I want to see more detailed view of nest, type of
work, different occupancies of ants, departments in nest etc."

This document says how a player who watches the underground nest (the 2D cut-away and the 3D
slice) sees:

1. **departments**: what each room is for, named on the map;
2. **work**: what each ant is doing, as a mark that does not rely on colour alone;
3. **occupancy**: who and what is in each room, and how the colony's work changes over time.

It is a design spec. It changes no product code. The data contract is
`docs/adr/014-nest-detail-data.md` (merged the same day): per-ant task from the `visual` byte
(`taskOfVisual`), department = the room's dominant tag plus a `TAG_MASK`, a worker-side
`occupancy` message per room (protocol 7, hashes unchanged) and a client `TaskHistory` ring.
Section 2 lists the facts this design relies on and how ADR-014 settles them. Bindings: `ux-direction.md` (tokens, panel
anatomy, P2 palette, section 8), `ux-mobile.md` (bands P/L/T/D, sheets, 48 px targets),
`environments-art.md` (the 3D look), and the owner's decisions: dark and light themes, palette
P2, phones as a v1 goal, en and sk for every string, 3D as the default view with 2D selectable.

Mockup: `docs/design/mockups/nest-detail/` (static HTML/SVG; it uses the real `tokens.css`;
`?frame=desktop|phone-card|phone-layers&theme=dark|light&lang=en|sk`). Screenshots are in
`/home/claude/share/formicarium-m0/nest-detail/` (section 9).

## 1. Baseline (stub:v4 fixture, 2026-12-13)

Shots: `stubv4-{2d,3d}-{1280,390}-{dark,light}-before.png` in the share folder. Ranked:

| #   | Rank      | Finding                                                                                                                                                                                                                                                                    |
| --- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Broken    | **The 3D slice, the default view, names no room.** The slice texture carries the tag tint, but `Renderer3D.setLabels` only stores the labels, and the slice has no room outline. A player in 3D sees three coloured boxes with no legend.                                   |
| B2  | Broken    | **2D room names disappear when they do not fit.** `placeSoilLabels` hides a label wider than its room. At 390 px the queen chamber has no name, and there is no shorter fallback.                                                                                            |
| C1  | Confusing | **Colour without a key.** The room tints (`ZONE_COLORS`) appear nowhere in a legend; the Soil key lists only materials. In 2D the tint is dark and muddy (zone colour at low alpha over dug air), so queen, brood and store read as three dark boxes.                        |
| C2  | Confusing | **Every worker looks the same.** Only the crumb (sugar or prey) shows a forager. Nurses, diggers, undertakers and idle ants are identical, although the snapshot already says which is which (section 2).                                                                     |
| C3  | Confusing | **No occupancy anywhere.** The colony panel has colony-wide counts ("Workers by task", brood totals) but nothing per room, and nothing over time.                                                                                                                       |
| P1  | Cramped   | On phones (band P) the zoom stack on the right covers the right edge of the nest.                                                                                                                                                                                         |
| P2  | Polish    | Room names are bare text with a stroke; they have no plate and no icon, and they do not mark a selected room.                                                                                                                                                             |

## 2. What the client knows (facts for the architect)

Status: **client** = data exists on the client today; **sim only** = exists in the sim but is
not sent; **new** = a new sim concept. **ADR-014** = sent once lanes O1/O2 of ADR-014 land.

| Need                                   | Status   | Source / note                                                                                                                                                                                                                                                                  |
| -------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room role (department)                 | client   | `SoilRoom.tag` (dominant tag, `ZoneKind`: GENERAL, QUEEN, BROOD, STORE, MIDDEN, ENTRY, PUPA, GUARD, GRANARY; WINTER reserved). Each cell's tag is also the high nibble of the `mark` plane.                                                                                     |
| Room box, size, depth, climate, flags  | client   | `SoilRoom` x0..y1, `cells`, `depthCm`, temperature, humidity, CO₂, `flags` (FLOODED, PREFERRED_BROOD, PREFERRED_PUPA, UNSTABLE_CEILING_MOIST).                                                                                                                                |
| Exact cell-to-room map                 | sim only | `RoomMap.ids` in the sim; the client has only bounding boxes (`roomAt` in `soil-geometry.ts`). ADR-014 therefore counts per room **in the worker** (`occupancy` message), not on the main thread.                                                                       |
| Digging front                          | client   | `mark` DIG_MARK / FILL bits per cell, plus workers whose visual detail is DIG.                                                                                                                                                                                                 |
| Granary name and tint                  | client   | `ZoneKind.GRANARY = 8` exists, but `ZONE_COLORS`, `ZONE_NAMES` and `nest.zone.*` have no entry: a Messor granary is drawn and named as a plain room today.                                                                                                                      |
| Per-ant work class                     | client   | Snapshot `visual` byte, worker detail nibble (`WorkerVisual`): IDLE, FORAGE_OUTBOUND, CARRYING_SUGAR/PREY/SEED, RETURNING_EMPTY, NURSE, NURSE_WITH_PORTION, UNDERTAKER(+CORPSE), GUARD (war tasks RESPOND/RAID), DIG, TROPHALLAXIS, CALLOW, PROCESSING, RELOCATING.             |
| Scout as a distinct mark               | sim only | GUARD, STORE and SCOUT have task ids but no handler in living runs; a scouting forager is FORAGE in the sim. The 4-bit nibble is full, so a distinct scout mark needs a new bit (ADR-014 option B trigger).                                                                      |
| Storer                                 | client   | ADR-014 maps worker detail PROCESSING (seed processing, Messor) to `TaskId.STORE`. In colonies without seeds the count stays 0: foragers unload into the store themselves; a real storer task is **new**.                                                                        |
| Queen attendants (retinue)             | ADR-014  | A nurse whose `taskTarget` is the queen. Not a per-ant class (the byte cannot carry it); the occupancy row counts them per room (`QUEEN_ATTENDANTS`), and the room card shows the count.                                                                                       |
| Idle split (resting, milling, feeding) | ADR-014  | Occupancy words `IDLE_REST`, `IDLE_MILL`, `IDLE_FEED` per room. The per-ant mark stays one Idle class.                                                                                                                                                                          |
| Fighting                               | client   | `EntityFlag.FIGHTING` → `TaskId.FIGHT` (8) in `taskOfVisual`; the UI adds `colony.task.8`.                                                                                                                                                                                      |
| Brood, queens, corpses per room        | ADR-014  | Occupancy words `EGGS`, `LARVAE`, `PUPAE`, `BROOD_CARRIED`, `QUEENS`, `CORPSES`. Hungry larvae per room are not in the row; the card shows the nest's hungry count only on BROOD rooms, labelled as the nest total (or a later word).                                            |
| Ants per room by task                  | ADR-014  | Occupancy words `TASK_FIRST..TASK_LAST` (TaskId 0..8), at the 4 Hz status rate, for the nest being viewed, sent only when changed.                                                                                                                                             |
| Tags present in a room                 | ADR-014  | `TAG_MASK`: the card lists "Also tagged" for a small tagged area inside a larger room.                                                                                                                                                                                          |
| Food per room                          | new      | Stores are per nest (`storeSugar`/`storePrey` columns; nest row words STORE_SUGAR_UG/STORE_PREY_UG). The sim has no food per room. A store chamber's card shows the **nest** store, labelled as such.                                                                            |
| Colony task counts now                 | client   | Aggregates `TASK_COUNT` (8 words, ids 0..7) in every snapshot; the colony panel's "Workers by task" bar.                                                                                                                                                                        |
| Task counts over time                  | ADR-014  | Client `TaskHistory`: one sample per game hour (task counts plus eggs, larvae, pupae), 672 samples (a 28-day year), cleared on a new run and on load, not saved. A history in the save would be **new**.                                                                        |
| Room capacity, crowding                | new      | No room capacity exists. Not shown in phase 1 or 2.                                                                                                                                                                                                                             |

## 3. Design

### 3.1 Departments: the room chip

Every room carries a **chip** drawn at a constant screen size, just above the room's top-left
corner (outside the room, so it never covers ants or brood):

```
┌───────────────────────────┐   plate: --surface-panel, 1 px --line-strong, radius 5 px,
│ [■] Brood  10             │   plus a 1 px outer halo (see contrast); height 22 px
│ ▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀ │   occupancy bar (3.3), 2.5 px, inside the bottom edge
└───────────────────────────┘
 [■] = 14 px department square: the department colour, 1 px #17130e edge, glyph in #17130e
 name: 12 px, 600, --ink;  count: 12 px, --ink-muted, tabular figures (ants in the room)
```

- **Glyphs** (10 × 10 grid, filled, one colour, `<symbol>`s in the mockup's `index.html`):
  queen = crown, brood = three eggs, pupa = cocoon with a band, store = drop, granary = seed
  (to draw), midden = heap, entry = arch, guard = shield, digging front = pick. A general
  (untagged) room has a dashed empty square and the name "Room". The shape carries the meaning,
  so the chip reads in greyscale and under every colour-vision deficiency.
- **Colours** stay the existing `ZONE_COLORS` (Okabe-Ito; same in both themes, because the nest
  is underground and keeps its colours, ux-direction 8.2). Granary needs one: **`#0072b2`**
  (Okabe-Ito blue; dark glyph on it 3.57:1). Contrast of the dark glyph on each square: queen
  6.04, brood 13.98, pupa 5.40, store 8.01, midden 6.49, entry 8.21, guard 4.78, granary 3.57
  (all at least 3:1 for a graphic). The plate follows the theme; the name on it is AA (13.23 dark,
  14.62 light) and the count 7.53 / 6.18.
- **Halo.** The plate edge alone falls under 3:1 on some soils (dark plate on topsoil 1.81, light
  plate on sand 1.49). The chip gets a 1 px outer halo in the opposite tone (`#e8d9b5` at 60 %
  around the dark plate, `#17130e` at 60 % around the light one), the same two-edge rule as the
  ant badge below.
- **Level of detail** (by the room's width on screen and the chip's measured width):
  - full chip (glyph, name, count, bar) when it fits within the room width + 8 px;
  - compact chip (glyph and count) otherwise; this replaces today's "hide when too wide" (B2);
  - glyph only when the room is narrower than 24 px on screen;
  - chips never overlap each other: place them in order of room size (largest first), and a
    chip that would overlap an earlier one drops to compact, then glyph only, then hides. They
    still hide under the HUD insets as today (`overlapsInsets`).
- **Fill.** In **Departments** mode the room's air cells get its colour at 26 % over the dug-air
  colour, and the 1.2 px room outline is drawn in the department colour over the 2.5 px dark
  under-stroke (as today). General rooms get a dashed `#e8d9b5` outline at 70 % and no fill.
- **Room colour is one exclusive choice.** The climate overlay already fills the rooms. Two fills
  cannot share a room, so the nest-view panel's climate group becomes **Room colour:
  Departments | Temperature | Humidity | CO₂ | Off**, default Departments. In a climate mode the
  chips and outlines stay (names never go away), the fill shows the climate scale, and the climate
  value line under the chip stays as today.
- **Digging front.** Cells marked to dig keep their yellow hatch. A cluster of DIG marks (the
  bounding box of 4-connected marked cells) gets a pick chip "Digging" with the number of DIG
  workers within 3 cells of it. **Tunnels** (air outside any room) get no chip; ants in them count
  as "Tunnels" in the colony breakdown.
- **Observed use** (ADR-014 leaves the threshold to this doc). A room whose occupancy shows a use
  its tag does not name gets the observed glyph in a **dashed, unfilled** square next to its own
  (tagged = filled square, observed = dashed), plus a line on the card:
  - brood: eggs + larvae + pupae ≥ 5 and ≥ 20 % of the nest's brood, in a room not tagged BROOD
    or PUPA: "In use as a nursery";
  - corpses: ≥ 3 corpses in a room not tagged MIDDEN: "Corpses are piling up here";
  - queen: the queen in a room not tagged QUEEN: "The queen is here." (and her own chamber's card
    says "The queen is not in her chamber.").

  The test is applied on 3 consecutive occupancy rows (about 0.75 s) so a passing nurse does not
  flicker the glyph.
- **Selected room** (inspect): a 2.5 px `--accent` ring 3 px outside the room, and the chip plate
  edge turns `--accent-line`.

**3D slice.** The same chips are drawn over the 3D view, anchored at the room's top-left corner
projected from the slice plane (`slicePoint` in `picking.ts` and the camera). Chips are hidden
when the slice faces away from the camera by more than 60° (text on a grazing plane misleads).
The slice shader adds the room outline: a 1-cell edge where the mark-plane tag changes, in the
department colour. Room fill in Departments mode reuses the tint already baked into the texture.

**Where the chips are drawn** is open decision D1 (section 8): canvas text in each renderer, or
one DOM layer above both renderers.

### 3.2 Work: marks on ants

**Work classes** (derived from the worker detail nibble; colours are the colony panel's chart
series, so the map, the legend and the chart share one key):

| Class      | From `WorkerVisual`                                                            | Mark (shape)      | Colour (canvas, both themes) | On badge plate |
| ---------- | ------------------------------------------------------------------------------ | ----------------- | ---------------------------- | -------------- |
| Idle       | IDLE, TROPHALLAXIS, CALLOW, RELOCATING                                         | ring (hollow)     | `#8a8170`                    | 4.80           |
| Forage     | FORAGE_OUTBOUND, CARRYING_SUGAR/PREY/SEED, RETURNING_EMPTY                     | triangle          | `#e69f00`                    | 8.21           |
| Nurse      | NURSE, NURSE_WITH_PORTION                                                      | disc              | `#56b4e9`                    | 8.01           |
| Undertaker | UNDERTAKER, UNDERTAKER_WITH_CORPSE                                             | cross (×)         | `#cc79a7`                    | 6.04           |
| Guard      | GUARD (war RESPOND/RAID)                                                       | diamond           | `#d55e00`                    | 4.78           |
| Dig        | DIG                                                                            | square            | `#0072b2`                    | 3.57           |
| Store      | PROCESSING (seed processing; ADR-014)                                          | bar (—)           | `#f0e442`                    | 13.98          |
| Scout      | (no handler; a distinct mark needs a spare bit)                                | plus (+)          | `#009e73`                    | 5.40           |
| Fight      | any worker with `EntityFlag.FIGHTING` (wins over the nibble)                   | bow tie (two triangles tip to tip) | `#ff9d8a` (`--danger` dark) | 9.19 |

The mapping is ADR-014's `taskOfVisual()`, so marks, legend counts and the colony chart agree.
The Fight row appears in the legend only during a war.

- **Badge.** The mark sits on a round badge above the ant's thorax: a `#17130e` disc with a 1 px
  `#e8d9b5` rim, 11 px across on desktop and 12 px on touch, constant on screen. The two edges
  guarantee at least 3:1 against every material: the larger of rim and plate contrast is clay
  4.06, root 4.41, wood 5.29, loose 5.49, topsoil 7.32, stone 8.80, sand 11.48, dug air 12.94.
  The badge plate is the same in both themes (the nest keeps its colours), so the mark colours are
  the dark-theme series values in both themes; the HUD legend draws the same badge, so key and map
  are identical.
- **Level of detail.** Marks are drawn when the ant is at least 5 px long on screen. Below that the
  ant's own dot takes the mark colour (no shape), and the per-room occupancy bars carry the
  meaning. Queens, males, gynes and brood never get a mark. A carried crumb stays as today.
- **Toggle.** "Mark ants by work" in the nest-view panel (default **on** in the nest view, off on
  the surface, remembered per view in `localStorage`). Shortcut `M` (listed in the Help dialog's key list). `W` was planned, but it is camera pan up
  (WASD), so O2 shipped `M` (2026-12-13).
- **Legend and isolate.** Under the toggle, one row per class: badge, name, count of that class in
  the viewed nest. Each row is a toggle button (`aria-pressed`). Pressing one **isolates** that
  class: other workers drop to 28 % opacity and lose their badge; pressing it again, or Escape,
  clears it. Only one class is isolated at a time. Store and Scout rows stay listed with 0 and
  muted text while their count is 0 (an honest key; the colony chart already has their
  colours). Store fills in seed-eating colonies (processing).
- **Density.** With more than 400 ants on screen, only the isolated class (or none) shows badges,
  and the hint "Zoom in to see each ant's work" replaces the legend hint. This keeps 20k-ant
  views calm and caps the extra sprites.

### 3.3 Occupancy

**On the map: the chip's occupancy bar.** A 2.5 px bar inside the bottom edge of the chip,
split by work class in legend order, proportional to the ants in the room. The count on the chip
is the total. It is on whenever marks are on.

**Room card** (Inspect tool, tap or click inside a room). It replaces the soil-cell card when the
cell is inside a room; the cell details move into a closed "Cell details" disclosure at its
foot, so nothing the cell card shows today is lost.

```
[■ glyph] Brood chamber                                 [×]   title: inspect.zone.<tag>
          Room 2 · 26 × 12 cm · 30 cm deep                    meta: id, box size, depthCm
[Preferred brood room] [Flooded] ...                          flag tags (.field-tag)
Also tagged: Store                                            from TAG_MASK, other tags only
ANTS HERE                                                     section label
[████████████████████░░░░░░░]                                 stack bar by work class
 ● Nurse                                           7          rows: badge, name, count
 ◎ Idle                                            3          (only classes present)
   resting 2 · milling 1                                      IDLE_REST / IDLE_MILL / IDLE_FEED
 Attending the queen                               4          QUEEN_ATTENDANTS (queen room)
BROOD HERE                                                    shown when > 0 or tag BROOD/PUPA
 [Eggs 12] [Larvae 11 · 3 hungry] [Pupae 0]                   three tiles; hungry in --warn
The queen is here. / The queen is not in her chamber.        QUEENS > 0; or QUEEN room without her
FOOD IN THE NEST STORE                                        only for STORE and GRANARY rooms
 Sugar 2.40 mg · Prey 0.31 mg                                 nest-level, labelled as such
Climate: 25 °C · 66 % · CO₂ 0.11                              muted line
                                   [Centre] [Tag room…]       Tag room opens Blueprint › Tag
▸ Cell details                                                the existing cell rows
```

Counts come from the `occupancy` row of the room (ADR-014), at most 4 Hz. Hungry larvae are a
nest total (shown on BROOD rooms only, labelled "in the nest") until a per-room word exists.
Numbers use `formatNumber` and `plural()`. An empty room says
"No ants here right now." The card is `aria-live="off"` (it updates too often); the title and
counts are read on focus.

**Colony panel, Population section** (the drawer on desktop, the drill-in on phones). Below the
existing "Workers by task" bar:

1. **Work over the last 3 days**: a stacked area chart of `TASK_COUNT`, one sample per game hour
   (72 samples), absolute counts (so growth shows), series colours and order as the bar (nurse,
   idle, forage, undertaker, guard, dig, store, scout), day lines dashed, axis captions "3 days
   ago" and "now". Its legend is the badge + name + current count, three columns. Under it, a
   muted note while the history is shorter than the window: "Kept since this page opened; a
   loaded save starts a new chart." Accessible name: a summary ("Nurses 15, idle 13, foragers 13
   now; nurses up 2 in 3 days"), plus the existing `colony-table` pattern as a visually hidden
   table of the last day's hourly values.
2. **Where the workers are**: one stacked bar by department (department colours, outside hatched)
   and a two-column list: glyph square, department, count, with Tunnels, Digging and Outside rows.
   Counts are the occupancy rows summed by tag; tunnels are row 0 (air outside any room).

### 3.4 Phones and tablets

- **Band P (portrait).** Chips switch to compact earlier (16 px squares at 48 px tap rows are not
  needed: chips are not targets; the room is). Tapping a room with Inspect opens the room card as
  the **peek sheet** (ux-mobile 2.3) at most 40 % of the free height, with the two sections
  side by side (Ants here | Brood here) and the rest below the fold of the sheet. The camera
  keeps the selected room in the free area above the sheet.
- The **Layers** sheet holds the nest options: Room colour (five 48 px buttons in a 3 + 2 grid,
  full labels, no abbreviations), the "Mark ants by work" switch (48 px), and the work legend as
  48 px toggle rows in two columns. The canvas above the sheet shows the isolate effect live.
- **Zoom stack overlap (P1).** In the nest view, the fit rectangle subtracts the zoom stack's
  width on the right (`--hud-right` includes it in band P), so no room sits under the stack.
- **Band L** uses the side sheets of ux-mobile; **band T** keeps the desktop arrangement at 48 px
  rows. Slovak fits at 390 px (shots `-sk`): the longest legend name, "Ošetrovateľky", fits a
  two-column 48 px row; the desktop legend is one column because the left panel is 256 px.

### 3.5 Accessibility and motion

- Nothing relies on colour alone: departments have glyphs and names, work classes have shapes and
  names, the selected room has a ring and a card.
- Rooms are reachable without a pointer: with Inspect active and the canvas focused, `[` and `]`
  step through the rooms of the viewed nest (largest first), Enter opens the card, and the camera
  centres the room. The legend rows and Room colour buttons are ordinary buttons in the panel's
  tab order.
- Marks do not animate. The isolate fade is a 120 ms opacity change, none with reduced motion.
  No flashing.
- Text on the canvas (chips) stays at least 12 px and scales with `--ui-scale`.

## 4. Fit into the current UI (specs for frontend-dev)

| Where                                                    | Change                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hud-store.ts`                                           | `climate: ClimateChoice` becomes `roomColour: 'departments' \| 'temperature' \| 'humidity' \| 'co2' \| 'none'` (default `departments`); add `workMarks: boolean`, `workIsolate: WorkClass \| null`. `ClimateMode` of the renderers maps from it.                                                                       |
| `ui/src/blueprint/nest-view-panel.tsx`                   | Fieldset "Room colour" (ids `#room-colour-<mode>`; keep `#climate-temperature` etc. as aliases for the e2e specs or update them), then fieldset "Ants": `#work-marks` switch, `ul#work-legend > li > button[data-work=<class>][aria-pressed]` with the badge SVG, name and count, the hint, then the Soil key as today. |
| `ui/src/inspect/*`                                       | Room card component (`#room-card`, `data-room=<id>`, `data-tag=<tag>`); the existing cell rows move into `details.cell-details`. Room counts come from ADR-014's client occupancy store (lane O2); the card is a pure view of one row plus the `SoilRoom`, tested with a fixture row.                                                          |
| `ui/src/panel/colony-panel.tsx`                          | Two new figures in Population: `#colony-work-history` (SVG, CSS classes only, series via `data-series`) and `#colony-where` (bar + list). It reads ADR-014's `TaskHistory` (lane O2) and shows the last 72 samples (3 game days); a 3 d / 7 d / 28 d switch is phase 2.                                                                     |
| `Renderer.setLabels` / `ViewLabels` (`view-renderer.ts`) | Add `zones.granary`, `digFront`, and a `roomCount(n)` formatter if chips stay canvas text (D1). Canvas text keeps going through `setLabels`.                                                                                                                                                                         |
| `render` (2D)                                            | `SoilView.drawRooms(layer, mode, zoom)` gains the `departments` fill; chips replace `placeSoilLabels` names (plate, square, glyph textures, bar); `ZONE_COLORS`/`ZONE_NAMES` get GRANARY; ant layer gets a badge sprite per worker from a 9-mark atlas (`taskOfVisual`) (one texture, tinted), gated by zoom and the 400-ant rule.               |
| `render3d`                                               | Slice shader: room-edge outline from the mark tag; chip anchors from the slice frame; ant pack: a badge billboard per near-LOD worker (style index already includes the sprite class; add the work class), far LOD tints the dot.                                                                                          |
| Tokens                                                   | `packages/render/src/tokens.ts`: `zoneGranary: 0x0072b2`, `workMark*` (nine values above), `badgePlate: 0x17130e`, `badgeRim: 0xe8d9b5`; mirrored in `tokens.css` as `--work-<class>`, `--badge-plate`, `--badge-rim`, `--dept-<tag>`; the parity test covers them.                                                     |
| Stories                                                  | Room chip (full, compact, glyph only, selected, general, digging, both themes); work legend (none, isolated, store and scout at 0, sk); room card (brood, store, queen, empty, flooded); work-history chart (short history, full window).                                                                                    |
| e2e                                                      | Geometry: at 390 × 844 every room of the v4 fixture has a visible chip (full or compact) that does not overlap another chip or the zoom stack; isolate dims the other workers (pixel probe); room card opens on a room click in 2D and 3D.                                                                                     |

## 5. New strings (en / proposed sk)

Glossary terms from `sk.ts` are used (robotnica, plod, komora, zásobáreň, smetisko, kopáčka...).
Existing keys are reused where they fit: `nest.zone.*` (chip names), `inspect.zone.*` (card
titles), `colony.task.*` (work classes), `colony.brood.eggs/larvae/pupae`, `colony.brood.hungry`,
`climate.*`, `nest.room`, `inspect.locate`, `blueprint.mode.room`, `inspect.cell.note.*`,
`colony.pop.outside`, `layers.title`.

| Key                          | English                                                       | Slovak (proposed)                                                          | Note                                     |
| ---------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------- |
| `nestview.roomColour`        | Room colour                                                   | Farba komôr                                                                | replaces the `climate.group` legend      |
| `nestview.departments`       | Departments                                                   | Účel komôr                                                                 | Room colour button                       |
| `nestview.ants`              | Ants                                                          | Mravce                                                                     | fieldset legend                          |
| `nestview.workMarks`         | Mark ants by work                                             | Označiť mravce podľa práce                                                 | switch                                   |
| `nestview.isolateHint`       | Pick a task to show only those ants.                          | Vyber úlohu a uvidíš len tieto mravce.                                     |                                          |
| `nestview.zoomHint`          | Zoom in to see each ant's work.                               | Priblíž si pohľad a uvidíš prácu každého mravca.                           | over 400 ants                            |
| `nestview.legendRow`         | {task}: {n} in this nest                                      | {task}: {n} v mravenisku                                                   | legend row aria-label                    |
| `nestview.keyHelp`           | M marks ants by work. [ and ] step through the rooms.         | M označí mravce podľa práce. [ a ] prechádzajú komorami.                   | Help dialog key list                     |
| `colony.task.8`              | Fight                                                         | Bojujúce                                                                   | ADR-014; sk TODO(sk-review)              |
| `room.alsoTagged`            | Also tagged: {tags}                                           | Označené aj ako: {tags}                                                    | `{tags}` = zone names via `Intl.ListFormat` |
| `room.attendants`            | Attending the queen                                           | Pri kráľovnej                                                              | queen room row                           |
| `room.idleSplit`             | resting {rest} · milling {mill} · feeding {feed}              | odpočívajú {rest} · potulujú sa {mill} · kŕmia sa {feed}                   | zero parts are dropped by the formatter  |
| `room.queenAway`             | The queen is not in her chamber.                              | Kráľovná nie je vo svojej komore.                                          |                                          |
| `room.observed.brood`        | In use as a nursery                                           | Využíva sa pre plod                                                        | observed use                             |
| `room.observed.corpses`      | Corpses are piling up here                                    | Hromadia sa tu mŕtvoly                                                     | observed use                             |
| `room.hungryNest`            | {n} hungry in the nest\|{n} hungry in the nest               | {n} hladná v mravenisku\|{n} hladné v mravenisku\|{n} hladných v mravenisku | BROOD rooms                              |
| `nest.zone.granary`          | Granary                                                       | Sýpka                                                                      | chip                                     |
| `inspect.zone.8`             | Granary                                                       | Sýpka                                                                      | card title                               |
| `nest.digFront`              | Digging                                                       | Kopanie                                                                    | chip of a dig-mark cluster               |
| `nest.tunnels`               | Tunnels                                                       | Chodby                                                                     | colony breakdown row                     |
| `room.meta`                  | Room {id} · {w} × {h} cm · {depth} cm deep                    | Komora {id} · {w} × {h} cm · hĺbka {depth} cm                              |                                          |
| `room.antsHere`              | Ants here                                                     | Mravce tu                                                                  | section label                            |
| `room.broodHere`             | Brood here                                                    | Plod tu                                                                    | section label                            |
| `room.queen`                 | The queen is here.                                            | Je tu kráľovná.                                                            | also the observed-queen line             |
| `room.empty`                 | No ants here right now.                                       | Teraz tu nie sú žiadne mravce.                                             |                                          |
| `room.nestStore`             | Food in the nest store                                        | Potrava v zásobách mraveniska                                              | store/granary cards; nest-level          |
| `room.climate`               | Climate: {t} · {h} · CO₂ {c}                                   | Podnebie: {t} · {h} · CO₂ {c}                                               | values via the `climate.value.*` keys    |
| `room.cellDetails`           | Cell details                                                  | Podrobnosti bunky                                                          | disclosure                               |
| `room.chipLabel`             | {name}: {n} ant\|{name}: {n} ants                             | {name}: {n} mravec\|{name}: {n} mravce\|{name}: {n} mravcov                | chip accessible name (D1 = DOM)          |
| `colony.pop.overTime`        | Work over the last {n} day\|Work over the last {n} days       | Práca za posledný {n} deň\|Práca za posledné {n} dni\|Práca za posledných {n} dní |                                    |
| `colony.pop.daysAgo`         | {n} day ago\|{n} days ago                                     | pred {n} dňom\|pred {n} dňami\|pred {n} dňami                              | axis caption                             |
| `colony.pop.now`             | now                                                           | teraz                                                                      | axis caption                             |
| `colony.pop.historyNote`     | Kept since this page opened; a loaded save starts a new chart. | Zaznamenáva sa od otvorenia stránky; po načítaní uloženej hry sa graf začína odznova. |                      |
| `colony.pop.historySummary`  | {task} {n} now, {change} in {days} days                       | {task} teraz {n}, za {days} dni {change}                                   | chart aria summary, one per series       |
| `colony.pop.where`           | Where the workers are                                         | Kde sú robotnice                                                           | figure caption                           |

`sk` items that need native review: "Účel komôr" (department), "Sýpka" (granary), "Chodby"
(tunnels). Mark them `TODO(sk-review)` as the glossary does.

## 6. Phased plan

**Phase 1: biggest value, no sim change** (ADR-014 lanes O1 protocol + worker, O2 client data,
O3 UI; protocol 7, golden fixtures rewritten format-only, hashes unchanged). Items 1 to 3 need
only data already on the client and can start before O1/O2 land.

1. Room chips in 2D (full / compact / glyph, collision, halo) and in 3D (projected chips + slice
   outline); GRANARY colour, name and glyph. Fixes B1, B2, C1, P2.
2. Room colour group (Departments default, climate modes kept).
3. Work marks from the visual nibble (six classes: idle, forage, nurse, undertaker, guard, dig),
   badge atlas, LOD and the 400-ant rule; legend with counts; isolate; `M`. Fixes C2.
4. Room card from the occupancy row (ants by task, idle split, attendants, brood by stage, queen,
   also-tagged, observed use, nest store for store rooms, climate, flags, cell details), `[`/`]`
   room stepping. Fixes C3 per room.
5. Colony panel: "Where the workers are" (occupancy rows summed by department) and "Work over the
   last 3 days" (`TaskHistory`).
6. Phone: peek-sheet card, Layers sheet rows, zoom-stack inset (P1).

**Phase 2: small client and protocol additions.**

1. Chip occupancy bars on by default once phase 1 is measured on the 20k bench (render CPU ms).
2. Chart window switch (3 d / 7 d / 28 d) and brood lines from the same `TaskHistory` samples.
3. Hungry larvae per room (one more occupancy word).
4. A distinct scout mark (needs a spare bit: the nibble is full).

**Phase 3: new sim concepts (game-designer and sim lanes).**

1. Storers (`TaskId.STORE` handler) and queen attendants as a visible role.
2. Food per room (store chambers holding their own stock) and room capacity or crowding.
3. Task history in the sim and the save, so the chart survives a reload.

## 7. Verification plan for the build lanes

- Contrast numbers above hold in both themes (parity test extended to the new tokens).
- No horizontal scroll at 360 px and at 200 % zoom; legend and card fit in sk at 360 px.
- Every room of the v4 fixture has a visible chip at 390 × 844, 768 × 1024 and 1280 × 800, in 2D
  and 3D; chips do not overlap each other or the HUD insets (geometry e2e).
- Render CPU ms per frame with marks on at 5k and 20k ants, quoted with the load average; marks
  must cost under 1 ms at 5k on this host's software GL or the 400-ant rule tightens.
- Console and CSP clean; badges and glyphs are textures or SVG components (no `foreignObject`, no
  SMIL, no inline style strings).

## 8. Open decisions for the owner

- **D1. Where room chips are drawn.** (a) **One DOM layer over both renderers** (recommended):
  identical in 2D and 3D, crisp text, theme tokens and i18n for free, chips can be focusable
  buttons for keyboard room selection; costs a projection call per room at 4 Hz. (b) Canvas text
  per renderer through `setLabels`: no DOM over the canvas, but 3D needs a new text path and two
  implementations drift.
- **D2. Marks on by default?** Recommended: on in the nest view, off on the surface (the surface
  stays calm; the nest is where the player asked for detail). Alternative: off everywhere until
  the player switches them on.
- **D3. Empty classes in the legend.** Scout is always 0 today, and Store is 0 outside
  seed-eating colonies. Recommended: list them greyed out with 0 (the chart already has their
  colours; the key stays the same between colonies). Alternative: hide a row while its count is 0.

## 9. Mockup and screenshots

Source: `docs/design/mockups/nest-detail/index.html`, `mockup.css`, `mockup.js` (served from the
repo root, e.g. `python3 -m http.server`). Totals come from the stub:v4 fixture (49 workers;
tasks 13/13/15/2/3/2/1/0; 30 brood: 12 eggs, 11 larvae with 3 hungry, 7 pupae; brood room 25 °C,
66 %, CO₂ 0.11). The rooms beyond the fixture's three, the split by room and the 3-day history
are illustrative and say so on the page.

In `/home/claude/share/formicarium-m0/nest-detail/`:

- before: `stubv4-2d-1280-{dark,light}-before.png`, `stubv4-3d-1280-{dark,light}-before.png`,
  `stubv4-{2d,3d}-390-{dark,light}-before.png`;
- desktop: `nest-detail-desktop-1280x800-{dark,light}.png` (and `-sk`);
- phone, room card: `nest-detail-phone-card-390x844-{dark,light}.png` (and `-sk`);
- phone, Layers sheet with Nurse isolated: `nest-detail-phone-layers-390x844-{dark,light}.png`
  (and `-sk`).
