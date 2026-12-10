# Spec revision 2026-12-10: the 3D view and the four environments

- For: the owner, to apply to the source doc (https://claude.ai/artifact/BVPz7RnxUQM9Mhzeviqcuc),
  then re-export `docs/spec.md`. Agents do not edit `docs/spec.md`.
- Why: owner decisions W1 and W2, the answers to ADR-012 §13 (E1, E2, E4, E5, E7) and the further
  answers (phones in v1, phone 3D preset; addendum §7) of 2026-12-10,
  recorded in `docs/adr/012-terrain-environments-3d-view.md` (addendum "owner answers to §13").
- How to read: each change quotes the **current** text of `docs/spec.md` exactly, then gives the
  **replacement**. Changes 1–4 are the ones the owner asked for (§1 and §3). Change 5 lists
  related sentences elsewhere that would otherwise contradict the new text; apply them or not,
  except its target-platform row, which goes with Change 1 (phones are a v1 goal).

---

## Change 1: §1, non-goals for version 1

**Current:**

> **Non-goals for version 1:** 3D rendering, story campaign with cutscenes, mobile phones, player-versus-player multiplayer (designed for, shipped later).

**Replacement:**

> **Non-goals for version 1:** a 3D simulation (the world stays a layered 2D grid, see §3), story campaign with cutscenes, player-versus-player multiplayer (designed for, shipped later).
>
> **Optional 3D view.** The simulation stays 2.5D: a top-down surface grid with a height map, plus a side-view cross-section for each nest. Version 1 can also show this same world in 3D: the terrain in relief, ants walking on it, and each nest as a cut-away slice under its entrance. The 3D view only draws the sim; it never changes it, and a replay looks the same in either view. 2D is the default on every device. 3D is opt-in in the settings; on phones it starts at the low quality preset, and the player may raise it.

Note: the current line also lists "mobile phones" as a non-goal. **The owner decided on 2026-12-10
that phones are a version 1 goal** (ADR-012, owner-answers addendum §7), so the replacement drops
"mobile phones" on purpose. Do not put it back. The target-platform line of Change 5 goes with
this change.

---

## Change 2: §3, opening paragraph

**Current:**

> The world is one suburban plot in Central Europe, about 30 × 30 m, simulated as a grid of 1 cm cells in two linked layers. One ant body length (about 5 mm for *Lasius niger*) is half a cell, so several ants share a cell and lanes form naturally.

**Replacement:**

> A run takes place in one of four environments where ants live (see "Environments" below). The main one, and the MVP's, is a suburban garden plot in Central Europe, about 30 × 30 m. Every environment is simulated as a grid of 1 cm cells in two linked layers, with a height map on the surface. One ant body length (about 5 mm for *Lasius niger*) is half a cell, so several ants share a cell and lanes form naturally.

---

## Change 3: §3, after the underground sentence

**Current:**

> Underground is a vertical cross-section (ant-farm view), not a full 3D volume. It keeps digging readable, costs a hundredth of the memory, and matches how people picture an ant nest.

**Replacement** (the first two sentences unchanged, one sentence added):

> Underground is a vertical cross-section (ant-farm view), not a full 3D volume. It keeps digging readable, costs a hundredth of the memory, and matches how people picture an ant nest. The optional 3D view (§1) draws the surface in relief and each nest's cross-section as a vertical slice under its entrance; the simulation is the same in both views.

---

## Change 4: §3, the biomes table becomes the garden's zones, and a new "Environments" table

**Current heading:**

> **Biomes within the plot**

**Replacement heading** (the table under it stays exactly as it is):

> **Zones of the garden**

**New text, inserted directly after that table** (before "**Time**"):

> **Environments**
>
> Each environment has its own terrain (relief, ground cover, stones, logs, paving, water), soil profile, climate and rain. Terrain changes how fast ants walk, where water collects after rain, and where a nest can be founded.
>
> | Environment | Character | Home species |
> | --- | --- | --- |
> | Temperate garden or meadow | Lawn with tall-grass tufts, flower beds, stones, a paved path with cracks, a pond edge, an old tree; occasional rain | *Lasius niger* (the MVP species) |
> | Forest floor | Rough ground under conifers and broadleaves: needle and leaf litter, moss, logs, stumps and surface roots, tree trunks with aphids, a sunny clearing; shady and humid | a *Formica* wood ant (species to be chosen) |
> | Dry steppe | Pannonian warm dry grassland on loess or sand: bunch grass, bare and crusted ground, a loess bank, rare heavy storms with fast run-off, deep groundwater | *Messor structor* |
> | Urban courtyard and kitchen | Mediterranean courtyard paving with sand-filled joints, kerbs, planters, a street tree, a house wall with a door gap into a kitchen | *Linepithema humile* |
>
> Until each home species is playable, all four environments can be played with *Lasius niger*.

Note on names: the third row is a dry steppe, not a desert. *M. structor* lives in warm dry
grassland at its northern limit in Central Europe (`docs/design/environments.md` §0.3 E1); a
desert stays the later `arid_saltpan` biome for *Cataglyphis*.

---

## Change 5 (optional): sentences elsewhere that the new text touches

These are not part of the request. Each one would read oddly next to Changes 1–4.

| Where | Current text | Suggested text |
| --- | --- | --- |
| §1, target platform | "**Target platform:** desktop browsers first (Chrome, Firefox, Safari, Edge; WebGL2), tablets second." | "**Target platform:** desktop browsers first (Chrome, Firefox, Safari, Edge; WebGL2), tablets second, phones supported." **Not optional:** phones are a v1 goal (owner, 2026-12-10), so apply this row with Change 1 |
| §12, stack table, Rendering row | "PixiJS 8 (WebGL2, WebGPU where available)" with the reason "Batched sprites and particle containers handle 30,000+ ants; tile chunks as cached textures" | "PixiJS 8 for the 2D view (WebGL2, WebGPU where available); three.js for the optional 3D view, loaded only when the player turns it on" with the reason unchanged plus "the 3D view uses instanced ants and a height-map terrain (ADR-012)" |
| §7 and §14 (species roster and release table) | the roster and order that ADR-009 O2 already asks you to update | add the environment per species from Change 4 when you do O2 |
