# Environment art: palettes, props, light and water (lane ART)

Style guide for the look of the four environments (`garden`, `forest_floor`, `steppe`, `urban`)
in the 2D and the 3D view, both themes. Owner: illustrator (lane ART, ADR-012 section 9). Numbers
and rules here are binding for the code; the code is the source of the values:

| What | File |
| --- | --- |
| Ground palettes (19 kinds x 4 biomes x 2 themes), water colours, prop colours, hillshade, 2D bake | `packages/render/src/terrain-colors.ts` (single colour source of both renderers) |
| 3D light per theme, biome and preset; `moundViewScale` | `packages/render3d/src/art/lighting.ts` |
| Terrain grain, soft kind borders, water shader | `packages/render3d/src/art/terrain-shader.ts` |
| Prop meshes and their shade colours | `packages/render3d/src/art/prop-geometry.ts`, `prop-tints.ts` |
| Ant near mesh | `packages/render3d/src/art/ant-mesh.ts` |
| Tests that hold the rules below | `packages/render/src/terrain-colors.test.ts`, `packages/render3d/src/art/art.test.ts` |

Screenshots for the owner's sign-off: `/home/claude/share/formicarium-m0/art/` (contact sheet
`contact-sheet.png`: four biomes x dark/light x 2D/3D, Chromium, seed 7, tick 1,200; the 2D
shots are the real app, the 3D shots `view3d-spike.html` at pitch 50; `before/` holds the same
views at `c0caff5`, `webkit/` the 3D views in WebKit).

## 1. What each biome should read as

| Biome | Reads as | Ground family | Signature |
| --- | --- | --- | --- |
| garden | a mown lawn on warm soil, a paved path, a slate pond | olive-green turf over warm brown soil | darker loam beds with olive clumps; pale grey slabs with dark joints; round grey-brown stones |
| forest_floor | shaded litter under trees, moss cushions, deadwood | umber soil, rust-ochre needles and leaves, olive moss | barked logs with pale cut ends, grooved trunks with a root flare, arching roots; cooler sky light, warm sun pools, more haze |
| steppe | sun-bleached loess and sand, sparse tussocks | buff and ochre, the yellowest ground, but below trail-yellow saturation | straw-gold tussocks, pale stones, the loess bank as a step in the relief; high white noon sun, clear air |
| urban | warm stone courtyard and a kitchen floor | neutral warm greys | slab grid with dark joints, ochre plaster walls with a damp foot and light coping, olive planters; low afternoon sun |

Biomes differ by **hue, chroma, texture and light**, not by brightness (environments.md section 1.6).

## 2. Ground palettes

### 2.1 The band rule

Every kind an ant can stand on (all kinds but WALL, WATER, TRUNK) sits in one lightness band per
theme, so every P2 map meaning (ux-direction section 8.2) keeps its contrast on every ground:

- **dark ("night soil")**: relative luminance at most 0.032 (OKLCH L 0.15 to 0.31);
- **light ("paper notebook")**: relative luminance at least 0.642 (OKLCH L 0.866 to 0.968).

Inside the band, kinds are told apart by lightness rank first (beds and logs darkest, sand and
slabs lightest), then hue and chroma. **CRACK** (a one-cell joint line) is darker than the band in
both themes so joints read as lines; on it only the ant rule applies. The blocking kinds are free:
WALL is lighter than the band in dark and darker in light, TRUNK is a mid grey-brown, WATER is the
pond bed under the water tint.

Recipe (so a later lane can extend it): each kind has a rank r in 0..1, a hue and a chroma per
biome; L = band low + r x (band high - band low); dark chroma at most 0.042, light at most 0.072;
warm hues under 80 deg move towards 80 (dark) or 90 (light) so browns do not turn maroon on night
soil or peach on paper. Values are generated from that recipe and then fixed in the table; edit the
table and the tests together.

### 2.2 Values (`#dark / #light`)

| Kind | garden dark / light | forest_floor dark / light | steppe dark / light | urban dark / light |
| --- | --- | --- | --- | --- |
| BARE | `#271703` / `#f7debb` | `#201203` / `#f0d9bb` | `#2b1b01` / `#fae2b8` | `#221404` / `#f1dbbc` |
| SHORT_GRASS | `#1d2104` / `#e0edb6` | `#1f2102` / `#e6eab7` | `#262101` / `#f1e9b5` | `#1d2104` / `#e0edb6` |
| TALL_GRASS | `#181900` / `#dfe4ad` | `#1b1a00` / `#e4e5ad` | `#251c00` / `#f5e3ad` | `#181900` / `#dfe4ad` |
| LEAF_LITTER | `#281301` / `#ffd9ad` | `#2a1501` / `#ffdbae` | `#281301` / `#ffd9ad` | `#281301` / `#ffd9ad` |
| NEEDLE_LITTER | `#231000` / `#fcd6a9` | `#251200` / `#fed7ab` | `#231000` / `#fcd6a9` | `#231000` / `#fcd6a9` |
| MOSS | `#1f1e01` / `#e8e8b0` | `#222203` / `#e9ecb4` | `#1f1e01` / `#e8e8b0` | `#1f1e01` / `#e8e8b0` |
| STONE | `#2d2923` / `#f5efe3` | `#2a281f` / `#f1eedf` | `#322b21` / `#faf0df` | `#2e2923` / `#f5eee4` |
| GRAVEL | `#2a2319` / `#f3e9d7` | `#2a2319` / `#f3e9d7` | `#1e180f` / `#e9dfcf` | `#27211a` / `#f0e7da` |
| SAND | `#3b2b09` / `#fff0bc` | `#3b2b09` / `#fff0bc` | `#3a2e0a` / `#fff3bd` | `#3b2b09` / `#fff0bc` |
| LOG | `#1e0d00` / `#f0d5b3` | `#190b00` / `#ead2b5` | `#1e0d00` / `#f0d5b3` | `#1e0d00` / `#f0d5b3` |
| ROOT | `#1b0c01` / `#edd3b7` | `#160901` / `#e6d1b9` | `#1b0c01` / `#edd3b7` | `#1b0c01` / `#edd3b7` |
| PLANT | `#0f1000` / `#d7dca5` | `#111200` / `#d8dda7` | `#191600` / `#e2e0b2` | `#101200` / `#d6deab` |
| PAVING | `#302b25` / `#f7f0e5` | `#302b25` / `#f7f0e5` | `#302b25` / `#f7f0e5` | `#312b21` / `#f9f0df` |
| CRACK | `#0b0401` / `#ab9b8e` | `#0b0401` / `#ab9b8e` | `#0b0401` / `#ab9b8e` | `#0b0401` / `#ab9b8d` |
| WALL | `#9c917e` / `#908472` | `#8d8579` / `#877f73` | `#a89d8a` / `#9b917e` | `#ae9b7f` / `#bda788` |
| FLOOR | `#2f261d` / `#f8ecda` | `#2f261d` / `#f8ecda` | `#2f261d` / `#f8ecda` | `#2b251e` / `#f4eadd` |
| WATER | `#1e1a14` / `#a39e94` | `#1b1812` / `#9d978e` | `#231f17` / `#aaa49a` | `#1d1a15` / `#a29e96` |
| DRY_CRUST | `#30240c` / `#fceac4` | `#30240c` / `#fceac4` | `#33260e` / `#feecc5` | `#30240c` / `#fceac4` |
| TRUNK | `#4a392e` / `#675040` | `#51453c` / `#5a493d` | `#544438` / `#6f5947` | `#4d3f35` / `#625145` |

### 2.3 Contrast (minimum over the walkable kinds of each biome, flat light)

Agreed thresholds, asserted by `terrain-colors.test.ts` and, after the 3D flat-light factor, by
`art.test.ts`:

- ants **4.5:1** on every walkable kind, and **3:1** on the darkest and lightest hillshaded,
  cell-varied texel;
- home trail, no-entry, alarm, colony A, colony B, sugar rim, prey rim **3:1** in both themes; in
  dark also food trail, sugar fill and prey fill;
- light theme known limit (P2, ux-direction 8.2): the food-trail glow and the pile fills are pale on
  sand; the food trail must stay within 0.2 of its ratio on the P2 reference ground (1.57); the pile
  rims carry the piles;
- no ground or prop within CIELAB distance 20 of sugar, Home, no-entry, prey or food-trail colour;
  vegetation hue below 135 deg (olive to yellow-green, never bluish green).

| Mark | garden dark / light | forest_floor dark / light | steppe dark / light | urban dark / light |
| --- | --- | --- | --- | --- |
| ant | 9.78 / 10.96 | 9.78 / 10.65 | 9.54 / 10.96 | 9.78 / 10.96 |
| food trail | 10.34 / 1.55 | 10.34 / 1.50 | 10.08 / 1.55 | 10.34 / 1.55 |
| home trail | 4.00 / 3.71 | 4.00 / 3.61 | 3.90 / 3.71 | 4.00 / 3.71 |
| no-entry | 4.47 / 3.17 | 4.47 / 3.08 | 4.36 / 3.17 | 4.47 / 3.17 |
| colony A | 3.96 / 3.31 | 3.96 / 3.22 | 3.86 / 3.31 | 3.96 / 3.31 |
| colony B | 3.19 / 4.31 | 3.19 / 4.19 | 3.11 / 4.31 | 3.19 / 4.31 |
| sugar fill | 5.93 / 1.60 | 5.93 / 1.56 | 5.78 / 1.60 | 5.93 / 1.60 |
| sugar rim | 11.49 / 7.95 | 11.49 / 7.73 | 11.21 / 7.95 | 11.49 / 7.95 |
| prey fill | 3.54 / 2.69 | 3.54 / 2.61 | 3.45 / 2.69 | 3.54 / 2.69 |
| ant on CRACK | 14.56 / 5.86 | 14.56 / 5.86 | 14.56 / 5.86 | 14.56 / 5.86 |

The tight dark band (colony B needs ground luminance at most 0.032) is why the dark theme is very
dark in 3D; see section 8, open decision 1.

### 2.4 Texture

- **2D**: one texel per 2 cm cell, the kind colour x a hillshade x a per-cell brightness hash of
  +-3.5 % (`cellVariant`). Hillshade: light from the upper left, gain 3, strength 0.75, clamped to
  0.78..1.18 (first pass 1.1 within 0.55..1.45 read as stains and broke the ant contrast on slopes).
- **3D**: the same colours plus a per-cell +-5 % hash, a value-noise grain per kind (amplitude and
  scale in `TERRAIN_GRAIN`: fine turf 0.09 at 2.4/cm, leaf blotches 0.13 at 0.7/cm, gravel speckle
  0.14 at 3.2/cm, smooth slabs 0.03), and kind borders softened by shifting the nearest-cell lookup
  up to half a cell with a smooth noise, so 2 cm stair steps read as organic patches. Grain and soft
  borders fade out with view depth (600 cm, 900 cm on high) and are off on `low`.

## 3. Props (3D)

Low-poly, flat or smooth Lambert, one instanced mesh per kind (no new draw calls). Geometry is in
unit space (`props.ts` conventions); a `color` attribute holds shade factors that multiply the
per-instance albedo, so colours stay in `terrain-colors.ts` (`PROP_COLORS`).

| Mesh | Shape | Triangles | Shade |
| --- | --- | --- | --- |
| stone | icosphere, vertices pushed +-14 % (shared, no cracks), flat bottom, faceted; turned by `variant` | 80 | 0.62 underneath to 1.07 on a slightly warm top |
| log | 7-sided prism, slight bulge, two caps | 42 | bark sides alternate 1.0 / 0.74; cut ends pale (1.55 centre, 1.15 rim) |
| root | 5-sided tube that tapers to half and arches up out of the soil | 30 | alternate 1.0 / 0.82, darker at the buried end |
| trunk | 10-sided grooved column, root flare at the foot (1.38 x), lid | 70 | grooves 0.7, foot 0.7, lid 1.3 |
| tuft / plant | seven tapered blades fanned and leaning out, normals leaning up | 7 | 0.55 at the base to 1.25 at the tip |
| wall | box, open bottom | 10 | damp foot 0.72, coping 1.06 |

Prop albedo is lighter than the band in dark and darker than it in light (props stand on their
cells and must read as objects): stones grey-brown, wood warm brown, tufts olive (steppe:
straw-gold), plants deeper olive. Each object varies +-9 % by its `variant` byte.

## 4. Light (3D)

`lighting.ts`: texel = albedo x (sky + sun x max(n . sunDir, 0)). Every preset is normalised so
flat ground gets the same luminance factor, **0.96 in dark and 1.03 in light**, whatever the light
colour: the contrast of section 2.3 then holds on flat 3D ground (tested). The sun's azimuth is the
2D hillshade's (upper left of the map), so the two views shade the same slopes.

| Biome | Sun colour | Sky colour | Elevation | Haze /cm | moundViewScale |
| --- | --- | --- | --- | --- | --- |
| garden | soft warm | neutral | 52 deg | 0.00035 | 1 |
| forest_floor | warm, low (light pools) | cool green-grey canopy | 44 deg | 0.0006 | 2.5 |
| steppe | white-hot | pale | 64 deg | 0.0002 | 1.2 |
| urban | warm afternoon | cool shade | 38 deg | 0.0003 | 1 |

| Preset | Sun share of the flat light | Terrain detail |
| --- | --- | --- |
| low | 0.35 (flat, cheap) | off |
| medium | 0.50 | grain and soft borders, fade at 600 cm |
| high | 0.58 (strongest relief) | the same, fade at 900 cm |

Props use three's Lambert lights with intensities matched to the terrain on flat ground
(`(sky + sun z) / pi = flat^2.2`). Before ART the props' directional light came from a different
direction than the terrain's sun (y sign); both now come from one `sunDir`. No shadow map: the
`high` preset's shadow stays undrawn (budget); the stronger sun share stands in for it.

## 5. Ants (3D near mesh)

A worker silhouette readable at 20 to 60 px: big oval gaster, petiole node, slim mesosoma, broad
head, elbowed antennae, six two-segment legs splayed forward, out and back, and the carried crumb
(shown only on a carrying ant). 116 triangles (budget about 120). Colour is the theme's `ant`
token (light ants on night soil, dark ants on paper), lit by the vertex normals; billboards and the
far density heat are unchanged.

## 6. Water

Slate (garden, urban) or peaty and muddy grey-brown (forest, steppe), **never sky blue** (sugar):

| Biome | dark shallow / deep / shore | light shallow / deep / shore |
| --- | --- | --- |
| garden | `#434f55` / `#1d282e` / `#6a777d` | `#a0adb4` / `#707d83` / `#5f6b71` |
| forest_floor | `#544c41` / `#2c251c` / `#7c7368` | `#b2a99d` / `#81796e` / `#70685c` |
| steppe | `#534c3e` / `#2c2619` / `#7b7465` | `#b2aa9a` / `#817a6b` / `#6f685a` |
| urban | `#454f53` / `#1f282c` / `#6c767b` | `#a2adb1` / `#727c81` / `#616b6f` |

- 2D: the tint goes from shallow to deep over 0..2 cm of depth with opacity 0.4..0.8.
- 3D: a flat sheet at the environment cell's level (P3 correction), the same tint and opacity, a
  wet-edge line over the last 0.18 cm of depth (lighter on night soil, darker on paper), and a faint
  sky sheen (35 % at grazing view) towards the background colour.

## 7. Performance rules for art

- Nothing in `art/` runs per frame: palettes, light, tints and geometry are written on a theme,
  biome, preset or world change. `fillPropTints` and the 2D bake are tested allocation-free.
- No new draw call: props stay one instanced mesh per kind with an instance colour; the ant mesh
  keeps one draw.
- Measured (2026-12-12, this host, software GL, 960 x 600, Chromium render CPU ms per frame, load
  6 to 10 from other lanes; same harness, seed 7, tick 1,200, pitch 50, before = `c0caff5`):

  | View | before p50 / p95 | after p50 / p95 | draw calls | triangles before / after |
  | --- | --- | --- | --- | --- |
  | four biomes, medium (range) | 0.68-0.79 / 0.93-1.05 | 0.73-0.91 / 1.06-1.43 | 6-9 (unchanged) | 31.3-39.7 k / 31.3-40.4 k |
  | 20,000 ants, medium, default view | 0.88-0.90 / 1.34-1.54 | 0.90-0.92 / 1.34-1.47 | 8 | 17.6 k / 17.6 k |
  | 20,000 ants, high, default view | 0.94-0.95 / 1.64-1.67 | 1.10-1.12 / 1.75-1.89 | 10 | 60.0 k / 60.1 k |
  | close at the nest, high (ant mesh) | 1.00-1.01 / 1.97-2.27 | 1.05-1.07 / 2.33-2.56 | 10 | 44.8 k / 44.4 k |

  Budget 8 ms CPU, about 15 draw calls, 1.5 M triangles at high: met. The grain and the water
  shader cost fragment work on the GPU, which this host does not measure; `low` turns the grain off.

## 7a. Wiring outside `art/` (minimal, recorded)

- `packages/render/src/terrain-store.ts`: passes `biome: m.biomeIndex` to the 2D bake (one line).
- `packages/render3d/src/terrain-layer.ts`: art look, prop materials and instance colours, `setBiome`,
  `setPreset`; `shaders.ts` re-exports `TERRAIN_FS` and `WATER_FS` from `art/terrain-shader.ts`;
  `ant-geometry.ts` re-exports the near mesh from `art/ant-mesh.ts`; `prop-geometry.ts` moved to
  `art/prop-geometry.ts`; `look.ts` lost the per-theme light levels (now `art/lighting.ts`).
- `packages/render3d/src/renderer3d.ts`: the terrain gets the biome of the terrain message and the
  preset; and the constructor now applies its `theme` option to the terrain (before, a renderer made
  with `theme: 'light'` drew the dark palette until the first `setTheme`).
- `packages/render3d/src/props.ts`: stones are turned by their `variant` byte.

## 8. Open art decisions for the owner

1. **Dark-theme brightness.** The 3:1 rule for colony B and the home trail caps dark grounds at
   luminance 0.032: the dark 3D view is a night scene. Relaxing colony B and prey fill to 2.5:1
   (they are ant bodies and piles with rims and shapes) would allow grounds up to about 0.05 and a
   visibly lighter dark theme.
2. **Food piles in 3D** are flat discs in the meaning colours; P2 says prey is a diamond. Spec to
   frontend-dev: low dome for sugar, low four-sided pyramid for prey, both with the P2 rim.
3. **Mound art** (`moundViewScale` 2.5 for the forest) waits for the lane that draws mounds.
