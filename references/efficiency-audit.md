# Efficiency audit — 2026-12-10

## Bridge installation update

The earlier bridge availability and render limitations below describe the pre-install audit. Later on 2026-12-10, Visual Studio 2022 C++ Build Tools and a verified Strawberry Perl portable package were installed, static Qt 5.15.19 was compiled, and Mine-imator Extended was built into the repository's separate `install/Mine-imator` folder. The build uses a workspace data-directory override for background starts. The MCP server dependencies were installed and all 15 unit tests passed. Live exports opened the real Pig Hearts project and produced watermark-free 1920 × 1080 PNGs: 2.4–2.6 seconds with Extended running, and 13.0 seconds for a single render command starting from a closed Extended process, including startup and asset loading. GUI interaction count: zero for both paths. `assets/bridge.json` records the executable and writable temp path; `bridge-validation.json` records the final PNG hash and dimensions. Stock Mine-imator remains installed separately. The editable scene's pale blob shadows are a scene-material issue visible in the exported project, not a failure of the bridge.

## Scope and evidence

Audited the installed skill's nine original scripts, 2 references, 4 JSON examples; existing Pig Hearts native project and skill-validation native roundtrip project; local Mine-imator-extended MCP tools/client/launcher; native project_save_timeline, project_save_template, bridge_core, bridge_view, and BUILD.md. The live tool inventory exposes Minecraft server tools, not Mine-imator MCP. Minecraft render is an isometric/top-down world renderer and cannot replace this thumbnail renderer. Stock Mine-imator is installed; port 41234 refused connection; the checkout has no install directory or compiled Extended executable. No stock headless render interface was verified. Native rendering therefore still needs the existing GUI on this host.

## Script audit and resulting choices

| Existing component | Responsibility | Decision |
|---|---|---|
| prepare-assets.ps1 | ZIP/JAR extraction, content cache, native selection, conversion orchestration | Preserve; call only when sources/options change |
| convert-bedrock.mjs | Geometry/pivots/UV conversion, source forward metadata | Preserve byte-for-byte |
| make-atlas.ps1 | Pixel UV atlas construction | Preserve byte-for-byte |
| find-plains.mjs | Anvil/NBT biome sampling | Preserve; reuse known world selection |
| build-project.mjs | Native resources, templates, timeline IDs/parts, terrain cache identity | Export build() for in-process reuse; retain original CLI and serialization |
| scene-rig.mjs | Native rotation math, forward override, grip/socket parenting | Preserve byte-for-byte |
| shadow-texture.mjs | Ground blob alpha texture | Preserve byte-for-byte; native plane orientation remains unchanged |
| compare-render.ps1 | Dimension check and side-by-side image | Preserve |
| inspect-foreground.ps1 | Targeted orientation/grip/shadow crops | Preserve |
| New thumbnail.mjs | Doctor, inspect, native patch, texture replacement, presets, cached build, bridge export | Implemented and tested |
| New benchmark.mjs | Real asset compatibility and timing plus isolated bridge protocol fixture | Implemented and run |

The table enumerates every original script. No old script was removed. All existing examples and both references remain available.

## Operations moved out of GUI

Object transforms, camera settings, parent relations, whole-model casting controls, lighting, and resolution now use a single native patch. Diffuse texture replacement writes immutable content-named model/PNG dependencies. Scene construction uses direct JSON and the original converter. Presets fill deterministic camera and object positions. Cached builds avoid redundant serialization and asset copies. The render client sends the actual source-defined native bridge commands and verifies PNG dimensions. It is protocol-tested but cannot run a native render with the stock executable.

Native fields were cross-checked against working format-34 projects and source serialization: timelines with parent, keyframes and part_of; shadows on roots and bodyparts; scale_resize for parented objects; surface shape.face_camera; templates/resources linking. No speculative new engine fields are added. Patches preserve unknown existing data. Source world coordinates remain Minecraft XYZ; native world boxes swap Y/Z via the existing builder.

## Measured benchmark

Five CLI invocations per condition, using the real cached rig scene and models. Windows, Node 26.13.1. Process startup included equally. Raw results: benchmark-results.json.

| Metric | Before | After |
|---|---:|---:|
| Median build, milliseconds | 90.35 | 116.54 cold / 84.86 warm |
| Tool invocations to build | 1 | 1 |
| Tool invocations for a native multi-object patch | No bundled command | 1 |
| Tool invocations for bridge export | No bundled direct command | 1 (4 socket requests) |
| GUI calls for construction/patch | Avoidable ad hoc usage | 0 |

Warm CLI reduction is about 6%; cold cost increases about 29% due to hashing and validation. Earlier in-process timing excluded startup and is not the CLI result. Token consumption was not instrumented; numerical token savings are not claimed. GUI baseline duration/call counts and native render speed were not reproducibly captured, so are not presented as measured improvements.

Passing checks: five byte-equivalent generated scenes with identical model/texture files; repeated cache hits; damaged output rebuild; native no-op roundtrip preservation; camera changes; bodypart shadow propagation; cyclic parent rejection; texture replacement preserving geometry and bytes; preset output; fragmented bridge response parsing, exact render request ordering, safe discard behavior, and PNG dimensions using an explicit fixture.

Visual fidelity evidence: generated geometry, camera, lights and textures are identical to the original successful pipeline. This is structural compatibility, not a new rendered image comparison. Fresh native before/after visual-quality measurement remains unavailable until a compiled bridge build is installed or a stock GUI export is performed for both outputs. The protocol fixture copies an existing PNG and must never be presented as a fresh render.

## Remaining constraints

No renderer was replaced and no successful GUI export capability removed. Lower-reasoning models should follow the doctor result, use the documented commands, and reserve computer use for the verified missing interface. Do not infer that source availability proves an executable feature is installed. The current task did not install the multi-library C++/Qt build toolchain. Skill-creator's Python quick validator could not run because Python is not available on PATH; frontmatter, local reference links, JavaScript syntax, and executable behavior were checked locally instead.

