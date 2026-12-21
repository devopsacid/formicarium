# Formicarium on phones and tablets: audit and mobile direction

Lane UX-M (mobile designer), 2026-11-30. Scope: how the game works on phones and tablets.
Desktop polish and the shared tokens belong to lane UX-A (`docs/design/ux-direction.md`); hint
and tutorial content belongs to lane UX-T (`docs/design/tutorial-and-hints.md`). This document
says where things go on a touch screen and how big they are. It does not change rules or copy.

Audited build: `main` at `39045ab`, which includes the war screen (lane WAR-C2 has merged). It
was built with `build:e2e`, so the stub scenarios are available, and served by `vite preview`,
which sends the real `_headers` CSP.

## 0. Method

- **Tooling.** The Playwright and Storybook MCP servers were not connected in this session, so
  the audit used the Playwright 1.65 library from the repo's own dependencies on Chromium, with
  `isMobile`, `hasTouch` and `deviceScaleFactor` 2 (1 on tablets). Taps are real
  `touchscreen.tap` events. Scripts were scratch files, not part of the repo.
- **Viewports.**
  - Portrait: 320×640, 360×740, 390×844 and 412×915 (plus 320×568, 375×667 and 430×932 for the
    core screens).
  - Landscape: 568×320 and 844×390 (plus 667×375 and 932×430).
  - Tablet: 768×1024 and 1024×768 (plus 820×1180 and 1180×820).
  - 200 % zoom: 390×844 at a zoom factor of 2, which is a 195×422 CSS viewport.
- **Languages.** EN and SK on every core viewport.
- **Theme.** The app has one theme: dark, with `color-scheme: dark` and no light tokens. "Both
  themes" therefore means the single dark theme. A light theme is UX-A's call.
- **Screens.**
  - First-run card; trail-toy; Tools panel (top and scrolled to the end); Debug panel; New world.
  - Saves, including rename with an emulated on-screen keyboard.
  - War: play (`war-symmetric`) and watch (`war-outnumbered-watch`), with the panel open; the
    battle-end banner (`stub:war`, run to tick 600).
  - Colony drawer and policy sliders (`stub:v2`); inspect card (`stub:v2`, inspect tool and a tap
    on an entity).
  - Nest view (`stub:v4`, view toggle); founding banner (`stub:v4-founding`); run-end dialog
    (`stub:v4-ended`).
- **Measured per shot.**
  - Horizontal scroll.
  - Every visible control smaller than 44×44 CSS px.
  - Controls outside the viewport that no scroll container can reach.
  - Region rectangles of each panel.
  - Rendered font sizes.
  - Free canvas: the share of a 12 px grid of points where `elementFromPoint` hits the canvas
    rather than the HUD.
  - Overlaps between the Saves launcher and the other top-row toggles.
  - For rename: the input rectangle against an emulated keyboard covering the bottom 40 % of a
    portrait screen and 55 % of a landscape one. Chrome on Android and Safari on iOS both
    default to resizing only the visual viewport, so the fixed layout does not move.
- **Screenshots.** In `/home/claude/share/formicarium-ux/mobile/`, named
  `<screen>-<w>x<h>[z200]-<lang>[-scrolled|-kb]-before.png`.
- **Not tested.** Real devices, iOS Safari itself (WebKit here is the desktop engine; the
  double-tap-zoom and safe-area findings are from the CSS and need a check on an iPhone),
  Android system font scaling (the app uses px font sizes, so 200 % zoom is the stand-in),
  screen readers, and Firefox, which has no WebGL on this host.

Console and CSP: no CSP violations and no page errors on any screen. Chromium logs a
SwiftShader `GPU stall due to ReadPixels` performance warning, which is a host artefact.

### 0.1 Key measurements

The dock is `.dock`; its share is of the viewport height. Free canvas is measured with no
panel open, except in the war column, where the war panel is open on phones.

| Viewport | Dock height, trail-toy | Dock height, war | Dock height, founding | Free canvas, trail | Free canvas, Tools open | Free canvas, war |
| --- | --- | --- | --- | --- | --- | --- |
| 320×640 EN / SK | 250 (39 %) / 302 (47 %) | 358 (56 %) | 380 (59 %) / 413 (64 %) | 59 % / 50 % | 11 % | 14 % / 13 % |
| 360×740 EN | 250 (34 %) | 358 (48 %) | 380 (51 %) | 64 % | 17 % | 14 % |
| 390×844 SK | 250 (30 %) | | 361 (43 %) | | | |
| 568×320 EN | 171 (53 %) | 227 (71 %) | 281 (88 %) | 57 % | 23 % | 32 % |
| 844×390 EN | 140 (36 %) | 196 (50 %) | 254 (65 %) | 59 % | 59 % (opens by default) | 45 % |
| 195×422 (200 % zoom) EN / SK | 302 (72 %) / 354 (84 %) | **485 (115 %)** | **484 (115 %)** | 24 % / 14 % | 14 % | 0 % |
| 768×1024 EN | 140 (14 %) | 196 (19 %) | 254 (25 %) | 77 % | 77 % | 57 % |

- The colony drill-in leaves 10 % to 13 % of the canvas on portrait phones. That is expected for
  a drill-in, but it also hides the time controls' context.
- No horizontal page scroll was found on any screen, because `body` is `overflow: hidden`. That
  is exactly why F2 is invisible clipping rather than a scrollbar.
- Every control was at least 44×44 except `#policy-reset` (53×32) and the founding field-guide
  `summary` (322×24).

## 1. Ranked findings

Severity order: **broken** > **unreachable** > **confusing** > **cramped** > **polish**. "Fix"
names the owner: *style* is CSS in this lane's next phase, *struct* is markup or behaviour for
mobile-developer or frontend-dev (section 4 has the task list).

Screenshot directory: `S = /home/claude/share/formicarium-ux/mobile/`.

### Broken

**F1. The fixed Saves launcher sits on top of the other top-row toggles and steals their taps.**

- *Cause.* `.saves-launcher` is `position: fixed; left: 96px` on phones, and `#saves-root` has
  `z-index: 5` above the HUD. Every other toggle is laid out without knowing about it.
- *Where it collides.*
  - **SK 320 and 360:** "Uloženia" covers "+ Nástroje".
  - **EN 320:** it covers the "+" of Colony, and the label of an open Debug panel (2,489 px²).
  - **Open drill-in:** when the Colony or War drill-in is open, its header spans the full width
    and Saves covers it (2,720 px²).
  - **200 % zoom:** it covers Tools, Debug, Colony and War together. A tap in the centre of
    `#btn-war-toggle` or `#btn-colony-toggle` opened *Saved games* instead.
  - **Scrolled Tools panel:** Saves covers the Brush button.
- *Screenshots.*
  - `S/trail-320x640-sk-before.png`
  - `S/debug-320x640-en-before.png`
  - `S/war-390x844z200-en-before.png` (Saves opened instead of War)
  - `S/colony-390x844z200-en-before.png`
  - `S/tools-320x640-en-scrolled-before.png`
- *Fix.* style S1 now; struct M3 (Menu) later.

**F2. At 200 % zoom the time bar runs off both edges and cannot be scrolled.**

- *Measurements.* `#btn-pause` is at x = −28 and `#btn-speed-10` ends at 223 in a 195 px
  viewport; `body` is `overflow: hidden`. Pause and 10× are cut off.
- *Taller than the screen.* In a war and in founding the dock is 485 px high in a 422 px
  viewport. The time bar is then below the bottom edge, and the panels above have 0 % free
  canvas.
- *Screenshot.* `S/trail-390x844z200-en-before.png`
- *Fix.* style S2 (wrap the time controls into a 2×2 grid below 260 px).

**F3. The open Debug panel covers the dock.**

- *Measurements.* `.hud-right > .debug-readout` has `max-height: none`, so it grows past the
  column.
  - At 320×640 it ends 151 px below the top of the view bar (203 px in SK) and covers the legend,
    Fit and `?`.
  - At 568×320 it runs 391 px past the top of the view bar, which is beyond the bottom of the
    screen, so its last rows cannot be reached at all. It covers the right half of the time bar.
  - **At 568×320 the War and Debug toggles overlap.** `#btn-war-toggle` is at y = 13 to 61 and
    `#btn-debug-toggle` at y = 32 to 80. The `.hud-right` column is height-capped and the war
    drawer is `flex: 0 1 auto`, so it shrinks below its own 48 px toggle. A tap on War opens
    Debug, which then covers the dock (`S/war-568x320-en-before.png`).
  - The phone rules (`max-width: 599px`) and the default-open rule in `main.ts`
    (`NARROW_QUERY`) look only at width, so 844×390 starts with Tools open and lets Tools and
    Debug be open together.
- *Screenshots.*
  - `S/debug-320x640-en-before.png`
  - `S/debug-360x740-en-before.png`
  - `S/debug-568x320-en-before.png`
  - `S/war-568x320-en-before.png`
- *Fix.* Style S3, which also gives the drawers in `.hud-right` `flex-shrink: 0` for their
  toggle row. In the test, `#btn-war-toggle` and `#btn-debug-toggle` must not intersect at
  568×320.

**F4. Renaming a save puts the input under the on-screen keyboard.**

- *Measurements* against the emulated keyboard. The dialog does not shrink because the layout
  viewport does not, and the input sits low in a long list.

  | Viewport | Input top–bottom | Keyboard top |
  | --- | --- | --- |
  | 320×640 | 485–533 | 384 |
  | 360×740 | 490–538 | 444 |
  | 568×320 | 115–160 | 144 |

  The input was hidden in 8 of the 12 rename captures across the viewports in EN and SK, and in
  every landscape one. Only 768×1024 was always clear.

- *Screenshots.*
  - `S/rename-360x740-en-kb-before.png`
  - `S/rename-320x640-sk-kb-before.png`
  - `S/rename-568x320-en-kb-before.png`
- *Fix.* struct M6 (`interactive-widget`, `--kb-inset`, scroll into view) and style S4.

### Unreachable

**F5. Short landscape phones get the desktop layout, and the dock leaves a strip of world.**

- *Measurements at 568×320.*
  - The open Tools panel has about 100 px of height; its World section is reached only by
    scrolling 280 px inside that window.
  - With no panel open, the dock is 171 px (53 % of the height).
  - In a war it is 227 px (71 %), and in founding 281 px (88 %), because the founding banner
    sits in the dock.
  - Free canvas: 57 % with nothing open, 23 % with Tools open, 32 % in a war.
  - At 844×390 the Tools panel opens by default and the dock is 140 px (36 %).
  - When the war ends at 568×320, the battle-end banner joins the dock and pushes the whole time
    bar below the screen: `#btn-pause` and the speed buttons are at y = 322 in a 320 px
    viewport (`S/warbanner-568x320-en-before.png`).
- *Screenshots.*
  - `S/trail-568x320-en-before.png`
  - `S/tools-568x320-en-before.png`
  - `S/tools-568x320-en-scrolled-before.png`
  - `S/trail-844x390-en-before.png`
- *Fix.* style S5 (band L); struct M1 and M2.

**F6. The war panel on portrait phones hides the battle and half of its own table.**

- *What happens.*
  - At 320 to 390 px the open panel covers the top half of the world, where both nests are.
  - The Nest and Raid pressure rows are below the panel's fold and scroll inside it, with no
    sign that there is more.
  - The "Overlays show colony A/B" switch floats over the canvas on top of nest A's marker.
- *Measurements.* Free canvas with the war panel open: 14 % at 320×640.
- *Screenshots.*
  - `S/war-320x640-en-before.png`
  - `S/war-360x740-en-before.png`
  - `S/war-320x640-sk-before.png`
  - `S/warwatch-320x640-en-before.png`
- *Fix.* struct M2 (drill-in with Battle and Overlays tabs) and M4; style S4.

**F7. Zoom is pinch-only.**

- *What happens.* There are no `+` and `−` buttons; only Fit. That fails WCAG 2.5.1 (pointer
  gestures) and is hard one-handed.
- *Screenshot.* `S/trail-360x740-en-before.png`
- *Fix.* struct M1 (zoom stack with `+`, `−`, Fit and `?`).

**F8. The Saves header and its Close button scroll away.**

- *Measurements.* The dialog body scrolls 749 px at 360×740 and 866 px at 320×640, and the
  header with Close scrolls with it. After scrolling to the slots, the only way out is Escape,
  which phones do not have, or scrolling back up.
- *Screenshot.* `S/saves-360x740-en-scrolled-before.png`
- *Fix.* style S4.

**F9. The primary action, painting a trail, is two taps deep in the worst reach zone.**

- *What happens.* Brush is inside the Tools panel at the top left. The button's top is at
  y = 65 on a 640 px screen; the thumb zone starts around y = 384. The panel then covers 89 % of
  the screen (free canvas 11 % at 320×640), so the player cannot see where to paint until they
  close it again.
- *Screenshot.* `S/tools-320x640-en-before.png`
- *Fix.* struct M1 (tools in the dock), decision 1.

### Confusing

**F10. The copy on a touch screen is written for a mouse and keyboard.**

- *Examples.*
  - Founding: "Click the ground to choose where she digs".
  - First-run card: "Press 10×", "Press B and paint a trail".
  - Saves: "drop it on this window", "Quicksave: F5. Quickload: F9.".
  - Inspect hint: "Click an ant".
  - Blueprint hints: "Drag…" and "Click inside a room".
- *Screenshots.*
  - `S/founding-360x740-en-before.png`
  - `S/intro-360x740-en-before.png`
  - `S/saves-360x740-en-scrolled-before.png`
- *Fix.* struct M9 plus UX-T copy.

**F10a. The active tool is invisible once the Tools panel is closed, and a pinch in Brush mode
leaves a dab.**

- *Measured with real CDP touch events at 360×740.*
  - With Brush selected, the panel is 482 px tall and covers the world, so the player has to
    close it before painting.
  - Once it is closed, nothing on screen says that a one-finger drag will now paint rather than
    pan.
  - A one-finger drag produced 4 brush intents, as intended.
  - A two-finger pinch zoomed correctly (0.36 to 1.08) but also sent **1 brush intent**. The
    first finger's `pointerdown` starts a stroke before the second finger turns the gesture into
    a pinch, so every pinch in Brush mode drops a small blob of pheromone at the first finger.
- *Screenshots.*
  - `S/brush-360x740-en-before.png`
  - `S/brush-painted-360x740-en-before.png`
- *Fix.*
  - Struct M1: the tool switch is always visible in the dock, with a brush strip and mode label.
  - Struct, `render/gestures.ts`: on touch, hold `strokeStart` until the finger has moved
    `CLICK_SLOP_PX` or 80 ms have passed with one pointer. If a second pointer arrives first,
    the stroke never starts. Unit test in `gestures.test.ts`, plus an e2e test where a pinch in
    Brush mode leaves `stats.brushIntents` unchanged.

**F11. Overlay descriptions are tooltips.**

- *What happens.* "Food trail: ants carrying food lay it on the way home" and the others exist
  only as `title` and visually hidden text. A touch user never sees what Territory or Alarm
  means.
- *Fix.* struct M4 (Layers sheet with visible descriptions).

**F12. The founding banner covers the canvas centre, where the player is told to tap.**

- *Measurements.*
  - At 320×640 and 360×740 it sits over the middle of the world, about y = 360 to 490 of 740.
  - At 200 % zoom it starts under the top toggles, and its title and first line are hidden by
    Saves and Debug.
  - The run-end e2e taps the canvas centre. On a phone that tap lands on the banner, so the
    audit had to tap at 30 % height.
  - At 568×320 and at 200 % zoom even that tap landed on the HUD, and the founding stage never
    got its nest site. Free canvas there is 29 % and 6 %, so on a short screen the player
    cannot find bare ground to tap.
- *Screenshots.*
  - `S/founding-360x740-en-before.png`
  - `S/founding-390x844z200-en-before.png`
- *Fix.* style S6.

**F13. Canvas labels collide with the HUD.**

- *What happens.*
  - In the nest view the world label "Surface" is drawn under the Debug toggle.
  - In war the "A" and "B" labels sit under the overlay switch.
- *Screenshots.*
  - `S/nest-360x740-en-before.png`
  - `S/war-320x640-en-before.png`
- *Fix.* struct M10.

**F14. The war end banner is hidden at 200 % zoom.**

- *What happens.* The "Colony A wins" title is under Saves and the Debug toggle. Same cause as
  F1.
- *Screenshot.* `S/warbanner-390x844z200-en-before.png`
- *Fix.* S1.

**F15. Rename mode shows two "Rename" buttons.**

- *What happens.* While a slot is being renamed, the row still shows its own Save here, Load,
  Rename, Export and Delete under the form's Rename and Cancel.
- *Screenshot.* `S/rename-360x740-en-before.png`
- *Fix.* struct: hide the row actions while the form is open (frontend-dev, `saves`).

### Cramped

**F16. The dock and the panels leave little of the world.**

- *Measurements.*

  | Screen | Viewport | Dock | Free canvas |
  | --- | --- | --- | --- |
  | Trail-toy, nothing open | 360×740 | 250 px (34 %) | about 60 % |
  | War | 360×740 | 358 px (48 %) | — |
  | Founding | 320×640 | 380 px (59 %) | — |
  | Trail-toy, SK | 320×640 | 302 px (47 %) | — |

  SK takes more because "Zákaz vstupu" wraps the legend to a second row.
- *Screenshots.*
  - `S/trail-360x740-en-before.png`
  - `S/war-360x740-en-before.png`
  - `S/trail-320x640-sk-before.png`
- *Fix.* struct M1 and M4 (a two-row dock of about 120 px); style S5.

**F17. Body text is 14 px, and the captions are 11 to 13 px.**

- *What happens.* This applies to the colony drill-in prose ("She lays only when well fed…")
  and the war table side lines. It is readable, but under the 16 px phone guideline.
- *Screenshot.* `S/colony-360x740-en-before.png`
- *Fix.* style S8 (tokens with UX-A).

**F18. Some targets are under 44 px.**

- *Measurements.*
  - `#policy-reset` is 53×32 on every viewport.
  - The founding field-guide `summary` is 322×24.
  - In the nest view at 768×1024 and 844×390, the "Soil key" `summary` is 232×20, and
    `#tool-pan` is 39×48 because four tools share the row once Blueprint joins.
- *Screenshots.*
  - `S/colony-360x740-en-before.png`
  - `S/founding-360x740-en-before.png`
- *Fix.* style S7.

**F19. The scale bar takes a whole dock row on phones.**

- *What happens.* `.scale` takes `flex: 1 1 100%` under 600 px. It is information, not a
  control, and could live on the canvas.
- *Fix.* struct M1 or style S5.

### Polish (and device risks to confirm)

**F20. Tablets are fine but small.**

- *What happens.* At 768×1024 and 1024×768 everything is reachable with 48 px targets and no
  overlap, but panel text is 14 px and captions 12 px at arm's length.
- *Screenshots.*
  - `S/war-768x1024-en-before.png`
  - `S/colony-768x1024-en-before.png`
- *Fix.* style S8.

**F21. No safe-area handling.**

- *What happens.* There is no `viewport-fit=cover` and no `env(safe-area-inset-*)`. A landscape
  iPhone letterboxes the canvas. Once `cover` is added the dock would sit under the home
  indicator unless the HUD pads.
- *Fix.* struct M6 with style S10.

**F22. Double-tap zoom on HUD buttons (iOS risk).**

- *What happens.* `#hud` keeps the default `touch-action`. Tapping 3× and then 10× quickly can
  zoom the page.
- *Fix.* style S9.

**F23. Focus zoom on form controls (iOS risk).**

- *What happens.* `select` and `input` are 14 px, so iOS Safari zooms the page when the scenario
  or seed field gets focus.
- *Fix.* style S8.

**F23a. Control edges have weak contrast. This is for UX-A, who owns the tokens.**

- *Ratios.*

  | Pair | Ratio | Verdict |
  | --- | --- | --- |
  | Text `--text` on `--btn` | 10.98:1 | Fine |
  | Text on the pressed `--btn-on` | 4.77:1 | Fine |
  | `--dim` on the panel | 6.6:1 | Fine |
  | Button border `--btn-border` #6b5a3a on the panel #16120d | 2.8:1 | Under the 3:1 non-text minimum (WCAG 1.4.11) |
  | Panel border #4a3e28 | 1.79:1 | — |

- *Impact.* Outdoors on a phone the button edges vanish. The pressed state (1×, the selected
  tool) is shown by fill colour alone.
- *Fix.* Tokens (UX-A). A pressed state with a second cue, such as a 2 px inner border or a
  check mark, is a style task once UX-A sets the token.

**F24. Dock gaps are 6 px.**

- *What happens.* The recommended spacing between adjacent touch targets is at least 8 px.
- *Fix.* style S9.

## 2. Mobile structure

### 2.1 Breakpoint bands

The app has one width query today, `max-width: 599px`, plus `pointer: coarse` for the 48 px
target. It has no height query except one rule in `war.css`. Short landscape phones fall into
the desktop layout. The proposal uses four bands, written as media queries on the viewport. The
HUD is one fixed layer, so container queries buy nothing here.

| Band | Query | Example | Layout |
| --- | --- | --- | --- |
| **P** phone portrait | `(max-width: 599px) and (min-height: 501px)` | 320×640 to 430×932 | Top status strip, canvas, bottom dock of two rows; panels are bottom sheets or full-height drill-ins |
| **L** phone landscape and short | `(max-height: 500px)` | 568×320, 844×390, 932×430 | One-row dock; panels are side sheets on the right; no panel ever above or below the canvas |
| **T** tablet | `(min-width: 600px) and (min-height: 501px) and (pointer: coarse)` | 768×1024, 1024×768, 820×1180 | Desktop arrangement (UX-A) at 48 px targets and 16 px body text; drawers stay drawers |
| **D** desktop | everything else | | UX-A owns it |

Band L must come after band P in the cascade and win at, for example, 599×320. Any rule that
pins a height (`max-height`, `top`, `bottom`) is written for the band, not for "phones".

### 2.2 What is always visible

On every band, without opening anything, the player sees:

1. **Time controls**: Pause, 1×, 3× and 10× at 48 px, plus the clock (day and time). This is the
   bottom row of the dock, in the thumb zone. In band L it is the right end of the single dock
   row.
2. **The active tool**: Pan, Brush and Inspect as a three-button segmented control directly
   above the time row in band P, and at the left end of the dock row in band L. In the nest view
   (`viewLayer` ≥ 2) a fourth button, Blueprint, joins it. These are today two taps deep in the
   top-left corner, the worst reach zone on a phone, and they are the most-used controls of the
   game.
3. **Colony status**: one compact chip in the top strip.
   - Normal runs: queen state dot plus worker count (today's `#btn-colony-toggle` summary).
   - War: the score `20 : 20` (today's `#war-tab-meta`).
   - Founding: the stage name.

   The chip is the button that opens the Colony or War drill-in.
4. **Zoom fallback**: a vertical stack of `+`, `−` and Fit on the right edge, just above the
   dock, at 48 px. Pinch is a gesture; WCAG 2.5.1 needs a single-pointer alternative, and today
   only Fit exists. The `?` help button joins this stack.

Everything else lives behind one tap: overlays, world settings, saves, language, debug.

### 2.3 Panel by panel

| Today | Band P (portrait) | Band L (landscape) | Band T (tablet) |
| --- | --- | --- | --- |
| Tools panel (top left: tools, brush, World, Language) | Split. Tools move to the dock (2.2). Brush settings become a **brush strip** above the tool row while Brush is active. World, Language, Export log and New world move into the **Menu sheet** | Same split; the Menu is a right side sheet | Unchanged (left panel), 48 px rows |
| Saves launcher (fixed at `left: 96px`) | An item in the **Menu sheet**, which opens Saves as a full-screen sheet | Item in the Menu side sheet; Saves full height | Stays in the top row, but in flow (no fixed `left`) |
| Debug panel | Last item of the Menu sheet, collapsed by default, never opened at the same time as a sheet | Same | Unchanged |
| Colony drawer | **Full-height drill-in** from the status chip, above the dock, with a sticky header (title, Close). This keeps the owner's existing "full-height drill-in on phones" choice, now with a header that stays put | Right side sheet, `min(380px, 55vw)`, full height minus safe areas | Right drawer (unchanged) |
| War panel | Drill-in from the score chip, like Colony, with **two tabs**: *Battle* (the A/B table) and *Overlays* (the colony A/B switch and the war legend). The table scrolls inside the sheet; the header stays | Right side sheet with the same tabs | Right drawer |
| Overlay legend (Food, Home, No entry, Territory, Alarm) plus A/B switch | A **Layers** button in the dock opens a **bottom sheet** of overlay toggles. Each toggle is a 48 px row: swatch, name and the one-line description that is now only a `title` tooltip, which touch users never see. The A/B colony switch is the sheet's first row in war runs | Layers opens the right side sheet | Unchanged legend row |
| Scale bar | Leaves the dock. A non-interactive label in the bottom-left corner of the canvas, above the dock, with `pointer-events: none` | Same, top left of the canvas | Unchanged |
| Fit, `?` | Zoom stack on the right edge (2.2) | Zoom stack on the right edge, vertical | Unchanged |
| Inspect card | **Peek bottom sheet** above the dock, at most 40 % of the free height, with a drag handle that is decorative only. Visible Close (×) and Centre buttons at 48 px. The camera keeps the inspected entity in the free canvas above the sheet | Left side sheet, so it does not collide with Colony on the right | Top-right card (unchanged) |
| Founding banner | A compact card **under the top strip**, not over the canvas centre where the player must tap. Field guide summary at 48 px | Top left over the canvas, `max-width: 45vw` | Unchanged |
| War battle-end banner, run-end dialog | Centred modal sheets, buttons stacked full width at 48 px, primary first | Centred, buttons in one row | Unchanged |
| First-run card | Becomes step 0 of the tutorial (UX-T). Until then: a bottom sheet above the dock, so the world stays visible | Side sheet | Unchanged |
| New-world confirm | Centred modal (unchanged), buttons stacked | Same | Unchanged |

**Sheet rules (bands P and L).**

- One sheet or drill-in is open at a time. Opening one closes the others.
- Every sheet has a sticky header (title plus a visible Close at 48 px) and scrolls only its
  body (`overscroll-behavior: contain`).
- Escape and the browser Back gesture close the top sheet. A `popstate` handler is a struct task.
- A sheet never covers the time row, except a full-screen modal such as Saves or run-end. The
  game stays pausable while a drill-in is open.
- Sheets end at the top of the dock: `bottom: var(--dock-h)`, where `--dock-h` is set by a
  ResizeObserver and not hard-coded. They begin below the top strip and the safe area.

### 2.4 Top strip and dock, sizes

**Band P.**

- **Top strip.** `padding-top: env(safe-area-inset-top)` and a height of 48 px, with three
  slots:
  - left: Menu (☰ plus the "Menu" label; a label, not an icon alone);
  - centre: the mission tracker chip (3.4);
  - right: the colony or war status chip.
- **Dock.** Two rows:
  - Row 1: tools (Pan, Brush, Inspect and Blueprint in the nest view), a spacer, then Layers.
  - Row 2: time controls and the clock.

  Each row is 48 px plus 8 px padding, so the dock is about 120 px plus
  `env(safe-area-inset-bottom)`.

  Today the dock is 250 px in trail-toy and 358 px in a war at 360×740, which is 34 % and 48 %
  of the screen.
- **Free canvas** target: at least 65 % of the viewport with no sheet open, at 360×740.

**Band L.**

- **Top strip.** Gone. The Menu button and the status chip float in the top corners, inside the
  safe-area insets: landscape iPhones have the notch on the left or right side, so use
  `env(safe-area-inset-left/right)`.
- **Dock.** One row, 56 px, holding tools, Layers, time controls and the clock.
  - At 568 px wide: 4 tools at 48 + 4 time buttons at 48 + Layers at 48 + gaps of 6 is about
    480 px, and the clock moves above the row as a 12 px label.
  - At 667 px and wider, everything fits in one row.

**Gutters.** 8 px today. Keep 8 px between the panels and the edge on phones, plus
`max(8px, env(safe-area-inset-*))`.

### 2.5 Type and targets on phones

- `--target` is already 48 px on `pointer: coarse`. Keep it; it is above the 44 px minimum. The
  gap between adjacent targets should be at least 8 px. The dock rows use 6 px today; take them
  to 8 px in bands P and L.
- **Body text** in panels, sheets, hints and dialogs: 16 px on `pointer: coarse` (today 14 px
  everywhere, with 12 px, 11 px and 13 px for captions and units). 14 px stays allowed for
  tabular numbers in the colony and war tables; 12 px only for units and axis labels, which must
  keep AA contrast (`--dim` #a8997a on `--colony-bg` #17130e is about 6.6:1, so this is fine).
  This is a token question for UX-A: add `--fs-body`, `--fs-small` and `--fs-caption`, and let
  the coarse-pointer query raise `--fs-body`.
- **The native `<select>`** (scenario) and `<input type=number>` must be at least 16 px, or iOS
  Safari zooms the page on focus. Today they are 14 px, so this is a real iOS bug to confirm on
  a device.
- **Slider thumbs.** The policy range inputs are 48 px tall, which is good. The thumb itself
  should be at least 28 px wide on coarse pointers.

### 2.6 Gestures on touch, and their visible controls

| Action | Gesture | Visible control (required) |
| --- | --- | --- |
| Pan | One finger with the Pan tool; two fingers with any tool | Pan tool in the dock; arrow keys on a keyboard |
| Zoom | Pinch | `+`, `−` and Fit on the zoom stack (new) |
| Paint pheromone | One finger with the Brush tool | Brush tool in the dock; brush strip with type, size and strength |
| Inspect | Tap with the Inspect tool. Proposed addition: **long-press** of 500 ms without moving, with any tool except Brush (spec section 11 says "long-press inspect") | Inspect tool in the dock |
| Blueprint (nest) | One-finger drag draws the rectangle; tap tags a room or seals an entrance | Blueprint tool plus its bar with Confirm and Discard (already 48 px) |
| Close a sheet | Swipe down on the handle (optional, later) | Close button in every sheet header |

**Brush on touch.**

- When Brush is active, the dock's tool row shows a thin **brush strip** above it: three
  pheromone chips plus a size stepper (− value +) at 48 px. Strength goes behind a "More" chip
  that opens a small popover with the slider.
- The canvas shows a ring under the finger for the brush radius while painting, because the
  finger hides the paint. The renderer already draws a preview (`previews` in `info`); offset
  the ring 0 px but draw it 1.5× brighter on touch.
- Two fingers always pan or pinch and never paint; that already works (`Gestures.enterPinch`
  ends the stroke).
- The selected tool must be readable at a glance: the pressed state of the tool button, plus a
  1-line mode label in the brush strip such as "Painting: Food trail". It must not be shown by
  colour alone.

**Double-tap zoom.** `#hud` has the default `touch-action`. A fast double tap on `3×` or `+`
can zoom the whole page on iOS. Set `touch-action: manipulation` on `#hud` controls; pinch-zoom
of the page stays allowed, as WCAG requires. The canvas keeps `touch-action: none`.

### 2.7 Safe areas, viewport height and the keyboard

- **`index.html`** viewport meta becomes
  `width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content`.
  - `viewport-fit=cover` lets the canvas run under the notch and the home indicator. The HUD
    then pads itself with `env(safe-area-inset-*)`: the top strip and floating corners use top,
    left and right; the dock and sheets use bottom, left and right.
  - `interactive-widget=resizes-content` makes Chrome on Android shrink the layout viewport when
    the keyboard opens, so the fixed Saves dialog shrinks with it.
  - This is a struct task, because `index.html` and the CSP test live in `app`.
- **iOS** ignores `interactive-widget`. A small `visualViewport` listener sets `--kb-inset`, the
  height the keyboard covers, as a CSS custom property via `style.setProperty` (CSP-safe). The
  Saves sheet uses `padding-bottom: var(--kb-inset)`, and the focused input gets
  `scroll-margin-bottom: 16px` and `scrollIntoView({block: 'nearest'})`.
- **Height units.** `#view` and `#hud` are `position: fixed; inset: 0`, which already follows the
  dynamic viewport. Keep it. Sheets and dialogs use `max-height: calc(100dvh - …)` with a
  `100vh` fallback line before it. Do not use `100vh` alone for anything that must end above the
  dock or the keyboard.
- **Landscape.** No orientation lock. Band L is a first-class layout, not a rotated portrait.

### 2.8 Motion

- Sheets slide in over 180 ms with `ease-out`. Under `prefers-reduced-motion` they appear
  without a slide; the existing global rule already removes transitions.
- Coach-mark pulses (3.3) are a static 2 px outline under reduced motion.
- No camera fly-to under reduced motion; jump-cut instead.

## 3. Tutorial and hints on phones

The content, steps and wording come from UX-T (`docs/design/tutorial-and-hints.md`). This section
fixes only *where* things go on a touch screen and the rules every placement must pass. The
desktop placement is UX-A's.

### 3.1 The safe rectangle

Every hint surface (bubble, coach mark text, mission tracker when expanded) must fit inside the
**safe rectangle**:

```
top    = env(safe-area-inset-top) + top strip (48 px in band P; 0 in band L) + 8
bottom = innerHeight - max(dock height, keyboard inset) - env(safe-area-inset-bottom) - 8
left   = env(safe-area-inset-left) + 8
right  = innerWidth - env(safe-area-inset-right) - 8
         (minus the open side sheet in band L)
```

It is computed from live geometry: a ResizeObserver on the dock and top strip, and
`visualViewport` for the keyboard. It is published as CSS custom properties `--safe-top`,
`--safe-bottom`, `--safe-left` and `--safe-right` on `#hud`, so placement CSS and the
placement function share one source.

### 3.2 Hint bubble

- **Size and type.** Width `min(320px, safe width)`, padding 12 px, body 16 px, at most 3 lines
  of text before a "More" toggle, one primary button ("Next" or "Got it", 48 px) and a 44 px
  close (×) in the corner.
- **Anchored to a control** (a dock button, a chip, a sheet row). The bubble sits on the side of
  the target with the most room inside the safe rectangle, with an 8 px arrow pointing at the
  target.
  - In band P, a dock target gets its bubble *above* the dock.
  - A top-strip target gets its bubble *below* the strip.
  - A target inside a sheet gets its bubble placed over the canvas above the sheet, and the
    arrow points down at the row.
- **Anchored to the world** (the nest, a food pile, a trail): the camera first fits the target
  into the free canvas, with padding of at least 48 px, then the bubble goes on the side of the
  target away from the dock.
- **Never covers the thing being taught.** The bubble rectangle must not intersect the target
  rectangle grown by 8 px. For a world target, use the screen rectangle of the nest or pile,
  grown by the brush radius when the step asks to paint there. If no side fits, the bubble
  collapses to a one-line **toast** at the top of the safe rectangle with a "Show" button that
  expands it once the player has done the action.
- **Never under the keyboard, the dock or a safe area.** That is the safe rectangle above. During
  a step that opens the keyboard (renaming a save), the bubble moves above the input or is
  hidden until blur.
- **Taps go through.** The bubble does not dim or block the canvas; the player must be able to
  do what it asks while it is shown. A dimmed spotlight is for the first welcome step only, and
  its scrim has a visible "Skip tutorial" button.

### 3.3 Coach mark on a control

- A 2 px ring in `--focus` colour 4 px outside the target's border box, plus a slow pulse of
  1.2 s that respects reduced motion.
- **It must be drawn outside the target**, never on top of it, so the target stays tappable. It
  is a pseudo-element on a positioned wrapper or an absolutely placed ring with
  `pointer-events: none`.
- If the target is inside a closed sheet, the coach mark first goes on the button that opens the
  sheet. Example: "Open Layers", then "Turn on Food trail".
- On a phone the target must be on screen before the mark is shown: scroll the sheet, or switch
  the dock tab.

### 3.4 Mission tracker

- **Band P: a chip in the centre of the top strip**, for example "2/5 · Paint a trail to food",
  truncated with an ellipsis. It is at least 44 px tall, as wide as the free space between Menu
  and the status chip, and at least 120 px wide.
  - Tap expands it into a **top sheet**: the step list, the current step's goal and a "Hide hints"
    switch. The sheet drops down from the strip and ends above the dock.
  - At 320 px, if the chip would be narrower than 120 px, it shows only "2/5" plus a progress
    ring.
- **Band L:** a chip in the top left after the Menu button, at most 40 % of the width.
- **Band T:** UX-A decides; probably the desktop placement at 48 px.
- **Never in the dock.** The dock is for controls the player is being taught to use.
- **Step complete:** a 1-line toast at the top of the safe rectangle for 3 s, with
  `role="status"` and no motion under reduced motion. It never covers the next step's target.

### 3.5 Copy on touch

The founding hints ("Click the ground…"), the blueprint hints ("Drag a rectangle…", "Click inside
a room…"), the first-run card ("Press 10×", "Press B and paint…"), the inspect hint ("Click an
ant…"), the canvas help (wheel, arrow keys) and the Saves note ("drop it on this window",
"Quicksave: F5") all assume a mouse or a keyboard. UX-T and game-designer should add **touch
variants of these keys** (`*.touch`), picked when `matchMedia('(pointer: coarse)')` matches, in
both `en.ts` and `sk.ts`. Not every hint needs one; only those that name a mouse action or a key.
The struct part, choosing the key by pointer type, is a frontend-dev task.

## 4. Implementation tasks

### 4.1 Styling (UX-M, next phase, CSS and stories only)

Each task needs a geometry e2e test on mobile emulation: Chromium plus WebKit, with `isMobile`,
`hasTouch` and the named viewports, in `e2e/mobile-layout.spec.ts`. The tests also run in
Firefox's desktop project with a viewport only.

These tasks need no new markup. They fix the broken and cramped findings inside today's
structure, so the game is usable on phones before the structural work lands.

| # | Task (files) | Fixes | Geometry test |
| --- | --- | --- | --- |
| S1 | Saves launcher interim (`saves.css`). On band P, take the launcher out of the toggle row and put it at the left end of the dock's view bar row, using `position: fixed` with a `bottom` set from `--dock-h`; the token is set by M1, with a 200 px fallback until then. Alternatively, keep it in the top row but `right` of Tools with `left: auto` and wrapping. Hide it while any panel or drill-in is open (`body:has(.tool-panel[data-open='true'], .colony-drawer[data-open='true'], .war-panel[data-open='true'])`) | F1 | At 320×640, 360×740 and 195×422 in EN and SK: the launcher rectangle intersects none of `#btn-tools-toggle`, `#btn-debug-toggle`, `#btn-colony-toggle`, `#btn-war-toggle`, `#tool-brush` (area 0); a tap at the centre of `#btn-war-toggle` opens the war panel and not `#saves-dialog` |
| S2 | Time bar wrap (`style.css`). Below 260 px wide, `.time-controls` becomes a 2×2 grid; `.time-bar` gets `max-width: 100%`; the clock gets its own row | F2 | At 195×422 every `#btn-pause` and `#btn-speed-*` rectangle lies inside `[0, innerWidth]`; no horizontal scroll |
| S3 | Debug readout bounded (`style.css` and `colony-panel.css`). `.hud-right > .debug-readout { flex: 0 1 auto; min-height: 0; max-height: 100%; overflow-y: auto }`. Drawers in `.hud-right` keep their toggle row (`flex-shrink: 0` on the toggle). In band L, Debug and any open drawer are exclusive, as on band P | F3 | At 568×320, 844×390 and 320×640 (SK), the bottom of `.debug-readout` is at or above the top of `.dock`, within 1 px; at 568×320 `#btn-war-toggle` and `#btn-debug-toggle` do not intersect, and a tap on War sets its `aria-expanded` to true |
| S4 | Sticky sheet headers (`saves.css`, `colony-panel.css`, `war.css`). Header row `position: sticky; top: 0` with an opaque background; Saves gets the same treatment for its Import footer. In band P, `.modal` uses `max-height: calc(100dvh - 16px)` with a `100vh` fallback | F8, F6 | After scrolling `#saves-dialog` to the end, `#saves-close` is in the viewport and hit-testable (`elementFromPoint` at its centre returns it), at 320×640 and 568×320 |
| S5 | Band L layout (`style.css`, `colony-panel.css`, `war.css`, `inspect-card.css`). Add the `(max-height: 500px)` band: the view bar and time bar sit in one row; the legend buttons drop their description; the tool panel, colony drawer and war panel become right or left columns using the full height above the dock row | F5, F16 | At 568×320 and 844×390 the dock height is at most 72 px; `.tool-panel` open shows `#tool-brush` and `#btn-new-world` without scrolling the page; free canvas with no panel open is at least 60 % |
| S6 | Founding banner placement (`founding.css`). In band P, place it at the top under the toggles with `max-height: 30%`, no longer over the canvas centre. The field-guide `summary` gets `min-height: var(--target)` | F12, F18 | At 320×640 and 360×740 the banner's bottom is above 45 % of `innerHeight`, and the canvas point at 50 %/50 % is hit-testable; `summary` height is at least 44 |
| S7 | Small targets (`policy-panel.css`, `founding.css`). `#policy-reset` and the field-guide `summary` get `min-height: var(--target)` | F18 | All `#hud button, summary` are at least 44×44 at 360×740, and at 844×390 in the nest view |
| S8 | Touch type scale (`style.css`, tokens agreed with UX-A). On `pointer: coarse`, body text in panels, sheets and dialogs goes to 16 px; `select` and `input` go to 16 px (no iOS focus zoom); captions stay at least 12 px | F17, F23 | At 360×740 the computed `font-size` of `.intro p`, `.modal p`, `#founding-hint`, `#world-scenario` and `#world-seed` is at least 16 px |
| S9 | `touch-action: manipulation` on `#hud button, #hud [role=tab], #hud summary`, and 8 px gaps between dock targets on coarse pointers | F22, F24 | Computed `touch-action` is `manipulation`; the gap between adjacent `#btn-speed-*` rectangles is at least 8 |
| S10 | Safe-area padding (all HUD css), active once M6 adds `viewport-fit=cover`. `.dock` gets `padding-bottom: max(12px, env(safe-area-inset-bottom))`; top-row panels get `top: max(8px, env(safe-area-inset-top))`; left and right use the matching insets | F21 | Emulate insets with a test-only stylesheet that overrides `env()` via custom properties (`--sat`, `--sab` defaulting to `env(...)`); assert dock bottom padding ≥ `--sab` |
| S11 | Stories. Every state touched above needs a story at a phone viewport (Storybook `viewport` parameter): Saves scrolled, war panel open, debug in band L, founding banner, time bar at 195 px | regression | Story renders without horizontal overflow (`scrollWidth ≤ clientWidth`) |

### 4.2 Structure (mobile-developer, or frontend-dev for the shared parts)

Each task is behaviour or markup, written as a spec. The implementer writes the geometry test
first.

**M1 — Dock with tools (bands P and L).**

- Render a `ToolSwitch` component in the dock: Pan, Brush, Inspect, and Blueprint when
  `viewLayer ≥ 2`. It uses the same store fields and handlers as the tool panel buttons and has
  the same ids under a `dock-` prefix, for example `#dock-tool-brush`.
- On bands P and L, the tool row in the Tools panel is hidden by CSS. One source of truth: the
  store.
- Add a ResizeObserver on `.dock` that writes `--dock-h` on `#hud`, and one on the top strip that
  writes `--top-h`.
- Tests:
  - at 360×740 and 568×320, `#dock-tool-brush` is in the bottom 40 % of the viewport and at least
    48×48;
  - selecting it sets the tool to paint, and a one-finger `touchscreen` drag on the canvas
    produces brush intents (`stats.brushIntents` > 0);
  - `--dock-h` equals the dock rectangle's height within 1 px after a language switch to SK.

**M2 — Sheet primitive.**

- A `Sheet` component with these props:
  - `side`: `bottom`, `right`, `left` or `full`;
  - `title`;
  - `onClose`.

  It has a sticky header with the title and Close, a scrolling body, a focus trap only for
  `full`, Escape to close, and a `history.pushState` entry on open so the Back gesture closes it
  (`popstate`).
- One open sheet at a time, held in the HUD store (`sheet: 'menu' | 'layers' | 'colony' | 'war'
  | 'inspect' | 'saves' | null`).
- On band P, the colony drawer and war panel render inside `Sheet side="full"` above the dock.
  On band L they use `side="right"`. Band T and desktop keep today's drawers.
- Tests:
  - opening Colony then War leaves exactly one `[role=dialog], .sheet[data-open]`;
  - the sheet bottom is at or above `.dock` top;
  - Back (`page.goBack()`) closes it and focus returns to the opener.

**M3 — Menu sheet.**

- A Menu button (left of the top strip, `#btn-menu`) opens a sheet with these rows:
  1. World: scenario, seed, ants, New world.
  2. Saves (opens the Saves sheet).
  3. Language.
  4. Export log.
  5. Debug panel (a switch).
- The Saves launcher and the Tools toggle are not shown on band P and band L.
- Tests:
  - at 320×640 SK the top-row controls (`#btn-menu` and the status chip) do not intersect;
  - every menu row is at least 48 px tall;
  - Saves opens from the menu.

**M4 — Layers sheet.**

- A Layers button in the dock opens a bottom sheet listing each overlay as a toggle row. Each row
  has a swatch, a name and the visible description (the text that is now `overlay-desc-*`). In
  war runs the A/B colony switch is the first row.
- The legend row in the dock is hidden on bands P and L.
- Tests:
  - at 360×740 the dock with no sheet is at most 128 px tall plus the safe area;
  - toggling Food in the sheet sets `overlays` as the legend does;
  - descriptions are visible text, not only `title`.

**M5 — Inspect peek sheet and long-press.**

- On band P the inspect card renders in `Sheet side="bottom"`, at most 40 % of the free height.
- After a pick, the renderer pans so that the entity's screen point lies in the free canvas above
  the sheet: `lookAt` with a vertical offset of half the sheet height.
- Long-press:
  - add a 500 ms long-press with movement under `CLICK_SLOP_PX` to `main.ts`, which calls
    `requestPick` with the touch radius;
  - it is active with any tool except Brush and Blueprint;
  - it must not fire after a pinch;
  - give haptic feedback with `navigator.vibrate(10)` where available; it is optional.
- Tests:
  - after inspecting at 360×740 the entity's screen point is not covered by the sheet
    (`elementFromPoint` returns the canvas);
  - a 600 ms touch hold opens `#inspect-card` with the Pan tool active;
  - a two-finger hold does not open it.

**M6 — Viewport meta, keyboard and safe areas.**

- `index.html` meta: `viewport-fit=cover, interactive-widget=resizes-content`.
- A `visualViewport` resize listener writes `--kb-inset` on `#hud`. Focused inputs inside sheets
  call `scrollIntoView({ block: 'nearest' })` after the resize.
- Update `headers-file.test.ts` and the CSP e2e if they snapshot the HTML.
- Tests:
  - rename at 360×740 with the viewport height reduced to 444 (simulating `resizes-content`)
    keeps `#saves-name-slot-2` fully inside the viewport;
  - with `--kb-inset: 296px` forced, the Saves sheet's last focusable control is above
    `innerHeight − 296`.

**M7 — Safe rectangle for overlays.**

- A small module computes the safe rectangle (section 3.1) from the dock, top strip,
  `visualViewport` and open side sheet. It writes `--safe-top`, `--safe-bottom`, `--safe-left`
  and `--safe-right` on `#hud` and exposes `safeRect()` for placement code.
- Test: across 320×640, 568×320 and 768×1024, `safeRect()` lies inside the viewport, does not
  intersect `.dock`, and shrinks by the keyboard inset when one is forced.

**M8 — Hint placement (with UX-T).**

- A `placeHint(targetRect, bubbleSize, safeRect)` pure function that returns a side and position
  per section 3.2, or `'toast'` when nothing fits. It is unit-tested without a DOM.
- The renderer exposes the screen rectangle of a world target (nest, pile) for world-anchored
  hints.
- Tests, for every step of the tutorial at 320×640, 390×844, 568×320 and 768×1024 in EN and SK:
  - the bubble does not intersect the target grown by 8 px;
  - the bubble lies inside `safeRect()`;
  - the target is hit-testable (`elementFromPoint` at its centre returns the target or the
    canvas).

**M9 — Touch copy keys (with UX-T and game-designer).**

- Add `*.touch` message keys for the hints listed in 3.5, in `en.ts` and `sk.ts`, and pick them
  with `matchMedia('(pointer: coarse)')`.
- Test: with `hasTouch`, the founding hint contains no "Click" (EN) or "Klikni" (SK), and the
  intro contains no key names.

**M10 — Canvas labels clear of the HUD (render).**

- `Renderer.setLabels` places world labels such as "Surface", "Nest" and the war "A"/"B" so
  they avoid the screen rectangles of HUD regions, which the HUD passes in as `--top-h`,
  `--dock-h` and the open-sheet rectangle.
- Test: in the nest view at 360×740, no label's screen box intersects `#btn-debug-toggle` or
  the status chip.

### 4.3 Order

1. **Unblock.** Styling tasks S1 to S4 can go in as soon as WAR-C2's files are free.
2. **Structure.** M1 (dock and tool move) and M2 (sheets) come first, then M3 (Menu), M4
   (Layers), M5 (inspect peek) and M6 (keyboard and safe areas).
3. **Tutorial.** UX-T's tutorial placement (M8) lands on top of M1 and M2. It needs the safe
   rectangle from M7.

## 5. Open decisions for the owner

1. **Where the tools go on phones.**
   - **Option A (recommended):** Pan, Brush and Inspect move into the dock, above the time row, in
     the thumb zone.
   - **Option B:** keep them top left (where the owner put the Tools panel) but as an always-open
     compact strip of three 48 px buttons, with World and Language moved to the Menu.

   B keeps the owner's placement but leaves the most-used control in the hardest reach zone. On
   tablets and desktop nothing moves under either option.
2. **Menu sheet versus top-row buttons.** Saves, World, Language and Debug fold into one Menu on
   phones. The alternative is to keep Saves as its own button and fold only World, Language and
   Debug. Either way the fixed `left: 96px` launcher goes.
3. **Long-press to inspect** with any tool (spec section 11). Yes or no? It would be the only
   gesture without a dedicated button press, but the Inspect tool remains as its visible control.
4. **Debug panel on phones.** It could be visible only with `?debug=1` on bands P and L, instead
   of in the Menu.
5. **Light theme.** None exists. Outdoor phone use argues for one; this is UX-A's and the
   owner's call.
6. **Portrait world framing.** The trail-toy world is about square. In portrait, Fit leaves large
   empty bands above and below it, which today the HUD fills. Should Fit on portrait phones zoom
   to the nest-and-food area instead of the whole plot?

## 6. As built: lane MOBILE (2026-11-30)

Implements section 4.2 on top of UX-F's top bar and menu, with the owner decisions fixed by the
lead: tools in the bottom dock, one Menu (the "..." menu, shown as a sheet), long-press = inspect
with a visible Inspect button, the developer panel only behind `?debug=1` or the menu, Fit on a
portrait phone frames the nest and the food. Both themes (palette P2) and both languages.

**Bands.** `html[data-band]` is `P`, `L` or `D`, set by `ui/src/layout/band.ts` from the media
queries of section 2.1 (`bandOf` is the pure form, unit-tested). The phone styles live in
`ui/src/layout/phone.css` and read only that attribute, so markup and CSS cannot disagree. The old
`max-width: 599px` blocks of `style.css`, the colony, war, inspect and menu CSS are gone; band D
is unchanged.

**What is where (bands P and L).**

| Piece | Where |
| --- | --- |
| Menu (`#btn-menu`) | top strip, left (L: floating corner); its panel is a `Sheet` (`#app-menu-panel`, bottom in P, right in L) |
| Colony / war status | top strip, right: `#hud-status` is a button on a phone and opens the drill-in |
| Tools (`#dock-tool-pan/brush/inspect/blueprint`) | dock row 1 with **Layers** (`#btn-layers`) |
| Time (`#btn-pause`, `#btn-speed-*`, clock) | dock row 2 (L: one row with the tools) |
| Brush settings | `ToolStrip` above the tool row while Brush is active: "Painting: Food trail", pheromone chips, size and strength steppers. Blueprint modes use the same strip |
| Overlays, colony A/B switch, nest layers | Layers sheet (`#layers-sheet`), each overlay a 48 px row with its description as visible text |
| Zoom | `#zoom-stack`: `+`, `-`, Fit, nest/surface switch, `?` (P: right edge above the dock; L: a row under the chip) |
| Scale bar | label on the canvas (P bottom left, L top left), `pointer-events: none` |
| Colony, War | `.colony-drawer` and `.war-panel` become full-height drill-ins above the dock (P) or right side sheets (L); their header is the sticky Close |
| Inspect card | in the dock above the tool row, at most 40 % of the height (P); left side sheet (L); the camera keeps the picked thing in the free area |
| Saves | full-screen sheet with a sticky header (`--kb-inset` padding) |
| Founding banner, welcome card | under the top strip / bottom sheet (P); left / right of the canvas (L) |

**Behaviour.**

- One sheet at a time: `layout/use-sheets.ts` (rule in `sheets.ts`) closes the others when one
  opens; Escape closes the open one from anywhere; one history entry is pushed while a sheet is
  open so the Back gesture closes it and focus returns to the opener.
- `--dock-h`, `--top-h` (exact, from a ResizeObserver) and `--kb-inset` (visualViewport, iOS) are
  published on `:root` with `--hud-*`. `--sat/--sab/--sal/--sar` default to `env(safe-area-inset-*)`
  and can be overridden with `style.setProperty` (tests do). `index.html` has
  `viewport-fit=cover, interactive-widget=resizes-content`.
- Touch strokes wait for a second finger (`render/gestures.ts`: 6 px or 80 ms) so a pinch in Brush
  mode paints nothing. A 500 ms hold with any tool but Brush and Blueprint inspects.
- Touch wording: `tt(key)` uses `<key>.touch` on a coarse pointer when the catalog has it (intro
  steps, inspect hint, founding hints, blueprint hints, import hint).
- World labels hide while the top bar, a panel or the dock covers them (`overlapsInsets`).

**For the tutorial lane.** Controls move on a phone: the tool buttons are `#dock-tool-*`, the
overlay toggles are inside the Layers sheet (closed by default: coach `#btn-layers` first),
`#btn-tools-toggle` and the Saves/World buttons exist only in the Menu sheet (`#btn-menu`), Fit,
`+`, `-` and `?` are in `#zoom-stack`. The safe rectangle is the free area between `--top-h` and
`--dock-h` (and `--hud-left/right`); the dock grows with the brush strip and the inspect card, so
read it live.

## 7. 2026-12 pass (lane design-mobile, 2026-12-21)

A second look at the phone and tablet layout on `main` at `1bebd9b` (3D default, garden world,
nest detail view), then rebased onto the activity-dock and skip-event lanes. Same method as
section 0: the Playwright library with `isMobile`, `hasTouch` and device scale 2 (1 on tablets),
Chromium for the matrix and WebKit for the phone specs; no Playwright or Storybook MCP server in
the session, and the repo has no Storybook, so the geometry e2e are the regression tests for looks.

Sizes: portrait 320×568, 320×640, 360×640, 375×667, 390×844, 412×915, 430×932; landscape 568×320,
667×375, 844×390, 932×430; tablet 768×1024, 820×1180, 1024×768, 1180×820. EN and SK, both themes
on the core sizes. Screens: the default world (3D, founding), `stub:v4` on the surface and in the
nest view, Brush, Colony, Layers, Menu, Help, Choose a world, Saves, the room card.

### 7.1 Findings, ranked

| # | Severity | Where | Finding | Measured (before) | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | broken | 568×320 and 667×375, nest view | Four tools, Layers and the time controls do not fit one dock row: "Inspect" and "Blueprint" run into each other and the clock leaves the screen | clock at x = 555 to 589 in a 568 px viewport; tool labels wider than their buttons | fixed (7.2 A) |
| 2 | broken | every phone, 3D view | The zoom stack is nine or ten buttons: a 440 px column on a 390×844 screen (two columns with a hint card), three rows across half of a landscape screen | stack 104×440 at 390×844; 460×104 at 844×390 | fixed (7.2 B, C) |
| 3 | unreachable | 568×320 and 667×375, nest view | Room chips hide under the zoom rows, which lie across the middle of the view | 2 of 3 chips shown at 568×320, both under `#zoom-stack` | fixed (7.2 C): 3 of 3 |
| 4 | cramped | 320 to 390 wide, nest view | Four tools share the row in equal parts, so "Blueprint" touches its border while "Pan" has room to spare | "Blueprint" 70 px of text in a 58 px button at 360 | fixed (7.2 A) |
| 5 | cramped | tablets with a touch screen, nest view | The work rows and the soil key of the Tools panel are 28 px and 22 px high | `#work-task-*` 212×28, `summary` 212×22 at 768×1024 | fixed (7.2 D) |
| 6 | cramped | 320 wide, time row | "Skip to next event" is a fifth time button: five buttons of 48 px, the gaps and the clock need 324 px of the 304 px row | by arithmetic, before the lane landed | fixed (7.2 E) |
| 7 | confusing | landscape phones, founding | The story card takes 45 % of the width and most of the free height; with the zoom rows next to it little of the world showed | card 256×183 of a 568×255 free area | better with C (the middle is clear); the card itself is unchanged, see 7.4 |
| 8 | polish | Choose a world | The scenario tags are 11 px | `.world-tag` 11 px | open, shared component (ui-designer) |
| 10 | unreachable | 568×320, Brush, founding | The floating brush strip lies under the story card: the pheromone chips cannot be tapped | `#brush-food` under `#founding-hint` | fixed (7.2 C2) |
| 9 | polish | room chips on touch | A chip is 36×22: it is a marker, the tap goes to the canvas (Inspect) and the keyboard reaches it, so it is not a touch target, but it reads as one | 36×22 | open, see 7.4 |

No horizontal scroll, no console or CSP message and no clipped sheet were found: Colony, Layers,
Menu, Help, Choose a world, Saves and the room card all keep their header and Close on screen at
every size, in both languages.

### 7.2 What changed

- **A. The dock never squeezes a label.** Tool buttons take content-sized shares (`flex: 1 1 auto`,
  48 px minimum) and a label that still cannot fit ends in an ellipsis instead of crossing into its
  neighbour. With four tools on a portrait phone the labels use `--fs-small`. In band L the dock
  wraps: tools and time controls share one row where both fit whole (about 700 px and wider, for
  example 844×390), and the time row drops under the tools on a narrower screen or with longer
  words (568×320, 667×375). The clock keeps a 6ch width, so the row does not re-flow as the day
  count grows. Section 2.4's "one row, 56 px" for band L holds from about 700 px.
- **B. "Angle" folds rotate and tilt.** In the 3D view the stack shows `+`, `−`, Fit, 3D, Angle,
  the nest switch and `?`. Angle (`#btn-camera`, `aria-pressed`, labelled "Camera angle") swaps
  the four rotate and tilt buttons in for `+`, `−` and Fit; a second tap swaps back. The stack is
  seven buttons at most instead of ten, and on a portrait phone the buttons below Angle do not
  move. The two-finger twist and tilt still work; the buttons stay their visible alternative
  (WCAG 2.5.1), one tap away. Phones only: tablets and desktops keep all the buttons in the view bar.
- **C. Landscape: the zoom buttons are columns on the right edge**, under the status chip, two to
  four per column by the free height, instead of rows across the top. The middle of the view is
  clear, so the nest's rooms and their chips show. The columns come from `writing-mode: vertical-rl`
  on a wrapping flex row (buttons stay horizontal): a `wrap-reverse` flex column was laid outside
  the right edge by WebKit and a column-flow grid got the wrong width in Chromium.
- **C2. Landscape: the tool strip is part of the dock.** The brush strip and the blueprint strip
  (with its Confirm and Discard bar) were floating over the view above the dock, where the story
  card covered the brush chips at 568×320 and the zoom buttons could end up under the strip. In
  band L they are now the dock's first row, in flow: the free area shrinks by their height and the
  zoom columns and the card re-flow above it. A war notice and the battle-end banner still float.
- **C3. 568×320 tutorial.** With a two-row dock the tip strip reaches the top of the free area,
  where the folded tracker pill sits. On a screen that is both narrow (below 600 px) and short the
  pill is hidden while a tip shows and returns when the tip goes.
- **D. Tablets with a touch screen.** In band D on a coarse pointer the work rows are 44 px high
  and the soil key's summary is a 44 px target.
- **E. Skip on a phone.** Time buttons take content-sized shares (Pause and Skip need more than
  1×). On a portrait phone the Skip button is its icon: the Slovak word alone is 68 px and does
  not fit five buttons and the clock below about 400 px. In landscape it keeps its word and
  drops it while a skip runs ("Skipping…" is long; the note above the dock says it in full). On
  the narrowest phones (below 350 px) five 48 px buttons fill the row, so the clock moves to the
  middle of the top strip, between Menu and the status chip. The accessible name is unchanged.
  Checked with a mock of the button's markup at 320 to 932 px in both languages, idle and
  running, and then on a trial merge with the skip-event lane (the real button and note, Chromium
  and WebKit) before that lane landed. The note floats over the map above the dock, full width,
  which put it on the lower zoom buttons: in portrait the zoom stack now rises by a two-line
  note while one shows, and in landscape the note keeps to the left of the zoom columns. With
  Skip the surface dock at 568×320 (and at 667×375 in Slovak) is two rows.

### 7.3 Tests

`e2e/mobile.spec.ts`: "the dock holds four tools and the time row" (six sizes, EN and SK: no cut
label, no overlap, the clock on screen, one or two rows, 8 px gaps, 44 px targets) and "a tablet
with a touch screen". `e2e/ui3d.spec.ts`: the phone cases open Angle, check the stack length and
that it ends above the dock, rotate and tilt, and close it again. The first test of
`mobile.spec.ts` now allows a two-row dock in band L below 700 px.

### 7.4 Left for later

- **568×320 with a tool strip.** Brush with the story card showing leaves 125 px of view above a
  195 px dock, and the zoom buttons become one row over the card's title. Everything is reachable,
  but it is the tightest screen of the matrix; the Blueprint strip is taller still. A compact
  one-line strip for band L (chips and steppers behind a "More" popover) would be a structure task.
- **Landscape story card (finding 7).** Options for the owner: (a) keep it as it is; (b) fold it to
  its title line in band L after a few seconds, as the tutorial tracker already does, with a tap to
  open. (b) needs behaviour, so it is a mobile-developer task.
- **Nest framing in band L.** The renderer frames the nest in the whole free rectangle; the
  floating corners and the card are not part of the insets, so a room can still sit under the card
  on the left. Counting the card's width as the left inset in band L (as `coveredAtTop` does for
  band P) is an app change for mobile-developer.
- **Room chips as touch targets (finding 9)** and **11 px tags (finding 8)** belong to the shared
  components.
- Not tested: real devices, iOS Safari itself (the WebKit here is the desktop engine with touch
  emulation), system font scaling other than through 200 % zoom, screen readers.
