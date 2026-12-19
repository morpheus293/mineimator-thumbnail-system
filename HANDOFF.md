# MIT OpenCode handoff

The December 19, 2026 correction is installed and verified on Windows with Mine-imator Extended 2.0.2, project format 34, and Node 26.13.1. This repository preserves that implementation without further production code changes. Start with [AGENTS.md](AGENTS.md), [the usage guide](SKILL.md), and [the pose reference](references/model-pose.md). The current project editor is a structured CLI. Natural-language instructions are translated into revision JSON by the calling agent.

## Audit findings and disposition

| Confirmed finding | Correction or remaining work |
| --- | --- |
| Ordinary imported models sampled only a pivot, allowing a clipped tip to pass. | `preflight.mjs` now calls `modelGeometry` and checks projected corners, frame margins and the near plane. `requireGeometry` rejects incomplete coverage. |
| Legacy transform evaluation omitted render pivots, part offsets and native scaling. | `native-transform.mjs` implements affine, local/world/render transforms and resize/inheritance. `modelGeometry` uses it for cuboids and `production.mjs` uses it for the camera. Legacy calibrated grip/attachment helpers still have their original scope. |
| A bounding box and inclination could pass a wrong 3D pose. | `model-pose.mjs` adds `measurePose`, `poseRequirements` and `editModelPose`, with matrix rotations and calibrated landmarks, front/edge identity, signed twist and angular exposure. |
| Item-to-model replacement copied incompatible origins and scale. | `replace-model.mjs` adds `replaceItemModel`, a three-landmark similarity fit with the authored replacement atlas and thickness, and native bodypart `scale_resize:false`. Independent A/B results quantify the flag's effect. |
| Project version mismatch, stale copied previews and avoidable iteration. | Format 36 still requires a supported native version or verified compatible source. Existing-PNG guard now runs before an edit; broad sibling copying can still carry stale previews. The solver fits geometry before one native export. Receipts separate edit, export, geometry and visual verification. |

Other changed files are `scene-rig.mjs` (exported native Euler conversion), `assets/pig-hearts-revision.json` (explicit existing lower crop), `SKILL.md`, `references/model-pose.md`, `tests/claymore-*.test.mjs`, `tests/native-pose.test.mjs`, and the three Python raster oracles in `tests/`. The `pre-correction` branch preserves the immediate filesystem snapshot with the same cache exclusions. It predates the corrective changes, rather than reconstructing the earlier project history.

## Evidence and reproduction

The installed suite recorded **45 tests, 38 passed, 7 skipped, 0 failed** in 61.38 s. Skips require Nightfall/prototype and historical Murasama data. At 4K, the native mask measured 61.003% horizontal center, 50.000% vertical center and 73.981% frame height. Reversing the twist reproduced the pre-twist PNG byte-for-byte on that run. Independent A/B markers agreed within 0.46 px. The controlled front/back and two edge colors matched, with visible areas within 1.33% of projected face areas. The swap exported, with three geometric landmark errors within 2 px. The textured swap and Claymore face areas have no independent pixel-level landmark or region measurement. Pig Hearts exported using its existing 2× path with calibrated grip `[-33,-46.9,16]`.

The [original audit](docs/evidence/MIT%20Regression%20Audit.md), [corrective report](docs/evidence/Acceptance%20and%20limits.md), [installed test log](docs/evidence/installed-tests.txt) and compact [fixtures](fixtures/claymore-audit/README.md) accompany this checkout. Image previews are under `docs/evidence/images/`. Raw JSON results and receipts retain recorded paths as provenance.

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
- Verified workstation renderer was `C:/Users/anonc/Documents/Codex/2026-12-09/thu/Mine-imator-extended/install/Mine-imator/Mine-imator.exe`; bridge data lived at `C:/Users/anonc/Documents/Codex/2026-12-09/thu/work/mineimator-bridge-data`. Native source used in the audit was the sibling checkout’s `GmProject/scripts`. The engine, GameMaker toolchain, Minecraft pack, cache and credentials are external.
- Per-asset cache bytes are excluded. The native-asset and material regressions can depend on the historical registry backing files. For an exact installed run, hydrate the checked-in registry from the authorized installed skill's `assets/cache` or reimport original model/texture sources with `assets-add`/`assets-import`. Retrieve authentic particle assets with `assets-vanilla` and the installed archive. A clean clone without those inputs cannot reproduce the full historical suite.
- Optional `PHASE2D_NIGHTFALL_JAR`, `PHASE2D_PROTOTYPE_ZIP` and `MURASAMA_RUN` supply skipped suites. Inspect their tests for exact fixture layout. The full original Claymore audit was at `C:/Users/anonc/Documents/Codex/2026-12-19/mine-imator-thumbnail-c-users-anonc-3`. The original Pig Hearts input and cached references were under `C:/Users/anonc/Documents/Codex/2026-12-09/thu`; keep its scene, dependencies, and original imported terrain together.

## Next development priorities

1. Measure textured swap landmarks and face exposure independently, including occlusion. Preserve geometric versus raster evidence in results.
2. Extend and test solver support for parented roots, nonuniform scale and additional import/replacement types. Add native fixture evidence for new pivot/scale/rotation branches before making equivalence claims.
3. Tighten dependency staging to explicit referenced assets and sidecars. Add version-aware validation and a legitimate native format-36 path when a matching bridge is available.
4. Document and test portable asset-cache hydration with authorized original sources. Keep the existing native bridge and guard behavior.

