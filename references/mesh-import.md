# Epic Fight static weapon meshes

Use the installed Mine-imator Extended 2.0.2 build verified for format-2 meshcache. The supported item-skin adapter is Nightfall's `efn:mesh_item_murasama`. It resolves exact entries from the supplied local JARs in order. Import one registry ID per authored state.

```json
{
  "id": "efn-murasama-drawn",
  "item": "efn:hf_murasama",
  "variant": "drawn",
  "jars": ["C:/Mods/EpicFight Nightfall-3.4.2-all.jar"]
}
```

```powershell
node "$skill/scripts/thumbnail.mjs" assets-import-mesh recipe.json
node "$skill/scripts/thumbnail.mjs" assets-get efn-murasama-drawn
node "$skill/scripts/thumbnail.mjs" build scene.json Scene.miproject
```

Use `"asset":"efn-murasama-drawn"` on a scene object. A separate recipe can use `"variant":"sheathed"`. Nightfall's original drawn state contains two authored rigid groups. For the blade assembly alone, use `"component":"blade"` on a drawn Murasama recipe under a separate ID. All transforms are ordinary scenery timeline transforms. The current importer preserves binary PNG transparency. It accepts the static authored coordinates without applying Epic Fight skeletal poses. The pivot uses the verified fixture profile. Gameplay grip calibration and other item-skin dialects require additional verified adapters or profiles.

Build and revise preserve the carrier, meshcache, diffuse PNG and verified metadata as relative dependencies. Keep the four files beside the project when copying it. The CLI rejects changed or absent mesh files ahead of rendering. Native scenery Reload and native Save As are outside the verified workflow. Use the CLI or copy the complete bundle for relocation.

Phase 3 exposes `{"type":"mesh-bounds","id":"scene_sword"}`. It returns model-local and world bounds, authored-geometry landmarks and the scene pivot. An ID-only preflight subject uses the mesh vertices for camera framing and landmarks for terrain visibility. Explicit offsets retain their existing behavior. A mesh prop does not contribute terrain occupancy, support or collision.
