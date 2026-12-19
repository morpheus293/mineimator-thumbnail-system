# Java 1.20.2 standard survival HUD. Pass an assets-get receipt and explicit state.
param([Parameter(Mandatory)][string]$Receipt,[Parameter(Mandatory)][string]$State,
[Parameter(Mandatory)][string]$Output,[string]$Scene)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$c=Get-Content -Raw -LiteralPath $State | ConvertFrom-Json -AsHashtable
foreach($k in 'width','height','scale','selected','health','food','armor','progress','level','slots'){
 if(!$c.Contains($k)){throw "Missing HUD state $k"}
}
$w=$c.width; $h=$c.height; $s=$c.scale
if($s -isnot [int] -and $s -isnot [long] -or $s -lt 1 -or $w%2 -or $w -lt 184*$s -or $h -lt 49*$s -or $c.selected -notin (0..8) -or $c.slots.Count -ne 9 -or $c.progress -lt 0 -or $c.progress -gt 1 -or $c.level -lt 0){throw 'Unsupported HUD layout or state'}
foreach($k in 'health','food','armor'){if($c[$k] -notin (0..20)){throw "Invalid $k"}}
if(Test-Path -LiteralPath $Output){throw "Output exists $Output"}
$images=@{}
try {
foreach($a in (Get-Content -Raw -LiteralPath $Receipt|ConvertFrom-Json).assets){
 if($a.provenance.archiveSha256 -ne '4255dea2bd2c559668d90f6732f193b530d532d6b3bfd3465cfc702588f2b0be' -or $a.entry -cne "assets/minecraft/textures/$($a.id).png" -or (Get-FileHash -LiteralPath $a.texture).Hash -ne $a.sha256){throw "Unverified asset $($a.id)"}
 $images[($a.id -replace '^gui/sprites/hud/','')]=[Drawing.Bitmap]::new($a.texture)
}
$canvas=[Drawing.Bitmap]::new([int]$w,[int]$h)
$g=[Drawing.Graphics]::FromImage($canvas)
if($Scene){
 $base=[Drawing.Bitmap]::new((Resolve-Path -LiteralPath $Scene).Path)
 if($base.Width -ne $w -or $base.Height -ne $h){throw 'Scene size mismatch'}
 $g.DrawImageUnscaled($base,0,0)
}
$g.InterpolationMode='NearestNeighbor'
$g.PixelOffsetMode='Half'
function PlaceSprite($key,$x,$y,$width=0){
 $im=$images[$key]
 if(!$im){throw "Missing authentic asset $key"}
 if(!$width){$width=$im.Width}
 if($key -like 'item/*' -and ($width -ne 16 -or $im.Height -ne 16)){throw "Unsupported item $key"}
 $rect=[Drawing.Rectangle]::new(($w/2+$s*$x),($h+$s*$y),($width*$s),($im.Height*$s))
 $g.DrawImage($im,$rect,0,0,$width,$im.Height,[Drawing.GraphicsUnit]::Pixel)
}
function PlaceNumber([string]$num,$x,$y,$rgb){
 $font=$images['font/ascii']
 if(!$font -or $num -cnotmatch '^[0-9]+$'){throw "Missing font/ascii or unsupported text $num"}
 foreach($digit in $num.ToCharArray()){
  $glyph=[Drawing.Bitmap]::new(8,8)
  foreach($i in 0..7){foreach($j in 0..7){
   $alpha=$font.GetPixel((8*([int]$digit-48)+$i),(24+$j)).A
   $glyph.SetPixel($i,$j,[Drawing.Color]::FromArgb($alpha,$rgb[0],$rgb[1],$rgb[2]))
  }}
  $images['glyph']=$glyph
  PlaceSprite glyph $x $y
  $glyph.Dispose()
  $x+=6
 }
}
PlaceSprite hotbar -91 -22
PlaceSprite hotbar_selection (-92+20*$c.selected) -23
foreach($i in 0..8){
 $slot=$c.slots[$i]
 if($null -eq $slot){continue}
 $x=-88+20*$i
 PlaceSprite "item/$($slot.id)" $x -19
 if($slot.count -notin (1..64)){throw "Invalid count in slot $i"}
 if($slot.count -gt 1){
  $left=$x+17-6*([string]$slot.count).Length
  PlaceNumber $slot.count ($left+1) -9 @(63,63,63)
  PlaceNumber $slot.count $left -10 @(255,255,255)
 }
}
foreach($i in 0..9){
 $x=-91+8*$i; $r=82-8*$i
 PlaceSprite heart/container $x -39
 PlaceSprite food_empty $r -39
 if($c.armor){PlaceSprite armor_empty $x -49}
 foreach($k in 'health','food','armor'){
  $v=$c[$k]-2*$i
  if($v -le 0){continue}
  $part=if($v -eq 1){'half'}else{'full'}
  switch($k){
   health {PlaceSprite "heart/$part" $x -39}
   food {PlaceSprite "food_$part" $r -39}
   armor {PlaceSprite "armor_$part" $x -49}
  }
 }
}
PlaceSprite experience_bar_background -91 -29
$n=[Math]::Min(182.0,[Math]::Floor(183*$c.progress))
if($n){PlaceSprite experience_bar_progress -91 -29 $n}
if($c.level){
 $x=-3*([string]$c.level).Length
 foreach($offset in @(@(-1,0),@(1,0),@(0,-1),@(0,1))){
  PlaceNumber $c.level ($x+$offset[0]) (-35+$offset[1]) @(0,0,0)
 }
 PlaceNumber $c.level $x -35 @(128,255,32)
}
$canvas.Save([IO.Path]::GetFullPath($Output),[Drawing.Imaging.ImageFormat]::Png)
} finally {
 foreach($im in $images.Values){$im.Dispose()}
 if($g){$g.Dispose()}; if($canvas){$canvas.Dispose()}; if($base){$base.Dispose()}
}
