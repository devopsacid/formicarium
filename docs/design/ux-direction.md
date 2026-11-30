# UX direction (desktop): audit, visual direction, tokens, tasks

Lane UX-A, 2026-11-30. Audited on `main` at `39045ab` (the war screen is merged), production
build plus the e2e stub build (`build:e2e`), Chromium for all shots and WebKit for spot checks
(Firefox has no WebGL on this host). Screenshots:
`/home/claude/share/formicarium-ux/audit/` (outside the repo). File names are
`<screen>-<width>-<locale>[-wk].png`.

Scope: desktop and tablet-landscape (≥ 600 px wide). Phone and tablet-portrait belong to lane
UX-M (`docs/design/ux-mobile.md`). Both lanes use the **same token file** (section 3). The
tutorial and hint content is in `docs/design/tutorial-and-hints.md` (lane UX-T). Section 5 here
defines only the visual components it uses.

Widths covered: 320, 360, 390, 768, 1024×600, 1280×800, 1366×768 and 1920×1080, in EN and SK.
The app has one dark theme (`color-scheme: dark`). The CSS has a single width breakpoint (599/600 px)
and a height one (500 px), plus `pointer: coarse`. No width had horizontal scroll
(`scrollWidth == clientWidth` everywhere). The console was clean apart from GL driver
performance notes, with no CSP violations.

## 1. Findings, ranked

Severity: **B** broken (overlap, clipped, a11y failure), **C** confusing (hierarchy, affordance,
meaning), **R** cramped, **P** polish. Owner: **S** styling (UX-A next phase), **F** structure or
behaviour (frontend-dev), **R** render or illustrator.

| # | Sev | Finding | Evidence | Fix | Owner |
| - | --- | ------- | -------- | --- | ----- |
| 1 | B | The **Saves** launcher is `position: fixed` at the top centre with `z-index: 5`, so it sits on top of whatever is there: the error card title, the Tools title (360), the Debug and War panel titles (360) and the canvas "Surface" label. | `error-unknown-scenario-1280-en.png`, `tools-360-en.png`, `debug-360-en.png`, `war-panel-360-en.png`, `inspect-1280-en.png` | Put Saves in a top-bar cluster that is in normal flow (section 2.5), never above dialogs or cards. Until then, keep it below `.problem`, `.intro` and modals in z-order. | F (+S) |
| 2 | C | **Colours mean two things at once.** Sugar piles are sky blue (`COLORS.food 0x56b4e9`), the same as the Home pheromone and almost the same as colony A (`#2b8fd6`). Prey piles are vermillion diamonds, and colony B's nest marker is also a vermillion diamond. The legend says "Food" = yellow, but the food on screen is blue. | `trail-late-1280-en.png`, `war-war-pavement-watch-1280-en.png`, `war-banner-1280-en.png`, `colony-panel-1280-sk.png` | Give each meaning its own colour (section 2.3, palette P1): sugar becomes a green "nectar" disc, colony B's mark becomes a triangle in orange, and blue is kept for Home and colony A. Owner and illustrator sign off. | R + S |
| 3 | C | **Fit ignores the HUD.** The dock covers the bottom 124–238 px of the world, which hides food piles and the nest area under the legend, the founding banner and "Overlays show colony". The left tool panel covers the left 272 px. | `trail-1280-en.png` (pile at y≈680 under the legend), `war-war-symmetric-1280-en.png`, `nest-stub_v4-founding-1280-en.png` | The renderer fits into the free rectangle. HUD regions publish their size as CSS custom properties (`--hud-top`, `--hud-bottom`, `--hud-left`, `--hud-right`, set by ResizeObserver via `style.setProperty`), and `Renderer.fit()` reads them as insets. | F + R |
| 4 | B | **Tab is trapped on the canvas** whenever a nest exists. Thirty presses of Tab in `stub:v2` all stay on the canvas, because Tab switches the view. Shift+Tab gets out, but forward navigation is stuck, and the button's own key hint says `N`. | tab-order probe (in the report), `view-toggle.tsx` | Remove Tab as the view key and keep `N`. Tab always moves focus (WCAG 2.1.2). | F |
| 5 | C | The **debug panel** is a primary, always-visible control in the top-right, with the same weight as Colony and War. It shows tick ms, field chunks and the checkpoint hash. | `trail-1280-en.png`, `debug-360-en.png` | Hide it behind a developer switch: `?debug=1`, or an item in a "⋯" menu. Players never see it by default. | F |
| 6 | C | The **Tools panel mixes play tools with run setup**: scenario, seed, "Ants (blank = scenario)", New world and Export log. The scenario select cuts names short ("War: equal co", "Duel: 20 agair"). | `tools-1280-en.png`, `war-war-duel-1280-en.png` | Split it. Tools keeps Pan/Brush/Inspect/Blueprint, the brush settings and the climate overlay. A **World** dialog (from the top bar) holds scenario cards with their descriptions, plus seed and ant count under "Advanced". Export log moves there and into Saves. | F + S |
| 7 | C | **No button hierarchy.** Primary, secondary and destructive buttons look the same (run-end "Start a new world", war banner "New battle", nine "Save here" buttons, intro "Got it"). The pressed state differs from unpressed by fill only, at 2.30:1 (`#6b5a3a` vs `#2b2418`), on overlay toggles, speed and tools. | `runend-1280-en.png`, `war-banner-1280-en.png`, `saves-1280-en.png`, `trail-1280-en.png` | `.btn-primary` (accent fill, dark ink). Selected = accent 2 px border plus a 3 px inset bottom bar (7.9:1 against the button), not fill alone. `.btn-quiet` for close and dismiss. | S |
| 8 | R | **Control borders are 2.80:1** (`--btn-border #6b5a3a` on the panel), under the 3:1 that WCAG 1.4.11 asks for a control's boundary. Button fill against the panel is about 1.3:1, so the border is the only edge. | contrast table §2.3 | `--line-strong: #9a8660` (5.24:1 on the panel, 4.35:1 on a button). | S |
| 9 | C | **"Overlays show colony"** is loose text on the canvas with no panel behind it. In SK it runs under the A button, and it covers a food pile. | `war-war-symmetric-1280-en.png`, `war-panel-1280-sk-wk.png` | Make it a labelled segmented control *inside* the view bar, after the overlay toggles (or as the first group). | S (+ small markup) |
| 10 | C | **Error and empty states lead nowhere.** An unknown scenario shows "Pick one of the worlds below", but nothing is below and the world is blank. The Saves dialog is twelve identical "Empty" rows, with import and autosave below the fold. | `error-unknown-scenario-1280-en.png`, `saves-1280-en.png`, `saves-360-en.png` | Error card: one primary "Open the default world" plus a secondary "Choose a world…" that opens the World dialog; reword the text (i18n). Saves: group them (Autosaves / Quicksave / Slots), fold the empty slots into one "Save to a new slot" button, and put Import and the autosave switch in a sticky footer. | F + S |
| 11 | C | The **founding banner** sits over the world at the bottom centre, over the ground the player is told to click ("Click the ground to choose where she digs") and over a prey pile. | `nest-stub_v4-founding-1280-en.png`, `runend-1280-en.png` | It becomes the mission tracker (section 5.3), docked to an edge, collapsible, and never centred over the world. | F + S |
| 12 | R | **Panels look different from each other.** There are four panel backgrounds (`--panel` at 88 % alpha, `--colony-bg` = `--war-bg` `#17130e`, `.modal` and the toast `#1b150d`), duplicated tokens (`--war-rule` = `--colony-rule`, `--war-track` = `--colony-track`), 28 raw hex literals across 8 CSS files and six copies of `#ff9d8a`. | grep of `packages/*/src/**/*.css` | Token file (section 3). One `.panel` surface (opaque) and one `.panel-head`. | S |
| 13 | C | **The world looks empty for the first ~30 s.** At the default fit, ants are 1–2 px specks, so the opening screen is a grid with blue dots. | `trail-1280-en.png`, `newworld-1280-en.png`, `trail-close-1280-en.png` | Minimum ant sprite of 3 px at far zoom, a faint density haze, and a short opening zoom onto the nest. | R |
| 14 | R | **Toasts are fixed at `bottom: 120px`.** The dock is 124 px tall (trail), 172 px (war) or 238 px (founding), so a toast overlaps the bars. | `saves.css`, geometry in the report | Toast region anchored to `--hud-bottom` (the measured dock height) plus the gap. | S (+F for the variable) |
| 15 | R | **Typography is flat:** 14 px everywhere, h2 16 px, panel titles the same weight as rows. The only strong hierarchy is the colony panel's big number. | all | Type scale (section 2.1). | S |
| 16 | R | **SK labels wrap in fixed grids:** "Exportovať záznam" (2 lines), "Mravce (voliteľné)", and the 76 px slider label column. | `tools-1280-sk.png`, `war-panel-1280-sk-wk.png` | Form rows switch to label-above when the panel is narrower than 300 px (container query). Buttons get `text-wrap: balance`. | S |
| 17 | C | The **intro card** covers the top of the world. It tells the player to "Press 10×" and "Press B" but does not point at either control, and it has only "Got it". | `intro-1280-en.png`, `intro-1024x600-en.png` | Replaced by the tutorial entry (section 5): a welcome card with "Start the tutorial" (primary) and "Just watch" (quiet). | F + S |
| 18 | P | **Tab order does not follow the screen:** canvas, Tools…, Debug, dock, and Saves comes last although it is at the top centre. In war, the Debug toggle comes before the dock. | tab-order probe | DOM order: top bar (left to right), left panel, right column, dock. | F |
| 19 | P | **WebKit shows native number spinners** in Seed and Ants. Chromium does not. | `war-panel-1280-sk-wk.png` | Hide the spinners on both engines (already `appearance: textfield` in Firefox). | S |
| 20 | P | At 1920 the HUD is still 14 px with a 264 px panel and 40 px targets. The spec asks for a UI scale of 80–150 %. | `trail-1920-en.png` | `--ui-scale` token that multiplies the type and space scale. A setting in the ⋯ menu later. | S (+F setting) |
| 21 | P | The **New world** happy path reloads with no feedback, because the autosave skips the confirm. | `newworld-1280-en.png` | A "Saved to Autosave 1 — starting a new world…" toast before the reload. | F |
| 22 | — | **Phones:** the HUD takes 35–65 % of the height (dock 226–356 px of 640–740, plus two top rows of about 116 px). | `trail-320-en.png`, `nest-stub_v4-founding-360-en.png`, `war-panel-360-en.png` | Belongs to UX-M (bottom sheet, tab bar). Uses the same tokens. | UX-M |

The canvas drawing looked the same in WebKit as in Chromium (`nestview-stub_v4-1280-en-wk.png`).
The nest side view is the strongest screen visually: it has labels with an outline, chamber
tints and illustrated ants. The direction below brings the HUD up to that level.

## 2. Visual direction: "field notebook"

The idea: **a naturalist's field notebook laid over the live garden.** The panels are notebook
pages, with warm ink on dark soil. The headings read as specimen labels. The numbers are set like
measurement tables. The world stays the hero: the HUD is quiet until it is needed, and colour on
screen belongs to the simulation, not to the chrome.

Rules:
- Colour in the HUD is used **only for meaning** (a pheromone, a colony, a warning). Chrome is ink
  and paper tones plus one accent (amber) for "act here".
- Every panel uses the same anatomy (2.4). Every overlay on the world (hint, banner, toast) uses
  the same surface.
- Nothing new loads: system font stacks only, no web fonts, no CDNs, no images in CSS (CSP).

### 2.1 Type scale

The families are system stacks only, so nothing is downloaded:
- `--font-ui: system-ui, sans-serif` (body, controls; unchanged).
- `--font-label: "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`
  for panel titles, card titles and the field-guide tag. This is the "field guide" voice. It is
  used at 15 px or more, and never for numbers.
- `--font-num: ui-monospace, monospace` only for hashes. Other numbers use the UI font with
  `font-variant-numeric: tabular-nums`.

The scale is a ratio of about 1.2 with a 14 px base. Every step is multiplied by `--ui-scale`
(default 1).

| Token | px | Line height | Use |
| ----- | -- | ----------- | --- |
| `--fs-xs` | 12 | 16 | captions, units, kbd, legend meta |
| `--fs-sm` | 13 | 18 | table rows, secondary text, tags |
| `--fs-md` | 14 | 20 | body, buttons (default) |
| `--fs-lg` | 16 | 22 | panel titles, card titles (label font, 600) |
| `--fs-xl` | 20 | 26 | dialog titles, the run-end and war-end headline |
| `--fs-2xl` | 24 | 30 | the hero number in a panel (colony "22 eggs a day") |

Weights: 400 body, 600 titles and selected values. Do not use 700 or higher. Line length in cards
and hints is at most 60ch.

### 2.2 Spacing, radius, elevation

- Space scale on a 4 px base: `--sp-1: 4px`, `--sp-2: 8px`, `--sp-3: 12px`, `--sp-4: 16px`,
  `--sp-5: 24px`, `--sp-6: 32px`. The HUD edge gutter is `--sp-2` (8 px, as today). Panel padding
  is `--sp-3`. The gap between controls is `--sp-2`, and between groups `--sp-3`.
- Radius: `--r-sm: 4px` (kbd, tags), `--r-md: 6px` (controls), `--r-lg: 10px` (panels, cards,
  hints). Today 6, 8 and 10 are mixed; panels move to 10.
- Elevation: one shadow for things floating over the world,
  `--shadow-float: 0 2px 10px rgb(0 0 0 / 45%)`. Panels docked to an edge have no shadow.
- Targets: `--target: 40px` (fine pointer) and 48 px (coarse), unchanged. Dense inline buttons
  have a 32 px minimum, already used for panel toggles.

### 2.3 Colour tokens

Both themes ship (owner decision D1, 2026-11-30; section 8). Dark ("night soil") and light
("paper notebook") follow `prefers-color-scheme`, and a manual choice overrides it. The final
values are in `packages/ui/src/styles/tokens.css`; the table below is the starting point (the
light control edge became `#7a6744` and a light `--accent-line` `#6e4700` was added, see 8.3).

Semantic tokens (UI), with contrast measured on the panel surface:

| Token | Dark | Light ("field notebook") | Contrast (dark / light) |
| ----- | ---- | ------------------------ | ----------------------- |
| `--surface-page` | `#0f0c08` | `#efe6d0` | — |
| `--surface-panel` | `#17130e` (opaque) | `#fbf6ea` | — |
| `--surface-raised` (button) | `#2b2418` | `#efe3c6` | — |
| `--surface-selected` | `#5c4a2a` | `#e0c98f` | ink on it 6.09 / 9.70 |
| `--ink` | `#e8d9b5` | `#2b2116` | 13.23 / 14.62 |
| `--ink-muted` | `#b3a483` (from `#a8997a`) | `#6b5a3a` | 7.53 / 6.18 |
| `--line` (decorative rules) | `#3a3020` | `#d9c9a3` | decorative only |
| `--line-strong` (control edge) | `#9a8660` (from `#6b5a3a`) | `#8a7650` | 5.24 / 4.07 (≥ 3:1) |
| `--accent` (primary, selected bar) | `#e0b45c` | `#e0b45c` (ink text) | 9.55 on the panel; ink on accent 9.55 / 8.15 |
| `--focus` | `#ffffff` | `#1d4e89` | 18.5 / 7.78 |
| `--danger` | `#ff9d8a` | `#a5481f` | 9.19 / 5.49 |
| `--warn` | `#ffc66b` | `#8a5a00` | 11.92 / 5.50 |
| `--ok` | `#7fd1ae` | `#1f6e52` | 10.24 / 5.71 |

Panels become opaque (`--surface-panel`), not 88 % alpha. Dense numbers over a moving canvas were
already opaque in the colony and war panels, and the rest follows. `backdrop-filter` is not used,
because it is expensive on software GL.

**Meaning colours shared by canvas and HUD.** The canvas reads them from `packages/render/src/tokens.ts`
and the HUD from CSS. A parity test keeps them equal (section 3). Palette P1 is recommended:

| Meaning | Shape (canvas) | Today | P1 | On the ground `#2a2216` |
| ------- | -------------- | ----- | -- | ----------------------- |
| Food trail pheromone | soft glow | `#f0e442` | unchanged | — |
| Home pheromone | soft glow | `#56b4e9` | unchanged | 6.80 |
| No-entry pheromone | soft glow | `#cc79a7` | unchanged | — |
| Sugar pile and crumb | disc + light rim | `#56b4e9` (collides) | **`#009e73` "nectar green"** | 4.58 |
| Prey pile and crumb | diamond + light rim | `#d55e00` | unchanged | 4.06 |
| Colony A | circle mark, letter A | `#2b8fd6` | unchanged | 4.48 |
| Colony B | **triangle** mark, letter B (was diamond) | `#d55e00` (collides with prey) | **`#e69f00` amber-orange** | 6.96 |
| Colony C / D | hexagon / square (was triangle) | `#009e73` / `#cc79a7` | revisit when more than two colonies ship | — |

With P1, sugar green appears in the colony panel ("Sugar" bar and the `--food-sugar` legend) and
in the nest Store zone, so all three change together. The forage series (`#e69f00`) then matches
colony B's hue, but they never appear in the same panel (the colony and war panels are exclusive).
**P2 (alternative):** keep the pile colours and change colony B to reddish purple with a triangle
mark. This is cheaper, but it collides with the No-entry overlay in war. P1 is recommended.
Owner decision D2: **P2 was chosen** (sugar stays blue, pheromones and colonies recoloured). The
full P2 palette, as built, is in section 8.2 and supersedes the P1 table above.

### 2.4 Panel and card anatomy

All docked panels (Tools, Colony, War, Inspect, Debug) and floating cards (intro, problem, run
end, war end, hint) share one anatomy:

```
┌──────────────────────────────────────┐  radius --r-lg, 1px --line border, --surface-panel
│ [−] Title (label font, --fs-lg)  meta│  .panel-head: 40px min, toggle is the whole row
├──────────────────────────────────────┤  1px --line rule
│ Section label (--fs-xs, muted, caps 0.04em)
│ content … rows: label muted left, value ink right, tabular
│ ─────────────── (1px --line between groups, --sp-3 above and below)
│ [ Secondary ]           [ Primary ]  │  .panel-actions: primary last, right-aligned
└──────────────────────────────────────┘
```

- **Buttons:**
  - `.btn` (raised, `--line-strong` border);
  - `.btn-primary` (accent fill, `#17130e` ink, no border);
  - `.btn-quiet` (no border or fill, ink-muted, for close and dismiss);
  - `.btn-danger` (danger border and text);
  - selected toggles: `aria-pressed=true` gives `--surface-selected` plus a 2 px `--accent` border plus a 3 px inset bottom bar.

  There is at most one primary per card.
- **Toggles in the view bar** keep the swatch dot. When an overlay is off, the dot becomes a ring
  (outline only), so the state does not depend on fill contrast.
- **kbd hints:** `--fs-xs`, `--r-sm`, 1px `currentcolor` at 60 % opacity. Hidden on coarse
  pointers (as today).
- **Field-guide tag:** label font, `--fs-xs`, caps, 1px `--line-strong`, `--r-sm`. It is used in the
  founding banner, the run end and hints.
- **Toasts:** the same surface as cards plus `--shadow-float`, an icon slot, the text, one action
  and a close button. Tone is shown by a 4 px left bar (`--danger`, `--warn`, `--ok`), not a
  border on all sides.

### 2.5 Layout (desktop ≥ 600 px; the owner's current placement is kept)

The current placement stays: tools on the left, colony/war/inspect on the right, legend and time
in the bottom-centre dock. Changes:

- **Top bar row**, in flow at the top: `[Tools ▾]` on the left; on the right `[Saves] [World…] [⋯]`,
  where the ⋯ menu holds language, help, UI scale and the developer panel. The top bar is 48 px
  and the side panels start under it, so nothing is fixed over panels any more (finding 1). If the
  owner wants Saves kept at the top centre (D3), it stays there but in the same row.
- Widths: left panel `clamp(248px, 20vw, 300px)` and right column `clamp(296px, 26vw, 360px)`
  (already `--colony-w`), both tokens.
- **Dock:** view bar and time bar stay. The war "Overlays show colony" becomes a segmented group
  inside the view bar (finding 9).
- The world fit uses the free rectangle (finding 3).
- 1024×600 and 1366×768: short screens. The right panel's body scrolls inside the panel and its
  head stays visible. With the `max-height: 500px` rule the dock goes to one row (legend and time
  side by side).

### 2.6 Icon style brief (for the illustrator)

- Purpose: tool buttons (pan, brush, inspect, blueprint), overlay toggles (food trail, home,
  no entry, alarm, territory, temperature, humidity, CO₂), time (pause, play, 3×, 10×), top bar
  (saves, world, menu, help), hint and mission states (lightbulb or leaf, check, step dot) and
  toast tones.
- Style: **engraved field-guide line art**. 1.5 px strokes on a 20 px grid (shown at 20 and 16 px)
  with round caps and joins. One colour (`currentColor`), so the icons follow the theme and the
  states. An icon can carry one meaning colour only as a 6 px dot (overlay toggles). No gradients
  and no fills larger than 30 % of the area.
- Motifs: ant-centred where it helps (inspect = hand lens over an ant, brush = a small brush with
  a dotted trail, blueprint = a chamber outline with a pick, alarm = an ant with radiating
  strokes).
- Delivery: Preact SVG components in `packages/ui/src/icons/`, with `aria-hidden="true"` (the
  button keeps its text label; icons are never the only label except `?` and close, which keep
  their `aria-label`). No `foreignObject`, no SMIL, no inline `style`.

### 2.7 Motion

- Durations: `--dur-fast: 120ms` (hover, press), `--dur-med: 200ms` (panel open, toast in),
  `--dur-slow: 320ms` (spotlight move). Easing `--ease: cubic-bezier(.2,.7,.2,1)`.
- What may move: opacity, and transform as a translate of at most 8 px. Never layout properties.
  Never loop in the HUD, except the coach-mark pulse (2 cycles, then still).
- `prefers-reduced-motion: reduce`: the global rule in `style.css` already turns off transitions
  and animations. Every new animation must also look correct in its end state without the
  animation (the hint appears and the spotlight jumps).
- No flashing above 3 Hz and no full-screen colour flashes, including the war alarm cues on the
  canvas.

## 3. Token plan

**Where.** A new `packages/ui/src/styles/tokens.css`, exported as `@formicarium/ui/tokens.css`
and imported first in `packages/app/src/main.ts` (before `saves.css` and `style.css`). It holds:
1. primitives (`--sp-*`, `--fs-*`, `--r-*`, `--dur-*`, fonts);
2. semantic colour tokens for dark on `:root`, and light under `:root[data-theme="light"]`, plus
   `@media (prefers-color-scheme: light)` guarded by `:root:not([data-theme="dark"])` (only once
   D1 approves a light theme; until then `color-scheme: dark` stays);
3. meaning colours (`--ph-food`, `--ph-home`, `--ph-noentry`, `--ph-alarm`, `--food-sugar`,
   `--food-prey`, `--war-a..d`, `--series-*`, `--cause-*`), moved from `style.css`,
   `colony-panel.css` and `war.css`;
4. compatibility aliases for the old names (`--panel`, `--text`, `--dim`, `--btn`, `--btn-on`,
   `--btn-border`, `--colony-bg`, `--war-bg`, `--colony-rule`, `--war-rule`…), deleted at the end
   of the migration.

Canvas colours stay in `packages/render/src/tokens.ts` and `field-colors.ts` (the canvas cannot use
CSS variables). A unit test in `render` checks that the shared meaning colours equal the CSS
values (it parses `tokens.css`). `main.ts` keeps setting `--war-a..d` from `COLONY_STYLES`.
Dynamic values (HUD insets, dock height, spotlight rectangle) are set as custom properties with
`element.style.setProperty`, which the CSP allows. There are no inline style attributes.

**Migration order** (one commit each, with a screenshot comparison at 1280 and 1366×768 in EN and
SK before and after):
1. Add `tokens.css` with values equal to today's, plus the aliases. No visual change.
2. Replace the raw hex literals and duplicated tokens in `style.css`, then `saves.css`,
   `founding.css`, `inspect-card.css`, `policy-panel.css`, `blueprint-panel.css`,
   `colony-panel.css` and `war.css`. No visual change; check with the screenshot diff.
3. Visual changes, each on its own: `--line-strong` and `--ink-muted` values; button hierarchy
   and selected state; type scale and panel head; opaque panels; toast tones; spinners.
4. Delete the aliases.
5. Canvas meaning colours (P1) in `render` tokens plus the CSS meaning tokens, after the owner and
   illustrator sign off. Render only: the golden hash does not change.
6. Light theme, if D1 approves it.

**Regression tests for looks.** The repo has no Storybook. Adding it would be a new dependency
(D4). Instead: Playwright `toHaveScreenshot` specs on the stub scenarios (Chromium only, fixed
seed, paused, reduced motion) for each panel state, plus geometry assertions (no overlap between
the top bar, panels, dock and cards at each width band, and the world fit inside the free
rectangle).

## 4. Implementation tasks

### 4.1 Styling (UX-A implements, next phase; CSS, tokens, screenshot specs)

1. `tokens.css` and its import; aliases (migration step 1).
2. Raw hex → tokens across the 8 CSS files (step 2).
3. Control edge `--line-strong` and `--ink-muted` (findings 8, 12).
4. Button classes `.btn-primary`, `.btn-quiet`, `.btn-danger` and the selected state; overlay
   toggles show a ring when off (finding 7). The class changes in the markup are small and
   pure-markup, with their unit tests updated.
5. Panel anatomy: `.panel`, `.panel-head`, `.panel-actions`; opaque surfaces; radius 10
   (finding 12).
6. Type scale and label font for titles (finding 15).
7. Form rows switch to label-above under a container width of 300 px; slider label column
   `minmax(0, auto)`; SK wraps fixed (finding 16).
8. Toast tones (left bar) and the position from `--hud-bottom` (finding 14, after F-task 3).
9. Hide number spinners in WebKit and Chromium (finding 19).
10. War colony switch styled as a segmented group in the view bar (finding 9).
11. CSS for the hint bubble, coach mark and mission tracker (section 5).
12. Screenshot and geometry specs for each touched state (section 3).

### 4.2 Structure and behaviour (frontend-dev; exact specs)

1. **Top bar** (findings 1, 18). New `<header class="hud-topbar">` as the first child of
   `.hud-layout`:
   - left: the Tools toggle;
   - right: Saves, World…, ⋯.
   - Remove the fixed `.saves-launcher` (the Saves button moves into the top bar and the dialog
     stays where it is).
   - DOM order = visual order: top bar, left panel, right column, dock.
   - e2e: tab order equals the left-to-right, top-to-bottom order of the bounding boxes; no
     overlap between the top bar and any panel or card at 600, 768, 1024, 1280, 1366 and 1920.
2. **⋯ menu**: a disclosure button plus a menu (`role="menu"` is not needed; use a list of
   buttons in a popover-like panel with `aria-expanded`). Items: Language (EN/SK), Help, UI scale
   (80/100/125/150 %, saved in `localStorage` as `formicarium.uiScale.v1`, applied as
   `--ui-scale` on `:root` via `setProperty`), Developer panel (the toggle that shows today's debug
   readout). The debug readout is hidden by default and also shows with `?debug=1` (finding 5).
3. **HUD insets**: a ResizeObserver on the top bar, left panel, right column and dock writes
   `--hud-top`, `--hud-left`, `--hud-right` and `--hud-bottom` (px) on `:root`.
   `Renderer.fit()` and "Fit (0)" use these insets so the world fits the free rectangle
   (finding 3). Render lane: `setInsets({top,right,bottom,left})`.
4. **World dialog** (finding 6). It replaces the World fieldset in Tools: a modal with scenario
   cards (title, the existing description string, a tag such as "War", "Watch" or "Toy"), and
   "Advanced" (a `details` element) holding Seed and Ants. "Start" is primary. Export log moves to
   the Saves dialog footer and the run-end card. No new strings beyond the dialog title, "Advanced"
   and "Start" (i18n en and sk).
5. **View toggle key**: remove Tab, keep `N`, and update `isViewToggleKey` and its tests
   (finding 4).
6. **Saves dialog** (finding 10): groups with headings (`h3`); empty named slots fold into one
   "Save to a new slot" button (it uses the first free slot); a sticky footer with Import, Save to
   a file and the autosave switch.
7. **Problem card**: an unknown scenario offers "Open the default world" (primary) and
   "Choose a world…" (opens the World dialog). New body string without "below" (finding 10).
8. **New world feedback** toast before the reload (finding 21).
9. **Founding banner → mission tracker** and **intro card → tutorial entry**: build the
   components in section 5 against UX-T's content. The founding phase texts become mission steps.
10. **Render** (render lane or illustrator): palette P1 once approved; minimum 3 px ant sprite at
    far zoom plus a density haze; opening zoom onto the nest; colony B triangle mark in
    `colony-palette.ts` and `.war-mark` (finding 2, 13).

## 5. Tutorial and hints: visual components

These are three components with one surface (the card anatomy of 2.4). Lane UX-T writes the
content and the sequence. This section is how the components look and behave. Common rules:
- **Never trap the player.** A tutorial step never blocks input to the world or the HUD. There
  is no modal backdrop, except the welcome card, which is a normal dialog with a dismiss.
- **Never cover the control being taught.** Placement is computed against the target's rectangle
  and the HUD insets.
- Every text is an i18n key (en and sk). Keys and placeholders come from UX-T's doc.
- Reduced motion: no pulse, no slide; the hint appears in place.

### 5.1 Hint bubble (a contextual tip anchored to a control or a world point)

Anatomy: a card at most 320 px wide (`min(320px, 100vw - 16px)`), `--r-lg`, `--surface-panel`,
1px `--line-strong` border, `--shadow-float`, and an 8 px arrow (a CSS triangle made with borders,
no SVG needed) pointing at the anchor. Inside:
- an optional step tag ("2 / 5", `--fs-xs`, muted);
- the text (`--fs-md`, at most 3 lines, 60ch);
- an optional kbd chip for the key being taught;
- actions: "Got it" (`.btn`) and, in the tutorial, "Skip tutorial" (`.btn-quiet`);
- a close button (×, `aria-label`).

States: `entering` (opacity and a 4 px translate, `--dur-med`), `shown`, `done` (the check icon
and "Done!" for 1.2 s, then it leaves; with reduced motion it simply leaves), and `dismissed`.

Placement rules, in order:
1. Prefer the side of the anchor that faces the world centre (left-panel controls → bubble on the
   right; dock controls → bubble above; right-column controls → bubble on the left).
2. The bubble rectangle must not intersect the anchor rectangle grown by 8 px, nor any HUD region
   that holds the next control the step asks for. If no side fits, use the next side, and as the
   last resort dock it as a strip at the top of the free rectangle with the arrow hidden and the
   anchor highlighted by the coach mark.
3. Keep it inside the free rectangle (`--hud-*` insets) with a 8 px margin; flip and shift, and
   never clip.
4. Re-place it when the anchor moves (ResizeObserver, panel toggles, window resize, language
   change).
5. For world anchors (nest, pile), keep it at least 48 px from the point so the target stays
   clickable; it follows the camera at most every 250 ms.

A11y: the bubble is `role="status"` inside a page-level `aria-live="polite"` region (one region
for all hints, so screen readers do not hear duplicates). Focus does **not** move to it. It is
reachable by keyboard: F6 or the "Hint" item in the ⋯ menu focuses the open hint, and Escape
dismisses it and returns focus to where it was. The anchor gets `aria-describedby` pointing at the
bubble text while it is shown. The close button has a 40 px target.

Phone (UX-M decides the final form): no arrows. Hints show as a strip just above the bottom
sheet or tab bar and never over the sheet's controls. The coach mark still marks the target.

### 5.2 Coach mark (spotlight)

Purpose: point at the exact control or world spot a step teaches, without blocking it.

Anatomy: **a ring, not a dimmed backdrop.** It is a 2 px `--accent` outline plus a 6 px
translucent accent halo around the target's rectangle (inflated by 4 px, `--r-md`), drawn by one
absolutely positioned element in the HUD layer with `pointer-events: none`. Its rectangle comes
from CSS variables set with `setProperty` (`--spot-x/y/w/h`). For world targets the renderer draws
the same ring in canvas space (a render task), so it pans and zooms with the world.

Motion: two pulses (scale 1 → 1.06, `--dur-slow`) when it appears, then still. It moves between
targets with a translate. With reduced motion it does not pulse and jumps.

Rules:
- It never sits on top of the target's label or hit area (outline only, `pointer-events: none`).
- It is not shown when the target is hidden (for example a panel is collapsed). The step then
  first teaches the toggle that reveals it.
- It does not take focus. When the step starts and the player is using the keyboard (the last
  input was a key), focus may move to the target, but only for steps that ask the player to press
  that control. Never on a timer.
- In forced-colors mode it uses `outline: 2px solid Highlight`.

### 5.3 Mission tracker (the persistent goal; it replaces the founding banner)

Anatomy: a compact card docked to the **top of the free rectangle, left-aligned next to the left
panel** (desktop). It does not go at the bottom centre, where it covered the world and the dock.
Width `clamp(260px, 28vw, 360px)`. Contents:
- head: the mission title (label font, `--fs-lg`), a progress meter of "step n of N" as dots
  (filled = done, ring = to do, accent = current; also as text for screen readers), and a
  collapse toggle;
- the current step: one line of instruction plus an optional "Show me" (`.btn-quiet`, which
  re-runs the hint and coach mark for this step);
- the field-guide note (the existing `details`), collapsed by default;
- a footer for the tutorial only: "Skip tutorial" (`.btn-quiet`) and "Restart" in the ⋯ menu.

States:
- `active`;
- `step-complete`: the step line gets a check and the dots advance; with reduced motion there is
  no animation;
- `collapsed`: only the head and the dots, 40 px tall;
- `complete`: "Mission complete" with a primary "Continue" and a quiet "Replay"; it leaves after
  the player picks one, never on a timer;
- `failed or ended`: the run-end card takes over, and the tracker hides.

A11y:
- the card is a `region` with `aria-labelledby` on its title;
- step changes are announced through the same polite live region as hints (one message: "Step 3
  of 5: Paint a trail from the nest to the food");
- the collapse toggle is a button with `aria-expanded`;
- the tracker never takes focus by itself, and Tab reaches it in DOM order after the top bar;
- nothing in it is time-limited (the "Done!" state is decoration; the step text stays until the
  next step replaces it).

Phone: UX-M places it as a one-line pill under the top bar that expands into the sheet. The tokens
and states are the same.

### 5.4 Shared CSS hooks (for the styling task)

`.hint`, `.hint[data-side="top|right|bottom|left"]`, `.hint[data-state]`, `.coach-ring`,
`.mission`, `.mission[data-state]`, `.mission-dots > li[data-state="done|current|todo"]`. All
geometry comes through `--spot-*`, `--hint-x/y` and `--hud-*`, set with `setProperty`. No inline
style attributes.

## 6. Coordination with UX-M (mobile)

- One token file (`tokens.css`). UX-M may add phone-only tokens (safe-area insets,
  `--sheet-peek`), but in the same file under a "mobile" heading, not in a second file.
- Breakpoints: desktop rules here assume ≥ 600 px (the existing breakpoint). UX-M owns < 600 px
  and coarse-pointer tablets in portrait. Short landscape (`max-height: 500px`) is shared: UX-M
  decides it and UX-A follows.
- The hint, coach and mission components have one implementation with a phone placement mode
  (5.1–5.3), not two components.

## 7. Open decisions for the owner

Decided by the owner on 2026-11-30 (section 8.1):
- **D1:** light theme: **yes**, dark and light, system default plus a manual toggle.
- **D2:** **P2** (sugar stays blue; pheromones and colonies recoloured, one colour per meaning).
- **D3:** Saves moves into the **⋯ menu** (with language, help, UI scale and the theme toggle).
- **D4:** Playwright screenshot specs, no Storybook.
- **D5:** the debug panel is hidden by default: "Developer panel" in the ⋯ menu, plus `?debug=1`.

## 8. Addendum 2026-11-30: UX-S1 build (styling lane)

### 8.1 Owner decisions that changed this doc

- Two themes (D1), palette **P2** (D2, against the P1 recommendation), Saves inside the ⋯ menu
  (D3, against the top-right recommendation), Playwright screenshots (D4), debug panel hidden
  (D5). The ⋯ menu therefore holds: Saves, Language, Theme, UI scale, Help, Developer panel.

### 8.2 Palette P2, as built

Rule: on the map, **one colour means one thing**, and every meaning also has a shape or mark.
Values live in `packages/render/src/tokens.ts` (`PALETTES.dark` / `PALETTES.light`) and are
mirrored in `tokens.css`; `packages/app/src/tokens-parity.test.ts` keeps them equal and
`packages/render/src/canvas-theme.test.ts` checks the separation below.

| Meaning | Shape / mark | Dark | Light | Contrast on ground (dark `#2a2216` / light `#e3d8bd`) |
| ------- | ------------ | ---- | ----- | ----------------------------------------------------- |
| Sugar pile, crumb | disc + rim | `#56b4e9` (rim `#d6efff`) | `#56b4e9` (rim `#0b3d5c`) | fill 6.80 / 1.63, rim 13.18 / 8.07 |
| Prey pile, crumb | diamond + rim | `#d55e00` (rim `#ffd9bf`) | `#d55e00` (rim `#4a1c00`) | fill 4.06 / 2.73, rim 11.90 / 10.17 |
| Food trail pheromone | glow field | `#f0e442` | `#c8ad00` | 11.86 / 1.57 |
| Home pheromone | glow field | `#009e73` | `#007a5a` | 4.58 / 3.77 |
| No-entry pheromone | glow field | `#cc79a7` | `#b8518f` | 5.12 / 3.21 |
| Alarm pheromone (war) | glow field | `#ffffff` | `#1d1a14` | 15.69 / 12.25 |
| Colony A | circle nest mark, plain body | `#c27a00` | `#a86200` | 4.54 / 3.36 |
| Colony B | **triangle** nest mark, banded body | `#2a7fc0` | `#0064a8` | 3.66 / 4.37 |
| Colony C / D (provisional) | hexagon / square, ringed / dotted | `#8c8676` / `#8a76d0` | `#6e675a` / `#6a52b8` | ≥ 3 |

- In a war the Home field is drawn as the **territory of the viewed colony** in that colony's
  tint, and its legend dot follows the A/B switch (CSS in `war.css`).
- Separation (CIE76 distance under normal, protan, deutan and tritan simulation, Machado 2009),
  within a kind where the shape is the same: glows ≥ 17.9, piles ≥ 88, colonies A/B ≥ 73 in
  both themes. Across kinds the shape carries it (a glow, a disc or diamond, an ant).
- Before (P0): sugar = Home = (almost) colony A blue, prey = colony B vermillion diamond.
- Chart series in the colony panel (task and death-cause bars) keep their Okabe-Ito colours: they
  are labelled bars, not map meanings. Light values keep 3:1 on the paper panel.
- Known limit: the light food-trail glow is pale on sand (1.57:1 at full strength). It still reads
  as a yellow tint, it has its legend entry, and the ants on it are dark. Darker yellows turn
  olive and collide with prey under deutan vision. Owner and illustrator may revisit.
- The nest cross-section keeps its colours in both themes (it is underground soil).

### 8.3 Theme mechanism

- `tokens.css`: dark on `:root`; light on `:root[data-theme='light']` and, when nothing is
  chosen, under `@media (prefers-color-scheme: light) { :root:not([data-theme='dark']) }`. The
  two light copies are checked equal by a unit test.
- `packages/app/public/theme-boot.js`: a blocking classic script in `<head>` (external file, the
  CSP forbids inline script) copies a saved manual choice onto `<html data-theme>` before first
  paint.
- `packages/ui/src/theme/`: `themeController()` (choice in `localStorage`
  `formicarium.theme.v1`: `system | light | dark`; follows the media query), and the
  `ThemeSwitch` component (`#theme-switch`, buttons `#theme-system`, `#theme-light`,
  `#theme-dark`, class `seg`). `main.ts` subscribes the renderer: `Renderer.setTheme(theme)`
  rewrites the canvas palette in place, rebuilds the sprite textures, redraws the ground and
  piles and re-tints the overlay chunks from their alpha. No reload, no sim event.
- e2e runs in a dark context by default (`playwright.config.ts`); `e2e/styled.spec.ts` covers
  light.

### 8.4 Class names and tokens agreed with UX-F

| Use | Class / token |
| --- | ------------- |
| Buttons | default look on every `button`; `.btn-primary` (one per card), `.btn-quiet` (close, dismiss), `.btn-danger` |
| Selected | `aria-pressed="true"` (fill + accent edge + 3 px inset bar); overlay swatch becomes a ring when `aria-pressed="false"` |
| Segmented group | `.seg` > `.seg-label` + `.seg-buttons` > `button[aria-pressed]` (theme, UI scale, language in the ⋯ menu) |
| Panels | `.panel`, `.panel-head`, `.panel-title`, `.panel-section-label`, `.panel-actions`; `.panel-toggle` titles use the label font |
| Field-guide tag | `.field-tag` |
| Layout tokens | `--left-w`, `--colony-w`, `--gutter`, `--target`, `--target-dense`, `--ui-scale` |
| Form rows | `.tool-panel .field` puts the label above the field when `#tool-panel-body` (container `panel`) is under 280 px, i.e. the desktop tool panel, on screens taller than 700 px; full-width phone panels and short screens (1024×600) keep two columns |
| HUD insets | `--hud-top`, `--hud-left`, `--hud-right`, `--hud-bottom` on `:root` (UX-F sets them; the toast and guide CSS read them with fallbacks) |
| Tutorial | `packages/ui/src/styles/guide.css`: `.hint` (`.hint-step`, `.hint-text`, `.hint-actions`, `.hint-close`, `data-side`, `data-state`, `--hint-x/y`, `--arrow-at`), `.coach-ring` (`--spot-x/y/w/h`), `.mission` (`.mission-head`, `.mission-title`, `.mission-toggle`, `.mission-dots > li[data-state]`, `.mission-body`, `.mission-step`, `.mission-foot`, `data-state`) |

### 8.5 Contrast, both themes (measured on the tokens; `tokens-parity.test.ts` asserts them)

| Pair | Dark | Light |
| ---- | ---- | ----- |
| ink on panel / button / selected | 13.23 / 10.98 / 6.09 | 14.62 / 12.37 / 9.70 |
| ink-muted on panel / button | 7.53 / 6.25 | 6.18 / 5.23 |
| control edge (`--line-strong`) on panel / button | 5.24 / 4.35 | 5.06 / 4.28 |
| selected edge and bar (`--accent-line`) on selected fill | 4.40 | 5.04 |
| on-accent text on primary | 9.55 | 8.15 |
| focus ring on panel / selected | 18.49 / — | 7.78 / 5.16 |
| danger / warn / ok text on panel | 9.19 / 11.92 / 10.24 | 5.49 / 5.50 / 5.71 |

### 8.6 Still needed from UX-F (structure)

1. Mount `ThemeSwitch` (exported from `@formicarium/ui`) in the ⋯ menu next to the language
   switch, and move `LanguageSwitch` there too (its `.language` CSS stays valid; `.seg` is the
   preferred wrapper).
2. Set `--hud-bottom` (and the other insets) with a ResizeObserver; the toast already reads it.
3. Put `.btn-primary` on: run-end "Start a new world", war banner "New battle", intro "Got it"
   (or the tutorial's "Start the tutorial"), problem card's main action, World dialog "Start".
   `.btn-quiet` on dialog close buttons (`#saves-close`, toast close). `.btn-danger` on delete.
4. Render the war colony switch inside the view bar's row (it is styled as a segmented group on
   its own surface and already sits above the view bar).
5. The founding banner becomes `.mission` (guide.css) when the tutorial lane lands.

- **D1:** add a light "field notebook" theme (tokens are specified) or stay dark-only.
- **D2:** colour fix P1 (sugar becomes green, colony B becomes an orange triangle; recommended)
  or P2 (colony B becomes purple).
- **D3:** Saves in the top-right cluster (recommended) or kept at the top centre.
- **D4:** look regression through Playwright screenshot specs (recommended, no new dependency) or
  add Storybook.
- **D5:** the debug panel only behind `?debug=1` and the ⋯ menu (recommended) or still visible by
  default in preview builds.

## 9. As built: UX-F structure (2026-11-30)

Lane UX-F implemented section 4.2 with the owner's decisions (Saves, language, theme, scale,
help and the developer panel live in the ⋯ menu; the time controls moved into the top bar).
Facts other lanes build on:

- **DOM order** inside `.hud-layout`: `#hud-topbar` (status chip, `.time-bar`, `#btn-menu`),
  then `.hud-top` (tool panel, `#mission-slot`, `.hud-right`, problem and intro cards), then
  `.dock` (war banners, blueprint bar, `.view-bar`), then the dialogs (World, Help, confirm,
  run end). The Saves dialog and the toast live in `#saves-root`.
- **Menu:** `AppMenu` (`ui/src/menu/app-menu.tsx`). Ids: `#btn-menu`, `#app-menu-panel`,
  `#menu-saves`, `#menu-world`, `#menu-scale-<percent>`, `#menu-help`, `#menu-developer`, and the
  language group `#language-switch`. Disclosure pattern, not `role="menu"`: Escape closes and
  refocuses the button, arrows/Home/End move, a click or focus outside closes. State is
  `HudState.menuOpen`.
- **Theme (UX-S1):** the menu mounts `ThemeSwitch` itself (`.menu-theme` row, `#theme-switch`); the
  UI scale group uses `.seg` too. Delete is `.btn-danger`, Close and toast close `.btn-quiet`.
  The founding banner carries `.mission` (`data-state="active"`, `.mission-head`, `.mission-title`)
  inside `#mission-slot`, which resets the tracker's own absolute position.
- **UI scale:** `HudState.uiScale` (80, 100, 125, 150). The app sets `--ui-scale` (1, 1.25, ...) on
  `:root` and keeps it in `localStorage` `formicarium.uiScale.v1`. UX-S1's tokens multiply by it.
- **Developer panel:** the old debug readout, `#debug-readout`, rendered but `hidden` unless
  `HudState.developerPanel`. `?debug=1` or the menu item shows it expanded; the `#hud-*` values
  stay in the DOM for the e2e tests either way.
- **World dialog:** `HudState.worldOpen`, ids `#world-dialog`, `.world-card[data-scenario]`,
  radio `#world-scenario-<id>`, `details.world-advanced` with `#world-seed` and `#world-ants`,
  `#btn-new-world` (Start). The Tools panel no longer has World, Export log or Language.
  **Export log** is in the Saves dialog footer (`#saves-export-log`), the run-end card and the
  confirm dialog. The unknown-scenario card opens the dialog with `#problem-choose`.
- **Help dialog:** `HudState.helpOpen`, `#help-dialog`, shortcut list `#help-keys`; the `?` button
  in the view bar opens it. The welcome text is the old intro card text.
- **Insets:** `main.ts` measures the top bar, the open left and right panels (a folded one is
  ignored) and the dock, publishes `--hud-top/left/right/bottom` (px) on `:root`, and calls
  `Renderer.setViewInsets({left,right,top,bottom})`. The camera view is the free rectangle: Fit and
  the zoom floor use it, a fitted view stays fitted when a panel opens, a zoomed view keeps its
  content where it was. `Renderer.viewCentre` is the middle of the free rectangle in canvas px.
  If the free rectangle would be under 240 px wide or 160 px high, the panels float over the view as
  before. The inspect card is not counted (it comes and goes).
- **Toast anchor:** `.saves-toast-area` sits at `bottom: calc(var(--hud-bottom) + 8px)`.
- **Tab:** `isViewToggleKey` is gone. N switches the view; Tab only moves focus. Game shortcuts
  are ignored while the World or Help dialog, the Saves dialog or the confirm dialog is open.

### Hooks for the tutorial lane (TUT)

- `HudHandlers.onStartTutorial?(): void`. When set, the welcome card shows **Play the tutorial**
  (`#btn-intro-tutorial`, primary) and **Just explore** (`#btn-intro-dismiss`); without it the card
  keeps its single **Got it**. The Help dialog shows `#help-tutorial` when it is set. `main.ts`
  does not pass it yet: TUT wires it when the `tutorial-*` scenarios exist.
- `HudExtras.mission?: () => ComponentChildren` renders into `#mission-slot` (top of the free
  area, left-aligned next to the left panel; bottom above the dock under 600 px), above the
  founding banner, which lives in the same slot.
- The polite live region and `--hud-*` variables are there for the hint placement; hints should
  place themselves inside `--hud-left/top/right/bottom`.

### Hooks for the mobile lane

- Everything the phone layout needs is state, not markup: `menuOpen`, `worldOpen`, `helpOpen`,
  the Saves store `open`. A sheet primitive can render `AppMenu`'s panel, `WorldDialog` and
  `HelpDialog` as sheets without changing their stores or ids.
- The top bar is one wrapping flex row (`.hud-topbar`). The time controls are in it, not in the
  dock: the mobile dock can take them back by moving `<TimeControls>`.
- `--hud-*` are published for every width; below 600 px the panels cover the whole width and the
  240 px rule zeroes the side insets, so only top and bottom remain.
