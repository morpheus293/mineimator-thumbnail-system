# Claymore fixtures and provenance

Set `MIT_CLAYMORE_AUDIT` to this directory. Its layout matches the historical paths expected by the existing tests. The five revision receipts are exact historical records. Project copies are reduced to the original camera and Claymore timelines with their referenced resources, so the project checks and native control renders can run without the historical external Anvil region or meshcache. The repository's original test log still describes the actual installed run, including the full-scene replacement. The compact item scene is intended for future reruns.

- `outputs/Claymore Reference Layout/` contains the isolated baseline project, exact replacement model and atlas, and a reduced historical PNG. Its input originally came from the audit project's full scene. The clipping comparison itself used fresh native exports.
- `work/original-fit/` contains the portable version of the original-item scene and its authored texture.
- `better claymore box uv.bbmodel` preserves the historical box-UV conversion output as a diagnostic input. It is not an input to the production edit CLI.
- `pose.example.json` is the measured framing/inclination revision. [Historical and verification previews](../../docs/evidence/images/) are reduced for Git. Measurements, timings and provenance are in [the evidence directory](../../docs/evidence/).

Rehydrate the full historical fixture only when repeating the original full-scene render. See [HANDOFF.md](../../HANDOFF.md) for local paths and exact commands.

