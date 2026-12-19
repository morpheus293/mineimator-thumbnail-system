param(
 [Parameter(Mandatory)][string]$Control,
 [Parameter(Mandatory)][string[]]$Renders,
 [Parameter(Mandatory)][string]$Output,
 [int[]]$Box = @(850,640,150,35)
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies @('System.Drawing.Common','System.Drawing.Primitives') -TypeDefinition @'
using System;
using System.Drawing;
public static class ShadowPixels {
 public static double[] Compare(Bitmap a,Bitmap b,int[] box) {
  long dark=0,light=0;double sum=0,total=0;long count=0;
  for(int y=box[1];y<box[1]+box[3];y++)for(int x=box[0];x<box[0]+box[2];x++){
   var p=a.GetPixel(x,y);var q=b.GetPixel(x,y);
   double l=.2126*p.R+.7152*p.G+.0722*p.B,n=.2126*q.R+.7152*q.G+.0722*q.B;
   if(l-n>2)dark++;if(n-l>2)light++;sum+=l-n;total+=l;count++;
  }
  return new double[]{dark,light,sum/count,100*sum/total};
 }
}
'@
$a=[Drawing.Bitmap]::new((Resolve-Path -LiteralPath $Control).Path)
try {
 if($Box.Count -ne 4 -or $Box[0] -lt 0 -or $Box[1] -lt 0 -or $Box[2] -le 0 -or $Box[3] -le 0 -or $Box[0]+$Box[2] -gt $a.Width -or $Box[1]+$Box[3] -gt $a.Height){throw 'Box must be x,y,width,height inside the image'}
 $results=@(foreach($file in $Renders){
  $b=[Drawing.Bitmap]::new((Resolve-Path -LiteralPath $file).Path)
  try{
   if($b.Width -ne $a.Width -or $b.Height -ne $a.Height){throw 'Dimensions differ'}
   $m=[ShadowPixels]::Compare($a,$b,$Box)
   # Separate native exports can change subpixel rasterization. Test the mean of
   # the same exposed ground region; retain individual pixel counts as evidence.
   if($m[0] -eq 0 -or $m[2] -le 0){throw "Shadow did not darken the matched ground region: $file"}
   [pscustomobject]@{image=$file;darkenedPixels=$m[0];lightenedPixels=$m[1];meanLuminanceDrop=$m[2];regionDarkeningPercent=$m[3]}
  }finally{$b.Dispose()}
 })
 for($i=1;$i -lt $results.Count;$i++){if($results[$i].meanLuminanceDrop -le $results[$i-1].meanLuminanceDrop){throw 'Pass renders in increasing opacity order; darkening did not increase'}}
 $json=[pscustomobject]@{box=$Box;tolerance=2;results=$results}|ConvertTo-Json -Depth 5
 $json|Set-Content -LiteralPath $Output -Encoding utf8NoBOM
 $json
}finally{$a.Dispose()}
