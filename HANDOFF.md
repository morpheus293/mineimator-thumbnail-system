# MIT OpenCode handoff

The December 19, 2026 correction and follow-up bounded corrective cycle are installed and verified on Windows with Mine-imator Extended 2.0.2, project format 34, and Node 26.13.1. Start with [AGENTS.md](AGENTS.md), [the usage guide](SKILL.md), and [the pose reference](references/model-pose.md). The current project editor is a structured CLI. Natural-language instructions are translated into revision JSON by the calling agent.

## Audit findings and disposition

| Confirmed finding | Correction or remaining work |
| --- | --- |
| Ordinary imported models sampled only a pivot, allowing a clipped tip to pass. | `preflight.mjs` now calls `modelGeometry` and checks projected corners, frame margins and the near plane. `requireGeometry` rejects incomplete coverage. |
| Legacy transform evaluation omitted render pivots, part offsets and native scaling. | `native-transform.mjs` implements affine, local/world/render transforms and resize/inheritance. `modelGeometry` uses it for cuboids and `production.mjs` uses it for the camera. Legacy calibrated grip/attachment helpers still have their original scope. |
| A bounding box and inclination could pass a wrong 3D pose. | `model-pose.mjs` adds `measurePose`, `poseRequirements` and `editModelPose`, with matrix rotations and calibrated landmarks, front/edge identity, signed twist and angular exposure. |
| Item-to-model replacement copied incompatible origins and scale. | `replace-model.mjs` adds `replaceItemModel`, a three-landmark similarity fit with the authored replacement atlas and thickness, and native bodypart `scale_resize:false`. Independent A/B results quantify the flag's effect. |
| Project version mismatch, stale copied previews and avoidable iteration. | Format 36 still requires a supported native version or verified compatible source. Existing-PNG guard now runs before an edit; broad sibling copying can still carry stale previews. The solver fits geometry before one native export. Receipts separate edit, export, geometry and visual verification. |

## Follow-up corrective cycle

Six pre-fix regression tests in `tests/model-corrective-regressions.test.mjs` failed (0 pass, 6 fail) against the previous implementation. The minimal fixes below make all six pass:

| Confirmed issue | Correction |
| --- | --- |
| Frame-0 evaluation read only `keyframes['0']`, while native uses the last keyframe at or before 0, else the first future keyframe, over `default_values`. | `native-transform.mjs` exports the shared native-matching frame-0 `values(t)`, reused by `production.mjs`. Unsupported animated transform channels and animated child bodypart timelines are still rejected. |
| Replacement accepted part-level texture/material/normal overrides and missing or invalid atlas metadata. | `loadCuboidModel` captures part texture metadata; `replaceItemModel` rejects part-level overrides, requires a valid `texture_size`, and requires the sibling PNG atlas to exist without conflicting with a source dependency. |
| Calibrated semantic measurement and replacement assumed every model part shared the root render transform. | `modelGeometry` records `semanticConsistent`; `requireSemanticTransform` rejects divergent child pivots, rotations, authored offsets and `inherit.rot_point:false` hierarchies for calibrated pose and replacement. Pose editing and replacement also reject animated child bodypart timelines. |
| Ordinary cuboid loading accepted native bend and camera-facing metadata that the evaluator does not model. | `loadCuboidModel` rejects part `bend`, non-default shape `bend`, `face_camera`, non-block shapes and non-finite inflate while retaining native-compatible defaults. |
| Pose `expect` checks could be disabled with `null`/invalid fields or could override mandatory solver targets. | `validatePoseRequirements` validates all fields, enums, ranges and landmarks. Solver center, height and explicit inclination override `expect`; preflight reports orientation failures as failed requirements instead of throwing. |

Tests and evidence were extended as follows: `tests/native-pose.test.mjs` now verifies a future-first-keyframe native render byte-for-byte against the frame-0-keyed baseline and independently derives raster face exposure from colored face pixels; `tests/claymore-native.test.mjs` compares the reversed-twist PNG bytes and SHA-256, checks the textured swap silhouette bounds and landmark visibility, and renders independent color-coded replacement landmark markers; `tests/native-replacement-mask.py` is the associated raster oracle.

Other changed implementation files are `scripts/model-geometry.mjs`, `scripts/model-pose.mjs`, `scripts/native-transform.mjs`, `scripts/preflight.mjs`, `scripts/production.mjs`, and `scripts/replace-model.mjs`. Earlier corrective-cycle files were `scene-rig.mjs` (exported native Euler conversion), `assets/pig-hearts-revision.json`, `SKILL.md`, `references/model-pose.md`, `tests/claymore-*.test.mjs`, `tests/native-pose.test.mjs`, and the original three Python raster oracles in `tests/`. The `origin/pre-correction` branch at commit `d14b622` preserves the immediate filesystem snapshot with the same cache exclusions; there is no local `pre-correction` branch in this checkout.

## Evidence and reproduction

The final installed suite recorded **51 tests, 44 passed, 7 skipped, 0 failed** in 76.72 s. Skips require Nightfall/prototype and historical Murasama data. The follow-up regression suite recorded **6/6 passing** after the fixes; its pre-fix run is retained in `docs/evidence/corrective-regressions-before.txt` and the full final log in `docs/evidence/corrective-tests.txt`. Compact numerical outputs are in `docs/evidence/corrective-cycle-results.json`.

At 4K, the native mask measured 61.003% horizontal center, 50.000% vertical center and 73.981% frame height. Reversing the twist reproduced the pre-twist PNG byte-for-byte, SHA-256 `284b983ebf20a6af5fc6f07cfc9ba7aa018bf967b451bc43799b186ae56145cf`. Independent A/B markers agreed within 0.46 px; the future-first-keyframe render was byte-identical to the frame-0-keyed baseline. The controlled front/back and two edge colors matched, with visible areas within 1.33% of projected face areas and raster-to-face-on exposure ratios within 5 percentage points of geometric angular exposure (front 0.869-0.872 vs 0.876; edge 0.434 vs 0.469). Hidden face colors measured zero pixels.

The textured replacement swap exported with silhouette bounds `[1826,873,2489,1997]`, within 2 px of projected cuboid bounds, and all three projected swap landmarks fell inside the rendered foreground. A controlled three-color replacement marker render placed grip, tip and guard centroids within 0.45 px of projected targets (2 px gate). Geometric landmark errors were within 2 px. The textured swap still has no independent per-face area measurement or full-scene occlusion test. Pig Hearts exported using its existing 2A- path with calibrated grip `[-33,-46.9,16]`.

The [original audit](docs/evidence/MIT%20Regression%20Audit.md), [corrective report](docs/evidence/Acceptance%20and%20limits.md), [installed test log](docs/evidence/installed-tests.txt), [follow-up test log](docs/evidence/corrective-tests.txt) and compact [fixtures](fixtures/claymore-audit/README.md) accompany this checkout. Image previews are under `docs/evidence/images/`. Raw JSON results and receipts retain recorded paths as provenance.

Run from repository root in PowerShell. The clauses below describe future verification. The handoff reused the completed run.

```powershell
$env:MIT_CLAYMORE_AUDIT = (Resolve-Path 'fixtures/claymore-audit').Path
node --test tests/claymore-regression.test.mjs tests/screen-query.test.mjs
```

For the installed full suite, prepare the local dependencies below. Set `MIT_CLAYMORE_AUDIT` to the original audit checkout to reproduce the exact full-scene swap; the committed compact fixture isolates that swap from the historical world.

```powershell
$env:MINEIMATOR_EXE = 'C:/path/to/Mine-imator-extended/install/Mine-imator/Mine-imator.exe'
$env:MIT_NATIVE_WORK = (New-Item -ItemType Directory -Force './work/native-repro').FullName
$env:MIT_NATIVE_CLAYMORE = '1'
node scripts/thumbnail.mjs doctor
node --test --test-concurrency=1 tests/*.test.mjs
```

For a targeted manual native reproduction with a new output directory:

```powershell
node scripts/thumbnail.mjs revise "$env:MIT_CLAYMORE_AUDIT/outputs/Claymore Reference Layout/Scene.miproject" fixtures/claymore-audit/pose.example.json work/pose-check/Scene.miproject work/pose-check/pose.png
```

The fixture script uses an isolated native scene for controlled silhouette measurements. The manual command uses the historical scenery and therefore requires the matching external world if run on the untrimmed historical project.

## Local prerequisites

- Windows, Node.js 22+, PowerShell 7 plus Windows PowerShell for existing helpers, and Python 3 with Pillow for native raster tests. Keep a writable scratch directory. No package-manager bootstrap is required by the CLI.
- Use the compiled **Extended** renderer with its bridge and installed `Data/Minecraft` .zip and .midata pack pair. Package default is Minecraft 1.20.2; the renderer settings choose the active installed pack. `MINEIMATOR_EXE` overrides `assets/bridge.json`'s executable. Configure its local `dataDir` or start the existing bridge with the matching writable data directory. Default port is 41234. `ensureBridge` passes `MINEIMATOR_BRIDGE_PORT` and `MINEIMATOR_BRIDGE_DATA_DIR` to a renderer it launches. Keep one warm session with clean saved work. Run native suites serially.
- Verified workstation renderer was `C:/Users/anonc/Documents/Codex/2026-12-09/thu/Mine-imator-extended/install/Mine-imator/Mine-imator.exe`; bridge data lived at `C:/Users/anonc/Documents/Codex/2026-12-09/thu/work/mineimator-bridge-data`. Native source used in the audit was the sibling checkout's `GmProject/scripts`. The engine, GameMaker toolchain, Minecraft pack, cache and credentials are external.
- Per-asset cache bytes are excluded. The native-asset and material regressions can depend on the historical registry backing files. For an exact installed run, hydrate the checked-in registry from the authorized installed skill's `assets/cache` or reimport original model/texture sources with `assets-add`/`assets-import`. Retrieve authentic particle assets with `assets-vanilla` and the installed archive. A clean clone without those inputs cannot reproduce the full historical suite.
- Optional `PHASE2D_NIGHTFALL_JAR`, `PHASE2D_PROTOTYPE_ZIP` and `MURASAMA_RUN` supply skipped suites. Inspect their tests for exact fixture layout. The full original Claymore audit was at `C:/Users/anonc/Documents/Codex/2026-12-19/mine-imator-thumbnail-c-users-anonc-3`. The original Pig Hearts input and cached references were under `C:/Users/anonc/Documents/Codex/2026-12-09/thu`; keep its scene, dependencies, and original imported terrain together.

## Next development priorities

1. Measure textured swap per-face areas and occlusion in the full scene, and verify side exposure on authored replacement geometry. Preserve geometric versus raster evidence separately.
2. Extend and test solver support for parented roots, nonuniform scale and additional import/replacement types. Add native fixture evidence for new pivot/scale/rotation branches before making equivalence claims.
3. Tighten dependency staging to explicit referenced assets and sidecars. Add version-aware validation and a legitimate native format-36 path when a matching bridge is available.
4. Document and test portable asset-cache hydration with authorized original sources. Keep the existing native bridge and guard behavior.
