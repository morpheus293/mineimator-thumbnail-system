# Mine-imator Thumbnail corrective cycle

Installed in the Mine-imator Thumbnail skill directory on December 19, 2026. The release archive includes the installed changes, the previous versions of changed files, the tests, measured results and rollback instructions. The native Extended 2.0.2 bridge remained warm. All production input projects and asset files were exercised through copies.

## Native acceptance

| Claymore frame | Horizontal center | Vertical center | Frame height |
| --- | ---: | ---: | ---: |
| Historical clipped arrangement, reproduced with native export | 77.865% | 43.611% | 87.222% |
| Combined position, height and 60° inclination | 61.003% | 50.000% | 73.981% |
| After 20° longitudinal twist | 61.003% | 49.977% | 74.028% |
| After reversing the twist | 61.003% | 50.000% | 73.981% |

A 4K native background-only render was subtracted from each isolated Claymore render. The old arrangement reached raster row 0 with an in-frame pivot. The corrected arrangement had a 281-pixel upper margin. The original regression test failed on old code and passes on the corrected geometry check. The native PNG from the reversed twist was byte-identical to the corrected pre-twist PNG on these settings.

The geometric inclination was 60.000° before, during and after twist. Geometric twist readings were −8.592°, +11.249° and −8.592°. A wrong-twist acceptance check rejected the twist frame despite its matching framing. Front and edge labels and angular exposure were checked in geometry. Their raster areas on the textured Claymore were not quantified. The historical reference was treated as a compositional cue. The labeled front, edge and grip-to-tip direction are calibration assumptions.

In the independent 4K scale-mode A/B fixture, the observed PNG centroids of three colored markers were compared with projected positions. The greatest error was 0.394 px with native bodypart `scale_resize:false`, and 0.457 px with `true`. The fixture included a custom pivot, part offset and rotation, and a rotated nonuniform ancestor. Wrong pivot compensation and wrong scale mode each exceeded the 2 px gate. This establishes that the historical `scale_resize` discrepancy can affect rendered placement.

Three controlled 4K face renders independently identified front plus edge, front plus opposite edge, and back plus edge. The raster mask found zero pixels for both hidden face colors in every render. Visible area counts were within 1.33% of the perspective-projected face areas, inside the declared 5% band.

The item-to-model operation exported a native render, retained the replacement atlas, and kept the chosen grip, tip and guard within the 2 px **geometric** replacement tolerance. Its reported corner-model thickness is 0.75 world units. The source and target landmark correspondence was chosen from the two asset coordinate systems. No independent textured landmark or side-area measurement was made for that replacement image.

## Regression and timing

- 45 automated tests ran. 38 passed, 7 skipped, and 0 failed. The skips require historical Nightfall/prototype assets or the historical Murasama terrain and revision fixture. The Claymore and both controlled native fixture tests ran.
- The Claymore sequence made 8 CLI calls and 6 native exports in 30.63 s, including the background and clipped baselines. The separate position and inclination edits ran as project-only revisions in 35 and 55 ms. Same-scene combined framing, twist and reverse took 5.02, 5.06 and 4.89 s respectively, with one export and four bridge calls per command. The replacement took 3.94 s with one export. The 4K scale-mode A/B native renders each took about 3.48 s.
- Pig Hearts exported through the existing 2× path in 7.61 s with the historical grip at `[-33,-46.9,16]`. The bundled revision now explicitly allows the existing crop at the pig's lower edge. Whole-cuboid bounds exposed this crop, which the old pivot check missed.
- Commands that only write a project, successful exports, geometric coverage and independent visual measurements have separate statuses. No render-efficiency gain was inferred across different resolutions, supersampling settings or scenes.

## Supported scope

The corrected path covers static frame-0 format-34 projects, ordinary cuboid models and single-atlas item-to-model replacement. Geometric evaluation includes static transformed ancestors. The pose and replacement solvers currently require positive uniform scale on an editable root. Advanced geometry, animated camera rigs, IK, paths, pose inheritance and other replacement type combinations remain outside the verified path. A pivot or landmark probe records incomplete coverage. Format 36 remains unsupported.

To reproduce, set `MIT_CLAYMORE_AUDIT` to the historical Claymore audit folder, set `MIT_NATIVE_WORK` to an existing writable scratch directory, set `MIT_NATIVE_CLAYMORE=1`, and run `node --test --test-concurrency=1 tests/*.test.mjs` from the skill directory. The native tests use the warm bridge and Python with Pillow. See `references/model-pose.md` in the release archive for examples and calibration conventions.

