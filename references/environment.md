# Declarative environments

Use an `environment` object in a regular OP scene manifest. Describe the terrain as ordered fills and cuts, then use the standard `objects` array for individual subjects and props. A scene can combine generated terrain, hand-placed native blocks, catalog assets, staged scenery, and Anvil world imports.

```json
{
  "name": "Layered field with a cut",
  "environment": {
    "origin": [0, 0, 0],
    "seed": "example",
    "palette": {
      "grass": { "id": "minecraft:grass_block" },
      "dirt": { "id": "minecraft:dirt" },
      "stone": { "id": "minecraft:stone" }
    },
    "operations": [
      {
        "op": "fill",
        "footprint": { "rect": { "from": [-8, -6], "to": [8, 6] } },
        "fromZ": -6,
        "top": 0,
        "layers": [
          { "material": "grass", "depth": 1 },
          { "material": "dirt", "depth": 2 },
          { "material": "stone" }
        ]
      },
      {
        "op": "cut",
        "footprint": { "rect": { "from": [-2, -3], "to": [2, 3] } },
        "fromZ": -5,
        "toZ": 0
      }
    ]
  },
  "objects": [
    {
      "id": "player",
      "native": { "kind": "character", "id": "player" },
      "ground": { "at": [5, 8] }
    }
  ]
}
```

The cut exposes a stone floor at world Z −80. The uncut field has a surface at Z 0. The optional `origin` (default `[0,0,0]`) gives the terrain grid's offset in world scene units. Geometry and footprint coordinates are block-grid coordinates `[X,Y,Z]` with Z up, at 16 scene units per block. Individual object transforms, queries, and ground placement use world scene units. Grid cells and bounds include their lower face and exclude their upper face.

## Geometry schema

| Field | Meaning |
| --- | --- |
| `environment.palette` | Map of material names to `{id, state?, support?}`. The installed native block resolver validates each block ID and its state strings during construction. `support` defaults to true. Set it false for fluid or any material that should be excluded from ground placement. |
| `environment.operations` | Required array applied in order. A fill overwrites occupied cells only within its volume. A cut removes cells only within its volume. Later operations can refill a previous cut. |
| `environment.seed` | Optional safe integer or nonempty string, default 0. With identical inputs it reproduces height variation, weighted materials, and scatter positions. A seed has an effect only when a specification uses one of those features. |
| `environment.scatter` | Optional array of explicit placement specifications. Omit it for a scene with no scattered assets. |

Each planar footprint uses one of the following forms.

- `{"rect":{"from":[x0,y0],"to":[x1,y1]}}` selects a rectangle with increasing bounds.
- `{"polygon":[[x0,y0],[x1,y1],[x2,y2]],"holes":[[[a,b],[c,d],[e,f]]]}` selects irregular cells by their horizontal centers. Vertices are integer grid coordinates. Polygon rings use even–odd containment regardless of winding. The outer edge is included and hole edges are excluded. Holes are optional. Use separate ordered operations for disconnected features.

### Fill

A fill supplies `footprint`, integer `fromZ`, `top`, and top-down `layers`. `top` is an exclusive upper grid height or a ramp of the form `{"axis":"x","from":0,"to":4,"run":2}`. A ramp assigns its two endpoint heights to the first and last horizontal runs on the selected axis, using the footprint's bounding rectangle. Intermediate runs interpolate and round down. `run` defaults to one column, and the last run can be shorter. Descending ramps use reverse endpoint heights. Columns with a computed top at or below `fromZ` contribute no fill. Optional integer `jitter` adds a seeded per-column top offset in `[-jitter,+jitter]` before laying down materials.

Each layer names a single `material` or a map such as `{"grass":5,"moss":1}` of positive weights for palette materials. Weighted selection happens once per column per layer. Every layer above the last needs a positive `depth` in blocks. The last layer fills the remainder down to `fromZ` and omits the depth. Use these operations for turf over soil, slopes, successive terraces, raised platforms and banks.

### Cut

- `{"op":"cut","footprint":{...},"fromZ":-5,"toZ":0}` removes a vertical extrusion. Use a cut through the surface for a pit or trench, or cut below it to retain a tunnel roof.
- `{"op":"cut","ellipsoid":{"center":[0,2,0.5],"radii":[4,6,3]}}` cuts a rounded volume using the 3D cell centers. The center and positive radii can be fractional grid coordinates. Connect a chamber to an opening with another cut.

## Place subjects and vegetation

Add `"ground":{"at":[worldX,worldY]}` to a root object. Use `ground.atOrBelow` to select a cave floor under an overhang, `ground.offset` to raise or lower the contact point in scene units, and `ground.anchor` to specify a model-local contact anchor. The builder accounts for rotation and scale when snapping an anchor. If omitted, the object's native origin is the contact point. The object may have children. Ground placement owns the root position, so omit `position`, `corner`, `POS_*` keyframe overrides, camera space, and `anchorGrip` on that object. A missing support surface fails the build. A ground-placed object's contact shadow defaults to the actual terrain height.

To distribute vegetation or props, supply an object template, footprint and count in a scatter entry. The template uses existing native, catalog, scenery or group syntax and omits `id` and `ground`. Choose allowed surface `materials` and `minSpacing` (Euclidean block-grid distance, default 1) if desired. Each candidate uses a cell center and the same ground query as individual objects. An optional scatter `ground` supplies `atOrBelow`, `offset` or `anchor` for that group. Scatter ordering is seeded. Spacing applies within each group. An infeasible or unfilled count produces an error.

```json
{
  "object": { "native": { "kind": "block", "id": "minecraft:oak_sapling" } },
  "footprint": { "rect": { "from": [-6, -4], "to": [6, 4] } },
  "count": 6,
  "materials": ["grass"],
  "minSpacing": 2
}
```

## Query terrain

Run one CLI call with a batch of queries. This compiles geometry in memory and opens no renderer.

```powershell
node "$skill/scripts/thumbnail.mjs" terrain-query SCENE.json QUERIES.json
```

```json
{
  "queries": [
    { "type": "bounds" },
    { "type": "surface", "at": [5.5, -47], "atOrBelow": 32, "supported": true },
    { "type": "occupancy", "at": [5.5, -47, 16] }
  ]
}
```

| Query | Result |
| --- | --- |
| `bounds` | Tight occupied AABB in world units as `{from,to}`, or `null` for empty geometry. |
| `surface` | Highest exposed top at the point, as `{cell:[gridX,gridY],height,material}`, or `null`. Optional `atOrBelow` includes equal heights. Optional `supported:true` skips materials marked `support:false`. Contiguous intervals have no exposed surface at their shared boundary. An exposed top can lie underneath an air gap and roof. |
| `occupancy` | `{cell:[gridX,gridY,gridZ],material}` for an occupied voxel, or `null`, using the same half-open world bounds. |

## OP architecture and portability

The geometry compiler maintains sorted material intervals per horizontal cell. Fill, cut, surface, occupancy and bounds share that representation. It joins identical intervals into horizontal X runs and extends matching runs along Y. Each disjoint cuboid becomes an ordinary native repeated block in the OP builder. The renderer loads those native block templates, along with any existing catalog and scenery resources. Construction runs in memory with no per-block export, no new renderer process and no new file format. Builds with an unchanged receipt skip geometry construction. `environmentMs` measures geometry compilation, cuboid generation and placement. `constructionMs` includes the rest of OP assembly and writing. Project open and the native export are timed separately.

Terrain geometry has no camera, lighting, biome or population rules. The surrounding scene controls composition and appearance. The renderer's infinite ground is off by default for an environment so it cannot obscure cuts below Z 0. Set `background.ground_show` explicitly to override it.

Generated cuboids have no external terrain resource. Native blocks still need the corresponding Minecraft pack. Existing project revision copies the project's staged catalog assets and scenery resources. Existing classic and palette-v1 `.schematic` and legacy `.blocks` imports retain their own resources and caches. Structure `.nbt` remains disabled. Imported scenery, Anvil terrain, and individually placed objects do not enter procedural occupancy or ground queries.

## Limits and verification

- Queries describe grid voxels and nominal block tops. For precise foot contact, choose full-height supporting blocks. The system does not infer the mesh height of stairs, slabs, fluids or plants within a voxel.
- Ground placement samples one horizontal point. Plan multi-foot contact, prop footprints, model clearance under roofs, and object collisions separately. Scatter uses deterministic greedy spacing, so its chosen sequence can exhaust the candidates even when a different packing is possible.
- The compiler emits a disjoint tiling. Exact horizontal runs compact broad regular surfaces. Speckled materials and complex cuts may yield more timelines. Native repetition still renders geometry proportional to the visible voxel surfaces and uses the renderer's ordinary block materials.
- Grid inputs are bounded to ±1,000,000 blocks. Work limits are 1,048,576 footprint cell visits per build, 4,194,304 occupied voxels, and 65,536 output cuboids. Each footprint scan counts its bounding rectangle, including holes.

Run the automated geometry and existing asset tests with `node --test "$skill/tests/*.test.mjs"`. Run `node "$skill/tests/render-environments.mjs" NEW_OUTPUT_DIRECTORY` for six headless renders, per-fixture queries and occupancy verification, two custom-model visibility controls, a relocation check, and timing receipts. The renderer is reused between exports.

The runnable scene manifests are [field](../assets/environments/field.json), [excavation](../assets/environments/excavation.json), [hillside](../assets/environments/hillside.json), [cave](../assets/environments/cave.json), [river](../assets/environments/river.json), and [platform](../assets/environments/platform.json). To build the platform example directly, run the normal catalog build from the fixtures directory so the [survey post catalog](../assets/environments/catalog.example.json) can resolve its `.` directory. The headless verification command resolves it for you. The cave has a [sample query batch](../assets/environments/cave.queries.json).
