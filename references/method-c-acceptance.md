# Historical Method C acceptance — 2026-12-10

This page records the original Pig Hearts run. See [production commands](production.md) and the [handoff](../HANDOFF.md) for current operation and verification.

Installed skill: C:/Users/anonc/.agents/skills/mine-imator-thumbnail

Default production architecture is direct structured project revision plus the unchanged Extended socket rendering bridge. Added production.mjs, asset-registry.mjs, exact-entry archive retrieval and supersampling helpers, cached registry/material settings, Pig Hearts operation preset, and production documentation. thumbnail.mjs now accepts the native root sentinel and dispatches high-level commands; legacy patch/build/preset/render core behavior remains available. Native rendering bridge code was not modified.

Acceptance used the documented doctor + revise + inspect-foreground CLI commands against the original Pig Hearts project. No custom scene-edit script or GUI was needed by that workflow. The implementation and diagnostic tests themselves are development work, as authorized.

Measured software execution:

| Measurement | Duration |
|---|---:|
| Full routine wall time (doctor, CLI process startup, batch revision, native rendering/downsample, foreground crop) | 9.283 s |
| revise command including module dispatch | 7.868 s |
| revise function total | 7.860 s |
| In-memory editing and asset validation | 38.854 ms |
| Dependency copying | 27.278 ms |
| Texture copying plus JSON serialization/write | 4.479 ms |
| Native rendering plus 2× downsampling | 7.783 s |

The total skill-development/diagnostic/acceptance wall interval was 08:49:23–09:07:17 UTC (17 min 54 s), recorded from tool clock readings. This includes implementation, troubleshooting, model reasoning, command execution, inspection, documentation and checks up to the acceptance cutoff; it is not software rendering time. Report writing after this cutoff is excluded. Raw routine timestamps: routine-wall.json; detailed command/operation receipt: production-command.json. Token telemetry was unavailable. No numeric token-savings claim is made.

Acceptance observations:

- Authentic Minecraft 1.20.2 damage.png extracted by exact archive-entry lookup, SHA-256 b90f5b80b15144c2ccae58164635cca4dff02e2486df4d828081857fd0cc0157. No reconstruction from reference pixels.
- Held Desert Eagle uses persistent calibration for grip, barrel and muzzle direction. Analytically verified projected slope 22.499999999855177 degrees; world grip [-33,-46.9,16], zero measured drift. Rear/side/top surfaces visible in the foreground inspection.
- Seven existing shadow surfaces replaced with black horizontal cached radial masks; dropped weapon/bodypart native casting disabled. Color, emission, orientation, radius and opacity checked structurally.
- The prior blended material produced pale Fresnel-like fringes at Pig Hearts' grazing camera angle. Production uses native hashed coverage alpha with 2× native rendering/downsampling. This is a quality workaround in the CLI/material configuration, not an engine patch. Fine stochastic grain can remain. Do not claim the blended engine pass was repaired.
- Paired no-blob native control: box [830,985,80,15], 1,200 darker pixels, zero lighter pixels, mean luminance drop 42.349, mean region darkening 33.171%. See shadow-pixels.json.
- Original camera, pig, terrain, arm, heart transforms, background and native render settings preserved. Authentic model/texture dependencies copied unchanged except the intentional particle replacement. Final output and editable project are 1920×1080, no watermark seen. Original project SHA-256 unchanged: 9b00816f9dd442634b63073000b681a8136dc57413b3ef09b433d3a89858a1c7.
- 13 regression checks passed: native and legacy roots, missing parent/cycle rejection, native roundtrip patch compatibility, grip preservation, projected slope, authentic particle bytes, shadow material/casting, unrelated fields, camera anchor placement, nested hierarchy aiming, typo rejection before writing, source preservation, warm saved engine. See checks.json and check.mjs.
- Current production project matched the fully verified project byte-for-byte. Documentation links and JS syntax checked. Receipt-aware render rerun succeeded with 2× quality path. The bridge remained running, without unsaved changes.

Final files:

- outputs/Pig Hearts Production/Pig Hearts.png
- outputs/Pig Hearts Production/Pig Hearts.miproject
- outputs/Pig Hearts Production/Pig Hearts.miproject.revision.json
- work/method-c-development/production-foreground.png

The project requires the sibling models, PNGs, meshcache and original external world source if the meshcache must be regenerated. It is not claimed as a standalone portable world archive. Temporary .render-2x.miproject and *.2x.png files are intermediates. Keep the revision receipt for automatic production-quality rerenders.

Luna acceptance is supported by a self-contained CLI/schema and successful reproduction using the exact documented commands. No actual Luna Medium run was available or performed; model-specific acceptance is not claimed. Remaining limits: calibrated asset required for grip automation, normal transform inheritance/uniform aimed-parent scale, frame-zero edits, explicit ground height on nonzero terrain, and a running graphics-capable native background app.
