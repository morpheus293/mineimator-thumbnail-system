# Historical Claymore rollback

These instructions apply to the historical Claymore installation. The pre-change checkout is `d14b622`. Review the consolidation commit's diff separately for current rollback; `tests/phase3-guards.test.mjs` was already present in the pre-Claymore snapshot.

Close any active MIT command. From the extracted archive's root, restore the pre-change files to the installed Mine-imator Thumbnail skill:

```powershell
$skill = 'C:/Users/anonc/.agents/skills/mine-imator-thumbnail'
Get-ChildItem -LiteralPath './before' -Directory | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $skill -Recurse -Force
}
Copy-Item -LiteralPath './before/SKILL.md' -Destination "$skill/SKILL.md" -Force
```

The pre-change skill does not load the added modules or reference. If you want to remove the added files as well, use the explicit paths below:

```powershell
$added = @(
 'scripts/native-transform.mjs', 'scripts/model-geometry.mjs',
 'scripts/model-pose.mjs', 'scripts/replace-model.mjs',
 'references/model-pose.md', 'tests/claymore-regression.test.mjs',
 'tests/claymore-native.test.mjs', 'tests/native-pose.test.mjs',
  'tests/native-marker-mask.py', 'tests/native-face-mask.py', 'tests/native-silhouette.py',
  'tests/model-corrective-regressions.test.mjs', 'tests/native-replacement-mask.py'
)
$added | ForEach-Object { Remove-Item -LiteralPath (Join-Path $skill $_) -ErrorAction SilentlyContinue }
node "$skill/scripts/thumbnail.mjs" doctor
```

Rollback restores MIT code and instructions. Keep any native renders and edited project copies you want to retain.

