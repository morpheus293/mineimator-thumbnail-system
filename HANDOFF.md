# MIT OpenCode handoff

Consolidation phases 1–4 are implemented in this checkout. Method C still edits format-34 copies and uses the existing Mine-imator Extended 2.0.2 bridge for frame-zero production renders. Start with [engineering instructions](AGENTS.md), the [usage guide](SKILL.md) and the [production reference](references/production.md).

## Local setup

- Use Windows, Node.js 22+, and PowerShell 7 (`pwsh`). Native raster tests also need Python 3 with Pillow.
- Set `MINEIMATOR_EXE` or use `assets/bridge.json`. The executable needs a writable bridge data directory and the installed `Data/Minecraft` metadata/archive pair. Use a single warm bridge, default port 41234, and preserve the unsaved-work guard.
- `node scripts/thumbnail.mjs assets-cache` checks registered bytes. Add `SOURCE_CACHE` to restore missing or corrupt files from an authorized cache, or reimport their original sources. The 24 registered entries were hydrated from the installed skill's `assets/cache`; local status reported no missing or corrupt files. Run again after moving the checkout.

## What changed

- Catalog directories resolve from the catalog, registry directories from the checkout, and sprite imports retain their type. `build` selects assets for objects, scatter and first-person rigs; only selected catalog entries and their files affect the build key. Receipts verify staged bytes before a cache hit.
- Patch and revise copy declared resources, referenced model textures, verified mesh bundles and available current scenery/terrain caches. Anvil regions remain external. Model, part and shape data are preserved.
- Shared file IO, validation and vector/matrix operations replace duplicate primitives. Atomic JSON writes use unique temporary files. All Node-launched PowerShell helpers use `pwsh`. Mesh bundles require the verified renderer profile and hash; `native-transform.mjs` remains authoritative for native transforms.

## Verification

Run the suite serially with the compact Claymore fixture and a fresh native output directory:

```powershell
$env:MIT_CLAYMORE_AUDIT = (Resolve-Path 'fixtures/claymore-audit').Path
$env:MIT_NATIVE_WORK = (New-Item -ItemType Directory -Path "work/native-$([Guid]::NewGuid())").FullName
$env:MIT_NATIVE_CLAYMORE = '1'
node scripts/thumbnail.mjs doctor
node --test --test-concurrency=1 tests/*.test.mjs
```

The pre-change baseline at `ee80a53` was 51 tests: 43 passed, 8 skipped, 0 failed (29.98 s; Claymore native gated off). The ten focused consolidation regressions failed before their fixes and passed after. The [final serial run](docs/evidence/consolidation-tests.txt) had **61 tests: 54 passed, 7 skipped, 0 failed** (87.88 s). An intervening native run found four background pixels differing by at most two RGB levels between Claymore's combined and reversed PNGs. Project bytes and foreground masks matched the passing run. The strict byte-equality check remains in place and passed on the final run.

- Claymore: 10 CLI calls and 8 native exports in 46.84 s. The 4K mask measured center (61.003%, 50.000%) and height 73.981%. Reverse matched the combined PNG byte-for-byte; the replacement raster bounds were `[1826,873,2489,1997]` and independent marker errors were ≤0.449 px (2 px limit). The controlled scale and colored-face tests also ran.
- Pig Hearts: the nine-op revision exported through `pwsh` downsampling at 2× in 7.74 s, with zero world grip drift at `[-33,-46.9,16]`. The receipt reports partial geometric coverage; no new paired shadow raster measurement was made.
- Cached `efn-murasama-sheathed`: the original and relocated projects exported byte-identical 640 × 360 PNGs. Preflight checked 3,912 vertices and all four bundle files were verified. For native exports, choose an output name apart from Mine-imator's generated `thumbnail.png` beside a project.
- Bedrock: model, UV layout and metadata bytes matched `ee80a53` for nested rotated bones and mixed UVs. Two `prepare-assets.ps1` runs reported zero then one cache hit.

The seven optional skips require `PHASE2D_NIGHTFALL_JAR` / `PHASE2D_PROTOTYPE_ZIP` (two tests) or `MURASAMA_RUN` (five historical terrain and revision tests). Cached mesh bundles don't replace those source fixtures.

[Historical corrective evidence](docs/evidence/Acceptance%20and%20limits.md) retains its separate [51-test installed log](docs/evidence/corrective-tests.txt), raw receipts and images. The [compact fixture](fixtures/claymore-audit/README.md) isolates Claymore from the old world. The rollback boundary before the Claymore work is `d14b622`.

## Remaining limits

Format 36, phase 5 and transform-engine unification are deferred. Calibrated pose and replacement still require supported static roots and their verified geometry constraints. The compact textured swap verifies silhouette and landmark placement; full-scene occlusion and textured per-face raster exposure remain unverified.
