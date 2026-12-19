[CmdletBinding(DefaultParameterSetName='Single')]
param(
 [Parameter(Mandatory)][string]$Archive,
 [Parameter(Mandatory,ParameterSetName='Single')][string]$Entry,
 [Parameter(Mandatory,ParameterSetName='Single')][string]$Output,
 [Parameter(Mandatory,ParameterSetName='Batch')][switch]$Batch
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($Archive)
try {
 if ($Batch) {
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  $index = @()
  if ($request.index) {
   $index = @(foreach ($item in $zip.Entries) {
    if ($item.FullName.StartsWith('assets/minecraft/textures/') -and $item.FullName.EndsWith('.png')) { $item.FullName }
   })
  }
  $files = [ordered]@{}
  function Read-ArchiveEntry([string]$name) {
   if ($files.Contains($name)) { return }
   $item = $zip.GetEntry($name)
   if (!$item -or !$item.Name -or $item.FullName -cne $name) { throw "Archive entry not found: $name" }
   $source = $item.Open()
   $target = [IO.MemoryStream]::new()
   try {
    $source.CopyTo($target)
    $files[$name] = [Convert]::ToBase64String($target.ToArray())
   } finally { $source.Dispose(); $target.Dispose() }
  }
  foreach ($name in $request.entries) { Read-ArchiveEntry $name }
  foreach ($name in $request.diffuseModels) {
   $model = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($files[$name])).TrimStart([char]0xfeff) | ConvertFrom-Json
   if ($model.texture -cnotmatch '^[a-z0-9_-]+(/[a-z0-9_-]+)+$') { throw "Invalid bundled diffuse texture in $name" }
   Read-ArchiveEntry ('assets/minecraft/textures/' + $model.texture + '.png')
  }
  @{ index = $index; files = $files } | ConvertTo-Json -Compress
  return
 }
 $item=$zip.GetEntry($Entry)
 if(!$item){throw "Archive entry not found: $Entry"}
 [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Output))) | Out-Null
 $source=$item.Open(); $target=[IO.File]::Create($Output)
 try{$source.CopyTo($target)}finally{$source.Dispose();$target.Dispose()}
} finally {$zip.Dispose()}
