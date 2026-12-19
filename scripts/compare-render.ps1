param(
  [Parameter(Mandatory)][string]$Reference,
  [Parameter(Mandatory)][string]$Render,
  [Parameter(Mandatory)][string]$Output,
  [ValidateRange(160,1920)][int]$PanelWidth = 640,
  [ValidateRange(1,16384)][int]$Width = 1920,
  [ValidateRange(1,16384)][int]$Height = 1080
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$referencePath = (Resolve-Path -LiteralPath $Reference).Path
$renderPath = (Resolve-Path -LiteralPath $Render).Path
$destination = [IO.Path]::GetFullPath($Output,(Get-Location).ProviderPath)
if ($destination -in @($referencePath,$renderPath)) { throw 'The comparison output must differ from both inputs.' }
[IO.Directory]::CreateDirectory((Split-Path -Parent $destination)) | Out-Null
$a = [Drawing.Image]::FromFile($referencePath)
try {
  $b = [Drawing.Image]::FromFile($renderPath)
  try {
    if ($b.Width -ne $Width -or $b.Height -ne $Height) { throw "Expected ${Width}x${Height}, got $($b.Width)x$($b.Height)." }
    $panelHeight = [int][Math]::Round($PanelWidth * $Height / $Width)
    $canvas = [Drawing.Bitmap]::new($PanelWidth * 2,$panelHeight)
    try {
      $g = [Drawing.Graphics]::FromImage($canvas)
      try {
        $g.Clear([Drawing.Color]::FromArgb(28,28,28))
        $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $ratio = [Math]::Min($PanelWidth / $a.Width, $panelHeight / $a.Height)
        $w = [int][Math]::Round($a.Width * $ratio)
        $h = [int][Math]::Round($a.Height * $ratio)
        $g.DrawImage($a,[int](($PanelWidth-$w)/2),[int](($panelHeight-$h)/2),$w,$h)
        $g.DrawImage($b,$PanelWidth,0,$PanelWidth,$panelHeight)
        $canvas.Save($destination,[Drawing.Imaging.ImageFormat]::Png)
      } finally { $g.Dispose() }
    } finally { $canvas.Dispose() }
  } finally { $b.Dispose() }
} finally { $a.Dispose() }
[pscustomobject]@{comparison=$destination;width=$Width;height=$Height;left='reference';right='render'} | ConvertTo-Json -Compress
