param(
  [Parameter(Mandatory)][string]$Render,
  [Parameter(Mandatory)][string]$Output,
  [string]$Regions
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$inputPath = (Resolve-Path -LiteralPath $Render).Path
$destination = [IO.Path]::GetFullPath($Output,(Get-Location).ProviderPath)
if ($inputPath -eq $destination) { throw 'Save the inspection sheet to a different file.' }
$areas = if ($Regions) {
  Get-Content -LiteralPath $Regions -Raw | ConvertFrom-Json
} else {
  @(
    @{name='Orientation, grip, and clipping';box=@(.64,.24,.36,.76)},
    @{name='Ground contact and shadows';box=@(.13,.63,.67,.37)}
  )
}
$areas = @($areas)
if (!$areas.Count -or $areas.Count -gt 4) { throw 'Provide one to four inspection regions.' }
$source = [Drawing.Image]::FromFile($inputPath)
try {
  $panels = @(foreach ($area in $areas) {
    if ($area.box.Count -ne 4) { throw 'Each box needs x, y, width, and height as fractions.' }
    [double]$x,[double]$y,[double]$w,[double]$h = $area.box
    if ($x -lt 0 -or $y -lt 0 -or $w -le 0 -or $h -le 0 -or
        ![double]::IsFinite($x+$y+$w+$h) -or $x+$w -gt 1.000001 -or $y+$h -gt 1.000001) {
      throw 'Inspection regions must fit inside the image.'
    }
    $left = [int][Math]::Floor($x*$source.Width)
    $top = [int][Math]::Floor($y*$source.Height)
    $right = [int][Math]::Min($source.Width,[Math]::Ceiling(($x+$w)*$source.Width))
    $bottom = [int][Math]::Min($source.Height,[Math]::Ceiling(($y+$h)*$source.Height))
    $rect = [Drawing.Rectangle]::new($left,$top,$right-$left,$bottom-$top)
    $factor = [Math]::Min(1.0, [Math]::Min(500.0/$rect.Width,380.0/$rect.Height))
    @{name=$area.name;rect=$rect;width=[int][Math]::Max(1,[Math]::Round($rect.Width*$factor));
      height=[int][Math]::Max(1,[Math]::Round($rect.Height*$factor))}
  })
  $rows = [int][Math]::Ceiling($panels.Count/2)
  $columns = [Math]::Min($panels.Count,2)
  $canvas = [Drawing.Bitmap]::new(520*$columns,425*$rows)
  $g = [Drawing.Graphics]::FromImage($canvas)
  $font = [Drawing.Font]::new('Segoe UI',11)
  try {
    $g.Clear([Drawing.Color]::FromArgb(25,25,25))
    $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    for ($i=0; $i -lt $panels.Count; $i++) {
      $panel = $panels[$i]
      $left = ($i%2)*520+10
      $top = [int][Math]::Floor($i/2)*425
      $g.DrawString($panel.name,$font,[Drawing.Brushes]::White,[single]$left,[single]($top+5))
      $target = [Drawing.Rectangle]::new($left,$top+32,$panel.width,$panel.height)
      $g.DrawImage($source,$target,$panel.rect,[Drawing.GraphicsUnit]::Pixel)
    }
    [IO.Directory]::CreateDirectory((Split-Path -Parent $destination)) | Out-Null
    $canvas.Save($destination,[Drawing.Imaging.ImageFormat]::Png)
  } finally { $font.Dispose(); $g.Dispose(); $canvas.Dispose() }
} finally { $source.Dispose() }
[pscustomobject]@{inspection=$destination;regions=@($areas | ForEach-Object {$_.name})} | ConvertTo-Json -Compress
