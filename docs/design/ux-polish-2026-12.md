# Desktop polish, December 2026: critique, direction, what shipped

Lane `design-desktop`, 2026-12-21. One of three design lanes that ran together: this one owns the
desktop HUD (top bar, Tools panel, Colony chip and drawer, founding activity card, room card,
charts, dialogs), the tokens, type and spacing. Phones and tablets belong to the mobile lane
(`ux-mobile.md`); materials, lighting, terrain and ants belong to the 3D-look lane.

It builds on `ux-direction.md` (the "field notebook" direction and the token file). Nothing here
changes the palette (P2), the themes, where things live (Saves in the ⋯ menu, the debug panel
hidden, 3D by default) or any behaviour. The aim is a more finished, cohesive look.

Audited on `main` at `1bebd9b`: the e2e build in Chromium (software GL), at 1280x800, 1280x720,
1440x900 and 1024x768, dark and light, EN and SK, in the garden world during founding and in the
stub colony (`stub:v4`) with the colony drawer, the nest view and the room card open, plus the
menu and the Help, World and Saves dialogs. Before and after pairs:
`/home/claude/share/formicarium-m0/design-team/desktop/` (outside the repo). File names are
`<state>-<width>x<height>-<theme>-<locale>-{before,after}.png`.

No width had horizontal scroll, the console was clean and there were no CSP violations, before
and after.

## 1. What was weak, ranked

Severity: **B** broken, **C** confusing, **R** cramped or inconsistent, **P** polish.

| #   | Sev | Finding                                                                                                                                                                                                                                                                                                                     | Evidence (before)                                       | Fix                                                                                                                                                                                   | Status          |
| --- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | C   | **The ⋯ menu is a stack of boxes.** Commands (Saves, World, Help) are full-width bordered buttons, the same weight as the segmented settings between them. Setting rows do not line up: controls end at five different x positions, "Interface size" wraps, the tips row holds a native blue checkbox next to a big button. | `menu-1280x800-dark-en`                                 | Commands become quiet rows (fill on hover), settings are label-left / control-right rows with compact 32 px segments that end on one right edge, two rules split the three groups.    | done            |
| 2   | R   | **Five different section-heading styles.** Colony panel: 12 px caps, UI face. Room card: 12 px caps in the _label_ (serif) face. Tools: caps in a fieldset legend. Saves: 14 px bold muted. Help: 14 px bold. World: a plain muted legend.                                                                                  | `room-…`, `saves-…`, `help-…`, `world-…`                | One section label everywhere: 12 px, 600, caps, +0.04em, muted, UI face.                                                                                                              | done            |
| 3   | R   | **The label (serif) face below 15 px.** `ux-direction` 2.1 keeps it for titles of 15 px or more and never for numbers. The Colony and War chips set "49 workers" and "30 : 30" in 12 px bold serif.                                                                                                                         | `founding-…` (top right), `war-…`                       | The chip's count is 13 px regular in the UI face with tabular numbers.                                                                                                                | done            |
| 4   | R   | **The founding card's title is indented 12 px** past its own text (two paddings add up), so the card has two left edges.                                                                                                                                                                                                    | `founding-1280x800-dark-en`                             | The title starts on the text's left edge. Geometry test.                                                                                                                              | done            |
| 5   | P   | **Panels sit flat on the world.** Islands are a fill and a 1.4:1 hairline, so on dark ground the Tools panel, the bars and the chips merge with the scene, and in the light theme they look like cut-outs.                                                                                                                  | `founding-…-dark-en`, `room-…-light-sk`                 | One elevation token, `--shadow-panel`, on every desktop island. Buttons get a 1 px top light (`--edge-hi`). No blur filters (software GL).                                            | done            |
| 6   | R   | **The top bar is three unrelated pieces:** a 30 px status chip, a 54 px time bar, a 40 px menu button, with radii of 10, 10 and 6 px. The clock is plain text at the same weight as the buttons next to it.                                                                                                                 | all                                                     | Chip as tall as the menu button, one radius, one lift. The clock gets a rule on its left, a muted day and a 600-weight time.                                                          | done            |
| 7   | R   | **Dialogs have no head.** Title and Close float above the content with no rule; Close is a 40 px box that competes with the title. The Help key table is ragged: "Arrows WASD + −" pushes its description right of all the others.                                                                                          | `help-…`, `world-…`, `saves-…`                          | A ruled dialog head with a compact quiet Close. Help keys become a real two-column table with ruled rows.                                                                             | done            |
| 8   | C   | **World cards: the chosen one differs by a fill and an ink-coloured hairline**; tags are 11 px (below the 12 px floor) in rounded pills that match nothing else. No hover state on a clickable card.                                                                                                                        | `world-1280x800-dark-en`                                | Chosen card = accent edge (2 px, as a pressed button) plus fill; hover = stronger edge. Tags are 12 px in the field-tag shape; "Running now" is the accent tag.                       | done            |
| 9   | P   | **Raw values next to tokens:** radii of 5, 6, 8 and 10 px, 11 and 14 px font sizes, a native blue checkbox, grey OS scrollbars in the panels.                                                                                                                                                                               | CSS                                                     | Tokens (`--r-*`, `--fs-*`, `--sp-*`); checkboxes use the accent; thin scrollbars in the panel's own tones.                                                                            | done            |
| 10  | P   | **Key caps are outlined text.** Every button carries a boxed monospace letter that reads as a second label.                                                                                                                                                                                                                 | view bar, tools                                         | A key-cap look: faint fill, heavier bottom edge, centred glyph. Same contrast as before.                                                                                              | done            |
| 11  | R   | **The right column is ragged while founding** (after `lane/activity-dock`): a narrow Colony chip above a wide activity card.                                                                                                                                                                                                | `founding-…` after the dock lane                        | The collapsed chip takes the column width while the card is under it, so the column has one left and one right edge.                                                                  | done (see 3.6)  |
| 12  | C   | **The status chip repeats the Colony chip** ("0 workers" top left and again top right).                                                                                                                                                                                                                                     | `founding-…`                                            | Owner's call (section 5): drop the left chip on desktop, or give it something else to say (season, weather).                                                                          | open            |
| 13 | R | **Boxes inside the box.** Each group of the Tools panel (Pheromone, Room colour, Ants in this nest) is a bordered fieldset inside the bordered panel, which costs 16 px of width in a 256 px panel. | `brush-1280x800-dark-en`, `room-…` | A group is a titled rule: the legend sits on a hairline at the panel edge and the controls use the full width. | done |
| 14  | P   | **The view bar is one undivided row** of 11 controls (overlays, view, camera, fit, help, scale).                                                                                                                                                                                                                            | `nest-…`                                                | Group rules need wrap-safe markup (a wrapper per group). Spec in section 6.                                                                                                           | open            |
| 15 | B | **From 1440 px the mission slot starts 8 px under the Tools panel.** The slot is at a fixed `left: 288px`, the panel is `--left-w` wide (288 px at 1440, 300 px at 1500 and up). | `founding-1440x900-dark-en` (panel 8 to 296 px, slot from 288 px) | The slot starts at `--left-w` plus the gutters. Geometry test with the tutorial tracker at four sizes. | done |
| 16 | C | **Three of four disclosures have no marker.** "Cell details" (room card), "Advanced" (World dialog) and the field-guide note are flex rows, which drops the native triangle; "Soil key" shows the browser's own. | `room-…`, `world-…`, `founding-…` | One CSS marker on every desktop disclosure, pointing right when closed and down when open. | done |
| 17 | B | **The skip note resizes the HUD** (after `lane/skip-event`). The note is a second row inside the time bar: the bar grows from about 460 to 660 px wide and the top row gets 24 px taller, so every panel moves down and the world is fitted again each time a note comes or goes. | measured on the lane build at 1280 px: note 654 px wide inside the bar, bar 672 px | On desktop the note hangs under the time bar as its own small island (absolute, centred, at most the width between the side columns). Geometry test at four sizes, EN and SK. | done |
| 18 | R | **SK at 1024 px: the three tools wrap to two rows** ("Posun, Štetec" then "Skúmať" alone) because the Tools panel is at its 248 px minimum. It was so before this lane; at 1280 px and up they share one row. | `founding-1024x768-light-sk` | Needs a wider minimum (264 px moves the world fit) or tools as icon over label. Owner decision 3 and the spec in section 6. | open |

## 2. Direction

Same idea as before: a naturalist's notebook over the live garden. This pass is about finish:

- **One layer.** Every island over the world has the same surface, radius (`--r-lg`), edge and
  lift. Dialogs and the menu float one step higher (`--shadow-float`, strong edge).
- **Hierarchy by size and weight before colour.** Titles in the label face at 16 or 20 px;
  section labels small, capped and muted so the numbers lead; captions muted, values 600.
- **Commands, settings and choices look different.** A command is a quiet row or a raised
  button. A setting is a label and a segmented control. A choice (a world card, a pressed tool)
  shows an accent edge as well as a fill.
- **Tokens only.** No new colours in component CSS, no new fonts, no images, no filters.

### 2.1 Grid, spacing, type

Unchanged scales (`--sp-1…6` on 4 px, `--fs-xs…2xl`, `--r-sm/md/lg`). Rules applied in this pass:

- Island padding `--sp-1` around a panel body that pads itself with `--sp-2`/`--sp-3`; dialog
  padding `--sp-3 --sp-4`; gap between controls `--sp-2`, between groups `--sp-3` or a rule.
- Section label: `600 var(--fs-xs)/var(--lh-tight) var(--font-ui)`, caps, `0.04em`, `--ink-muted`.
- The label face (`--font-label`) only at 15 px or more: panel and card titles, dialog titles,
  and the field-guide tag (the one deliberate exception, 12 px caps).
- Numbers: UI face, `tabular-nums`.

### 2.2 Tokens added

| Token              | Dark                                                 | Light                                                       | Use                                                    |
| ------------------ | ---------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ |
| `--shadow-panel`   | `0 1px 2px rgb(0 0 0 / 40%), 0 4px 12px rgb(0 0 0 / 30%)` | `0 1px 2px rgb(43 33 22 / 14%), 0 4px 12px rgb(43 33 22 / 12%)` | lift of a desktop island                               |
| `--edge-hi`        | `rgb(255 255 255 / 6%)`                              | `rgb(255 255 255 / 55%)`                                    | 1 px top light of a raised control                     |
| `--surface-hover`  | `#241e14`                                            | `#f3ead3`                                                   | hovered quiet row or card                              |
| `--target-compact` | 32 px (coarse pointers: `--target`)                  | same                                                        | segments in a menu row, Close in a dialog head         |

Contrast (WCAG 2.x, computed from the token values; the e2e spec measures the same pairs in the
page):

| Pair                                                    | Dark    | Light   | Needs |
| ------------------------------------------------------- | ------- | ------- | ----- |
| `--ink` on `--surface-hover` (hovered command)          | 11.82   | 13.16   | 4.5   |
| `--ink-muted` on `--surface-hover` (card text on hover) | 6.73    | 5.56    | 4.5   |
| `--ink-muted` on `--surface-raised` (tag on chosen card) | 6.25    | 5.23    | 4.5   |
| `--ink-muted` on `--surface-panel` (clock day, labels)  | 7.53    | 6.18    | 4.5   |
| `--accent-line` on `--surface-panel` (chosen card edge) | 9.55    | 7.59    | 3     |
| `--accent-line` on `--surface-raised`                   | 7.93    | 6.42    | 3     |
| `--line-strong` on `--surface-hover` (segment edge)     | 4.68    | 4.55    | 3     |
| key-cap side edge (60 % ink) on a pressed button        | 3.31    | 3.55    | 3     |

### 2.3 Card anatomy

Island = `--surface-panel`, `1px --line`, `--r-lg`, `--shadow-panel`. Floating (menu, dialogs,
hints, toasts) = the same surface, `1px --line-strong`, `--shadow-float`. A card with something
to do keeps the 4 px accent edge on its left (founding card, offers).

Head: title in the label face, the one action of the head (collapse, Close) quiet and compact, a
rule under a dialog head. Body: section label, then the content; sections are split by a rule,
never by a box inside a box.

### 2.4 Motion

Only `background-color`, `border-color` and `box-shadow` over `--dur-fast` on controls and world
cards. Nothing moves or scales. `prefers-reduced-motion` turns all of it off (the global rule in
`style.css`); a test checks the computed duration.

## 3. What changed

1. **Menu** (`menu.css`, two `<hr class="menu-sep">` in `app-menu.tsx`): quiet command rows,
   aligned setting rows with 32 px joined segments (EN/SK joined like the others), 352 px wide so
   "Interface size" stays on one line in EN, accent checkbox, small "Show all tips again".
2. **Elevation and edges** (`tokens.css`, `style.css`): `--shadow-panel` on every desktop island
   (scoped to `data-band='D'`, the phone bars stay flat), `--edge-hi` on raised buttons, a
   pressed-down state on `:active`.
3. **Top bar** (`menu.css`, `style.css`): 40 px status chip, one radius, clock with a rule, muted
   day and 600-weight time.
4. **Section labels and small type** (`saves.css`, `world.css`, `room-card.css`,
   `colony-panel.css`, `war.css`): one label style; chip counts out of the serif face.
5. **Dialogs** (`world.css`, `saves.css`): ruled head with compact Close; Help keys as a
   subgrid table; world cards with hover and an accent edge on the chosen one; 12 px tags.
6. **Founding activity card** (`founding.css`): title on the text's left edge, 32 px head, the
   opened field-guide note set as a quoted block. In the right column (after
   `lane/activity-dock`) the collapsed Colony chip spans the column while the card is under it.
7. **Tools panel** (`style.css`): groups are titled rules, not boxes in the box; the mission slot
   (`menu.css`) starts right of the panel at every width.
8. **Disclosures** (`style.css`): one marker for "Cell details", "Advanced", "Soil key" and the
   field-guide note.
9. **Skip note** (`style.css`): hangs under the time bar; the bar, the panels and the world
   fit stay where they are while it shows.
10. **Details**: key caps, accent checkboxes, thin panel scrollbars, radii and sizes from tokens.

## 4. Checks

- Geometry, contrast, focus and reduced motion: `e2e/design-polish.spec.ts` (Chromium; four
  desktop sizes, both themes, EN and SK where text length matters).
- Screenshot baselines updated on purpose: the twelve files of `e2e/styled.spec.ts-snapshots/`
  (tools, view bar, colony switch; dark and light; EN and SK), because buttons, key caps and
  panel edges changed.
- Not tested: Firefox and WebKit pixels (the gates run them), screen readers, print, real
  devices, 200 % browser zoom beyond the UI-scale setting.

## 5. Open decisions for the owner

1. **Status chip, top left** (finding 12). It repeats the Colony chip. Options: (a) remove it on
   desktop and let the time bar sit alone in the middle; (b) keep it and show the season and
   weather there instead. Recommended: (b), it fills a gap the HUD has today.
2. **40 px controls everywhere.** The menu segments went to 32 px on fine pointers
   (`--target-compact`); the Tools panel, the bars and the dialogs still use 40 px. A denser
   desktop (32 px in the view bar too) would give the world about 16 px more height.
   Recommended: keep 40 px for the bars, they are the main controls.

3. **Tools row in SK at 1024 px** (finding 18). Options: (a) raise the Tools panel minimum from
   248 to 264 px, which takes 16 px from the world at 1024 to 1300 px; (b) tools as icon over
   label, which also frees the key caps. Recommended: (b), drawn with the illustrator.

## 6. Specs handed to frontend-dev

- **View bar groups** (finding 14). Wrap the controls of `ViewBar` in three groups:
  `<div class="view-group" role="group">` for (a) the overlay toggles (the existing `.legend`),
  (b) surface/nest, 2D/3D and the camera buttons, (c) fit, help and the scale bar. CSS then draws
  a rule between groups (`.view-group + .view-group { border-left: 1px solid var(--line);
  padding-left: var(--sp-2); }`) and wraps whole groups, not single buttons, at 1024 px.
- **Status chip content** (finding 12), if the owner picks (b): `StatusChip` shows
  `clock.season` and the weather state on desktop; the worker count stays in the Colony chip.
- **Tools as icon over label** (finding 18), if the owner picks (b). Each tool button gets
  `<span class="tool-icon" aria-hidden="true">` (an inline SVG component, no `foreignObject`)
  above its label; the key stays in the `title` and the Help table. The row becomes a grid of
  equal columns, so no translation wraps it.
