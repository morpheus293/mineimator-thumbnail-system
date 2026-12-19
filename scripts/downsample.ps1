param([Parameter(Mandatory)][string]$InputPng,[Parameter(Mandatory)][string]$OutputPng,[Parameter(Mandatory)][int]$Width,[Parameter(Mandatory)][int]$Height)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$src=[Drawing.Image]::FromFile($InputPng)
$bitmap=[Drawing.Bitmap]::new($Width,$Height)
$graphics=[Drawing.Graphics]::FromImage($bitmap)
try {
 $graphics.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
 $graphics.PixelOffsetMode=[Drawing.Drawing2D.PixelOffsetMode]::HighQuality
 $graphics.DrawImage($src,0,0,$Width,$Height)
 $bitmap.Save($OutputPng,[Drawing.Imaging.ImageFormat]::Png)
} finally {$graphics.Dispose();$bitmap.Dispose();$src.Dispose()}
