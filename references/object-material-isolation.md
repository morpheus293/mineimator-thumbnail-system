# Object material isolation (Phase 2C.1)

The rebuilt Extended bridge applies `set_object_settings` block, item and shape-texture changes to the specified object. Generated scenes may continue sharing identical native templates. A real material change copies the native template only when another timeline or particle type references it. Repeated blocks remain one timeline with native repeat dimensions.

Each changed material adds one undo step, including any copy. Undo restores the original shared reference and removes the private template. Redo recreates the private template with the same native history ID and destination material state. Further edits on an exclusive template reuse it. No-op edits add no template or history step; the entire settings request is validated before any edit.

Material-only requests preserve the selection. Mixed requests can select the target even when every property already has the requested value. In Phase 2C.2, native Duplicate undo removes the copies recorded by that action. Redo restores the original source selection before recreating the copies. Moving the selection through the bridge is safe between these steps.

The copy retains repeat settings, randomization and texture maps. Timeline transforms, hierarchy, flags and keyframes remain on the original timeline. Changing a block name uses the destination block's native default states, as the existing native library action does; undo restores the exact previous states. An unchanged name preserves its existing states. Sibling states are untouched.

This behavior requires the Phase 2C.1 native bridge build; updating only the Node MCP server is insufficient. Native library editing intentionally remains shared. Character skins, particle configuration, and the other production stabilization defects are outside this block-material change.

Run the installed skill tests with `node --test tests/*.test.mjs` from this skill directory. In the Extended checkout, run `node --test mcp/test/unit/*.test.mjs` and `node --test mcp/test/app/23-material-isolation.test.mjs`. The app test creates disposable native projects and covers shared/exclusive block templates, non-default states, repeats, transforms, hierarchy, texture maps, invalid mixed requests, no-ops, save/reopen, history branching, repeated edits, item materials and shape textures.

Run `node --test --test-concurrency=1 mcp/test/app/23-material-isolation.test.mjs mcp/test/app/24-selection-particles.test.mjs` from the Extended checkout for both phases. Use one native instance at a time because integration tests read the shared editor log.
