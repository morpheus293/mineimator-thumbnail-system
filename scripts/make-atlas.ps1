param([Parameter(Mandatory)][string]$Source,
      [Parameter(Mandatory)][string]$Spec,
      [Parameter(Mandatory)][string]$Output)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies @('System.Drawing.Common','System.Drawing.Primitives') -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public sealed class Atlas : IDisposable {
 private readonly Bitmap source;
 private readonly Bitmap bitmap;
 private readonly int size;
 private readonly int[] pixels;
 public Atlas(string filename,int size) {
  source = new Bitmap(filename);
  this.size=size;
  bitmap=new Bitmap(size,size,PixelFormat.Format32bppArgb);
  pixels=new int[size*size];
 }
 public void Copy(int x,int y,int w,int h,double u,double v,double sw,double sh) {
  for(int row=0; row<h; ++row) {
   int sy=Math.Clamp((int)Math.Floor(v+(row+.5)*sh/h),0,source.Height-1);
   for(int col=0; col<w; ++col) {
    int sx=Math.Clamp((int)Math.Floor(u+(col+.5)*sw/w),0,source.Width-1);
    pixels[(y+row)*size+x+col]=source.GetPixel(sx,sy).ToArgb();
   }
  }
 }
 public void Save(string filename) {
  var bounds=new Rectangle(0,0,size,size);
  BitmapData data=bitmap.LockBits(bounds,ImageLockMode.WriteOnly,PixelFormat.Format32bppArgb);
  Marshal.Copy(pixels,0,data.Scan0,pixels.Length);
  bitmap.UnlockBits(data);
  bitmap.Save(filename,ImageFormat.Png);
 }
 public void Dispose(){source.Dispose();bitmap.Dispose();}
}
"@
$layout=Get-Content -LiteralPath $Spec -Raw | ConvertFrom-Json
$atlas=[Atlas]::new($Source,$layout.size)
try {
  foreach ($blit in $layout.blits) {
    $x,$y,$w,$h=$blit.dest
    $u,$v,$sw,$sh=$blit.src
    $atlas.Copy($x,$y,$w,$h,$u,$v,$sw,$sh)
  }
  $atlas.Save($Output)
} finally { $atlas.Dispose() }
