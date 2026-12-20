param(
  [Parameter(Mandatory)][string]$Manifest,
  [Parameter(Mandatory)][string]$Cache,
  [Parameter(Mandatory)][string]$Catalog
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$manifestPath = (Resolve-Path -LiteralPath $Manifest).Path
$manifestDir = Split-Path -Parent $manifestPath
$spec = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$cacheRoot = [IO.Path]::GetFullPath($Cache,(Get-Location).ProviderPath)
$catalogPath = [IO.Path]::GetFullPath($Catalog,(Get-Location).ProviderPath)
[IO.Directory]::CreateDirectory($cacheRoot) | Out-Null
[IO.Directory]::CreateDirectory((Split-Path -Parent $catalogPath)) | Out-Null
$converter = Join-Path $PSScriptRoot 'convert-bedrock.mjs'
$atlasScript = Join-Path $PSScriptRoot 'make-atlas.ps1'
$scriptVersions = @($converter,$atlasScript,$PSCommandPath,(Join-Path $PSScriptRoot 'files.mjs'),(Join-Path $PSScriptRoot 'math.mjs')) |
  ForEach-Object { (Get-FileHash -LiteralPath $_).Hash }
$fileHashes = @{}
$prepared = [ordered]@{}
$hits = 0

function Resolve-Input([string]$Location) {
  if ([string]::IsNullOrWhiteSpace($Location)) { throw 'Missing source path.' }
  $absolute = [IO.Path]::GetFullPath($Location,$manifestDir)
  if (!(Test-Path -LiteralPath $absolute -PathType Leaf)) { throw "Missing source file $absolute" }
  return $absolute
}
function Source-Hash([string]$Location) {
  if (!$fileHashes.ContainsKey($Location)) {
    $fileHashes[$Location] = (Get-FileHash -LiteralPath $Location -Algorithm SHA256).Hash
  }
  return $fileHashes[$Location]
}
function Read-NativeParts($Parts) {
  foreach ($item in $Parts) {
    $item
    if ($item.parts) { Read-NativeParts $item.parts }
  }
}
function Select-NativeParts($Parts,$OmitParts) {
  foreach ($item in $Parts) {
    if ($item.name -cin $OmitParts) { continue }
    if ($item.parts) { $item.parts = @(Select-NativeParts $item.parts $OmitParts) }
    $item
  }
}
function Save-Json($Value,[string]$Location) {
  $Value | ConvertTo-Json -Depth 100 -Compress | Set-Content -LiteralPath $Location -Encoding utf8NoBOM
}
function Clear-Staging([string]$Folder) {
  if (!(Test-Path -LiteralPath $Folder)) { return }
  $resolved = (Resolve-Path -LiteralPath $Folder).Path
  if ((Split-Path -Parent $resolved) -ne $cacheRoot -or (Split-Path -Leaf $resolved) -notmatch '^\.stage-[a-f0-9]{32}$') {
    throw "Invalid staging path $resolved"
  }
  Remove-Item -LiteralPath $resolved -Recurse -Force
}

if (!$spec.assets) { throw 'The manifest needs at least one entry in assets.' }
foreach ($asset in $spec.assets) {
  $id = $asset.id
  if ($id -cnotmatch '^[a-z0-9][a-z0-9-]{0,62}$' -or $prepared.Contains($id)) { throw "Invalid or repeated asset id $id" }
  $textureName = "$id.png"
  $modelName = "$id.mimodel"
  if ($asset.type -eq 'bedrock') {
    $jarPath = Resolve-Input $asset.archive
    $sourceHashes = @(Source-Hash $jarPath)
  } elseif ($asset.type -in 'native','sprite') {
    $texturePath = Resolve-Input $asset.texture
    $sourceHashes = @(Source-Hash $texturePath)
    if ($asset.type -eq 'native') {
      $modelPath = Resolve-Input $asset.model
      $sourceHashes += Source-Hash $modelPath
    }
  } else { throw "Unsupported asset type $($asset.type) for $id" }

  $keyInput = ConvertTo-Json -InputObject @($scriptVersions,$sourceHashes,$asset) -Depth 30 -Compress
  $key = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($keyInput))).ToLowerInvariant()
  $entry = Join-Path $cacheRoot $key
  $descriptor = Join-Path $entry 'asset.json'
  if (Test-Path -LiteralPath $descriptor) {
    $hits++
  } else {
    $stage = Join-Path $cacheRoot ('.stage-' + [Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    try {
      $files = [ordered]@{ type = 'model'; model = $modelName; texture = $textureName }
      if ($asset.type -eq 'bedrock') {
        $geometryFile = Join-Path $stage 'source.json'
        $sourceTexture = Join-Path $stage 'source.png'
        $layout = Join-Path $stage 'layout.json'
        $metadata = Join-Path $stage 'metadata.json'
        $options = Join-Path $stage 'options.json'
        $zip = [IO.Compression.ZipFile]::OpenRead($jarPath)
        try {
          $items = @(@($asset.geometry,$geometryFile), @($asset.texture,$sourceTexture))
          foreach ($pair in $items) {
            $item = $zip.GetEntry($pair[0])
            if (!$item -or [string]::IsNullOrEmpty($item.Name)) { throw "$id is missing archive entry $($pair[0])" }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($item,$pair[1])
          }
        } finally { $zip.Dispose() }
        Save-Json @{name=$id; textureFilename=$textureName; geometryId=$asset.geometryId; omitBones=@($asset.omitBones | Where-Object { $_ })} $options
        & node $converter $geometryFile $sourceTexture (Join-Path $stage $modelName) $layout $metadata $options
        if ($LASTEXITCODE -ne 0) { throw "Model conversion failed for $id." }
        & pwsh -NoProfile -File $atlasScript -Source $sourceTexture -Spec $layout -Output (Join-Path $stage $textureName)
        if ($LASTEXITCODE -ne 0) { throw "UV remapping failed for $id." }
        $files.metadata = Get-Content -LiteralPath $metadata -Raw | ConvertFrom-Json
        foreach ($file in @($geometryFile,$sourceTexture,$layout,$metadata,$options)) { Remove-Item -LiteralPath $file }
      } elseif ($asset.type -eq 'native') {
        $model = Get-Content -LiteralPath $modelPath -Raw | ConvertFrom-Json
        if (!$model.parts -or !$model.texture_size) { throw "Invalid native model for $id." }
        if ($asset.part) {
          $matches = @(Read-NativeParts $model.parts | Where-Object name -CEQ $asset.part)
          if ($matches.Count -ne 1) { throw "Expected one native part named $($asset.part) in $id." }
          $matches[0].position = @(0,0,0)
          $model.parts = @($matches[0])
        }
        $model.parts = @(Select-NativeParts $model.parts $asset.omitParts)
        if (!$model.parts) { throw "No model parts remain in $id." }
        foreach ($part in Read-NativeParts $model.parts) {
          if ($part.shapes -and $asset.omitShapeDescriptions) {
            $part.shapes = @($part.shapes | Where-Object { $_.description -cnotin $asset.omitShapeDescriptions })
          }
          if ($part.texture -or @($part.shapes | Where-Object texture).Count) {
            throw "$id has per-part textures. Supply a Mine-imator-ready model and its dependencies through the native editor."
          }
        }
        if ($model.texture_material -or $model.texture_normal) { throw "$id needs native material dependencies." }
        $model.texture = $textureName
        Save-Json $model (Join-Path $stage $modelName)
        [IO.File]::Copy($texturePath,(Join-Path $stage $textureName))
      } else {
        $files.type = 'sprite'
        $files.Remove('model')
        [IO.File]::Copy($texturePath,(Join-Path $stage $textureName))
      }
      Save-Json $files (Join-Path $stage 'asset.json')
      try { [IO.Directory]::Move($stage,$entry) }
      catch [IO.IOException] { if (!(Test-Path -LiteralPath $descriptor)) { throw } }
    } finally { Clear-Staging $stage }
  }
  $record = Get-Content -LiteralPath $descriptor -Raw | ConvertFrom-Json
  foreach ($payload in @($record.model,$record.texture) | Where-Object { $_ }) {
    if (!(Test-Path -LiteralPath (Join-Path $entry $payload) -PathType Leaf)) { throw "Incomplete cache entry $entry" }
  }
  $record | Add-Member -NotePropertyName directory -NotePropertyValue $entry
  $prepared[$id] = $record
}
$temporaryCatalog = "$catalogPath.$([Guid]::NewGuid().ToString('N')).tmp"
Save-Json @{schema=1; assets=$prepared} $temporaryCatalog
[IO.File]::Move($temporaryCatalog,$catalogPath,$true)
[pscustomobject]@{catalog=$catalogPath; assets=$prepared.Count; cacheHits=$hits} | ConvertTo-Json -Compress

