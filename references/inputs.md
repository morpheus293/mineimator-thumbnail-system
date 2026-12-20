# Scene inputs

The bundled scripts target Windows with PowerShell 7, Node.js 22+, and Mine-imator 2.0.2 project format 34. The scripts generate files locally. The installed app or a connected Mine-imator Extended bridge performs the export.

## Run the workflow

Set the shell's working directory to the job folder and set `$skill` to this skill directory. Source paths in the JSON are resolved relative to the respective manifest. Use forward slashes or escape Windows backslashes.

```powershell
pwsh -NoProfile -File "$skill/scripts/prepare-assets.ps1" -Manifest "work/assets.json" -Cache "work/asset-cache" -Catalog "work/catalog.json"
node "$skill/scripts/find-plains.mjs" "C:/Minecraft/saves/My World" 5
node "$skill/scripts/build-project.mjs" "work/scene.json" "work/catalog.json" "outputs/My Thumbnail/My Thumbnail.miproject"
pwsh -NoProfile -File "$skill/scripts/compare-render.ps1" -Reference "reference.png" -Render "outputs/thumbnail.png" -Output "work/comparison.png"
```

Reuse the preparation cache across jobs. Keys include source bytes, converter code and asset options. Relative asset directories resolve from the catalog JSON. The builder stages used assets, including declared model texture sidecars. For the separate registry cache, see [asset cache setup](production.md#asset-registry-and-authentic-particle-retrieval). Pass `-Width` and `-Height` to the comparison helper for other export sizes; it places the reference on the left.

## Asset manifest

See [asset example](../assets/assets.example.json). Each entry needs a unique lowercase `id`.

| Type | Inputs | Optional inputs |
|---|---|---|
| `native` | Paths to a local Mine-imator `.mimodel` and its diffuse `texture` | `part` selects an original named subtree such as a player arm. `omitShapeDescriptions` and `omitParts` select named variant shapes and subtrees. |
| `bedrock` | Local ZIP/JAR `archive` plus exact `geometry` and PNG `texture` member paths | `geometryId` selects an identifier from a multi-geometry file. `omitBones` lists exact helper or attachment roots to skip, including descendants. |
| `sprite` | Local PNG `texture` | Used as a camera-facing surface. |

Use an asset manifest when you need to bring in custom meshes, extract specific model parts for calibrated rigs, or convert modded assets. Inspect the mod archive's entry names for matching model and UV texture files. TaCZ-style packs often associate them in `display/guns/*_display.json`. Point Blank and GeckoLib packs often place geometry under `geo/item`. Use the archive's binding when available.

The Bedrock adapter handles cuboids, pivots, hierarchical rotations, box and per-face UVs, and nearest-neighbor remapping into Mine-imator box UVs. It normalizes the origin to the floor and horizontal center. Inspect the rendered model for displaced parts or transparent details after conversion. Optional mount, viewmodel arm, laser, alternate magazine, and flash bones can be omitted by name when appropriate. Native material layers, authored animations, arbitrary meshes, and rotated face UVs need a separate import route. Stop on unsupported required geometry and look up the appropriate native or Blockbench conversion.

## Scene manifest

Choose `native` for a bundled vanilla object or `asset` for an ID from the prepared catalog. You can mix both in one scene. See the [mixed example](../assets/scene.example.json) and [native sampler](../assets/native-scene.example.json). Transforms use Mine-imator units and degrees, in X, Y, Z order. With the camera at yaw zero looking along +Y, negative X projects screen-right. `scale` accepts a positive number or a 3-vector. A converted model can use `length` to set its source Z-axis extent in scene units instead. `values` and model-part `pose` use Mine-imator's uppercase keyframe fields. Set project-level overrides in `render` or `background`.

### Native selectors

`assets-search WORDS` lists native results with selectors ready to use in a scene. A selector has `kind`, `id`, and optional `state`. An ID by itself also works if it identifies one asset across all kinds. The resolver accepts exact IDs and unambiguous aliases. For shared names like `chest` or texture basenames that occur in several directories, supply the kind and exact ID.

| Kind | Example value for `native` |
| --- | --- |
| `character` | `{"kind":"character","id":"player","state":{"type":"slim","variant":"alex"}}` |
| `special_block` | `{"kind":"special_block","id":"chest","state":{"variant":"christmas_double"}}` |
| `block` | `{"kind":"block","id":"minecraft:spruce_log","state":{"axis":"x"}}` |
| `item` | `{"kind":"item","id":"item/diamond_sword"}` |
| `texture` | `{"kind":"texture","id":"particle/heart"}` |

State values use the exact strings from the pack, including `"false"` and `"true"`. Omitted fields use pack defaults. Namespaced Minecraft block IDs can fix a variant within a Mine-imator template. For example, `minecraft:spruce_log` resolves to template `log` with `variant=spruce, axis=y`. You can set `axis` explicitly. Use template ID `log` when you want to select its `variant` independently. Model poses address the parts of the selected variant by name. A texture creates a camera-facing surface and is copied into the project as an exact PNG.

The pack comes from the renderer executable's `Data/Minecraft` directory. The resolver honors the installation's saved asset version in `Data/settings.midata`, with Extended 2.0.2's bundled 1.20.2 as the default. For an alternate compiled renderer, set `minecraftVersion` in `assets/bridge.json` to its compiled default. Keep the project on a renderer with the matching pack. Extended's bundled unsaddled pig uses a scalar shape-hide rule that its loader skips. The builder applies that rule to the bundled geometry and writes an editable project-local model with its exact diffuse PNG.

Run `build SCENE.json OUTPUT.miproject` for a native-only scene or `build SCENE.json CATALOG.json OUTPUT.miproject` for a mixed or catalog scene. `assets-get --native SELECTORS.json` takes a JSON array of selectors and returns resolved state, model-part trees, and texture provenance. For example:

```json
[
  {"kind":"texture","id":"particle/damage"},
  {"kind":"character","id":"player","state":{"type":"slim","variant":"alex"}}
]
```

Texture results include the pack version, metadata and archive SHA-256 hashes, exact archive member path, cached PNG path and SHA-256, and whether the cached bytes matched. Retrieval leaves custom registry entries available through `assets-get ID`.

### Repeated native blocks

For palette-based construction with fills, cuts, irregular footprints, and ground-aligned objects, use the [declarative environment schema](environment.md). It emits native repeated blocks through this same builder.

Add `repeat: [X, Y, Z]` to a native block object. Counts are positive integers, and Z is up. Each entry has one timeline and uses Mine-imator's native repetition. Entries with the same resolved block, state, and dimensions share a template. For a horizontal floor, use `[width, depth, 1]`. Use separate entries for each material, tier, or wall, leaving gaps where the terrain should be recessed. The [layered terrain example](../assets/terrain.example.json) combines grass, dirt, stone, and stairs.

```json
{
  "id": "stone-wall",
  "native": { "kind": "block", "id": "minecraft:stone" },
  "repeat": [3, 2, 4],
  "corner": [-32, 16, 0]
}
```

Use `corner` for the local minimum corner of the block grid in scene units, with 16 units per block. Multiples of 16 align unrotated, unit-scale grids. The example is 48 units by 32 units horizontally and 64 units high. Its bottom-center pivot is `[-8,32,0]`. With rotation or scaling, the same local corner stays fixed in parent space. Single blocks accept `corner` too. Use `position` to place the bottom-center pivot directly or to use camera space. A corner entry cannot supply `position`, `POS_*` overrides, or camera space. Presets preserve explicit corner placement. If a corner-placed entry also uses `blobShadow`, supply the shadow's world-space `position` explicitly.

### Scenery files

Set `scenery: { "file": "path/to/build.schematic" }` on an object. Relative paths resolve from the scene manifest, and `preset` rebases them when writing a new manifest. Scenery supports standard object transforms and parenting. Its position uses the native bottom-center pivot. Set `scenery.randomize` to `true` to enable the renderer's block-model variation. Imports use one scenery timeline with skin downloads and automatic block timelines disabled.

| Format | Verified on installed Extended 2.0.2 |
| --- | --- |
| `.schematic` | Gzip-compressed classic MCEdit with 8-bit IDs, or named-root palette version 1 with air at index zero and one-byte or big-endian int palette indices. |
| `.blocks` | Legacy Mine-imator binary with legacy block IDs and data values. |

Structure `.nbt` is rejected because the installed Extended renderer loaded the test project but exported the same pixels as an empty scene. Sponge versions 2 and 3, `.schem` files, and classic schematics with extended `AddBlocks` IDs are outside the supported formats. Block appearance depends on the renderer's installed pack. The [scenery example](../assets/scenery.example.json) uses a bundled classic fixture.

Scenery is staged beside the project with a filename keyed by source bytes, file format, import settings, and installed Minecraft pack hashes. The renderer writes the adjacent `.meshcache` on first load and reuses it on later opens. Build receipts list both names and verify the staged source. The generated cache is optional for reopening, and `patch` and `revise` carry it over when present. Run `build` again after changing the source, import settings, or renderer pack.

### Anvil world regions

Use [spatial alignment and preflight](spatial.md) to convert points and directions, query selected cells before staging, and check the final project. The legacy scenery draw transform rotates the builder coordinates and offsets local Y by 16 times the selection's Minecraft X extent.

`world.region` is the actual save's `region` directory. Use Minecraft coordinate order `[x, height, z]` for the inclusive `from` and exclusive `to`. The builder handles Mine-imator's serialized axis order. Terrain mesh cache names depend on the selected bounds, filters and intersecting Anvil file contents. Keep the cache beside the project and retain the region files so the CLI can verify freshness.

The plains finder samples modern Anvil chunks and reports candidates for staging. Its coordinates are approximate. Start with modest bounds and confirm actual terrain, elevation, and prop contact in the first preview. For an unrotated selection around a ground block `(x,y,z)`, a starting Mine-imator terrain translation is `[-16*(z-fromZ+0.5), -16*(toX-x-0.5), -16*(y-fromY+1)]`. Check the imported mesh visually. Keep the original save as a read-only input.


For object parenting, camera-relative placement, calibration files, first-person rigs, or custom ground shadows, see [foreground rigs](foreground.md).
