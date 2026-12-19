# Rollback

The release archive contains `before` and `after` trees for the files in this corrective cycle. The full pre-change skill is also saved in the workspace at `work/mit-rollback`.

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
 'tests/native-marker-mask.py', 'tests/native-face-mask.py', 'tests/native-silhouette.py'
)
$added | ForEach-Object { Remove-Item -LiteralPath (Join-Path $skill $_) -ErrorAction SilentlyContinue }
node "$skill/scripts/thumbnail.mjs" doctor
```

Rollback restores MIT code and instructions. Keep any native renders and edited project copies you want to retain.

