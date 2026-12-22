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
| Which mesh an object gets, thinning | `packages/render3d/src/props.ts` (`propMeshFor`, `keepMesh`) |
| Soil block, table shadow, fixture colours, the nest section's soil gain (3D only) | `packages/render3d/src/art/block-colors.ts`; shader in `terrain-shader.ts` |
| Props' and piles' ground shade, the crown shade of a cut tree, the marks' tint in a shadow | `packages/render3d/src/art/shade-map.ts` |
| Nest section soil (2D, 3D and the soil key) | `packages/render/src/soil-colors.ts` |
| Ground cover scatter | `packages/render3d/src/art/ground-cover.ts` |
| Food piles, entrance crater | `packages/render3d/src/pile-geometry.ts`, `art/mound-geometry.ts` |
| Ant near mesh | `packages/render3d/src/art/ant-mesh.ts` |
| Tests that hold the rules below | `packages/render/src/terrain-colors.test.ts`, `packages/render3d/src/art/*.test.ts`, `props.test.ts`, `pile-geometry.test.ts`, `decor-layer.test.ts` |

Screenshots for the owner's sign-off: `/home/claude/share/formicarium-m0/art/` (contact sheet
`contact-sheet.png`: four biomes x dark/light x 2D/3D, Chromium, seed 7, tick 1,200; the 2D
shots are the real app, the 3D shots `view3d-spike.html` at pitch 50; `before/` holds the same
views at `c0caff5`, `webkit/` the 3D views in WebKit).

## 0. Direction applied on 2026-12-21 (lane design-world)

The owner asked for a better-looking world. Reviewed at 1280 x 800 and 390 x 844 in both themes,
the four worlds read as pale map sheets with coloured markers on them. What was changed, in order
of what it did for the picture (before and after pairs: `/home/claude/share/formicarium-m0/design-team/world/`):

1. **A place, not a sheet.** The world is a cut block of soil standing on the page: dark topsoil
   over paler subsoil on its sides, a soft shadow on the page (section 4a).
2. **Objects sit on the ground.** Every prop darkens the ground under it and throws a short shadow
   away from the sun (section 4a). No shadow pass: one byte per cell, stamped once.
3. **Everything the map has is drawn.** Stones, logs, roots, trunks and walls are never thinned
   (a thinned log was a bare stair-stepped ridge); stumps, the courtyard's bin, bench and potted
   planters, and plant clumps got meshes (section 3).
4. **Food looks like food.** Sugar is a drop of syrup with a glint, prey a banded shell with legs,
   in the P2 colours, footprints and rims (section 3a).
5. **The nest has a door.** A crater of spoil round each entrance (section 3b).
6. **More colour inside the same contrast band.** Light theme: greener turf, moss and beds, warmer
   soil and litter (section 2.2). Dark theme unchanged.
7. **Texture up close.** Soft blotches instead of 2 cm blocks, and a sparse scatter of grass
   sprigs, leaves and pebbles (sections 2.4, 3c).

### 0a. Second pass, 2026-12-21 (lane design-world2)

Four things the first pass left, fixed in this order (pairs:
`/home/claude/share/formicarium-m0/design-team/world2/`):

1. **Prey is a dead insect.** The banded pyramid with long legs read as an orange tent with
   spikes. It is now a caterpillar lying on the P2 diamond (section 3a). Piles throw a soft
   ground shade (section 4a).
2. **Trees are cut low.** A 2 to 4 m trunk on a 4 m map left the frame and stood as a pole in the
   whole-world view (on phones it filled the foreground). Trunks are drawn as sawn stumps 12 cm
   tall with a pale top, and the crown is a dappled shade on the ground (sections 3 and 4a).
3. **Marks keep 3:1 inside shadows** in the light theme: trails, the density heat and ants take a
   deeper tint than the ground there (section 4a). The shadows themselves did not get lighter.
4. **The nest section uses the block's soil family** (section 3d): dark loam over a muted
   subsoil, in both themes.

Shape language: low-poly, faceted or softly rounded, no outlines; light always from the upper left
of the map; every prop a little lighter than the ground in the dark theme and darker in the light
one; meanings (food, Home, no-entry, colonies) keep the only saturated colours on the map.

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
- **light ("paper notebook")**: relative luminance at least 0.642 (OKLCH L 0.866 to 0.968). Since
  2026-12-21 the vegetation, soil and litter kinds use the lower half of that band with more chroma
  than the first table's recipe allowed (0.072): the lowest walkable kind is at
  0.651, and the thresholds of section 2.3 hold unchanged (their minima moved by at most 0.17).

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
| BARE | `#271703` / `#f2d6ab` | `#201203` / `#ead0ae` | `#2b1b01` / `#f6dbac` | `#221404` / `#f1dbbc` |
| SHORT_GRASS | `#1d2104` / `#d4eb9e` | `#1f2102` / `#dbe7a3` | `#262101` / `#f0e4a6` | `#1d2104` / `#d4eb9e` |
| TALL_GRASS | `#181900` / `#cfe392` | `#1b1a00` / `#d6e196` | `#251c00` / `#f2dd9c` | `#181900` / `#cfe392` |
| LEAF_LITTER | `#281301` / `#ffd9ad` | `#2a1501` / `#fbd09c` | `#281301` / `#ffd9ad` | `#281301` / `#ffd9ad` |
| NEEDLE_LITTER | `#231000` / `#fcd6a9` | `#251200` / `#f6cd9d` | `#231000` / `#fcd6a9` | `#231000` / `#fcd6a9` |
| MOSS | `#1f1e01` / `#dde69b` | `#222203` / `#d9e79b` | `#1f1e01` / `#e8e8b0` | `#1f1e01` / `#e8e8b0` |
| STONE | `#2d2923` / `#f5efe3` | `#2a281f` / `#f1eedf` | `#322b21` / `#faf0df` | `#2e2923` / `#f5eee4` |
| GRAVEL | `#2a2319` / `#f3e9d7` | `#2a2319` / `#f3e9d7` | `#1e180f` / `#e9dfcf` | `#27211a` / `#f0e7da` |
| SAND | `#3b2b09` / `#fff0bc` | `#3b2b09` / `#fff0bc` | `#3a2e0a` / `#fff3bd` | `#3b2b09` / `#fff0bc` |
| LOG | `#1e0d00` / `#f0d5b3` | `#190b00` / `#ead2b5` | `#1e0d00` / `#f0d5b3` | `#1e0d00` / `#f0d5b3` |
| ROOT | `#1b0c01` / `#edd3b7` | `#160901` / `#e6d1b9` | `#1b0c01` / `#edd3b7` | `#1b0c01` / `#edd3b7` |
| PLANT | `#0f1000` / `#c6dc8c` | `#111200` / `#c9dc90` | `#191600` / `#dcdc9d` | `#101200` / `#c6dc8c` |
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
| ant | 9.78 / 10.52 | 9.78 / 10.60 | 9.54 / 10.96 | 9.78 / 10.52 |
| food trail | 10.34 / 1.49 | 10.34 / 1.50 | 10.08 / 1.55 | 10.34 / 1.49 |
| home trail | 4.00 / 3.57 | 4.00 / 3.59 | 3.90 / 3.71 | 4.00 / 3.57 |
| no-entry | 4.47 / 3.04 | 4.47 / 3.06 | 4.36 / 3.17 | 4.47 / 3.04 |
| colony A | 3.96 / 3.18 | 3.96 / 3.20 | 3.86 / 3.31 | 3.96 / 3.18 |
| colony B | 3.19 / 4.14 | 3.19 / 4.17 | 3.11 / 4.31 | 3.19 / 4.14 |
| sugar fill | 5.93 / 1.54 | 5.93 / 1.55 | 5.78 / 1.60 | 5.93 / 1.54 |
| sugar rim | 11.49 / 7.63 | 11.49 / 7.69 | 11.21 / 7.95 | 11.49 / 7.63 |
| prey fill | 3.54 / 2.58 | 3.54 / 2.60 | 3.45 / 2.69 | 3.54 / 2.58 |
| ant on CRACK | 14.56 / 5.86 | 14.56 / 5.86 | 14.56 / 5.86 | 14.56 / 5.86 |

The tight dark band (colony B needs ground luminance at most 0.032) is why the dark theme is very
dark in 3D; see section 8, open decision 1.

### 2.4 Texture

- **2D**: one texel per 2 cm cell, the kind colour x a hillshade x a per-cell brightness hash of
  +-3.5 % (`cellVariant`). Hillshade: light from the upper left, gain 3, strength 0.75, clamped to
  0.78..1.18 (first pass 1.1 within 0.55..1.45 read as stains and broke the ant contrast on slopes).
- **3D**: the same colours plus a per-cell +-5 % brightness (hard 2 cm cells far away and on `low`,
  blended between cell centres into soft blotches as the camera comes close, 2026-12-21), a value-noise grain per kind (amplitude and
  scale in `TERRAIN_GRAIN`: fine turf 0.09 at 2.4/cm, leaf blotches 0.13 at 0.7/cm, gravel speckle
  0.14 at 3.2/cm, smooth slabs 0.03), and kind borders softened by shifting the nearest-cell lookup
  up to half a cell with a smooth noise, so 2 cm stair steps read as organic patches. Grain and soft
  borders fade out with view depth (600 cm, 900 cm on high) and are off on `low`.

## 3. Props (3D)

Low-poly, flat or smooth Lambert, one instanced mesh per kind (one draw call each, only for the
kinds a world has). Geometry is in unit space (`props.ts` conventions); a `color` attribute holds
shade factors that multiply the per-instance albedo, so colours stay in `terrain-colors.ts`
(`PROP_COLORS`) and, for the courtyard fixtures, `art/block-colors.ts` (`FIXTURE_COLORS`).

| Mesh | Drawn for | Shape | Triangles | Shade |
| --- | --- | --- | --- | --- |
| stone | STONE | icosphere, vertices pushed +-14 % (shared, no cracks), flat bottom, faceted; turned by `variant` | 80 | 0.62 underneath to 1.07 on a slightly warm top |
| log | LOG segment | 7-sided prism, slight bulge, two caps; as thick as the log's ridge in the height map and 6 % + 0.8 cm wider, lying on the ground under it | 42 | bark sides alternate 1.0 / 0.74; cut ends pale (1.55 centre, 1.15 rim) |
| root | ROOT | 5-sided tube that tapers to half and arches up out of the soil | 30 | alternate 1.0 / 0.82, darker at the buried end |
| trunk | TRUNK; LOG point (a stump) | 10-sided grooved column, root flare at the foot (1.38 x), sawn top; drawn at most 12 cm tall (`TRUNK_CUT_CM`) | 70 | grooves 0.7, foot 0.7, pale cut top 1.58 centre, 1.2 rim |
| tuft (`cards`) | TALL_GRASS | seven tapered blades fanned and leaning out, normals leaning up | 7 | 0.55 at the base to 1.25 at the tip |
| frond | PLANT (not urban) | nine broad leaves arching out and five standing in the middle, each a kite | 28 | 0.55 at the base to 1.22 at the tip, alternate leaves 0.86 |
| planter | PLANT in the courtyard | tapered terracotta pot with a thick rim and dark soil, a faceted bush on top | 150 | pot 0.82 to 1.12; the bush carries the factors that turn terracotta into olive |
| drum | WALL point (bin, bench) | 12-sided cylinder, foot band, lighter top band, inset lid | 108 | 0.7 foot to 1.15 band |
| wall | WALL segment | box, open bottom | 10 | damp foot 0.72, coping 1.06 |

Prop albedo is lighter than the band in dark and darker than it in light (props stand on their
cells and must read as objects): stones grey-brown, wood warm brown, tufts olive (steppe:
straw-gold), plants deeper olive, pots terracotta (`#a77b66` light, `#6e4a3a` dark: a brown-orange
well under the chroma of prey), bin and bench muted grey-green (`#8d9886` / `#4e574b`). Each object
varies +-9 % by its `variant` byte.

**Cut trees** (2026-12-21, `props.ts` `TRUNK_CUT_CM`, `propViewHeight`). The sim's trunks are 2 to
4 m tall; the mesh is cut at 12 cm in every world, preset and view. Chosen over fading or clipping
props near the camera: the world is already a cut block of soil, so a cut tree belongs to the same
picture; a cut is the same from every camera angle and on phones, where a fade would change while
orbiting; and it costs nothing per frame (a fade needs transparency or a per-frame test per prop,
which the software rasteriser pays for). The tree is still told: a grooved stump with a root flare
and a pale sawn top, and the dappled shade of its crown on the ground (section 4a). Stumps (LOG
points) lower than the cut keep their height. Walls are not cut (section 8, decision 8).

**Thinning** (`keepMesh`): the quality preset thins only the tufts (`propDensity`). Every other
prop is also a bump in the height map, and a bump without its mesh is a bare stepped ridge.

### 3a. Food piles

Palette P2 holds: sugar blue and round, prey vermillion and a diamond, each with its rim colour as
a band round the base, sized like the 2D marker. Unlit vertex colours, so the meaning colours stay
exact; the light is baked from the upper left.

- **Sugar: a drop of syrup.** Low dome (height 0.5 of the radius), 24 x 6 facets, fill x (0.62 to
  0.98) by the baked light, one white glint near the top, and a pale glow low on the side away from
  the light (a translucent drop gathers light there).
- **Prey: a dead caterpillar** (2026-12-21; before, a banded pyramid with six long legs, which read
  as a tent with spikes). The P2 marker lies flat: the diamond with the rim colour as a band 16 %
  wide and the fill colour x 0.48 as a mat that rises 0.12 to its middle (so uneven ground does not
  cut it). On it lies the insect along the diamond's long axis, head to the east: six body segments
  (a swept arch, swelling at each segment and pinched to 80 % at each joint, slightly bowed), in
  the pure fill colour on the lit back and x 0.5 down the flanks, joints x 0.45 as dark grooves,
  alternate segments x 0.88; a small faceted head and a pair of short legs under every segment in
  the fill colour x 0.2. No white in the body: the vermillion hue is the cue. Nothing leaves the
  diamond, so the footprint is the 2D marker's. 176 triangles, one draw call for all prey piles;
  the whole shape scales with the stock left, as before.
- Both kinds stamp a contact patch and a short shadow into the shade map (section 4a).

### 3b. Nest entrance

The P2 marker (dark hole, ring in the entrance colour) is unchanged. Round it lies a crater of
spoil: a faceted ring from 1.5 to 3.4 hole radii, crest at 2.15, a third of the hole's radius tall
times `moundViewScale` of the biome, in the biome's subsoil colour, lit like the props. Far out,
where the marker is held at 7 px and grows past 2.4 cm, the crater keeps its real size and
flattens into an apron (flat from 4 cm).

### 3c. Ground cover

View-only scatter so turf and litter have something in them when the camera is close: `sprig`
(three blades, 3 triangles, 1 to 3.4 cm) and `chip` (a flat pointed oval, 2 triangles, 0.4 to
3.2 cm, lying 0.04 cm above the ground and so under the ants). One candidate per 8 cm, jittered,
kept by a hash against the rule's chance; the same on every load, no state, nothing read from the
sim but the feature plane. Drawn only from 2.4 px per cm (`COVER_MIN_ZOOM`): in the whole-world
view a sprig is a speck and the instances would only cost time (section 7).

| Biome | Sprigs on | Chips on |
| --- | --- | --- |
| garden | lawn 0.2, tall grass 0.6, beds 0.5 | bare soil 0.1 and gravel 0.5 (pebbles) |
| forest_floor | moss 0.4, grass 0.25 to 0.5 | leaf litter 0.42, needles 0.3, bare soil 0.14 (leaves, bark) |
| steppe | short grass 0.12 | crust 0.12, bare 0.1, sand 0.06, gravel 0.55 (pebbles) |
| urban | joints 0.55 (weeds), tree pit 0.25, grass 0.25, moss 0.4 | gravel 0.5 |

Sprigs are the tuft or plant colour moved 35 % towards their ground, leaves the wood colour moved
50 %, pebbles the stone colour moved 30 % (pure wood brown peppered the far view with dark dots);
+-12 % per instance. Presets: none on `low`, 50 % on `medium`, all on `high`; at most 4,000
instances per mesh. A flat test world (no terrain message) gets none.

### 3d. Nest section soil

The cut-away section (3D), the 2D nest view and the soil key share `SOIL_COLORS`
(`packages/render/src/soil-colors.ts`). Since 2026-12-21 the solids are the soil family of the
block's side: topsoil `#402c1a` (dark loam), clay `#7a5b3b` (muted subsoil; was the orange
`#a8662f`), sand `#c4ad7c` (pale earth; was the yellow `#e0cb83`), loose `#8e8068`, stone
`#9da0a6`, root `#1d5e46`, wood `#6e4228`, bedrock unchanged. Lightness ranks are as before
(bedrock, topsoil, root, clay, loose, stone, sand; every step more than 8/255 in luminance), so the
colour-blind rule and each material's pattern hold. Dug air, sky, department tints, room outlines
and climate fills did not change.

In 3D the section's soil is scaled by `SLICE_SOIL_GAIN` (x 0.82 on night soil, x 1.15 on paper)
so it sits beside the block's side in that theme; outlines and climate fills are applied after the
gain and keep their colours. The grains of sand in clay are sim data, not art: they still show as
a fine speckle, now of two near browns.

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
shade map of section 4a stands in for it on every preset.

### 4a. The soil block, its shadow and the props' shade

- **Block.** The rim skirt of the terrain drops to a flat bottom 16 cm under the lowest ground and
  is painted as a cut: a lip in the surface kind's colour x 0.84, then dark topsoil 3.2 cm thick
  with a wavy lower edge, then paler subsoil with faint strata and a few stones, darker over the
  last 40 % towards the table. The cut is baked once into a 128 x 64 RGBA texture
  (`soil-texture.ts`: topsoil share, brightness, stones; its alpha is the blotch noise of section
  2.4) that repeats every 128 cm along the side; the fragment shader pays one fetch for both.
  Each side is lit by the sun on its outward normal. Colours per biome
  and theme are `BLOCK_COLORS` (loam over clay, humus, loess, rubble).
- **Table shadow.** One transparent frame of eight triangles round the block's foot (`tableRing`): a tight contact shade all round
  (14 cm) and a softer cast shadow (46 cm) offset away from the sun by the side's height; alpha
  0.36 of `#5a4a30` on paper, 0.55 of black on night soil (hardly visible there, by design). Nothing
  is drawn under the block itself, so the cut-away nest view looks into clear space.
- **Shade map** (`shade-map.ts`). One byte per 2 cm cell, read with one linear fetch in the terrain
  shader and multiplied in as `mix(1, shade tint, value)`; the tint is a cool grey (`#b9bccb`
  light, `#80808f` dark, about x 0.73 and x 0.5 at full strength). Each prop stamps a contact patch
  and a cast shadow `height / tan(sun elevation)` long, at most 26 cm, with a 2.6 cm soft rim;
  strengths per mesh are `SHADE_STRENGTH` (stone 0.62 / 0.8, tuft 0.3 / 0.26). Restamped on a
  world, prop-density or biome change. The sun's height is the biome's, so courtyard shadows are
  the longest and steppe ones the shortest. Reusable: `stampCapsule` is exported for a later
  lane's moving shadows (a bird) or new props.
- **Food piles** (2026-12-21). A pile stamps a contact patch (0.5) and a short cast shadow (0.55)
  by its footprint and height (`stampPileShade`). The props' shade is kept in a base buffer; a
  `world` message copies it and stamps the piles over it only when a pile's place or size changed
  (`TerrainLayer.setPileShade`), so a pile's shadow shrinks with it and nothing runs per frame.
- **Crown shade** (2026-12-21). A TRUNK taller than the cut stamps nine soft patches inside 4.5
  trunk radii (at most 60 cm), pushed away from the sun, each at most 0.42 dark, placed by the
  object's `variant` (no state).
- **Marks in a shadow** (2026-12-21, `markShadeTint`). Light theme: the pheromone overlay, the
  density heat and the ants are multiplied by the shade tint to the power 1.5 (ground: power 1),
  mixed in by the shade value like the ground's tint. A shadow darkens the ground, and marks that
  are darker than the ground then lost contrast: at full shade the minimum over the walkable
  kinds was home trail 1.99, no-entry 1.70, colony A 1.78; it is now 3.72, 3.36 and 3.50 (ants
  5.88 to 6.77), and at least 3:1 at every shade depth (tested). The ground's shade is as deep as
  before. Dark theme: marks are lighter than the ground and are not tinted, so a shadow raises
  their contrast. Predators' moving shadows get the same rule for free by stamping the shade map.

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
- **A software rasteriser runs both sides of a fragment-shader branch** for every pixel, and pays
  per instance of an instanced draw. So: no procedural noise inside a branch of the terrain shader
  (bake it into the art texture; a test counts the `vnoise` calls), and small scattered instances
  only where the camera can see them (the cover's zoom gate). Found on 2026-12-21: the first
  version of the soil side (four noise calls in a branch) and of the cover (about 5,000 instances in
  every view) took the forest frame from about 200 ms to about 600 ms on this host's software GL
  while `lastRenderMs` (JS only) showed nothing. Measure with a `readPixels` after the render.
- Measured (2026-12-12, this host, software GL, 960 x 600, Chromium render CPU ms per frame, load
  6 to 10 from other lanes; same harness, seed 7, tick 1,200, pitch 50, before = `c0caff5`):

  | View | before p50 / p95 | after p50 / p95 | draw calls | triangles before / after |
  | --- | --- | --- | --- | --- |
  | four biomes, medium (range) | 0.68-0.79 / 0.93-1.05 | 0.73-0.91 / 1.06-1.43 | 6-9 (unchanged) | 31.3-39.7 k / 31.3-40.4 k |
  | 20,000 ants, medium, default view | 0.88-0.90 / 1.34-1.54 | 0.90-0.92 / 1.34-1.47 | 8 | 17.6 k / 17.6 k |
  | 20,000 ants, high, default view | 0.94-0.95 / 1.64-1.67 | 1.10-1.12 / 1.75-1.89 | 10 | 60.0 k / 60.1 k |
  | close at the nest, high (ant mesh) | 1.00-1.01 / 1.97-2.27 | 1.05-1.07 / 2.33-2.56 | 10 | 44.8 k / 44.4 k |

- Measured again for the design-world lane (2026-12-21, this host, software GL, 1280 x 800,
  Chromium, `medium`, load average 14 to 26 from other lanes, before = `1bebd9b`, each value one
  run's median, runs alternated):

  | View | what | before | after | draw calls | triangles |
  | --- | --- | --- | --- | --- | --- |
  | 5,000 ants (`bench-20k&ants=5000`), default | render CPU ms (`lastRenderMs`) | 6.5, 3.8, 9.3 | 4.5, 2.6, 3.1 | 4 / 6 | 50.7 k / 51.6 k |
  | 5,000 ants, close at the nest | render CPU ms | 5.2, 1.6, 1.9 | 5.8, 1.7, 1.6 | 5 / 7 | 38.3 k / 39.2 k |
  | 5,000 ants, default | render + raster ms (`readPixels`) | 205 to 295 | 221 to 331 | | |
  | forest, default | render + raster ms | 159 to 243 | 224 to 251 | 10 / 11 | 36.9 k / 39.9 k |

  The JS cost did not move. The software rasteriser's cost is up by about a tenth, inside the
  run-to-run spread: one more texture fetch for the shade and one for the art texture, and the
  props that `medium` used to thin away. The two extra draw calls of the flat world are the table
  frame and the entrance crater. Close up the cover adds about 6 k triangles in the forest.

- Measured for the second pass (design-world2, 2026-12-21, this host, software GL, 1280 x 800,
  Chromium, `medium`, light theme, load average 22 to 24 from other lanes, before = `af10a02`, each
  value one run's median of 24 frames, runs alternated):

  | View | what | before | after | draw calls | triangles |
  | --- | --- | --- | --- | --- | --- |
  | 5,000 ants (`bench-20k&ants=5000`), default | render + raster ms (`readPixels`) | 584, 646, 570 | 770, 646, 626 | 7 / 7 | 30.5 k / 30.5 k |
  | 5,000 ants, default | render CPU ms (`lastRenderMs`) | 4.1, 3.7, 3.8 | 5.3, 3.2, 3.6 | | |
  | 5,000 ants, close at the nest | render + raster ms | 2093, 791, 1212 | 1260, 843, 1100 | 8 / 8 | 69.0 k / 69.0 k |
  | 5,000 ants, close at the nest | render CPU ms | 12.6, 2.9, 4.1 | 8.8, 4.1, 4.5 | | |
  | forest, default | render + raster ms | 765, 672 | 630, 672 | 11 / 11 | 34.2 k / 34.9 k |
  | garden, default | render + raster ms | 505, 497 | 392, 546 | 11 / 11 | 24.0 k / 24.4 k |

  No difference outside the run-to-run spread, which was wide at this load. No draw call and no
  texture was added; the prey mesh has about 110 more triangles per pile and the trunk mesh is the
  same. One thing was caught by this measurement: the first version read the shade map in the ant
  vertex shader (one more fetch per vertex), and the 5,000-ant views came out 11 to 33 % slower in
  both of two alternated runs. The shade now rides in the ant's style word, looked up on the CPU
  when the ants are packed (one byte read per ant, no allocation).

  Bundle (gzip -9, `pnpm build`, before = `5907ebb`): the lazy 3D chunk 167,375 to 168,954 bytes
  (+1.6 KB of the 8 KB allowed), the main bundle 245,877 to 245,878 bytes.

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
- 2026-12-21 (design-world2): the shared uniforms carry `uShade` and `uMarkShade` (terrain and ant
  shaders); `decor-layer.ts` lists the surface piles (`pileShade`) and `renderer3d.ts` hands them
  to `TerrainLayer.setPileShade` after each `setWorld`; `nest-layer.ts` takes the theme
  (`uSoilGain` of `SLICE_FS`); `pile-geometry.ts` `buildPyramid` became `buildPrey`. Palette values
  only in `packages/render/src/soil-colors.ts`. No protocol, sim or data change.
- 2026-12-21 (design-world): `props.ts` chooses the mesh per object (`propMeshFor`, with the biome)
  and thins only tufts (`keepMesh`); `terrain-layer.ts` owns the shade texture, the table quad and
  the two cover meshes and rebuilds them on a world, biome or preset change; `shaders.ts` (terrain
  vertex shader: rim skirt to the block's foot, wall light; `TABLE_VS`); `decor-layer.ts` draws the
  crater and takes its colour and lift through `setMoundLook`; `renderer3d.ts` passes both and
  turns the cover off for a flat world. No protocol, sim or data change; the 2D view changes only
  through the light palette values.

## 8. Open art decisions for the owner

1. **Dark-theme brightness.** The 3:1 rule for colony B and the home trail caps dark grounds at
   luminance 0.032: the dark 3D view is a night scene. Relaxing colony B and prey fill to 2.5:1
   (they are ant bodies and piles with rims and shapes) would allow grounds up to about 0.05 and a
   visibly lighter dark theme.
2. **Food piles in 3D** (a drop and, since the second pass of 2026-12-21, a caterpillar on the
   diamond, section 3a; piles throw a ground shade). Open: whether prey should turn by pile so
   the caterpillars do not all face east (the diamond would stay), and whether the mat inside the
   diamond should stay (it keeps the 2D marker's shape in the far view) or give way to a bare rim.
3. **Mound art**: the entrance crater (section 3b) uses `moundViewScale`; a wood-ant thatch mound
   as a prop of its own still waits for the sim to describe one.
4. **Light-theme colour** (2026-12-21): the greener, warmer light grounds are a visible change of
   the P2 "paper notebook" look in 2D as well. Every contrast threshold holds; say so if the paler
   paper was preferred.
5. **The nest section** uses the block's soil family since 2026-12-21 (section 3d); the 2D nest
   view and the soil key changed with it, because they share the table. Still open: the per-cell
   speckle of sand grains in clay is sim data drawn one texel per cell; softening it (a blended
   section texture) belongs to a nest-art lane.
6. **Sky and time of day.** The page background is the UI token and stays flat; neither renderer
   draws day and night or seasons yet, so this lane added none (they would need the sim's clock
   and season as view inputs: a spec for frontend-dev, not an art change).
7. **Predators** (planned): a predator's ground shadow is a `stampPileShade`-style stamp over the
   base buffer (`TerrainLayer.setPileShade` shows the pattern: restamp only on change), marks
   under it keep their contrast by `markShadeTint`; reuse `stampCapsule` for a moving bird shadow, `createPropMaterial`
   and the shade-factor convention of `prop-geometry.ts` for spider and beetle meshes, and
   `FIXTURE_COLORS` as the place for colours that are no ground kind.
8. **Tall walls.** The courtyard's house walls stand metres tall like the trunks did and leave
   the frame at the default camera. They were not cut in the second pass (a house wall cut at
   knee height changes what the courtyard reads as): the owner's call.
